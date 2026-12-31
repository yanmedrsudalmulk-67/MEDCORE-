import {
  CENSUS_REPORT_SIRS_GROUPS,
  KLPCM_ELEMENTS_META,
  KLPCM_TUPOKSI_META,
  REPORTING_WARD_GROUPS,
  TOP_DISEASE_RANAP_ROOMS,
  expandReportingWardChildIds,
  getRecordDoctorName,
  getRecordServiceType,
  getReportingRecordUnitName,
  resolveReportingWardId,
  type CensusDipindahkanPatientRow,
  type CensusKeluarPatientRow,
  type CensusMasukPatientRow,
  type CensusMeninggalPatientRow,
  type CensusReportPeriodSelection,
  type ChecklistItem,
  type CityVisitMonthRow,
  type DailyCensusEntry,
  type DailyCensusSheet,
  type DoctorMaster,
  type HospitalVisitReportsData,
  type KlpcmServiceType,
  type KlpcmTupoksi,
  type MedicalRecordFile,
  type OutpatientExpeditionRow,
  type RecordStatus,
  type Rl31AverageRow,
  type Rl31ReportPayload,
  type Rl31ServiceCategory,
  type Rl31ServiceCategoryRow,
  type RmePatientAuditRow,
  type RmeServiceScope,
  type RmeServiceSummary,
  type SimrsDeceasedPatientRow,
  type SimrsKtpKkPatientRow,
  type SmfCategoryId,
  type SmfCensusReportPayload,
  type SmfCensusRow,
  type TopDiseaseCategory,
  type TopDiseaseRoomSummary,
  type TopDiseaseRow,
  type TopDiseasesCategorySummary,
  type TopDiseasesReportPayload,
  type VisitReportCountsRow,
  type WardMaster,
} from './rm-types';
import {
  OUTPATIENT_POLI_OPTIONS,
  getCensusPaymentRecapBucket,
} from './rm-types';

const MS_PER_DAY = 86_400_000;

/**
 * Computes whole day difference between two ISO date strings (YYYY-MM-DD).
 * Returns 0 if either date is invalid or end < start.
 */
export function calculateDaysBetween(startIso: string, endIso: string): number {
  const start = Date.parse(`${startIso}T00:00:00Z`);
  const end = Date.parse(`${endIso}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  const diff = Math.round((end - start) / MS_PER_DAY);
  return Math.max(0, diff);
}

/**
 * Days elapsed between patient discharge and file arrival in Medical Records (Assembling).
 */
export function calculateReturnDays(tglPulang: string, tglKembaliRM: string): number {
  return calculateDaysBetween(tglPulang, tglKembaliRM);
}

/**
 * Standard Indonesian Hospital RM quality indicator (INM):
 * Return of inpatient medical record <= 2x24 hours (2 days) after discharge.
 */
export function isReturnOnTime(tglPulang: string, tglKembaliRM: string): boolean {
  return calculateReturnDays(tglPulang, tglKembaliRM) <= 2;
}

/**
 * Inpatient Length of Stay (LOS) in days. Minimum 1 day if admitted and discharged same day.
 */
export function calculateLOS(tglMasuk: string, tglPulang: string): number {
  const diff = calculateDaysBetween(tglMasuk, tglPulang);
  return Math.max(1, diff);
}

export interface ChecklistSummary {
  completed: number;
  total: number;
  percentage: number;
  isAllComplete: boolean;
}

export function calculateChecklistSummary(checklist: ChecklistItem[]): ChecklistSummary {
  const requiredItems = checklist.filter((item) => item.required);
  const itemsToCount = requiredItems.length > 0 ? requiredItems : checklist;
  const total = itemsToCount.length;
  if (total === 0) {
    return { completed: 0, total: 0, percentage: 100, isAllComplete: true };
  }
  const completed = itemsToCount.filter((item) => item.completed).length;
  const percentage = Math.round((completed / total) * 100);
  return {
    completed,
    total,
    percentage,
    isAllComplete: completed === total,
  };
}

export function deriveRecordStatus(
  checklist: ChecklistItem[],
  currentStatus: RecordStatus
): RecordStatus {
  const summary = calculateChecklistSummary(checklist);
  if (summary.isAllComplete) return 'lengkap';
  return currentStatus === 'ke_dpjp' ? 'ke_dpjp' : 'belum_lengkap';
}

export interface AssemblingKPIs {
  totalRecords: number;
  unauditedCount: number; // SIMRS queue waiting for RM physical/audit verification
  incompleteCount: number;
  dpjpCount: number;
  completeCount: number;
  klpcmRate: number; // % of audited records NOT yet complete (incomplete + ke_dpjp)
  completenessRate: number; // % of audited records complete
  onTimeCount: number;
  onTimeRate: number; // % returned <= 2 days
  avgReturnDays: number;
}

export function calculateAssemblingKPIs(records: MedicalRecordFile[]): AssemblingKPIs {
  const auditedRecords = records.filter((rec) => rec.status !== 'belum_diaudit');
  const unauditedCount = records.length - auditedRecords.length;
  const totalRecords = auditedRecords.length;
  if (totalRecords === 0) {
    return {
      totalRecords: 0,
      unauditedCount,
      incompleteCount: 0,
      dpjpCount: 0,
      completeCount: 0,
      klpcmRate: 0,
      completenessRate: 0,
      onTimeCount: 0,
      onTimeRate: 0,
      avgReturnDays: 0,
    };
  }

  let incompleteCount = 0;
  let dpjpCount = 0;
  let completeCount = 0;
  let onTimeCount = 0;
  let totalReturnDays = 0;

  for (const rec of auditedRecords) {
    if (rec.status === 'lengkap') completeCount += 1;
    else if (rec.status === 'ke_dpjp') dpjpCount += 1;
    else incompleteCount += 1;

    const returnDays = calculateReturnDays(rec.tglPulang, rec.tglKembaliRM);
    totalReturnDays += returnDays;
    if (returnDays <= 2) onTimeCount += 1;
  }

  const notComplete = incompleteCount + dpjpCount;
  return {
    totalRecords,
    unauditedCount,
    incompleteCount,
    dpjpCount,
    completeCount,
    klpcmRate: round1((notComplete / totalRecords) * 100),
    completenessRate: round1((completeCount / totalRecords) * 100),
    onTimeCount,
    onTimeRate: round1((onTimeCount / totalRecords) * 100),
    avgReturnDays: round1(totalReturnDays / totalRecords),
  };
}

export interface CensusRowMetrics {
  totalKeluar: number;
  pasienAkhir: number;
  hariPerawatan: number;
}

/**
 * Standard SIRS Rev. 6 RL 3.2 daily row calculation (SHRI / sensus harian):
 * totalKeluar = keluarHidup + meninggalKurang48 + meninggalLebih48
 * pasienAkhir = pasienAwal + pasienMasuk + pasienPindahan - pasienDipindahkan - totalKeluar
 * hariPerawatan (HP) = pasienAkhir (midnight census occupancy; same-day admit+discharge is added in aggregateCensusReport when a detailed sheet is available)
 */
export function calculateCensusRowMetrics(entry: DailyCensusEntry): CensusRowMetrics {
  const totalKeluar =
    entry.keluarHidup + entry.meninggalKurang48 + entry.meninggalLebih48;
  const pasienAkhir = Math.max(
    0,
    entry.pasienAwal +
      entry.pasienMasuk +
      entry.pasienPindahan -
      entry.pasienDipindahkan -
      totalKeluar
  );
  const hariPerawatan = pasienAkhir;
  return {
    totalKeluar,
    pasienAkhir,
    hariPerawatan,
  };
}

export interface HospitalIndicators {
  totalTT: number;
  periodDays: number;
  totalHP: number;
  totalLD: number;
  totalKeluar: number;
  totalMeninggalKurang48: number;
  totalMeninggalLebih48: number;
  bor: number; // %
  avlos: number; // hari
  toi: number; // hari
  btoPeriod: number; // kali dalam periode
  btoAnnual: number; // kali disetahunkan (365 hari)
  ndr: number; // per 1000 keluar (‰)
  gdr: number; // per 1000 keluar (‰)
  isIdealBarberJohnson: boolean;
}

/**
 * Calculates Kemenkes RI / Depkes RI inpatient efficiency indicators from SHRI census rows.
 */
export function calculateHospitalIndicators(
  entries: DailyCensusEntry[],
  wards: WardMaster[],
  filterWardId?: string
): HospitalIndicators {
  const filterIdSet =
    filterWardId && filterWardId !== 'all'
      ? new Set(expandReportingWardChildIds(filterWardId))
      : null;
  const targetWards = filterIdSet
    ? wards.filter((w) => filterIdSet.has(w.id))
    : wards;
  const filteredEntries = filterIdSet
    ? entries.filter((e) => filterIdSet.has(e.ruangId))
    : entries;

  const wardTTMap = new Map(targetWards.map((w) => [w.id, Math.max(0, w.jumlahTT)]));
  const totalTT = targetWards.reduce((sum, w) => sum + Math.max(0, w.jumlahTT), 0);
  const uniqueDates = new Set(filteredEntries.map((e) => e.tanggal));
  const periodDays = Math.max(1, uniqueDates.size);

  let totalHP = 0;
  let totalLD = 0;
  let totalKeluar = 0;
  let totalMeninggalKurang48 = 0;
  let totalMeninggalLebih48 = 0;
  let capacityDays = 0;

  for (const entry of filteredEntries) {
    const m = calculateCensusRowMetrics(entry);
    totalHP += m.hariPerawatan;
    totalLD += Math.max(0, entry.lamaDirawat);
    totalKeluar += m.totalKeluar;
    totalMeninggalKurang48 += Math.max(0, entry.meninggalKurang48);
    totalMeninggalLebih48 += Math.max(0, entry.meninggalLebih48);
    capacityDays += wardTTMap.get(entry.ruangId) ?? 0;
  }

  const effectivePeriodDays =
    totalTT > 0 && capacityDays > 0 ? capacityDays / totalTT : periodDays;

  const bor = capacityDays > 0 ? round1((totalHP / capacityDays) * 100) : 0;
  const avlos = totalKeluar > 0 ? round1(totalLD / totalKeluar) : 0;
  const toi =
    totalKeluar > 0 ? round1(Math.max(0, capacityDays - totalHP) / totalKeluar) : 0;
  const btoPeriod = totalTT > 0 ? round2(totalKeluar / totalTT) : 0;
  const btoAnnual =
    totalTT > 0 ? round1((totalKeluar / totalTT) * (365 / effectivePeriodDays)) : 0;
  const ndr =
    totalKeluar > 0 ? round1((totalMeninggalLebih48 / totalKeluar) * 1000) : 0;
  const gdr =
    totalKeluar > 0
      ? round1(((totalMeninggalKurang48 + totalMeninggalLebih48) / totalKeluar) * 1000)
      : 0;

  const efficiency = evaluateBarberJohnsonEfficiency({ bor, avlos, toi, btoAnnual });

  return {
    totalTT,
    periodDays,
    totalHP,
    totalLD,
    totalKeluar,
    totalMeninggalKurang48,
    totalMeninggalLebih48,
    bor,
    avlos,
    toi,
    btoPeriod,
    btoAnnual,
    ndr,
    gdr,
    isIdealBarberJohnson: efficiency.overallIdeal,
  };
}

/**
 * Computes HospitalIndicators from `aggregateCensusReport` so Dashboard KPI cards and Trend charts
 * match Laporan Sensus 100%:
 * - Uses full official SK bed capacity (`totalTT`, e.g. 53 TT — never shrinks when a room is empty).
 * - Uses complete SHRI HP (`pasienSisa jam 24.00 + masukKeluarHariSama`).
 * - Option B for running/ongoing periods (`endDate >= todayIso` and `startDate <= todayIso`):
 *   uses month-to-date recorded days (`t = recordedDatesCount`) so the current month reflects true
 *   active occupancy; completed months always use full calendar `periodDays` (30/31).
 */
export function calculateDashboardHospitalIndicators(
  census: DailyCensusEntry[],
  censusSheets: DailyCensusSheet[],
  wards: WardMaster[],
  selection: CensusReportPeriodSelection,
  todayIso?: string
): HospitalIndicators {
  const refToday = todayIso ?? getLocalTodayIso();
  const report = aggregateCensusReport(census, censusSheets, wards, selection);
  const { startDate, endDate, periodDays } = report.periodMeta;
  const totalTT = report.totalTT;
  const totalHP = report.totals.hariPerawatan;
  const totalLD = report.totals.lamaDirawat;
  const totalKeluar = report.totals.keluarHidupDanMati;
  const totalMeninggalKurang48 =
    report.totals.matiKurang48L + report.totals.matiKurang48P;
  const totalMeninggalLebih48 =
    report.totals.matiLebih48L + report.totals.matiLebih48P;

  const isOngoingPeriod = startDate <= refToday && endDate >= refToday;
  const hasRecordedDays = report.recordedDatesCount > 0;
  const effectiveDays =
    isOngoingPeriod && hasRecordedDays
      ? Math.max(1, Math.min(periodDays, report.recordedDatesCount))
      : periodDays;

  const capacityDays = totalTT * effectiveDays;
  const bor = capacityDays > 0 ? round1((totalHP / capacityDays) * 100) : 0;
  const avlos = totalKeluar > 0 ? round1(totalLD / totalKeluar) : 0;
  const toi =
    totalKeluar > 0 ? round1(Math.max(0, capacityDays - totalHP) / totalKeluar) : 0;
  const btoPeriod = totalTT > 0 ? round2(totalKeluar / totalTT) : 0;
  const btoAnnual =
    totalTT > 0 && effectiveDays > 0
      ? round1((totalKeluar / totalTT) * (365 / effectiveDays))
      : 0;
  const ndr =
    totalKeluar > 0 ? round1((totalMeninggalLebih48 / totalKeluar) * 1000) : 0;
  const gdr =
    totalKeluar > 0
      ? round1(((totalMeninggalKurang48 + totalMeninggalLebih48) / totalKeluar) * 1000)
      : 0;

  const efficiency = evaluateBarberJohnsonEfficiency({ bor, avlos, toi, btoAnnual });

  return {
    totalTT,
    periodDays: effectiveDays,
    totalHP,
    totalLD,
    totalKeluar,
    totalMeninggalKurang48,
    totalMeninggalLebih48,
    bor,
    avlos,
    toi,
    btoPeriod,
    btoAnnual,
    ndr,
    gdr,
    isIdealBarberJohnson: efficiency.overallIdeal,
  };
}

export interface BarberJohnsonEvaluation {
  borIdeal: boolean; // Depkes RI: 60% - 85%
  avlosIdeal: boolean; // Depkes RI: 6 - 9 hari (or clinical 3-9; Depkes standard 6-9)
  toiIdeal: boolean; // Depkes RI: 1 - 3 hari
  btoIdeal: boolean; // Depkes RI: 40 - 50 kali/tahun
  overallIdeal: boolean;
  summaryText: string;
}

export function evaluateBarberJohnsonEfficiency(params: {
  bor: number;
  avlos: number;
  toi: number;
  btoAnnual: number;
}): BarberJohnsonEvaluation {
  const borIdeal = params.bor >= 60 && params.bor <= 85;
  const avlosIdeal = params.avlos >= 6 && params.avlos <= 9;
  const toiIdeal = params.toi >= 1 && params.toi <= 3;
  const btoIdeal = params.btoAnnual >= 40 && params.btoAnnual <= 50;
  const overallIdeal = borIdeal && toiIdeal && avlosIdeal;

  let summaryText = 'Berada di Daerah Efisiensi Ideal Depkes RI';
  if (!overallIdeal) {
    const notes: string[] = [];
    if (!borIdeal) {
      notes.push(params.bor < 60 ? 'BOR di bawah ideal (<60%)' : 'BOR di atas ideal (>85%)');
    }
    if (!toiIdeal) {
      notes.push(params.toi < 1 ? 'TOI terlalu padat (<1 hari)' : 'TOI terlalu longgar (>3 hari)');
    }
    if (!avlosIdeal) {
      notes.push(
        params.avlos < 6 ? 'AvLOS di bawah standar (<6 hari)' : 'AvLOS melebihi standar (>9 hari)'
      );
    }
    summaryText = notes.join(' · ');
  }

  return {
    borIdeal,
    avlosIdeal,
    toiIdeal,
    btoIdeal,
    overallIdeal,
    summaryText,
  };
}

export interface TopDiagnosisItem {
  kode: string;
  nama: string;
  count: number;
  percentage: number;
}

export function aggregateTopDiagnoses(
  records: MedicalRecordFile[],
  limit = 10
): TopDiagnosisItem[] {
  if (records.length === 0) return [];
  const map = new Map<string, { kode: string; nama: string; count: number }>();

  for (const rec of records) {
    const kode = rec.diagnosaKode.trim().toUpperCase();
    const existing = map.get(kode);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(kode, { kode, nama: rec.diagnosaNama, count: 1 });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.count - a.count || a.kode.localeCompare(b.kode))
    .slice(0, limit)
    .map((item) => ({
      ...item,
      percentage: round1((item.count / records.length) * 100),
    }));
}

export interface WardQualityRow {
  ruangId: string;
  namaRuang: string;
  kelas: string;
  jumlahTT: number;
  totalBerkas: number;
  lengkapCount: number;
  klpcmCount: number;
  completenessRate: number;
  onTimeRate: number;
  avgReturnDays: number;
}

export function aggregateWardQuality(
  records: MedicalRecordFile[],
  wards: WardMaster[]
): WardQualityRow[] {
  return wards.map((ward) => {
    const wardRecs = records.filter((r) => r.ruangId === ward.id);
    const kpis = calculateAssemblingKPIs(wardRecs);
    return {
      ruangId: ward.id,
      namaRuang: ward.nama,
      kelas: ward.kelas,
      jumlahTT: ward.jumlahTT,
      totalBerkas: kpis.totalRecords,
      lengkapCount: kpis.completeCount,
      klpcmCount: kpis.incompleteCount + kpis.dpjpCount,
      completenessRate: kpis.completenessRate,
      onTimeRate: kpis.onTimeRate,
      avgReturnDays: kpis.avgReturnDays,
    };
  });
}

export interface DoctorQualityRow {
  dpjpId: string;
  namaDokter: string;
  spesialisasi: string;
  totalBerkas: number;
  lengkapCount: number;
  belumLengkapCount: number;
  completenessRate: number;
}

export function aggregateDoctorQuality(
  records: MedicalRecordFile[],
  doctors: DoctorMaster[]
): DoctorQualityRow[] {
  return doctors.map((doc) => {
    const docRecs = records.filter((r) => r.dpjpId === doc.id);
    const kpis = calculateAssemblingKPIs(docRecs);
    return {
      dpjpId: doc.id,
      namaDokter: doc.nama,
      spesialisasi: doc.spesialisasi,
      totalBerkas: kpis.totalRecords,
      lengkapCount: kpis.completeCount,
      belumLengkapCount: kpis.incompleteCount + kpis.dpjpCount,
      completenessRate: kpis.completenessRate,
    };
  });
}

/**
 * Generates an Excel-compatible UTF-8 BOM CSV string with safe quoting.
 */
export function buildCsvContent(headers: string[], rows: Array<Array<string | number>>): string {
  const escapeCell = (value: string | number): string => {
    const raw = String(value ?? '');
    if (/[",\r\n]/.test(raw)) {
      return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
  };
  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function formatIndonesianDate(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ];
  const monthIdx = Number(parts[1]) - 1;
  const monthName = months[monthIdx] ?? parts[1];
  return `${Number(parts[2])} ${monthName} ${parts[0]}`;
}

export interface BasicSectionTotal {
  kelas1: number;
  kelas2: number;
  kelas3: number;
  nonKelas: number;
  umurL: number;
  umurP: number;
  patientCount: number;
}

export interface PaymentSectionTotal extends BasicSectionTotal {
  payB: number;
  payK: number;
  payTHL: number;
  payT: number;
}

export interface KeluarSectionTotal extends PaymentSectionTotal {
  totalLos: number;
  sembuh: number;
  aps: number;
  dirujuk: number;
}

export interface CensusSheetRecapSummary {
  masukTotals: BasicSectionTotal;
  keluarTotals: KeluarSectionTotal;
  pindahanTotals: BasicSectionTotal;
  dipindahkanTotals: PaymentSectionTotal;
  meninggalKurang48Totals: PaymentSectionTotal;
  meninggalLebih48Totals: PaymentSectionTotal;
  recap: {
    sebelumnyaL: number;
    sebelumnyaP: number;
    masukL: number;
    masukP: number;
    pindahanL: number;
    pindahanP: number;
    jumlah123L: number;
    jumlah123P: number;
    totalLos: number;
    keluarHidupL: number;
    keluarHidupP: number;
    keluarHidupB: number;
    keluarHidupK: number;
    keluarHidupT: number;
    keluarHidupTHL: number;
    dipindahkanL: number;
    dipindahkanP: number;
    dipindahkanB: number;
    dipindahkanK: number;
    dipindahkanT: number;
    dipindahkanTHL: number;
    meninggalL: number;
    meninggalP: number;
    meninggalB: number;
    meninggalK: number;
    meninggalT: number;
    meninggalTHL: number;
    jumlah678L: number;
    jumlah678P: number;
    jumlah678B: number;
    jumlah678K: number;
    jumlah678T: number;
    jumlah678THL: number;
    sisaL: number;
    sisaP: number;
    kelas1: number;
    kelas2: number;
    kelas3: number;
    nonKelas: number;
    pulangSembuh: number;
    pulangAps: number;
    pulangDirujuk: number;
    ttTersedia: number;
    ttTerisi: number;
    ttKosong: number;
    sebelumnyaTotal: number;
    masukTotal: number;
    pindahanTotal: number;
    jumlah123Total: number;
    keluarHidupTotal: number;
    dipindahkanTotal: number;
    meninggalTotal: number;
    jumlah567Total: number;
    sisaTotal: number;
    kamarTersedia: number;
    kamarTerpakai: number;
    kamarKosong: number;
  };
}

function summarizeBasicSection(rows: CensusMasukPatientRow[]): BasicSectionTotal {
  let kelas1 = 0;
  let kelas2 = 0;
  let kelas3 = 0;
  let nonKelas = 0;
  let umurL = 0;
  let umurP = 0;
  let patientCount = 0;

  for (const r of rows) {
    if (r.kelas === '1') kelas1 += 1;
    else if (r.kelas === '2') kelas2 += 1;
    else if (r.kelas === '3') kelas3 += 1;
    else if (r.kelas === 'NON_KELAS') nonKelas += 1;

    if (r.jenisKelamin === 'L') umurL += 1;
    else if (r.jenisKelamin === 'P') umurP += 1;

    if (
      r.noRM.trim() !== '' ||
      r.namaPasien.trim() !== '' ||
      r.jenisKelamin !== ''
    ) {
      patientCount += 1;
    }
  }

  return { kelas1, kelas2, kelas3, nonKelas, umurL, umurP, patientCount };
}

function summarizePaymentSection(
  rows: Array<CensusDipindahkanPatientRow | CensusMeninggalPatientRow>
): PaymentSectionTotal {
  const base = summarizeBasicSection(rows);
  let payB = 0;
  let payK = 0;
  let payTHL = 0;
  let payT = 0;

  for (const r of rows) {
    const bucket = getCensusPaymentRecapBucket(r.pembayaran);
    if (bucket === 'B') payB += 1;
    else if (bucket === 'K') payK += 1;
    else if (bucket === 'THL') payTHL += 1;
    else if (bucket === 'T') payT += 1;
  }

  return { ...base, payB, payK, payTHL, payT };
}

function summarizeKeluarSection(rows: CensusKeluarPatientRow[]): KeluarSectionTotal {
  const pay = summarizePaymentSection(rows);
  let totalLos = 0;
  let sembuh = 0;
  let aps = 0;
  let dirujuk = 0;

  for (const r of rows) {
    if (r.los !== '' && r.los !== undefined) {
      totalLos += Math.max(1, Number(r.los) || 0);
    }
    if (r.caraPulang === 'SEMBUH') sembuh += 1;
    else if (r.caraPulang === 'APS') aps += 1;
    else if (r.caraPulang === 'DIRUJUK') dirujuk += 1;
  }

  return { ...pay, totalLos, sembuh, aps, dirujuk };
}

function sumDeceasedLos(
  rows: ReadonlyArray<CensusMeninggalPatientRow>,
  tanggal: string
): number {
  let total = 0;
  for (const r of rows) {
    if (r.los !== undefined && r.los !== '') {
      total += Math.max(1, Number(r.los) || 0);
    } else if (r.simrsFirstMasukTgl || r.simrsTglMasuk) {
      total += calculateLOS(
        r.simrsFirstMasukTgl || r.simrsTglMasuk!,
        tanggal
      );
    }
  }
  return total;
}

/**
 * Computes all 6 section TOTAL rows and the 15-row REKAPITULASI table
 * matching the exact hospital Excel formula sheet.
 */
export function calculateCensusSheetSummary(
  sheet: DailyCensusSheet
): CensusSheetRecapSummary {
  const masukTotals = summarizeBasicSection(sheet.masuk);
  const keluarTotals = summarizeKeluarSection(sheet.keluar);
  const pindahanTotals = summarizeBasicSection(sheet.pindahan);
  const dipindahkanTotals = summarizePaymentSection(sheet.dipindahkan);
  const meninggalKurang48Totals = summarizePaymentSection(sheet.meninggalKurang48);
  const meninggalLebih48Totals = summarizePaymentSection(sheet.meninggalLebih48);
  // Juknis SIRS Rev. 6 RL 3.2 no. 14: Lama Dirawat mencakup pasien keluar hidup dan mati
  const meninggalLos =
    sumDeceasedLos(sheet.meninggalKurang48, sheet.tanggal) +
    sumDeceasedLos(sheet.meninggalLebih48, sheet.tanggal);

  const sebelumnyaL = Number(sheet.pasienSebelumnyaL) || 0;
  const sebelumnyaP = Number(sheet.pasienSebelumnyaP) || 0;

  const masukL = masukTotals.umurL;
  const masukP = masukTotals.umurP;

  const pindahanL = pindahanTotals.umurL;
  const pindahanP = pindahanTotals.umurP;

  const jumlah123L = sebelumnyaL + masukL + pindahanL;
  const jumlah123P = sebelumnyaP + masukP + pindahanP;

  const keluarHidupL = keluarTotals.umurL;
  const keluarHidupP = keluarTotals.umurP;
  const keluarHidupB = keluarTotals.payB;
  const keluarHidupK = keluarTotals.payK;
  const keluarHidupT = keluarTotals.payT;
  const keluarHidupTHL = keluarTotals.payTHL;

  const dipindahkanL = dipindahkanTotals.umurL;
  const dipindahkanP = dipindahkanTotals.umurP;
  const dipindahkanB = dipindahkanTotals.payB;
  const dipindahkanK = dipindahkanTotals.payK;
  const dipindahkanT = dipindahkanTotals.payT;
  const dipindahkanTHL = dipindahkanTotals.payTHL;

  const meninggalL =
    meninggalKurang48Totals.umurL + meninggalLebih48Totals.umurL;
  const meninggalP =
    meninggalKurang48Totals.umurP + meninggalLebih48Totals.umurP;
  const meninggalB =
    meninggalKurang48Totals.payB + meninggalLebih48Totals.payB;
  const meninggalK =
    meninggalKurang48Totals.payK + meninggalLebih48Totals.payK;
  const meninggalT =
    meninggalKurang48Totals.payT + meninggalLebih48Totals.payT;
  const meninggalTHL =
    meninggalKurang48Totals.payTHL + meninggalLebih48Totals.payTHL;

  const jumlah678L = keluarHidupL + dipindahkanL + meninggalL;
  const jumlah678P = keluarHidupP + dipindahkanP + meninggalP;
  const jumlah678B = keluarHidupB + dipindahkanB + meninggalB;
  const jumlah678K = keluarHidupK + dipindahkanK + meninggalK;
  const jumlah678T = keluarHidupT + dipindahkanT + meninggalT;
  const jumlah678THL = keluarHidupTHL + dipindahkanTHL + meninggalTHL;

  const sisaL = jumlah123L - jumlah678L;
  const sisaP = jumlah123P - jumlah678P;

  // Row 11 KELAS sums total activity across all 6 tables by class (matching screenshot: 1+1=2 in Kelas 1, 1+1=2 in Kelas 2)
  const kelas1 =
    masukTotals.kelas1 +
    keluarTotals.kelas1 +
    pindahanTotals.kelas1 +
    dipindahkanTotals.kelas1 +
    meninggalKurang48Totals.kelas1 +
    meninggalLebih48Totals.kelas1;
  const kelas2 =
    masukTotals.kelas2 +
    keluarTotals.kelas2 +
    pindahanTotals.kelas2 +
    dipindahkanTotals.kelas2 +
    meninggalKurang48Totals.kelas2 +
    meninggalLebih48Totals.kelas2;
  const kelas3 =
    masukTotals.kelas3 +
    keluarTotals.kelas3 +
    pindahanTotals.kelas3 +
    dipindahkanTotals.kelas3 +
    meninggalKurang48Totals.kelas3 +
    meninggalLebih48Totals.kelas3;
  const nonKelas =
    masukTotals.nonKelas +
    keluarTotals.nonKelas +
    pindahanTotals.nonKelas +
    dipindahkanTotals.nonKelas +
    meninggalKurang48Totals.nonKelas +
    meninggalLebih48Totals.nonKelas;

  const ttTersedia = Number(sheet.tempatTidurTersedia) || 0;
  const ttTerisi = sisaL + sisaP;
  const ttKosong = ttTersedia - ttTerisi;

  // Simplified official SHRI REKAPITULASI (Rows 1..9 + 10 a/b/c)
  const sebelumnyaTotal = sebelumnyaL + sebelumnyaP;
  const masukTotal = masukTotals.patientCount;
  const pindahanTotal = pindahanTotals.patientCount;
  const jumlah123Total = sebelumnyaTotal + masukTotal + pindahanTotal;
  const keluarHidupTotal = keluarTotals.patientCount;
  const dipindahkanTotal = dipindahkanTotals.patientCount;
  const meninggalTotal =
    meninggalKurang48Totals.patientCount + meninggalLebih48Totals.patientCount;
  const jumlah567Total = keluarHidupTotal + dipindahkanTotal + meninggalTotal;
  const sisaTotal = Math.max(0, jumlah123Total - jumlah567Total);
  const kamarTersedia = Math.max(0, ttTersedia);
  const kamarTerpakai = sisaTotal;
  const kamarKosong = Math.max(0, kamarTersedia - kamarTerpakai);

  return {
    masukTotals,
    keluarTotals,
    pindahanTotals,
    dipindahkanTotals,
    meninggalKurang48Totals,
    meninggalLebih48Totals,
    recap: {
      sebelumnyaL,
      sebelumnyaP,
      masukL,
      masukP,
      pindahanL,
      pindahanP,
      jumlah123L,
      jumlah123P,
      totalLos: keluarTotals.totalLos + meninggalLos,
      keluarHidupL,
      keluarHidupP,
      keluarHidupB,
      keluarHidupK,
      keluarHidupT,
      keluarHidupTHL,
      dipindahkanL,
      dipindahkanP,
      dipindahkanB,
      dipindahkanK,
      dipindahkanT,
      dipindahkanTHL,
      meninggalL,
      meninggalP,
      meninggalB,
      meninggalK,
      meninggalT,
      meninggalTHL,
      jumlah678L,
      jumlah678P,
      jumlah678B,
      jumlah678K,
      jumlah678T,
      jumlah678THL,
      sisaL,
      sisaP,
      kelas1,
      kelas2,
      kelas3,
      nonKelas,
      pulangSembuh: keluarTotals.sembuh,
      pulangAps: keluarTotals.aps,
      pulangDirujuk: keluarTotals.dirujuk,
      ttTersedia,
      ttTerisi,
      ttKosong,
      sebelumnyaTotal,
      masukTotal,
      pindahanTotal,
      jumlah123Total,
      keluarHidupTotal,
      dipindahkanTotal,
      meninggalTotal,
      jumlah567Total,
      sisaTotal,
      kamarTersedia,
      kamarTerpakai,
      kamarKosong,
    },
  };
}

/**
 * Converts a detailed DailyCensusSheet into a DailyCensusEntry row for hospital-wide BOR/AvLOS/TOI/BTO/NDR/GDR.
 */
export function syncSheetToDailyCensusEntry(
  sheet: DailyCensusSheet,
  petugasInput: string
): DailyCensusEntry {
  const s = calculateCensusSheetSummary(sheet);
  return {
    id: `shri-sheet-${sheet.ruangId}-${sheet.tanggal}`,
    tanggal: sheet.tanggal,
    ruangId: sheet.ruangId,
    pasienAwal: Math.max(0, s.recap.sebelumnyaL + s.recap.sebelumnyaP),
    pasienMasuk: s.recap.masukL + s.recap.masukP,
    pasienPindahan: s.recap.pindahanL + s.recap.pindahanP,
    pasienDipindahkan: s.recap.dipindahkanL + s.recap.dipindahkanP,
    keluarHidup: s.recap.keluarHidupL + s.recap.keluarHidupP,
    meninggalKurang48:
      s.meninggalKurang48Totals.umurL + s.meninggalKurang48Totals.umurP,
    meninggalLebih48:
      s.meninggalLebih48Totals.umurL + s.meninggalLebih48Totals.umurP,
    lamaDirawat: s.recap.totalLos,
    petugasInput,
  };
}

export interface OutpatientExpeditionPoliRecap {
  namaPoli: string;
  jumlah: number;
  kembali: number;
  belumKembali: number;
}

export interface OutpatientExpeditionRecap {
  items: OutpatientExpeditionPoliRecap[];
  totalJumlah: number;
  totalKembali: number;
  totalBelumKembali: number;
}

/**
 * Aggregates displayed Ekspedisi Rawat Jalan rows by Nama Poli,
 * computing total files (jumlah), returned count (kembali), and pending count (belumKembali),
 * sorted by highest volume descending (with canonical poli order as deterministic tie-breaker).
 */
export function calculateOutpatientExpeditionRecap(
  rows: OutpatientExpeditionRow[]
): OutpatientExpeditionRecap {
  const counts = new Map<string, { jumlah: number; kembali: number }>();

  for (const row of rows) {
    const key = row.namaPoli ? row.namaPoli : 'Belum Dipilih';
    const current = counts.get(key) ?? { jumlah: 0, kembali: 0 };
    current.jumlah += 1;
    if (row.pengembalian) {
      current.kembali += 1;
    }
    counts.set(key, current);
  }

  const poliOrder = new Map<string, number>(
    OUTPATIENT_POLI_OPTIONS.map((p, idx) => [p, idx])
  );

  const items: OutpatientExpeditionPoliRecap[] = Array.from(counts.entries())
    .map(([namaPoli, data]) => ({
      namaPoli,
      jumlah: data.jumlah,
      kembali: data.kembali,
      belumKembali: data.jumlah - data.kembali,
    }))
    .sort((a, b) => {
      // Keep 'Belum Dipilih' at the bottom
      if (a.namaPoli === 'Belum Dipilih' && b.namaPoli !== 'Belum Dipilih') return 1;
      if (b.namaPoli === 'Belum Dipilih' && a.namaPoli !== 'Belum Dipilih') return -1;
      if (b.jumlah !== a.jumlah) return b.jumlah - a.jumlah;
      const orderA = poliOrder.get(a.namaPoli) ?? 999;
      const orderB = poliOrder.get(b.namaPoli) ?? 999;
      return orderA - orderB;
    });

  let totalJumlah = 0;
  let totalKembali = 0;
  for (const item of items) {
    totalJumlah += item.jumlah;
    totalKembali += item.kembali;
  }

  return {
    items,
    totalJumlah,
    totalKembali,
    totalBelumKembali: totalJumlah - totalKembali,
  };
}

export const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const MONTH_SHORT_NAMES_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export function formatPeriodKey(year: number, month: number): string {
  const safeMonth = Math.max(1, Math.min(12, Math.floor(month)));
  return `${year}-${String(safeMonth).padStart(2, '0')}`;
}

export function formatPeriodLabel(year: number, month: number): string {
  const safeMonth = Math.max(1, Math.min(12, Math.floor(month)));
  return `${MONTH_NAMES_ID[safeMonth - 1]} ${year}`;
}

export function filterRecordsByPeriod(
  records: MedicalRecordFile[],
  periodKey: string
): MedicalRecordFile[] {
  return records.filter(
    (rec) =>
      rec.tglKembaliRM.startsWith(periodKey) ||
      rec.tglPulang.startsWith(periodKey)
  );
}

export function filterCensusByPeriod(
  entries: DailyCensusEntry[],
  periodKey: string
): DailyCensusEntry[] {
  return entries.filter((entry) => entry.tanggal.startsWith(periodKey));
}

export function filterRecordsByDateRange(
  records: MedicalRecordFile[],
  startDate: string,
  endDate: string
): MedicalRecordFile[] {
  return records.filter((rec) => {
    const returnDate = (rec.tglKembaliRM || '').slice(0, 10);
    const dischargeDate = (rec.tglPulang || '').slice(0, 10);
    const inReturn =
      returnDate.length === 10 &&
      returnDate >= startDate &&
      returnDate <= endDate;
    const inDischarge =
      dischargeDate.length === 10 &&
      dischargeDate >= startDate &&
      dischargeDate <= endDate;
    return inReturn || inDischarge;
  });
}

export function filterCensusByDateRange(
  entries: DailyCensusEntry[],
  startDate: string,
  endDate: string
): DailyCensusEntry[] {
  return entries.filter(
    (entry) => entry.tanggal >= startDate && entry.tanggal <= endDate
  );
}

export function getAvailablePeriodKeys(
  records: MedicalRecordFile[],
  entries: DailyCensusEntry[]
): string[] {
  const set = new Set<string>();
  for (const rec of records) {
    if (rec.tglPulang && rec.tglPulang.length >= 7) {
      set.add(rec.tglPulang.slice(0, 7));
    }
    if (rec.tglKembaliRM && rec.tglKembaliRM.length >= 7) {
      set.add(rec.tglKembaliRM.slice(0, 7));
    }
  }
  for (const entry of entries) {
    if (entry.tanggal && entry.tanggal.length >= 7) {
      set.add(entry.tanggal.slice(0, 7));
    }
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export interface CensusReportPeriodMeta {
  type: CensusReportPeriodSelection['type'];
  year: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  periodDays: number;
  label: string;
  shortLabel: string;
  bannerLabel: string;
}

export interface CensusReportWardRow {
  wardId: string;
  wardName: string;
  wardKelas: string;
  jumlahTT: number;
  activeDaysCount: number;
  // Columns 2..21 matching the official hospital monthly/periodic recap sheet
  pasienAwal: number; // Col 2
  pasienMasuk: number; // Col 3
  pasienPindahan: number; // Col 4
  pasienDipindahkan: number; // Col 5
  pasienKeluarHidup: number; // Col 6
  pasienMati: number; // Col 7 (= 8+9+10+11)
  matiKurang48L: number; // Col 8
  matiKurang48P: number; // Col 9
  matiLebih48L: number; // Col 10
  matiLebih48P: number; // Col 11
  keluarHidupDanMati: number; // Col 12 (= 6+7)
  lamaDirawat: number; // Col 13
  masukKeluarHariSama: number; // Col 14
  hariPerawatan: number; // Col 15 (= 16+17+18+19+20)
  kelasVip: number; // Col 16
  kelas1: number; // Col 17
  kelas2: number; // Col 18
  kelas3: number; // Col 19
  nonKelas: number; // Col 20
  pasienSisa: number; // Col 21
}

export interface CensusReportTotals {
  pasienAwal: number;
  pasienMasuk: number;
  pasienPindahan: number; // Always 0 at hospital total level (inter-ward transfers cancel out)
  pasienDipindahkan: number; // Always 0 at hospital total level
  pasienKeluarHidup: number;
  pasienMati: number;
  matiKurang48L: number;
  matiKurang48P: number;
  matiLebih48L: number;
  matiLebih48P: number;
  keluarHidupDanMati: number;
  lamaDirawat: number;
  masukKeluarHariSama: number;
  hariPerawatan: number;
  kelasVip: number;
  kelas1: number;
  kelas2: number;
  kelas3: number;
  nonKelas: number;
  pasienSisa: number;
}

export interface CensusReportIndicators {
  bor: number; // % (1 decimal)
  los: number; // days (2 decimals)
  toi: number; // days (2 decimals)
  bto: number; // times per selected period (1 decimal)
  ndr: number; // ‰ (M>=48h / D * 1000, 2 decimals per SIRS RL 3.1)
  gdr: number; // ‰ (M_total / D * 1000, 2 decimals per SIRS RL 3.1)
}

export interface CensusReportSummary {
  periodMeta: CensusReportPeriodMeta;
  rows: CensusReportWardRow[];
  totals: CensusReportTotals;
  totalTT: number;
  recordedDatesCount: number;
  indicators: CensusReportIndicators;
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

const QUARTER_ROMAN: Record<1 | 2 | 3 | 4, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
};

const SEMESTER_ROMAN: Record<1 | 2, string> = {
  1: 'I',
  2: 'II',
};

/**
 * Computes exact date bounds, leap-year-aware calendar day count (t), and Indonesian display labels
 * for Bulanan, Triwulan, Semester, or Tahunan census reports.
 */
export function getCensusReportPeriodMeta(
  selection: CensusReportPeriodSelection
): CensusReportPeriodMeta {
  const year = Math.max(2000, Math.min(2100, Math.floor(selection.year)));

  if (selection.type === 'bulanan') {
    const month = Math.max(1, Math.min(12, Math.floor(selection.month)));
    const days = getDaysInMonth(year, month);
    const monthName = MONTH_NAMES_ID[month - 1];
    return {
      type: 'bulanan',
      year,
      startDate: `${year}-${pad2(month)}-01`,
      endDate: `${year}-${pad2(month)}-${pad2(days)}`,
      periodDays: days,
      label: `${monthName} ${year}`,
      shortLabel: `${monthName} ${year}`,
      bannerLabel: `BULAN : ${monthName.toUpperCase()} ${year}`,
    };
  }

  if (selection.type === 'triwulan') {
    const q = selection.quarter;
    const startMonth = (q - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    const endDay = getDaysInMonth(year, endMonth);
    let periodDays = 0;
    for (let m = startMonth; m <= endMonth; m++) {
      periodDays += getDaysInMonth(year, m);
    }
    const roman = QUARTER_ROMAN[q];
    const rangeShort = `${MONTH_SHORT_NAMES_ID[startMonth - 1]}–${MONTH_SHORT_NAMES_ID[endMonth - 1]}`;
    const rangeFullUpper = `${MONTH_NAMES_ID[startMonth - 1].toUpperCase()} – ${MONTH_NAMES_ID[endMonth - 1].toUpperCase()}`;
    return {
      type: 'triwulan',
      year,
      startDate: `${year}-${pad2(startMonth)}-01`,
      endDate: `${year}-${pad2(endMonth)}-${pad2(endDay)}`,
      periodDays,
      label: `Triwulan ${roman} ${year} (${rangeShort})`,
      shortLabel: `Triwulan ${roman} ${year}`,
      bannerLabel: `TRIWULAN ${roman} : ${rangeFullUpper} ${year}`,
    };
  }

  if (selection.type === 'semester') {
    const sem = selection.semester;
    const startMonth = sem === 1 ? 1 : 7;
    const endMonth = sem === 1 ? 6 : 12;
    const endDay = getDaysInMonth(year, endMonth);
    let periodDays = 0;
    for (let m = startMonth; m <= endMonth; m++) {
      periodDays += getDaysInMonth(year, m);
    }
    const roman = SEMESTER_ROMAN[sem];
    const rangeShort = `${MONTH_SHORT_NAMES_ID[startMonth - 1]}–${MONTH_SHORT_NAMES_ID[endMonth - 1]}`;
    const rangeFullUpper = `${MONTH_NAMES_ID[startMonth - 1].toUpperCase()} – ${MONTH_NAMES_ID[endMonth - 1].toUpperCase()}`;
    return {
      type: 'semester',
      year,
      startDate: `${year}-${pad2(startMonth)}-01`,
      endDate: `${year}-${pad2(endMonth)}-${pad2(endDay)}`,
      periodDays,
      label: `Semester ${roman} ${year} (${rangeShort})`,
      shortLabel: `Semester ${roman} ${year}`,
      bannerLabel: `SEMESTER ${roman} : ${rangeFullUpper} ${year}`,
    };
  }

  // Tahunan
  let periodDays = 0;
  for (let m = 1; m <= 12; m++) {
    periodDays += getDaysInMonth(year, m);
  }
  return {
    type: 'tahunan',
    year,
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
    periodDays,
    label: `Tahun ${year} (Jan–Des)`,
    shortLabel: `Tahun ${year}`,
    bannerLabel: `TAHUN : ${year}`,
  };
}

type WardClassBucket = 'vip' | 'kelas1' | 'kelas2' | 'kelas3' | 'nonKelas';

function getWardDefaultClassBucket(kelasText: string): WardClassBucket {
  const normalized = kelasText.toUpperCase();
  if (normalized.includes('VIP') || normalized.includes('UTAMA')) return 'vip';
  if (normalized.includes('KELAS III') || normalized.includes('KELAS 3')) return 'kelas3';
  if (normalized.includes('KELAS II') || normalized.includes('KELAS 2')) return 'kelas2';
  if (normalized.includes('KELAS I') || normalized.includes('KELAS 1')) return 'kelas1';
  return 'nonKelas';
}

function allocateHpToClassBuckets(
  hariPerawatan: number,
  weights: Record<WardClassBucket, number>,
  fallbackBucket: WardClassBucket
): Record<WardClassBucket, number> {
  const result: Record<WardClassBucket, number> = {
    vip: 0,
    kelas1: 0,
    kelas2: 0,
    kelas3: 0,
    nonKelas: 0,
  };
  if (hariPerawatan <= 0) return result;

  const keys: WardClassBucket[] = ['vip', 'kelas1', 'kelas2', 'kelas3', 'nonKelas'];
  const totalWeight = keys.reduce((acc, k) => acc + Math.max(0, weights[k]), 0);
  if (totalWeight <= 0) {
    result[fallbackBucket] = hariPerawatan;
    return result;
  }

  // Exact integer allocation using largest-remainder method so sum === hariPerawatan always holds
  const exact = keys.map((k) => {
    const raw = (Math.max(0, weights[k]) / totalWeight) * hariPerawatan;
    const floorVal = Math.floor(raw);
    return { key: k, floorVal, frac: raw - floorVal };
  });
  let allocated = 0;
  for (const item of exact) {
    result[item.key] = item.floorVal;
    allocated += item.floorVal;
  }
  let remainder = hariPerawatan - allocated;
  const sortedByFrac = [...exact].sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < sortedByFrac.length && remainder > 0; i++) {
    result[sortedByFrac[i].key] += 1;
    remainder -= 1;
  }
  return result;
}

function countSameDayAdmitDischarge(sheet: DailyCensusSheet): number {
  const masukKeys = new Set<string>();
  for (const row of sheet.masuk) {
    const rm = row.noRM.trim().toLowerCase();
    const nama = row.namaPasien.trim().toLowerCase();
    if (rm) masukKeys.add(`rm:${rm}`);
    else if (nama) masukKeys.add(`nm:${nama}`);
  }

  let count = 0;
  const matchedOut = new Set<string>();
  for (const row of sheet.keluar) {
    const rm = row.noRM.trim().toLowerCase();
    const nama = row.namaPasien.trim().toLowerCase();
    const key = rm ? `rm:${rm}` : nama ? `nm:${nama}` : '';
    const isZeroLos = row.los === 0 && (rm !== '' || nama !== '');
    if ((key && masukKeys.has(key) && !matchedOut.has(key)) || isZeroLos) {
      count += 1;
      if (key) matchedOut.add(key);
    }
  }
  for (const row of [...sheet.meninggalKurang48, ...sheet.meninggalLebih48]) {
    const rm = row.noRM.trim().toLowerCase();
    const nama = row.namaPasien.trim().toLowerCase();
    const key = rm ? `rm:${rm}` : nama ? `nm:${nama}` : '';
    if (key && masukKeys.has(key) && !matchedOut.has(key)) {
      count += 1;
      matchedOut.add(key);
    }
  }
  return count;
}

/**
 * Counts prior-day discharged patients (keluar hidup & meninggal) whose bed (`simrsKdKamar`)
 * was NOT immediately re-occupied by a new/transferred-in patient on the same calendar day.
 * Implements the Juknis SIRS 6.3 "+1" discharge-day HP rule WITHOUT 1-bed-2-patient double-counting.
 */
export function countVacatedDischargesWithoutBedTurnover(sheet: DailyCensusSheet): {
  count: number;
  classCounts: Record<WardClassBucket, number>;
} {
  const classCounts: Record<WardClassBucket, number> = {
    vip: 0,
    kelas1: 0,
    kelas2: 0,
    kelas3: 0,
    nonKelas: 0,
  };

  const masukPatientKeys = new Set<string>();
  for (const row of sheet.masuk) {
    const rm = row.noRM.trim().toLowerCase();
    const nama = row.namaPasien.trim().toLowerCase();
    if (rm) masukPatientKeys.add(`rm:${rm}`);
    else if (nama) masukPatientKeys.add(`nm:${nama}`);
  }

  const incomingBeds = new Set<string>();
  let incomingManualCount = 0;
  for (const row of [...sheet.masuk, ...sheet.pindahan]) {
    const bed = (row.simrsKdKamar ?? '').trim().toUpperCase();
    if (bed) {
      incomingBeds.add(bed);
    } else if (
      row.noRM.trim() !== '' ||
      row.namaPasien.trim() !== '' ||
      row.jenisKelamin !== ''
    ) {
      incomingManualCount += 1;
    }
  }

  const countedVacatedBeds = new Set<string>();
  let bedCount = 0;
  const manualVacatedBuckets: Array<WardClassBucket | null> = [];

  const allDischarges: Array<CensusKeluarPatientRow | CensusMeninggalPatientRow> = [
    ...sheet.keluar,
    ...sheet.meninggalKurang48,
    ...sheet.meninggalLebih48,
  ];

  for (const row of allDischarges) {
    const rm = row.noRM.trim().toLowerCase();
    const nama = row.namaPasien.trim().toLowerCase();
    if (rm === '' && nama === '' && row.jenisKelamin === '') continue;

    const key = rm ? `rm:${rm}` : nama ? `nm:${nama}` : '';
    const isSameDay =
      (key !== '' && masukPatientKeys.has(key)) ||
      (row.simrsTglMasuk !== undefined && row.simrsTglMasuk === sheet.tanggal);
    if (isSameDay) continue;

    const bed = (row.simrsKdKamar ?? '').trim().toUpperCase();
    const bucket = mapCensusClassToBucket(row.kelas);
    if (bed) {
      if (!incomingBeds.has(bed) && !countedVacatedBeds.has(bed)) {
        countedVacatedBeds.add(bed);
        bedCount += 1;
        if (bucket) classCounts[bucket] += 1;
      }
    } else {
      manualVacatedBuckets.push(bucket);
    }
  }

  const manualNetCount = Math.max(0, manualVacatedBuckets.length - incomingManualCount);
  for (let i = 0; i < manualNetCount; i++) {
    const b = manualVacatedBuckets[i];
    if (b) classCounts[b] += 1;
  }

  return {
    count: bedCount + manualNetCount,
    classCounts,
  };
}

function mapCensusClassToBucket(kelas: string): WardClassBucket | null {
  const k = kelas.trim().toUpperCase();
  if (k === 'VIP') return 'vip';
  if (k === '1') return 'kelas1';
  if (k === '2') return 'kelas2';
  if (k === '3') return 'kelas3';
  if (k === 'NON_KELAS') return 'nonKelas';
  return null;
}

function getTransferPatientKey(row: CensusMasukPatientRow): string {
  const rawat = (row.simrsNoRawat ?? '').trim();
  if (rawat) return `rawat:${rawat}`;
  const rm = row.noRM.trim().toLowerCase();
  if (rm) return `rm:${rm}`;
  const nama = row.namaPasien.trim().toLowerCase();
  return nama ? `nm:${nama}` : '';
}

function countIntraGroupTransfers(
  periodSheets: ReadonlyArray<DailyCensusSheet>,
  getGroupId: (wardId: string) => string
): Map<string, number> {
  const outByGroup = new Map<
    string,
    Array<{ key: string; tanggal: string; isRawat: boolean }>
  >();
  const inByGroup = new Map<
    string,
    Array<{ key: string; tanggal: string; isRawat: boolean; used: boolean }>
  >();

  for (const s of periodSheets) {
    const gid = getGroupId(s.ruangId);
    for (const r of s.dipindahkan) {
      const key = getTransferPatientKey(r);
      if (!key) continue;
      const list = outByGroup.get(gid) ?? [];
      list.push({ key, tanggal: s.tanggal, isRawat: key.startsWith('rawat:') });
      outByGroup.set(gid, list);
    }
    for (const r of s.pindahan) {
      const key = getTransferPatientKey(r);
      if (!key) continue;
      const list = inByGroup.get(gid) ?? [];
      list.push({
        key,
        tanggal: s.tanggal,
        isRawat: key.startsWith('rawat:'),
        used: false,
      });
      inByGroup.set(gid, list);
    }
  }

  const cancelCounts = new Map<string, number>();
  for (const [gid, outs] of outByGroup.entries()) {
    const ins = inByGroup.get(gid);
    if (!ins || ins.length === 0) continue;
    outs.sort((a, b) => a.tanggal.localeCompare(b.tanggal));
    ins.sort((a, b) => a.tanggal.localeCompare(b.tanggal));
    let cancelled = 0;
    for (const d of outs) {
      const match = ins.find(
        (p) =>
          !p.used &&
          p.key === d.key &&
          p.tanggal >= d.tanggal &&
          (d.isRawat || calculateDaysBetween(d.tanggal, p.tanggal) <= 1)
      );
      if (match) {
        match.used = true;
        cancelled += 1;
      }
    }
    if (cancelled > 0) {
      cancelCounts.set(gid, cancelled);
    }
  }
  return cancelCounts;
}

interface TrackedClassStay {
  masukDate: string;
  keluarDate: string | null;
  isDischargedNotTransferred: boolean;
  bucket: WardClassBucket | null;
  fromExit: boolean;
}

function buildActualDailyClassCountsByGroup(
  allSheets: ReadonlyArray<DailyCensusSheet>,
  datesByGroup: ReadonlyMap<string, Set<string>>,
  getGroupId: (wardId: string) => string
): Map<string, Map<string, Record<WardClassBucket, number>>> {
  const staysByGroup = new Map<string, Map<string, TrackedClassStay>>();
  const manualStaysByGroup = new Map<string, TrackedClassStay[]>();
  const openManualByGroupKey = new Map<string, TrackedClassStay[]>();

  const sortedSheets = [...allSheets].sort((a, b) =>
    a.tanggal.localeCompare(b.tanggal)
  );

  const upsertSimrsStay = (
    gid: string,
    row: CensusMasukPatientRow,
    tanggal: string,
    eventType: 'in' | 'transferOut' | 'exit'
  ) => {
    const rawat = (row.simrsNoRawat ?? '').trim();
    const kamar = (row.simrsKdKamar ?? '').trim();
    const tglIn =
      row.simrsTglMasuk && /^\d{4}-\d{2}-\d{2}$/.test(row.simrsTglMasuk)
        ? row.simrsTglMasuk
        : tanggal;
    const key = `rawat:${rawat}|kamar:${kamar}|in:${tglIn}`;
    const map = staysByGroup.get(gid) ?? new Map<string, TrackedClassStay>();
    const existing = map.get(key);
    const bucket = mapCensusClassToBucket(row.kelas);

    if (!existing) {
      map.set(key, {
        masukDate: eventType === 'in' ? (tglIn < tanggal ? tglIn : tanggal) : tglIn,
        keluarDate: eventType === 'in' ? null : tanggal,
        isDischargedNotTransferred: eventType === 'exit',
        bucket,
        fromExit: eventType !== 'in' && bucket !== null,
      });
      staysByGroup.set(gid, map);
      return;
    }

    if (tglIn < existing.masukDate) existing.masukDate = tglIn;
    if (eventType === 'in' && tanggal < existing.masukDate) {
      existing.masukDate = tanggal;
    }
    if (eventType !== 'in') {
      if (existing.keluarDate === null || tanggal < existing.keluarDate) {
        existing.keluarDate = tanggal;
      }
      if (eventType === 'exit') {
        existing.isDischargedNotTransferred = true;
      }
    }
    if (bucket !== null && (eventType !== 'in' || !existing.fromExit)) {
      existing.bucket = bucket;
      if (eventType !== 'in') existing.fromExit = true;
    }
  };

  const trackManualStay = (
    gid: string,
    wardId: string,
    row: CensusMasukPatientRow,
    tanggal: string,
    eventType: 'in' | 'transferOut' | 'exit'
  ) => {
    const rm = row.noRM.trim().toLowerCase();
    const nama = row.namaPasien.trim().toLowerCase();
    const baseKey = rm ? `rm:${rm}` : nama ? `nm:${nama}` : '';
    if (!baseKey) return;
    const lookupKey = `${gid}::${wardId}::${baseKey}`;
    const bucket = mapCensusClassToBucket(row.kelas);
    const list = manualStaysByGroup.get(gid) ?? [];

    if (eventType === 'in') {
      const stay: TrackedClassStay = {
        masukDate: tanggal,
        keluarDate: null,
        isDischargedNotTransferred: false,
        bucket,
        fromExit: false,
      };
      list.push(stay);
      manualStaysByGroup.set(gid, list);
      const queue = openManualByGroupKey.get(lookupKey) ?? [];
      queue.push(stay);
      openManualByGroupKey.set(lookupKey, queue);
      return;
    }

    const queue = openManualByGroupKey.get(lookupKey);
    const matched = queue && queue.length > 0 ? queue.shift() : undefined;
    if (matched) {
      matched.keluarDate = tanggal;
      if (eventType === 'exit') matched.isDischargedNotTransferred = true;
      if (bucket !== null) {
        matched.bucket = bucket;
        matched.fromExit = true;
      }
    } else if (eventType === 'exit') {
      list.push({
        masukDate: tanggal,
        keluarDate: tanggal,
        isDischargedNotTransferred: true,
        bucket,
        fromExit: bucket !== null,
      });
      manualStaysByGroup.set(gid, list);
    }
  };

  for (const s of sortedSheets) {
    const gid = getGroupId(s.ruangId);
    const pushRows = (
      rows: ReadonlyArray<CensusMasukPatientRow>,
      eventType: 'in' | 'transferOut' | 'exit'
    ) => {
      for (const r of rows) {
        if (r.simrsNoRawat && r.simrsNoRawat.trim()) {
          upsertSimrsStay(gid, r, s.tanggal, eventType);
        } else {
          trackManualStay(gid, s.ruangId, r, s.tanggal, eventType);
        }
      }
    };
    pushRows(s.masuk, 'in');
    pushRows(s.pindahan, 'in');
    pushRows(s.dipindahkan, 'transferOut');
    pushRows(s.keluar, 'exit');
    pushRows(s.meninggalKurang48, 'exit');
    pushRows(s.meninggalLebih48, 'exit');
  }

  const result = new Map<string, Map<string, Record<WardClassBucket, number>>>();
  for (const [gid, dates] of datesByGroup.entries()) {
    const simrsStays = Array.from(staysByGroup.get(gid)?.values() ?? []);
    const manualStays = manualStaysByGroup.get(gid) ?? [];
    const allStays = [...simrsStays, ...manualStays];
    const perDate = new Map<string, Record<WardClassBucket, number>>();

    for (const d of dates) {
      const counts: Record<WardClassBucket, number> = {
        vip: 0,
        kelas1: 0,
        kelas2: 0,
        kelas3: 0,
        nonKelas: 0,
      };
      for (const st of allStays) {
        if (!st.bucket) continue;
        const occupiesMidnight =
          st.masukDate <= d && (st.keluarDate === null || st.keluarDate > d);
        const sameDayDischarge =
          st.masukDate === d &&
          st.keluarDate === d &&
          st.isDischargedNotTransferred;
        if (occupiesMidnight || sameDayDischarge) {
          counts[st.bucket] += 1;
        }
      }
      perDate.set(d, counts);
    }
    result.set(gid, perDate);
  }
  return result;
}

/**
 * Automatically aggregates DailyCensusEntry and DailyCensusSheet records from Sensus Harian Rawat Inap
 * into the 21-column periodic Laporan Sensus Rawat Inap recap table and hospital efficiency indicators
 * (BOR, LOS, TOI, BTO, NDR, GDR).
 */
export function aggregateCensusReport(
  entries: DailyCensusEntry[],
  sheets: DailyCensusSheet[],
  wards: WardMaster[],
  selection: CensusReportPeriodSelection
): CensusReportSummary {
  const periodMeta = getCensusReportPeriodMeta(selection);
  const { startDate, endDate, periodDays } = periodMeta;

  const sirsGroupByWardId = new Map<
    string,
    (typeof CENSUS_REPORT_SIRS_GROUPS)[number]
  >();
  for (const g of CENSUS_REPORT_SIRS_GROUPS) {
    for (const wid of g.wardIds) {
      sirsGroupByWardId.set(wid, g);
    }
  }
  const getGroupId = (wardId: string) => sirsGroupByWardId.get(wardId)?.id ?? wardId;

  const sheetMap = new Map<string, DailyCensusSheet>();
  const entryMap = new Map<string, DailyCensusEntry>();
  const wardDateSets = new Map<string, Set<string>>();
  const groupDateSets = new Map<string, Set<string>>();
  const allDatesInPeriod = new Set<string>();
  const periodSheets: DailyCensusSheet[] = [];

  for (const s of sheets) {
    if (s.tanggal < startDate || s.tanggal > endDate) continue;
    periodSheets.push(s);
    sheetMap.set(`${s.ruangId}::${s.tanggal}`, s);
    allDatesInPeriod.add(s.tanggal);
    const set = wardDateSets.get(s.ruangId) ?? new Set<string>();
    set.add(s.tanggal);
    wardDateSets.set(s.ruangId, set);
    const gid = getGroupId(s.ruangId);
    const gSet = groupDateSets.get(gid) ?? new Set<string>();
    gSet.add(s.tanggal);
    groupDateSets.set(gid, gSet);
  }

  for (const e of entries) {
    if (e.tanggal < startDate || e.tanggal > endDate) continue;
    entryMap.set(`${e.ruangId}::${e.tanggal}`, e);
    allDatesInPeriod.add(e.tanggal);
    const set = wardDateSets.get(e.ruangId) ?? new Set<string>();
    set.add(e.tanggal);
    wardDateSets.set(e.ruangId, set);
    const gid = getGroupId(e.ruangId);
    const gSet = groupDateSets.get(gid) ?? new Set<string>();
    gSet.add(e.tanggal);
    groupDateSets.set(gid, gSet);
  }

  const groupDayHpMap = new Map<string, Map<string, number>>();
  const groupDayVacatedClassMap = new Map<string, Map<string, Record<WardClassBucket, number>>>();
  const groupDayWeightsMap = new Map<string, Map<string, Record<WardClassBucket, number>>>();
  const groupDayEntryOnlyHpMap = new Map<string, Map<string, Record<WardClassBucket, number>>>();
  const actualClassCountsByGroup = buildActualDailyClassCountsByGroup(
    sheets,
    groupDateSets,
    getGroupId
  );
  const intraGroupTransferCancels = countIntraGroupTransfers(
    periodSheets,
    getGroupId
  );

  const rawRows: CensusReportWardRow[] = wards.map((ward) => {
    const dates = Array.from(wardDateSets.get(ward.id) ?? []).sort((a, b) =>
      a.localeCompare(b)
    );
    const defaultBucket = getWardDefaultClassBucket(ward.kelas);
    const gid = getGroupId(ward.id);

    let pasienAwal = 0;
    let pasienMasuk = 0;
    let pasienPindahan = 0;
    let pasienDipindahkan = 0;
    let pasienKeluarHidup = 0;
    let matiKurang48L = 0;
    let matiKurang48P = 0;
    let matiLebih48L = 0;
    let matiLebih48P = 0;
    let lamaDirawat = 0;
    let masukKeluarHariSama = 0;
    let hariPerawatan = 0;
    let kelasVip = 0;
    let kelas1 = 0;
    let kelas2 = 0;
    let kelas3 = 0;
    let nonKelas = 0;
    let pasienSisa = 0;

    dates.forEach((tanggal, idx) => {
      const key = `${ward.id}::${tanggal}`;
      const sheet = sheetMap.get(key);
      const entry = entryMap.get(key);

      let dayAwal = 0;
      let dayMasuk = 0;
      let dayPindahan = 0;
      let dayDipindahkan = 0;
      let dayKeluarHidup = 0;
      let dayMatiK48L = 0;
      let dayMatiK48P = 0;
      let dayMatiL48L = 0;
      let dayMatiL48P = 0;
      let dayLamaDirawat = 0;
      let daySameDay = 0;
      let daySisa = 0;
      let dayHp = 0;
      let classAllocation: Record<WardClassBucket, number>;

      if (sheet) {
        const summary = calculateCensusSheetSummary(sheet);
        dayAwal = Math.max(0, summary.recap.sebelumnyaL + summary.recap.sebelumnyaP);
        dayMasuk = summary.recap.masukL + summary.recap.masukP;
        dayPindahan = summary.recap.pindahanL + summary.recap.pindahanP;
        dayDipindahkan = summary.recap.dipindahkanL + summary.recap.dipindahkanP;
        dayKeluarHidup = summary.recap.keluarHidupL + summary.recap.keluarHidupP;
        dayMatiK48L = summary.meninggalKurang48Totals.umurL;
        dayMatiK48P = summary.meninggalKurang48Totals.umurP;
        dayMatiL48L = summary.meninggalLebih48Totals.umurL;
        dayMatiL48P = summary.meninggalLebih48Totals.umurP;
        dayLamaDirawat = summary.recap.totalLos;
        daySameDay = countSameDayAdmitDischarge(sheet);

        const dayTotalKeluar =
          dayKeluarHidup + dayMatiK48L + dayMatiK48P + dayMatiL48L + dayMatiL48P;
        daySisa = Math.max(
          0,
          dayAwal + dayMasuk + dayPindahan - dayDipindahkan - dayTotalKeluar
        );
        // HP +1 Anti-Hitung Ganda Per Bed (SIRS 6.3 Poin 16):
        // Pasien sisa jam 24.00 + masuk-keluar hari sama + pasien pulang yang bed-nya
        // tidak langsung ditempati pasien baru pada hari yang sama (tanpa hitung ganda 1 bed 2 pasien).
        const vacated = countVacatedDischargesWithoutBedTurnover(sheet);
        dayHp = daySisa + daySameDay + vacated.count;

        const gHp = groupDayHpMap.get(gid) ?? new Map<string, number>();
        gHp.set(tanggal, (gHp.get(tanggal) ?? 0) + dayHp);
        groupDayHpMap.set(gid, gHp);

        if (vacated.count > 0) {
          const gVac =
            groupDayVacatedClassMap.get(gid) ??
            new Map<string, Record<WardClassBucket, number>>();
          const curVac = gVac.get(tanggal) ?? {
            vip: 0,
            kelas1: 0,
            kelas2: 0,
            kelas3: 0,
            nonKelas: 0,
          };
          curVac.vip += vacated.classCounts.vip;
          curVac.kelas1 += vacated.classCounts.kelas1;
          curVac.kelas2 += vacated.classCounts.kelas2;
          curVac.kelas3 += vacated.classCounts.kelas3;
          curVac.nonKelas += vacated.classCounts.nonKelas;
          gVac.set(tanggal, curVac);
          groupDayVacatedClassMap.set(gid, gVac);
        }

        const gW =
          groupDayWeightsMap.get(gid) ??
          new Map<string, Record<WardClassBucket, number>>();
        const curW = gW.get(tanggal) ?? {
          vip: 0,
          kelas1: 0,
          kelas2: 0,
          kelas3: 0,
          nonKelas: 0,
        };
        curW.kelas1 += summary.recap.kelas1;
        curW.kelas2 += summary.recap.kelas2;
        curW.kelas3 += summary.recap.kelas3;
        curW.nonKelas += summary.recap.nonKelas;
        gW.set(tanggal, curW);
        groupDayWeightsMap.set(gid, gW);

        classAllocation = { vip: 0, kelas1: 0, kelas2: 0, kelas3: 0, nonKelas: 0 };
      } else if (entry) {
        const metrics = calculateCensusRowMetrics(entry);
        dayAwal = Math.max(0, entry.pasienAwal);
        dayMasuk = Math.max(0, entry.pasienMasuk);
        dayPindahan = Math.max(0, entry.pasienPindahan);
        dayDipindahkan = Math.max(0, entry.pasienDipindahkan);
        dayKeluarHidup = Math.max(0, entry.keluarHidup);
        const mk48 = Math.max(0, entry.meninggalKurang48);
        const ml48 = Math.max(0, entry.meninggalLebih48);
        dayMatiK48L = Math.ceil(mk48 / 2);
        dayMatiK48P = Math.floor(mk48 / 2);
        dayMatiL48L = Math.ceil(ml48 / 2);
        dayMatiL48P = Math.floor(ml48 / 2);
        dayLamaDirawat = Math.max(0, entry.lamaDirawat);
        daySameDay = 0;
        daySisa = metrics.pasienAkhir;
        dayHp = metrics.hariPerawatan;

        classAllocation = allocateHpToClassBuckets(
          dayHp,
          { vip: 0, kelas1: 0, kelas2: 0, kelas3: 0, nonKelas: 0 },
          defaultBucket
        );
        const gE =
          groupDayEntryOnlyHpMap.get(gid) ??
          new Map<string, Record<WardClassBucket, number>>();
        const curE = gE.get(tanggal) ?? {
          vip: 0,
          kelas1: 0,
          kelas2: 0,
          kelas3: 0,
          nonKelas: 0,
        };
        curE.vip += classAllocation.vip;
        curE.kelas1 += classAllocation.kelas1;
        curE.kelas2 += classAllocation.kelas2;
        curE.kelas3 += classAllocation.kelas3;
        curE.nonKelas += classAllocation.nonKelas;
        gE.set(tanggal, curE);
        groupDayEntryOnlyHpMap.set(gid, gE);
      } else {
        classAllocation = { vip: 0, kelas1: 0, kelas2: 0, kelas3: 0, nonKelas: 0 };
      }

      if (idx === 0) {
        pasienAwal = dayAwal;
      }
      if (idx === dates.length - 1) {
        pasienSisa = daySisa;
      }

      pasienMasuk += dayMasuk;
      pasienPindahan += dayPindahan;
      pasienDipindahkan += dayDipindahkan;
      pasienKeluarHidup += dayKeluarHidup;
      matiKurang48L += dayMatiK48L;
      matiKurang48P += dayMatiK48P;
      matiLebih48L += dayMatiL48L;
      matiLebih48P += dayMatiL48P;
      lamaDirawat += dayLamaDirawat;
      masukKeluarHariSama += daySameDay;
      hariPerawatan += dayHp;
      kelasVip += classAllocation.vip;
      kelas1 += classAllocation.kelas1;
      kelas2 += classAllocation.kelas2;
      kelas3 += classAllocation.kelas3;
      nonKelas += classAllocation.nonKelas;
    });

    const pasienMati = matiKurang48L + matiKurang48P + matiLebih48L + matiLebih48P;
    const keluarHidupDanMati = pasienKeluarHidup + pasienMati;

    return {
      wardId: ward.id,
      wardName: ward.nama,
      wardKelas: ward.kelas,
      jumlahTT: ward.jumlahTT,
      activeDaysCount: dates.length,
      pasienAwal,
      pasienMasuk,
      pasienPindahan,
      pasienDipindahkan,
      pasienKeluarHidup,
      pasienMati,
      matiKurang48L,
      matiKurang48P,
      matiLebih48L,
      matiLebih48P,
      keluarHidupDanMati,
      lamaDirawat,
      masukKeluarHariSama,
      hariPerawatan,
      kelasVip,
      kelas1,
      kelas2,
      kelas3,
      nonKelas,
      pasienSisa,
    };
  });

  // Group raw ward rows into official SIRS Online RL 3.2 service categories:
  // 1. UMUM (Aisyah, Fatimah, Usman Non-Isolasi, Khadijah)
  // 2. ICU (ICU, HCU & PICU)
  // 3. PERINATOLOGI
  // 4. ISOLASI
  const mergedRowsMap = new Map<string, CensusReportWardRow>();
  for (const r of rawRows) {
    const sirsGroup = sirsGroupByWardId.get(r.wardId);
    const targetId = sirsGroup?.id ?? r.wardId;
    const existing = mergedRowsMap.get(targetId);
    if (!existing) {
      mergedRowsMap.set(targetId, {
        ...r,
        wardId: targetId,
        wardName: sirsGroup?.nama ?? r.wardName,
        wardKelas: sirsGroup?.kelas ?? r.wardKelas,
      });
    } else {
      existing.jumlahTT += r.jumlahTT;
      existing.activeDaysCount = Math.max(existing.activeDaysCount, r.activeDaysCount);
      existing.pasienAwal += r.pasienAwal;
      existing.pasienMasuk += r.pasienMasuk;
      existing.pasienPindahan += r.pasienPindahan;
      existing.pasienDipindahkan += r.pasienDipindahkan;
      existing.pasienKeluarHidup += r.pasienKeluarHidup;
      existing.pasienMati += r.pasienMati;
      existing.matiKurang48L += r.matiKurang48L;
      existing.matiKurang48P += r.matiKurang48P;
      existing.matiLebih48L += r.matiLebih48L;
      existing.matiLebih48P += r.matiLebih48P;
      existing.keluarHidupDanMati += r.keluarHidupDanMati;
      existing.lamaDirawat += r.lamaDirawat;
      existing.masukKeluarHariSama += r.masukKeluarHariSama;
      existing.hariPerawatan += r.hariPerawatan;
      existing.kelasVip += r.kelasVip;
      existing.kelas1 += r.kelas1;
      existing.kelas2 += r.kelas2;
      existing.kelas3 += r.kelas3;
      existing.nonKelas += r.nonKelas;
      existing.pasienSisa += r.pasienSisa;
    }
  }

  // Apply Juknis RL 3.2 no. 7–8 (exclude intra-group transfers within the same service category)
  // and Juknis RL 3.2 no. 16 (allocate daily HP from actual occupied class at midnight 24.00 + same-day discharges)
  for (const [gid, row] of mergedRowsMap.entries()) {
    const cancel = Math.min(
      row.pasienPindahan,
      row.pasienDipindahkan,
      intraGroupTransferCancels.get(gid) ?? 0
    );
    row.pasienPindahan -= cancel;
    row.pasienDipindahkan -= cancel;

    const gHpByDate = groupDayHpMap.get(gid);
    if (!gHpByDate || gHpByDate.size === 0) continue;

    const defaultBucket = getWardDefaultClassBucket(row.wardKelas);
    const actualByDate = actualClassCountsByGroup.get(gid);
    const vacatedClassByDate = groupDayVacatedClassMap.get(gid);
    const weightsByDate = groupDayWeightsMap.get(gid);
    const entryOnlyByDate = groupDayEntryOnlyHpMap.get(gid);

    const totalsClass: Record<WardClassBucket, number> = {
      vip: 0,
      kelas1: 0,
      kelas2: 0,
      kelas3: 0,
      nonKelas: 0,
    };

    const classKeys: WardClassBucket[] = ['vip', 'kelas1', 'kelas2', 'kelas3', 'nonKelas'];
    let cappedGroupHpTotal = 0;

    // Also include dates that only had DailyCensusEntry rows (no DailyCensusSheet)
    const allGroupDates = new Set<string>([
      ...gHpByDate.keys(),
      ...(entryOnlyByDate ? entryOnlyByDate.keys() : []),
    ]);

    for (const tanggal of allGroupDates) {
      const rawSheetDayHp = gHpByDate.get(tanggal) ?? 0;
      // Pengaman kapasitas SK harian per kategori ruangan:
      // 1 bed pada 1 hari kalender maksimal 1 HP agar BOR tidak melebihi 100%.
      const dayHp =
        row.jumlahTT > 0 ? Math.min(row.jumlahTT, rawSheetDayHp) : rawSheetDayHp;

      const baseTracked = actualByDate?.get(tanggal) ?? {
        vip: 0,
        kelas1: 0,
        kelas2: 0,
        kelas3: 0,
        nonKelas: 0,
      };
      const vacTracked = vacatedClassByDate?.get(tanggal);
      const tracked: Record<WardClassBucket, number> = {
        vip: baseTracked.vip + (vacTracked?.vip ?? 0),
        kelas1: baseTracked.kelas1 + (vacTracked?.kelas1 ?? 0),
        kelas2: baseTracked.kelas2 + (vacTracked?.kelas2 ?? 0),
        kelas3: baseTracked.kelas3 + (vacTracked?.kelas3 ?? 0),
        nonKelas: baseTracked.nonKelas + (vacTracked?.nonKelas ?? 0),
      };
      const trackedTotal = classKeys.reduce((s, k) => s + tracked[k], 0);
      const weights = weightsByDate?.get(tanggal) ?? {
        vip: 0,
        kelas1: 0,
        kelas2: 0,
        kelas3: 0,
        nonKelas: 0,
      };
      const hasWeights = classKeys.some((k) => weights[k] > 0);

      let resolved: Record<WardClassBucket, number>;
      if (dayHp <= 0) {
        resolved = { vip: 0, kelas1: 0, kelas2: 0, kelas3: 0, nonKelas: 0 };
      } else if (trackedTotal === dayHp) {
        resolved = tracked;
      } else if (trackedTotal === 0) {
        resolved = allocateHpToClassBuckets(dayHp, weights, defaultBucket);
      } else if (trackedTotal < dayHp) {
        const rem = allocateHpToClassBuckets(
          dayHp - trackedTotal,
          hasWeights ? weights : tracked,
          defaultBucket
        );
        resolved = {
          vip: tracked.vip + rem.vip,
          kelas1: tracked.kelas1 + rem.kelas1,
          kelas2: tracked.kelas2 + rem.kelas2,
          kelas3: tracked.kelas3 + rem.kelas3,
          nonKelas: tracked.nonKelas + rem.nonKelas,
        };
      } else {
        resolved = allocateHpToClassBuckets(dayHp, tracked, defaultBucket);
      }

      const entryAdd = entryOnlyByDate?.get(tanggal);
      const entryAddTotal = entryAdd
        ? classKeys.reduce((s, k) => s + entryAdd[k], 0)
        : 0;
      cappedGroupHpTotal += dayHp + entryAddTotal;
      for (const k of classKeys) {
        totalsClass[k] += resolved[k] + (entryAdd?.[k] ?? 0);
      }
    }

    row.hariPerawatan = cappedGroupHpTotal;
    row.kelasVip = totalsClass.vip;
    row.kelas1 = totalsClass.kelas1;
    row.kelas2 = totalsClass.kelas2;
    row.kelas3 = totalsClass.kelas3;
    row.nonKelas = totalsClass.nonKelas;
  }
  const orderedIds = CENSUS_REPORT_SIRS_GROUPS.map((g) => g.id);
  const rows: CensusReportWardRow[] = [];
  for (const id of orderedIds) {
    const found = mergedRowsMap.get(id);
    if (found) {
      rows.push(found);
      mergedRowsMap.delete(id);
    }
  }
  for (const remaining of mergedRowsMap.values()) {
    rows.push(remaining);
  }

  const sumPindahan = rows.reduce((s, r) => s + r.pasienPindahan, 0);
  const sumDipindahkan = rows.reduce((s, r) => s + r.pasienDipindahkan, 0);
  const transfersBalanced = sumPindahan === sumDipindahkan;

  const totals: CensusReportTotals = {
    pasienAwal: rows.reduce((s, r) => s + r.pasienAwal, 0),
    pasienMasuk: rows.reduce((s, r) => s + r.pasienMasuk, 0),
    // Inter-ward transfers net to 0 when balanced within the period; preserve actual sums
    // when a transfer crosses a month/period boundary so Juknis RL 3.2 no. 13 stays exact.
    pasienPindahan: transfersBalanced ? 0 : sumPindahan,
    pasienDipindahkan: transfersBalanced ? 0 : sumDipindahkan,
    pasienKeluarHidup: rows.reduce((s, r) => s + r.pasienKeluarHidup, 0),
    pasienMati: rows.reduce((s, r) => s + r.pasienMati, 0),
    matiKurang48L: rows.reduce((s, r) => s + r.matiKurang48L, 0),
    matiKurang48P: rows.reduce((s, r) => s + r.matiKurang48P, 0),
    matiLebih48L: rows.reduce((s, r) => s + r.matiLebih48L, 0),
    matiLebih48P: rows.reduce((s, r) => s + r.matiLebih48P, 0),
    keluarHidupDanMati: rows.reduce((s, r) => s + r.keluarHidupDanMati, 0),
    lamaDirawat: rows.reduce((s, r) => s + r.lamaDirawat, 0),
    masukKeluarHariSama: rows.reduce((s, r) => s + r.masukKeluarHariSama, 0),
    hariPerawatan: rows.reduce((s, r) => s + r.hariPerawatan, 0),
    kelasVip: rows.reduce((s, r) => s + r.kelasVip, 0),
    kelas1: rows.reduce((s, r) => s + r.kelas1, 0),
    kelas2: rows.reduce((s, r) => s + r.kelas2, 0),
    kelas3: rows.reduce((s, r) => s + r.kelas3, 0),
    nonKelas: rows.reduce((s, r) => s + r.nonKelas, 0),
    pasienSisa: rows.reduce((s, r) => s + r.pasienSisa, 0),
  };

  const totalTT = wards.reduce((sum, w) => sum + Math.max(0, w.jumlahTT), 0);
  const hp = totals.hariPerawatan;
  const ld = totals.lamaDirawat;
  const d = totals.keluarHidupDanMati;
  const m48 = totals.matiLebih48L + totals.matiLebih48P;
  const mTotal = totals.pasienMati;

  const indicators: CensusReportIndicators = {
    bor: totalTT > 0 && periodDays > 0 ? round1((hp / (totalTT * periodDays)) * 100) : 0,
    los: d > 0 ? round2(ld / d) : 0,
    toi: d > 0 ? round2(Math.max(0, (totalTT * periodDays - hp) / d)) : 0,
    bto: totalTT > 0 ? round1(d / totalTT) : 0,
    ndr: d > 0 ? round2((m48 / d) * 1000) : 0,
    gdr: d > 0 ? round2((mTotal / d) * 1000) : 0,
  };

  return {
    periodMeta,
    rows,
    totals,
    totalTT,
    recordedDatesCount: allDatesInPeriod.size,
    indicators,
  };
}

export const RL31_SERVICE_CATEGORY_DEFS: ReadonlyArray<{
  no: number;
  category: Rl31ServiceCategory;
  label: string;
  description: string;
}> = [
  {
    no: 1,
    category: 'non_intensif',
    label: 'Non Intensif',
    description:
      'Umum, Penyakit Dalam, Anak, Obstetri, Ginekologi, Bedah, Isolasi, Perinatologi, dan lain-lain',
  },
  {
    no: 2,
    category: 'icu',
    label: 'ICU',
    description: 'Intensive Care Unit (dengan & tanpa ventilator)',
  },
  {
    no: 3,
    category: 'nicu',
    label: 'NICU',
    description: 'Neonatal Intensive Care Unit',
  },
  {
    no: 4,
    category: 'picu',
    label: 'PICU',
    description: 'Pediatric Intensive Care Unit',
  },
  {
    no: 5,
    category: 'intensif_lainnya',
    label: 'Intensif lainnya',
    description: 'HCU, ICCU/ICVCU, dan RICU',
  },
];

export interface Rl31CategoryRawStats {
  jumlahTT: number;
  hariPerawatan: number;
  lamaDirawat: number;
  keluarHidup: number;
  matiKurang48: number;
  matiLebih48: number;
  pasienAwal: number;
  pasienMasuk: number;
  pasienPindahan: number;
  pasienDipindahkan: number;
  pasienSisa: number;
  masukKeluarHariSama: number;
  includedRooms?: string[];
}

/**
 * Computes official SIRS Rev. 6 RL 3.1 service indicator metrics for one service category row.
 * NDR and GDR follow the official RL 3.1 formula × 1000‰ (ideal < 25‰ and ≤ 45‰).
 * Unfilled categories (no activity in period) keep indicator fields as `null` so row 77 average
 * divides only by filled indicators per RL 3.1 guidance.
 */
export function buildRl31RowFromAccumulators(
  def: (typeof RL31_SERVICE_CATEGORY_DEFS)[number],
  stats: Rl31CategoryRawStats,
  periodDays: number
): Rl31ServiceCategoryRow {
  const tt = Math.max(0, Math.round(stats.jumlahTT));
  const hp = Math.max(0, Math.round(stats.hariPerawatan));
  const ld = Math.max(0, Math.round(stats.lamaDirawat));
  const keluarHidup = Math.max(0, Math.round(stats.keluarHidup));
  const matiKurang48 = Math.max(0, Math.round(stats.matiKurang48));
  const matiLebih48 = Math.max(0, Math.round(stats.matiLebih48));
  const pasienMati = matiKurang48 + matiLebih48;
  const keluarHidupDanMati = keluarHidup + pasienMati;

  const hasActivity =
    hp > 0 ||
    keluarHidupDanMati > 0 ||
    stats.pasienAwal > 0 ||
    stats.pasienMasuk > 0 ||
    stats.pasienPindahan > 0;

  const bor =
    hasActivity && tt > 0 && periodDays > 0
      ? round1((hp / (tt * periodDays)) * 100)
      : null;
  const alos =
    hasActivity && keluarHidupDanMati > 0
      ? round2(ld / keluarHidupDanMati)
      : null;
  const bto =
    hasActivity && tt > 0 ? round1(keluarHidupDanMati / tt) : null;
  const toi =
    hasActivity && keluarHidupDanMati > 0 && tt > 0
      ? round2(Math.max(0, (tt * periodDays - hp) / keluarHidupDanMati))
      : null;
  const ndr =
    hasActivity && keluarHidupDanMati > 0
      ? round2((matiLebih48 / keluarHidupDanMati) * 1000)
      : null;
  const gdr =
    hasActivity && keluarHidupDanMati > 0
      ? round2((pasienMati / keluarHidupDanMati) * 1000)
      : null;

  return {
    no: def.no,
    category: def.category,
    label: def.label,
    description: def.description,
    jumlahTT: tt,
    hariPerawatan: hp,
    lamaDirawat: ld,
    keluarHidup,
    matiKurang48,
    matiLebih48,
    pasienMati,
    keluarHidupDanMati,
    pasienAwal: Math.max(0, Math.round(stats.pasienAwal)),
    pasienMasuk: Math.max(0, Math.round(stats.pasienMasuk)),
    pasienPindahan: Math.max(0, Math.round(stats.pasienPindahan)),
    pasienDipindahkan: Math.max(0, Math.round(stats.pasienDipindahkan)),
    pasienSisa: Math.max(0, Math.round(stats.pasienSisa)),
    masukKeluarHariSama: Math.max(0, Math.round(stats.masukKeluarHariSama)),
    bor,
    alos,
    bto,
    toi,
    ndr,
    gdr,
    includedRooms: stats.includedRooms,
  };
}

/**
 * Computes RL 3.1 row 77 ("Rata-rata"):
 * Sum of filled indicator values divided by count of filled indicators, per indicator column.
 */
export function computeRl31AverageRow(
  rows: ReadonlyArray<Rl31ServiceCategoryRow>
): Rl31AverageRow {
  const avgFor = (
    selector: (r: Rl31ServiceCategoryRow) => number | null,
    rounder: (n: number) => number
  ): { value: number | null; count: number } => {
    const filled: number[] = [];
    for (const r of rows) {
      const v = selector(r);
      if (v !== null && Number.isFinite(v)) {
        filled.push(v);
      }
    }
    if (filled.length === 0) return { value: null, count: 0 };
    const total = filled.reduce((s, n) => s + n, 0);
    return { value: rounder(total / filled.length), count: filled.length };
  };

  const bor = avgFor((r) => r.bor, round1);
  const alos = avgFor((r) => r.alos, round2);
  const bto = avgFor((r) => r.bto, round1);
  const toi = avgFor((r) => r.toi, round2);
  const ndr = avgFor((r) => r.ndr, round2);
  const gdr = avgFor((r) => r.gdr, round2);

  return {
    no: 77,
    label: 'Rata-rata',
    bor: bor.value,
    alos: alos.value,
    bto: bto.value,
    toi: toi.value,
    ndr: ndr.value,
    gdr: gdr.value,
    filledCounts: {
      bor: bor.count,
      alos: alos.count,
      bto: bto.count,
      toi: toi.count,
      ndr: ndr.count,
      gdr: gdr.count,
    },
  };
}

/**
 * Maps a local WardMaster / CensusReportWardRow into its RL 3.1 service category
 * for offline fallback before a SIMRS Option B bangsal-level cache exists.
 */
export function mapLocalWardToRl31Category(
  wardId: string,
  wardName: string,
  wardKelas?: string
): Rl31ServiceCategory {
  if (
    wardId === 'sirs-umum' ||
    wardId === 'sirs-perinatologi' ||
    wardId === 'sirs-isolasi'
  ) {
    return 'non_intensif';
  }
  if (wardId === 'sirs-icu') {
    return 'icu';
  }
  const upperName = wardName.toUpperCase();
  const upperId = wardId.toUpperCase();
  const upperKelas = (wardKelas ?? '').toUpperCase();
  if (/\bNICU\b/.test(upperName) || /\bNICU\b/.test(upperId)) {
    return 'nicu';
  }
  if (
    /\bPICU\b/.test(upperName) &&
    !/\bICU\b/.test(upperName.replace(/\bPICU\b/g, ''))
  ) {
    return 'picu';
  }
  if (
    (/\b(HCU|ICCU|ICVCU|RICU)\b/.test(upperName) ||
      /\b(HCU|ICCU|ICVCU|RICU)\b/.test(upperId)) &&
    !upperId.includes('USMAN')
  ) {
    return 'intensif_lainnya';
  }
  if (
    wardId === 'ranap-icu' ||
    /\bICU\b/.test(upperName) ||
    upperKelas === 'INTENSIF'
  ) {
    return 'icu';
  }
  return 'non_intensif';
}

/**
 * Local fallback aggregation for RL 3.1 directly from stored DailyCensusSheet / DailyCensusEntry
 * when SIMRS is offline and no per-bangsal Option B cache snapshot exists yet.
 */
export function aggregateRl31FromLocalCensus(
  entries: DailyCensusEntry[],
  sheets: DailyCensusSheet[],
  wards: WardMaster[],
  selection: CensusReportPeriodSelection
): Rl31ReportPayload {
  const base = aggregateCensusReport(entries, sheets, wards, selection);
  const buckets = new Map<Rl31ServiceCategory, Rl31CategoryRawStats>();
  for (const def of RL31_SERVICE_CATEGORY_DEFS) {
    buckets.set(def.category, {
      jumlahTT: 0,
      hariPerawatan: 0,
      lamaDirawat: 0,
      keluarHidup: 0,
      matiKurang48: 0,
      matiLebih48: 0,
      pasienAwal: 0,
      pasienMasuk: 0,
      pasienPindahan: 0,
      pasienDipindahkan: 0,
      pasienSisa: 0,
      masukKeluarHariSama: 0,
      includedRooms: [],
    });
  }

  for (const row of base.rows) {
    const cat = mapLocalWardToRl31Category(row.wardId, row.wardName, row.wardKelas);
    const acc = buckets.get(cat)!;
    acc.jumlahTT += row.jumlahTT;
    acc.hariPerawatan += row.hariPerawatan;
    acc.lamaDirawat += row.lamaDirawat;
    acc.keluarHidup += row.pasienKeluarHidup;
    acc.matiKurang48 += row.matiKurang48L + row.matiKurang48P;
    acc.matiLebih48 += row.matiLebih48L + row.matiLebih48P;
    acc.pasienAwal += row.pasienAwal;
    acc.pasienMasuk += row.pasienMasuk;
    acc.pasienPindahan += row.pasienPindahan;
    acc.pasienDipindahkan += row.pasienDipindahkan;
    acc.pasienSisa += row.pasienSisa;
    acc.masukKeluarHariSama += row.masukKeluarHariSama;
    acc.includedRooms?.push(`${row.wardName} (${row.jumlahTT} TT)`);
  }

  const rows = RL31_SERVICE_CATEGORY_DEFS.map((def) =>
    buildRl31RowFromAccumulators(
      def,
      buckets.get(def.category)!,
      base.periodMeta.periodDays
    )
  );
  const average = computeRl31AverageRow(rows);

  return {
    startDate: base.periodMeta.startDate,
    endDate: base.periodMeta.endDate,
    periodDays: base.periodMeta.periodDays,
    periodLabel: base.periodMeta.label,
    bannerLabel: base.periodMeta.bannerLabel,
    source: 'local',
    offline: true,
    fromCache: false,
    generatedAt: new Date().toISOString(),
    recordedDatesCount: base.recordedDatesCount,
    totalTT: base.totalTT,
    rows,
    average,
  };
}

export const SMF_CATEGORY_DEFS: ReadonlyArray<{
  no: number;
  smfId: SmfCategoryId;
  label: string;
}> = [
  { no: 1, smfId: 'penyakit_dalam', label: 'Penyakit Dalam' },
  { no: 2, smfId: 'bedah', label: 'Bedah' },
  { no: 3, smfId: 'saraf', label: 'Saraf' },
  { no: 4, smfId: 'anak', label: 'Anak' },
  { no: 5, smfId: 'obgyn', label: 'Obgyn' },
  { no: 6, smfId: 'umum_lainnya', label: 'Umum / Belum Ada DPJP' },
];

export interface SmfCategoryRawStats {
  doctors: string[];
  pasienAwal: number;
  pasienMasuk: number;
  keluarHidup: number;
  matiKurang48: number;
  matiLebih48: number;
  hariPerawatan: number;
  lamaDirawat: number;
  masukKeluarHariSama: number;
  pasienSisa: number;
}

export function buildSmfRowFromAccumulators(
  def: (typeof SMF_CATEGORY_DEFS)[number],
  stats: SmfCategoryRawStats
): SmfCensusRow {
  const keluarHidup = Math.max(0, Math.round(stats.keluarHidup));
  const matiKurang48 = Math.max(0, Math.round(stats.matiKurang48));
  const matiLebih48 = Math.max(0, Math.round(stats.matiLebih48));
  const pasienMati = matiKurang48 + matiLebih48;
  const keluarHidupDanMati = keluarHidup + pasienMati;
  const lamaDirawat = Math.max(0, Math.round(stats.lamaDirawat));

  return {
    no: def.no,
    smfId: def.smfId,
    label: def.label,
    doctors: stats.doctors,
    pasienAwal: Math.max(0, Math.round(stats.pasienAwal)),
    pasienMasuk: Math.max(0, Math.round(stats.pasienMasuk)),
    keluarHidup,
    matiKurang48,
    matiLebih48,
    pasienMati,
    keluarHidupDanMati,
    hariPerawatan: Math.max(0, Math.round(stats.hariPerawatan)),
    lamaDirawat,
    masukKeluarHariSama: Math.max(0, Math.round(stats.masukKeluarHariSama)),
    pasienSisa: Math.max(0, Math.round(stats.pasienSisa)),
    alos: keluarHidupDanMati > 0 ? round2(lamaDirawat / keluarHidupDanMati) : null,
    ndr:
      keluarHidupDanMati > 0
        ? round2((matiLebih48 / keluarHidupDanMati) * 1000)
        : null,
    gdr:
      keluarHidupDanMati > 0
        ? round2((pasienMati / keluarHidupDanMati) * 1000)
        : null,
  };
}

export function finalizeSmfReportTotals(
  rows: ReadonlyArray<SmfCensusRow>
): SmfCensusReportPayload['totals'] {
  const pasienAwal = rows.reduce((s, r) => s + r.pasienAwal, 0);
  const pasienMasuk = rows.reduce((s, r) => s + r.pasienMasuk, 0);
  const keluarHidup = rows.reduce((s, r) => s + r.keluarHidup, 0);
  const matiKurang48 = rows.reduce((s, r) => s + r.matiKurang48, 0);
  const matiLebih48 = rows.reduce((s, r) => s + r.matiLebih48, 0);
  const pasienMati = rows.reduce((s, r) => s + r.pasienMati, 0);
  const keluarHidupDanMati = rows.reduce((s, r) => s + r.keluarHidupDanMati, 0);
  const hariPerawatan = rows.reduce((s, r) => s + r.hariPerawatan, 0);
  const lamaDirawat = rows.reduce((s, r) => s + r.lamaDirawat, 0);
  const masukKeluarHariSama = rows.reduce((s, r) => s + r.masukKeluarHariSama, 0);
  const pasienSisa = rows.reduce((s, r) => s + r.pasienSisa, 0);

  return {
    pasienAwal,
    pasienMasuk,
    keluarHidup,
    matiKurang48,
    matiLebih48,
    pasienMati,
    keluarHidupDanMati,
    hariPerawatan,
    lamaDirawat,
    masukKeluarHariSama,
    pasienSisa,
    alos:
      keluarHidupDanMati > 0 ? round2(lamaDirawat / keluarHidupDanMati) : null,
    ndr:
      keluarHidupDanMati > 0
        ? round2((matiLebih48 / keluarHidupDanMati) * 1000)
        : null,
    gdr:
      keluarHidupDanMati > 0
        ? round2((pasienMati / keluarHidupDanMati) * 1000)
        : null,
  };
}

/**
 * Formats a number using Indonesian decimal comma notation (e.g. 87.8 -> "87,8", 2.23 -> "2,23").
 */
export function formatIdDecimal(value: number, decimals: number): string {
  return value.toFixed(decimals).replace('.', ',');
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface VisitReportTotalsSummary {
  ktpKk: number;
  tunai: number;
  bpjs: number;
  bankesos: number;
  prognasTcm: number;
  jaminan: number;
  ketenagaKerjaan: number;
  jaminanThl: number;
  jasaRaharja: number;
  mcuHaji: number;
  jumlah: number;
  lakiLaki: number;
  perempuan: number;
  lama: number;
  baru: number;
}

export function calculateVisitReportRowTotal(row: VisitReportCountsRow): number {
  return (
    (Number(row.ktpKk) || 0) +
    (Number(row.tunai) || 0) +
    (Number(row.bpjs) || 0) +
    (Number(row.bankesos) || 0) +
    (Number(row.prognasTcm) || 0) +
    (Number(row.jaminan) || 0) +
    (Number(row.ketenagaKerjaan) || 0) +
    (Number(row.jaminanThl) || 0) +
    (Number(row.jasaRaharja) || 0) +
    (Number(row.mcuHaji) || 0)
  );
}

export function calculateRajalTotals(
  rows: VisitReportCountsRow[]
): VisitReportTotalsSummary {
  const rajalRows = rows.filter((r) => r.group === 'rajal');
  const totals: VisitReportTotalsSummary = {
    ktpKk: 0,
    tunai: 0,
    bpjs: 0,
    bankesos: 0,
    prognasTcm: 0,
    jaminan: 0,
    ketenagaKerjaan: 0,
    jaminanThl: 0,
    jasaRaharja: 0,
    mcuHaji: 0,
    jumlah: 0,
    lakiLaki: 0,
    perempuan: 0,
    lama: 0,
    baru: 0,
  };

  for (const row of rajalRows) {
    totals.ktpKk += Number(row.ktpKk) || 0;
    totals.tunai += Number(row.tunai) || 0;
    totals.bpjs += Number(row.bpjs) || 0;
    totals.bankesos += Number(row.bankesos) || 0;
    totals.prognasTcm += Number(row.prognasTcm) || 0;
    totals.jaminan += Number(row.jaminan) || 0;
    totals.ketenagaKerjaan += Number(row.ketenagaKerjaan) || 0;
    totals.jaminanThl += Number(row.jaminanThl) || 0;
    totals.jasaRaharja += Number(row.jasaRaharja) || 0;
    totals.mcuHaji += Number(row.mcuHaji) || 0;
    totals.jumlah += calculateVisitReportRowTotal(row);
    totals.lakiLaki += Number(row.lakiLaki) || 0;
    totals.perempuan += Number(row.perempuan) || 0;
    totals.lama += Number(row.lama) || 0;
    totals.baru += Number(row.baru) || 0;
  }

  return totals;
}

export interface CityVisitTotalsSummary {
  dalamKotaL: number;
  dalamKotaP: number;
  luarKotaL: number;
  luarKotaP: number;
  total: number;
}

export function calculateCityVisitRowTotal(row: CityVisitMonthRow): number {
  return (
    (Number(row.dalamKotaL) || 0) +
    (Number(row.dalamKotaP) || 0) +
    (Number(row.luarKotaL) || 0) +
    (Number(row.luarKotaP) || 0)
  );
}

export function calculateCityVisitTotals(
  rows: CityVisitMonthRow[]
): CityVisitTotalsSummary {
  const totals: CityVisitTotalsSummary = {
    dalamKotaL: 0,
    dalamKotaP: 0,
    luarKotaL: 0,
    luarKotaP: 0,
    total: 0,
  };

  for (const row of rows) {
    totals.dalamKotaL += Number(row.dalamKotaL) || 0;
    totals.dalamKotaP += Number(row.dalamKotaP) || 0;
    totals.luarKotaL += Number(row.luarKotaL) || 0;
    totals.luarKotaP += Number(row.luarKotaP) || 0;
    totals.total += calculateCityVisitRowTotal(row);
  }

  return totals;
}

export function getLocalTodayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalDateTimeSql(now: Date = new Date()): string {
  const datePart = getLocalTodayIso(now);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${datePart} ${hh}:${mm}:${ss}`;
}

export function getLocalCurrentMonthYear(now: Date = new Date()): {
  year: number;
  month: number;
  monthLabel: string;
  upperMonthYearLabel: string;
} {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const monthLabel = MONTH_NAMES_ID[month - 1] ?? 'Desember';
  return {
    year,
    month,
    monthLabel,
    upperMonthYearLabel: `${monthLabel.toUpperCase()} ${year}`,
  };
}

export interface MonthlyTimelinessPoint {
  month: string;
  rate: number;
  total: number;
}

export function calculateMonthlyTimelinessTrend(
  records: MedicalRecordFile[],
  monthsBack = 7,
  now: Date = new Date()
): MonthlyTimelinessPoint[] {
  const safeCount = Math.max(1, monthsBack);
  const buckets = new Map<string, { onTime: number; total: number }>();

  for (const rec of records) {
    const key = (rec.tglKembaliRM || rec.tglPulang || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(key)) continue;
    const entry = buckets.get(key) ?? { onTime: 0, total: 0 };
    entry.total += 1;
    if (isReturnOnTime(rec.tglPulang, rec.tglKembaliRM)) {
      entry.onTime += 1;
    }
    buckets.set(key, entry);
  }

  const points: MonthlyTimelinessPoint[] = [];
  for (let offset = safeCount - 1; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const periodKey = formatPeriodKey(y, m);
    const agg = buckets.get(periodKey);
    const total = agg?.total ?? 0;
    const rate = total > 0 ? Math.round(((agg?.onTime ?? 0) / total) * 100) : 0;
    points.push({
      month: MONTH_SHORT_NAMES_ID[m - 1] ?? String(m),
      rate,
      total,
    });
  }
  return points;
}

export function calculateReturnSpeedSeries(
  records: MedicalRecordFile[],
  maxPoints = 11
): number[] {
  if (records.length === 0) return [];
  const sorted = [...records].sort((a, b) =>
    (a.tglKembaliRM || a.tglPulang).localeCompare(b.tglKembaliRM || b.tglPulang)
  );
  return sorted
    .slice(-Math.max(1, maxPoints))
    .map((r) => calculateReturnDays(r.tglPulang, r.tglKembaliRM));
}

export const DAY_NAMES_ID = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
] as const;

export function formatRealtimeIndonesianDateTime(
  now: Date = new Date()
): {
  dayName: string;
  dateLabel: string;
  timeLabel: string;
  fullLabel: string;
} {
  const dayName = DAY_NAMES_ID[now.getDay()] ?? 'Minggu';
  const day = String(now.getDate()).padStart(2, '0');
  const monthName = MONTH_NAMES_ID[now.getMonth()] ?? 'Desember';
  const year = now.getFullYear();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const dateLabel = `${dayName}, ${day} ${monthName} ${year}`;
  const timeLabel = `${hours}:${minutes}:${seconds} WIB`;
  return {
    dayName,
    dateLabel,
    timeLabel,
    fullLabel: `${dateLabel} · ${timeLabel}`,
  };
}

const KLPCM_ELEMENT_BY_ID = new Map(KLPCM_ELEMENTS_META.map((e) => [e.id, e]));

const LEGACY_ELEMENT_FALLBACK_IDS: Record<string, string[]> = {
  identitas_pasien: ['ringkasan_masuk'],
  ttv_lengkap: ['asuhan_keperawatan'],
  asesmen_awal_keperawatan: ['asuhan_keperawatan'],
  anamnesa: ['asesmen_awal'],
  pemeriksaan_fisik: ['cppt_ttd', 'asesmen_awal'],
  diagnosa_icd10: ['resume_medis'],
  terapi_tindakan: ['resume_medis'],
  resume_status_pulang: ['resume_medis', 'cppt_ttd'],
  informed_consent: ['informed_consent'],
};

const KLPCM_CORE_ELEMENT_IDS = KLPCM_ELEMENTS_META.filter((e) => !e.conditional).map(
  (e) => e.id
);

const KLPCM_DOCTOR_CORE_ELEMENT_IDS = KLPCM_ELEMENTS_META.filter(
  (e) => e.tupoksi === 'dokter' && !e.conditional
).map((e) => e.id);

export function resolveChecklistTupoksi(item: ChecklistItem): KlpcmTupoksi {
  if (item.tupoksi) return item.tupoksi;
  const meta = KLPCM_ELEMENT_BY_ID.get(item.id);
  if (meta) return meta.tupoksi;
  if (item.category === 'Administrasi') {
    return item.id === 'informed_consent' ? 'dokter' : 'pendaftaran';
  }
  if (item.category === 'Keperawatan') return 'perawat_bidan';
  return 'dokter';
}

export function getRecordElementStatus(
  rec: MedicalRecordFile,
  elementId: string
): { evaluated: boolean; completed: boolean } {
  const direct = rec.checklist.find((c) => c.id === elementId);
  if (direct) {
    if (elementId === 'informed_consent' && !direct.required) {
      return { evaluated: false, completed: false };
    }
    return { evaluated: true, completed: direct.completed };
  }
  const fallbackIds = LEGACY_ELEMENT_FALLBACK_IDS[elementId] ?? [];
  for (const fbId of fallbackIds) {
    const found = rec.checklist.find((c) => c.id === fbId);
    if (found) {
      if (elementId === 'informed_consent' && !found.required) {
        return { evaluated: false, completed: false };
      }
      return { evaluated: true, completed: found.completed };
    }
  }
  if (elementId === 'diagnosa_icd10') {
    const hasIcd = Boolean(rec.diagnosaKode && rec.diagnosaKode.trim() && rec.diagnosaKode.trim() !== '-');
    return { evaluated: true, completed: hasIcd };
  }
  return {
    evaluated: elementId !== 'informed_consent',
    completed: false,
  };
}

export function isRecordTupoksiComplete(
  rec: MedicalRecordFile,
  tupoksi: KlpcmTupoksi
): boolean {
  const items = rec.checklist.filter(
    (c) => resolveChecklistTupoksi(c) === tupoksi && c.required
  );
  if (items.length === 0) return true;
  return items.every((c) => c.completed);
}

export function getMissingChecklistItems(rec: MedicalRecordFile): ChecklistItem[] {
  return rec.checklist.filter((c) => c.required && !c.completed);
}

/**
 * Enforces JakSIMPUS rule: max 31-day date window for KLPCM audit queries.
 * If start > end, snaps start to end. If range > maxDays, shifts start forward.
 */
export function clampKlpcmDateRange(
  startIso: string,
  endIso: string,
  maxDays = 31
): { startDate: string; endDate: string; wasClamped: boolean } {
  const safeEnd = /^\d{4}-\d{2}-\d{2}$/.test(endIso)
    ? endIso
    : getLocalTodayIso();
  const safeStart = /^\d{4}-\d{2}-\d{2}$/.test(startIso) ? startIso : safeEnd;
  if (safeStart > safeEnd) {
    return { startDate: safeEnd, endDate: safeEnd, wasClamped: true };
  }
  const endMs = Date.parse(`${safeEnd}T00:00:00Z`);
  const startMs = Date.parse(`${safeStart}T00:00:00Z`);
  const diffDays = Math.round((endMs - startMs) / MS_PER_DAY) + 1;
  if (diffDays <= maxDays) {
    return { startDate: safeStart, endDate: safeEnd, wasClamped: false };
  }
  const clampedStartMs = endMs - (maxDays - 1) * MS_PER_DAY;
  const clampedStart = new Date(clampedStartMs).toISOString().slice(0, 10);
  return { startDate: clampedStart, endDate: safeEnd, wasClamped: true };
}

export interface KlpcmIndicatorStat {
  elementId: string;
  label: string;
  shortLabel: string;
  tupoksi: KlpcmTupoksi;
  conditional: boolean;
  evaluatedCount: number;
  completedCount: number;
  missingCount: number;
  percentage: number | null;
}

export interface KlpcmTupoksiSummaryRow {
  tupoksi: KlpcmTupoksi;
  label: string;
  penanggungJawab: string;
  totalRecords: number;
  completeRecords: number;
  incompleteRecords: number;
  percentage: number;
  indicators: KlpcmIndicatorStat[];
}

export function aggregateKlpcmByTupoksi(
  records: MedicalRecordFile[]
): KlpcmTupoksiSummaryRow[] {
  const auditedRecords = records.filter((rec) => rec.status !== 'belum_diaudit');
  return KLPCM_TUPOKSI_META.map((meta) => {
    const totalRecords = auditedRecords.length;
    const completeRecords = auditedRecords.filter((rec) =>
      isRecordTupoksiComplete(rec, meta.id)
    ).length;
    const incompleteRecords = Math.max(0, totalRecords - completeRecords);
    const percentage =
      totalRecords > 0 ? round1((completeRecords / totalRecords) * 100) : 0;

    const indicators: KlpcmIndicatorStat[] = KLPCM_ELEMENTS_META.filter(
      (el) => el.tupoksi === meta.id
    ).map((el) => {
      let evaluatedCount = 0;
      let completedCount = 0;
      for (const rec of auditedRecords) {
        const st = getRecordElementStatus(rec, el.id);
        if (!st.evaluated) continue;
        evaluatedCount += 1;
        if (st.completed) completedCount += 1;
      }
      const missingCount = Math.max(0, evaluatedCount - completedCount);
      return {
        elementId: el.id,
        label: el.label,
        shortLabel: el.shortLabel,
        tupoksi: el.tupoksi,
        conditional: el.conditional,
        evaluatedCount,
        completedCount,
        missingCount,
        percentage:
          evaluatedCount > 0 ? round1((completedCount / evaluatedCount) * 100) : null,
      };
    });

    return {
      tupoksi: meta.id,
      label: meta.label,
      penanggungJawab: meta.penanggungJawab,
      totalRecords,
      completeRecords,
      incompleteRecords,
      percentage,
      indicators,
    };
  });
}

export interface KlpcmUnitRecapRow {
  layanan: KlpcmServiceType;
  ruangId: string;
  unitNama: string;
  totalBerkas: number;
  lengkapCount: number;
  klpcmCount: number;
  persenLengkap: number;
  onTimeRate: number;
  elementPercentages: Record<string, number>;
}

export interface KlpcmUnitRecapResult {
  rows: KlpcmUnitRecapRow[];
  totalSemuaUnit: Omit<KlpcmUnitRecapRow, 'layanan' | 'ruangId'>;
}

export function aggregateKlpcmByUnit(
  records: MedicalRecordFile[],
  wards: WardMaster[]
): KlpcmUnitRecapResult {
  const auditedRecords = records.filter((rec) => rec.status !== 'belum_diaudit');
  const wardMap = new Map(wards.map((w) => [w.id, w]));
  const grouped = new Map<
    string,
    { layanan: KlpcmServiceType; ruangId: string; unitNama: string; items: MedicalRecordFile[] }
  >();

  for (const rec of auditedRecords) {
    const layanan = getRecordServiceType(rec);
    const reportingRuangId =
      layanan === 'ranap' ? resolveReportingWardId(rec.ruangId) : rec.ruangId;
    const unitNama = getReportingRecordUnitName(rec, wardMap);
    const key = `${layanan}::${reportingRuangId || unitNama}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.items.push(rec);
    } else {
      grouped.set(key, {
        layanan,
        ruangId: reportingRuangId,
        unitNama,
        items: [rec],
      });
    }
  }

  const buildElementPercentages = (items: MedicalRecordFile[]) => {
    const map: Record<string, number> = {};
    for (const elId of KLPCM_CORE_ELEMENT_IDS) {
      let evaluated = 0;
      let completed = 0;
      for (const rec of items) {
        const st = getRecordElementStatus(rec, elId);
        if (!st.evaluated) continue;
        evaluated += 1;
        if (st.completed) completed += 1;
      }
      map[elId] = evaluated > 0 ? round1((completed / evaluated) * 100) : 0;
    }
    return map;
  };

  const serviceOrder: Record<KlpcmServiceType, number> = {
    ranap: 0,
    rajal: 1,
    igd: 2,
  };

  const rows: KlpcmUnitRecapRow[] = Array.from(grouped.values())
    .map((group) => {
      const kpis = calculateAssemblingKPIs(group.items);
      return {
        layanan: group.layanan,
        ruangId: group.ruangId,
        unitNama: group.unitNama,
        totalBerkas: kpis.totalRecords,
        lengkapCount: kpis.completeCount,
        klpcmCount: kpis.incompleteCount + kpis.dpjpCount,
        persenLengkap: kpis.completenessRate,
        onTimeRate: kpis.onTimeRate,
        elementPercentages: buildElementPercentages(group.items),
      };
    })
    .sort(
      (a, b) =>
        serviceOrder[a.layanan] - serviceOrder[b.layanan] ||
        b.totalBerkas - a.totalBerkas ||
        a.unitNama.localeCompare(b.unitNama)
    );

  // Weighted aggregate across all audited records (JakSIMPUS "Total semua unit" formula)
  const overallKpis = calculateAssemblingKPIs(auditedRecords);
  return {
    rows,
    totalSemuaUnit: {
      unitNama: 'Total Semua Unit',
      totalBerkas: overallKpis.totalRecords,
      lengkapCount: overallKpis.completeCount,
      klpcmCount: overallKpis.incompleteCount + overallKpis.dpjpCount,
      persenLengkap: overallKpis.completenessRate,
      onTimeRate: overallKpis.onTimeRate,
      elementPercentages: buildElementPercentages(auditedRecords),
    },
  };
}

export interface KlpcmDoctorRecapRow {
  dpjpId: string;
  namaDokter: string;
  spesialisasi: string;
  totalBerkas: number;
  klinisLengkapCount: number;
  persenKlinisLengkap: number;
  elementPercentages: Record<string, number>;
  kunjunganInvasif: number;
  informedConsentLengkap: number;
  persenInformedConsent: number | null;
}

export interface KlpcmDoctorRecapResult {
  rows: KlpcmDoctorRecapRow[];
  totalSemuaDokter: Omit<KlpcmDoctorRecapRow, 'dpjpId' | 'spesialisasi'>;
}

export function aggregateKlpcmByDoctor(
  records: MedicalRecordFile[],
  doctors: DoctorMaster[]
): KlpcmDoctorRecapResult {
  const auditedRecords = records.filter((rec) => rec.status !== 'belum_diaudit');
  const doctorMap = new Map(doctors.map((d) => [d.id, d]));
  const grouped = new Map<
    string,
    {
      dpjpId: string;
      namaDokter: string;
      spesialisasi: string;
      items: MedicalRecordFile[];
    }
  >();

  for (const rec of auditedRecords) {
    const master = doctorMap.get(rec.dpjpId);
    const namaDokter = getRecordDoctorName(rec, doctorMap);
    const key = rec.dpjpId || namaDokter;
    const existing = grouped.get(key);
    if (existing) {
      existing.items.push(rec);
    } else {
      grouped.set(key, {
        dpjpId: key,
        namaDokter,
        spesialisasi: master?.spesialisasi ?? 'Dokter Pemeriksa',
        items: [rec],
      });
    }
  }

  const summarizeDoctorItems = (items: MedicalRecordFile[]) => {
    const totalBerkas = items.length;
    const klinisLengkapCount = items.filter((rec) =>
      isRecordTupoksiComplete(rec, 'dokter')
    ).length;
    const persenKlinisLengkap =
      totalBerkas > 0 ? round1((klinisLengkapCount / totalBerkas) * 100) : 0;

    const elementPercentages: Record<string, number> = {};
    for (const elId of KLPCM_DOCTOR_CORE_ELEMENT_IDS) {
      let evaluated = 0;
      let completed = 0;
      for (const rec of items) {
        const st = getRecordElementStatus(rec, elId);
        if (!st.evaluated) continue;
        evaluated += 1;
        if (st.completed) completed += 1;
      }
      elementPercentages[elId] =
        evaluated > 0 ? round1((completed / evaluated) * 100) : 0;
    }

    let kunjunganInvasif = 0;
    let informedConsentLengkap = 0;
    for (const rec of items) {
      const st = getRecordElementStatus(rec, 'informed_consent');
      if (!st.evaluated) continue;
      kunjunganInvasif += 1;
      if (st.completed) informedConsentLengkap += 1;
    }

    return {
      totalBerkas,
      klinisLengkapCount,
      persenKlinisLengkap,
      elementPercentages,
      kunjunganInvasif,
      informedConsentLengkap,
      persenInformedConsent:
        kunjunganInvasif > 0
          ? round1((informedConsentLengkap / kunjunganInvasif) * 100)
          : null,
    };
  };

  const rows: KlpcmDoctorRecapRow[] = Array.from(grouped.values())
    .map((g) => ({
      dpjpId: g.dpjpId,
      namaDokter: g.namaDokter,
      spesialisasi: g.spesialisasi,
      ...summarizeDoctorItems(g.items),
    }))
    .sort((a, b) => b.totalBerkas - a.totalBerkas || a.namaDokter.localeCompare(b.namaDokter));

  return {
    rows,
    totalSemuaDokter: {
      namaDokter: 'Total Semua Dokter',
      ...summarizeDoctorItems(auditedRecords),
    },
  };
}

export interface TodayHospitalSnapshot {
  referenceDate: string;
  isFallbackDate: boolean;
  totalTT: number;
  pasienDirawat: number;
  ttKosong: number;
  masukHariIni: number;
  keluarHariIni: number;
  rajalHariIni: number;
  igdHariIni: number;
  wardsRecordedToday: number;
  totalWards: number;
}

export function calculateTodayHospitalSnapshot(params: {
  todayIso: string;
  censusSheets: DailyCensusSheet[];
  wards: WardMaster[];
  expeditionRows: OutpatientExpeditionRow[];
  records: MedicalRecordFile[];
}): TodayHospitalSnapshot {
  const { todayIso, censusSheets, wards, expeditionRows, records } = params;
  const totalTT = wards.reduce((sum, w) => sum + Math.max(0, w.jumlahTT), 0);
  const totalWards = wards.length;

  const todaySheets = censusSheets.filter((s) => s.tanggal === todayIso);
  let activeSheets = todaySheets;
  let referenceDate = todayIso;
  let isFallbackDate = false;

  if (activeSheets.length === 0 && censusSheets.length > 0) {
    const latestDate = censusSheets
      .map((s) => s.tanggal)
      .filter((d) => Boolean(d))
      .sort((a, b) => b.localeCompare(a))[0];
    if (latestDate) {
      referenceDate = latestDate;
      isFallbackDate = latestDate !== todayIso;
      activeSheets = censusSheets.filter((s) => s.tanggal === latestDate);
    }
  }

  let pasienDirawat = 0;
  let masukHariIni = 0;
  let keluarHariIni = 0;
  const wardSetToday = new Set<string>();

  for (const sheet of activeSheets) {
    const summary = calculateCensusSheetSummary(sheet);
    pasienDirawat += Math.max(0, summary.recap.sisaL + summary.recap.sisaP);
    masukHariIni += summary.recap.masukL + summary.recap.masukP;
    keluarHariIni +=
      summary.recap.keluarHidupL +
      summary.recap.keluarHidupP +
      summary.recap.meninggalL +
      summary.recap.meninggalP;
    if (sheet.tanggal === todayIso) {
      wardSetToday.add(sheet.ruangId);
    }
  }

  const ttKosong = Math.max(0, totalTT - pasienDirawat);

  // Combine Rajal & IGD visits on todayIso from expedition + KLPCM without double-counting
  const rajalKeys = new Set<string>();
  const igdKeys = new Set<string>();
  for (const exp of expeditionRows) {
    if (exp.tanggal !== todayIso) continue;
    if (exp.namaPoli === 'IGD') {
      const key =
        exp.simrsNoRawat?.trim() ||
        `${exp.noRM.trim().toUpperCase()}::IGD`;
      if (key && key !== '::IGD') igdKeys.add(key);
    } else {
      const key =
        exp.simrsNoRawat?.trim() ||
        `${exp.noRM.trim().toUpperCase()}::${exp.namaPoli}`;
      if (key && key !== '::') rajalKeys.add(key);
    }
  }
  for (const rec of records) {
    if (rec.tglPulang !== todayIso) continue;
    const svc = getRecordServiceType(rec);
    if (svc === 'rajal') {
      const key =
        rec.simrsNoRawat?.trim() ||
        `${rec.noRM.trim().toUpperCase()}::${rec.unitNama ?? rec.ruangId}`;
      if (key) rajalKeys.add(key);
    } else if (svc === 'igd') {
      const key =
        rec.simrsNoRawat?.trim() ||
        `${rec.noRM.trim().toUpperCase()}::IGD::${rec.id}`;
      if (key) igdKeys.add(key);
    }
  }
  const igdHariIni = igdKeys.size;

  return {
    referenceDate,
    isFallbackDate,
    totalTT,
    pasienDirawat,
    ttKosong,
    masukHariIni,
    keluarHariIni,
    rajalHariIni: rajalKeys.size,
    igdHariIni,
    wardsRecordedToday: wardSetToday.size,
    totalWards,
  };
}

export interface DashboardMonthlyTrendPoint {
  periodKey: string;
  label: string;
  completenessRate: number | null;
  bor: number | null;
  auditedCount: number;
  hasCensus: boolean;
}

export function calculateDashboardMonthlyTrend(
  records: MedicalRecordFile[],
  census: DailyCensusEntry[],
  wards: WardMaster[],
  anchorYear: number,
  anchorMonth: number,
  monthsCount = 6
): DashboardMonthlyTrendPoint[] {
  const safeCount = Math.max(2, monthsCount);
  const points: DashboardMonthlyTrendPoint[] = [];

  for (let offset = safeCount - 1; offset >= 0; offset -= 1) {
    const d = new Date(anchorYear, anchorMonth - 1 - offset, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const periodKey = formatPeriodKey(y, m);
    const label = MONTH_SHORT_NAMES_ID[m - 1] ?? String(m);

    const periodRecs = filterRecordsByPeriod(records, periodKey);
    const kpis = calculateAssemblingKPIs(periodRecs);

    const periodCensus = filterCensusByPeriod(census, periodKey);
    const hasCensus = periodCensus.length > 0;
    const indicators = hasCensus
      ? calculateHospitalIndicators(periodCensus, wards)
      : null;

    points.push({
      periodKey,
      label,
      completenessRate: kpis.totalRecords > 0 ? kpis.completenessRate : null,
      bor: indicators ? indicators.bor : null,
      auditedCount: kpis.totalRecords,
      hasCensus,
    });
  }

  return points;
}

export type DashboardTrendPeriodType = 'triwulan' | 'semester' | 'tahunan';

export interface DashboardTrendSelection {
  type: DashboardTrendPeriodType;
  year: number;
  quarter: 1 | 2 | 3 | 4;
  semester: 1 | 2;
}

export interface DashboardPeriodicTrendResult {
  points: DashboardMonthlyTrendPoint[];
  periodLabel: string;
  shortLabel: string;
  startDate: string;
  endDate: string;
}

export function calculateDashboardPeriodicTrend(
  records: MedicalRecordFile[],
  census: DailyCensusEntry[],
  wards: WardMaster[],
  selection: DashboardTrendSelection,
  censusSheets?: DailyCensusSheet[],
  todayIso?: string
): DashboardPeriodicTrendResult {
  const meta = getCensusReportPeriodMeta({
    type: selection.type,
    year: selection.year,
    month: 1,
    quarter: selection.quarter,
    semester: selection.semester,
  });

  let startMonth = 1;
  let endMonth = 12;
  if (selection.type === 'triwulan') {
    startMonth = (selection.quarter - 1) * 3 + 1;
    endMonth = startMonth + 2;
  } else if (selection.type === 'semester') {
    startMonth = selection.semester === 1 ? 1 : 7;
    endMonth = selection.semester === 1 ? 6 : 12;
  }

  const refToday = todayIso ?? getLocalTodayIso();
  const sheetsList = censusSheets ?? [];
  const points: DashboardMonthlyTrendPoint[] = [];
  for (let m = startMonth; m <= endMonth; m++) {
    const periodKey = formatPeriodKey(meta.year, m);
    const label = MONTH_SHORT_NAMES_ID[m - 1] ?? String(m);

    const periodRecs = filterRecordsByPeriod(records, periodKey);
    const kpis = calculateAssemblingKPIs(periodRecs);

    const periodCensus = filterCensusByPeriod(census, periodKey);
    const hasMonthSheets = sheetsList.some((s) => s.tanggal.startsWith(periodKey));
    const hasCensus = periodCensus.length > 0 || hasMonthSheets;
    const indicators = hasCensus
      ? calculateDashboardHospitalIndicators(
          census,
          sheetsList,
          wards,
          {
            type: 'bulanan',
            year: meta.year,
            month: m,
            quarter: 1,
            semester: 1,
          },
          refToday
        )
      : null;

    points.push({
      periodKey,
      label,
      completenessRate: kpis.totalRecords > 0 ? kpis.completenessRate : null,
      bor: indicators ? indicators.bor : null,
      auditedCount: kpis.totalRecords,
      hasCensus,
    });
  }

  return {
    points,
    periodLabel: meta.label,
    shortLabel: meta.shortLabel,
    startDate: meta.startDate,
    endDate: meta.endDate,
  };
}

export interface WardOccupancyRow {
  wardId: string;
  nama: string;
  kelas: string;
  kapasitasTT: number;
  terisi: number;
  terisiAktual?: number;
  overcapacity?: number;
  kosong: number;
  occupancyPct: number;
  tanggalData: string | null;
}

export interface LiveBedOccupancyPayload {
  rows: WardOccupancyRow[];
  totalTerisi: number;
  totalTT: number;
  kamarStatusIsiTotal?: number;
  syncedAt: string;
  source: 'simrs';
}

export function calculateWardOccupancySnapshot(
  censusSheets: DailyCensusSheet[],
  wards: WardMaster[],
  todayIso: string,
  periodKey?: string,
  dateRange?: { startDate: string; endDate: string; preferRange?: boolean }
): WardOccupancyRow[] {
  const rawRows: WardOccupancyRow[] = wards.map((ward) => {
    const wardSheets = censusSheets
      .filter((s) => s.ruangId === ward.id)
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal));

    const exactToday = wardSheets.find((s) => s.tanggal === todayIso);
    const inRange = dateRange
      ? wardSheets.find(
          (s) =>
            s.tanggal >= dateRange.startDate && s.tanggal <= dateRange.endDate
        )
      : undefined;
    const inPeriod = periodKey
      ? wardSheets.find((s) => s.tanggal.startsWith(periodKey))
      : undefined;
    const chosen = dateRange?.preferRange
      ? (inRange ?? null)
      : (exactToday ?? inRange ?? inPeriod ?? wardSheets[0] ?? null);

    const kapasitasTT = Math.max(0, ward.jumlahTT);
    let terisiAktual = 0;
    if (chosen) {
      const summary = calculateCensusSheetSummary(chosen);
      terisiAktual = Math.max(0, summary.recap.sisaL + summary.recap.sisaP);
    }
    // Juknis SIRS Rev. 6.3 RL 1.3 hal. 15: keterpakaian TT tidak melebihi jumlah TT tersedia
    const terisi = Math.min(kapasitasTT, terisiAktual);
    const overcapacity = Math.max(0, terisiAktual - kapasitasTT);
    const kosong = Math.max(0, kapasitasTT - terisi);
    const occupancyPct =
      kapasitasTT > 0
        ? Math.min(100, round1((terisi / kapasitasTT) * 100))
        : 0;

    return {
      wardId: ward.id,
      nama: ward.nama,
      kelas: ward.kelas,
      kapasitasTT,
      terisi,
      terisiAktual,
      overcapacity,
      kosong,
      occupancyPct,
      tanggalData: chosen?.tanggal ?? null,
    };
  });

  const merged = new Map<string, WardOccupancyRow>();
  for (const row of rawRows) {
    const group = REPORTING_WARD_GROUPS[row.wardId];
    const targetId = group?.id ?? row.wardId;
    const existing = merged.get(targetId);
    if (!existing) {
      merged.set(targetId, {
        ...row,
        wardId: targetId,
        nama: group?.nama ?? row.nama,
        kelas: group?.kelas ?? row.kelas,
      });
    } else {
      existing.kapasitasTT += row.kapasitasTT;
      const mergedAktual = (existing.terisiAktual ?? existing.terisi) + (row.terisiAktual ?? row.terisi);
      existing.terisiAktual = mergedAktual;
      existing.terisi = Math.min(existing.kapasitasTT, mergedAktual);
      existing.overcapacity = Math.max(0, mergedAktual - existing.kapasitasTT);
      existing.kosong = Math.max(0, existing.kapasitasTT - existing.terisi);
      existing.occupancyPct =
        existing.kapasitasTT > 0
          ? Math.min(100, round1((existing.terisi / existing.kapasitasTT) * 100))
          : 0;
      if (row.tanggalData && (!existing.tanggalData || row.tanggalData > existing.tanggalData)) {
        existing.tanggalData = row.tanggalData;
      }
    }
  }
  return Array.from(merged.values());
}

export interface DashboardPeriodServiceSnapshot {
  startDate: string;
  endDate: string;
  totalTT: number;
  pasienDirawat: number;
  ttKosong: number;
  masukPeriode: number;
  keluarPeriode: number;
  rajalPeriode: number;
  igdPeriode: number;
}

export function calculateDashboardPeriodServiceSnapshot(params: {
  selection: CensusReportPeriodSelection;
  census: DailyCensusEntry[];
  censusSheets: DailyCensusSheet[];
  wards: WardMaster[];
  expeditionRows: OutpatientExpeditionRow[];
  records: MedicalRecordFile[];
  visitReports?: HospitalVisitReportsData;
}): DashboardPeriodServiceSnapshot {
  const {
    selection,
    census,
    censusSheets,
    wards,
    expeditionRows,
    records,
    visitReports,
  } = params;
  const meta = getCensusReportPeriodMeta(selection);
  const { startDate, endDate } = meta;

  const reportSummary = aggregateCensusReport(census, censusSheets, wards, selection);
  const occupancyRows = calculateWardOccupancySnapshot(
    censusSheets,
    wards,
    '',
    undefined,
    { startDate, endDate, preferRange: true }
  );
  const hasSheetOccupancy = occupancyRows.some((r) => r.tanggalData !== null);
  const pasienDirawat = hasSheetOccupancy
    ? occupancyRows.reduce((sum, r) => sum + r.terisi, 0)
    : reportSummary.totals.pasienSisa;
  const totalTT = reportSummary.totalTT;
  const ttKosong = Math.max(0, totalTT - pasienDirawat);

  const rajalKeys = new Set<string>();
  const igdKeys = new Set<string>();
  for (const exp of expeditionRows) {
    if (exp.tanggal < startDate || exp.tanggal > endDate) continue;
    if (exp.namaPoli === 'IGD') {
      const key =
        exp.simrsNoRawat?.trim() ||
        `${exp.tanggal}::${exp.noRM.trim().toUpperCase()}::IGD`;
      if (key && !key.endsWith('::IGD')) igdKeys.add(key);
    } else {
      const key =
        exp.simrsNoRawat?.trim() ||
        `${exp.tanggal}::${exp.noRM.trim().toUpperCase()}::${exp.namaPoli}`;
      if (key && !key.endsWith('::')) rajalKeys.add(key);
    }
  }
  for (const rec of records) {
    const recDate = (rec.tglPulang || '').slice(0, 10);
    if (recDate < startDate || recDate > endDate) continue;
    const svc = getRecordServiceType(rec);
    if (svc === 'rajal') {
      const key =
        rec.simrsNoRawat?.trim() ||
        `${recDate}::${rec.noRM.trim().toUpperCase()}::${rec.unitNama ?? rec.ruangId}`;
      if (key) rajalKeys.add(key);
    } else if (svc === 'igd') {
      const key =
        rec.simrsNoRawat?.trim() ||
        `${recDate}::${rec.noRM.trim().toUpperCase()}::IGD::${rec.id}`;
      if (key) igdKeys.add(key);
    }
  }
  let igdPeriode = igdKeys.size;

  let rajalPeriode = rajalKeys.size;
  if (selection.type === 'bulanan' && visitReports) {
    const expectedLabel = `${(
      MONTH_NAMES_ID[selection.month - 1] ?? ''
    ).toUpperCase()} ${selection.year}`;
    if (
      expectedLabel.trim() &&
      visitReports.kunjunganBulanLabel.trim().toUpperCase() === expectedLabel
    ) {
      let visitRajalTotal = 0;
      let visitIgdTotal = 0;
      for (const row of visitReports.kunjunganRows) {
        const lpSum =
          (Number(row.lakiLaki) || 0) + (Number(row.perempuan) || 0);
        const rowTotal =
          lpSum > 0 ? lpSum : calculateVisitReportRowTotal(row);
        if (row.id === 'vj-15') {
          visitIgdTotal += rowTotal;
        } else if (row.group === 'rajal') {
          visitRajalTotal += rowTotal;
        }
      }
      rajalPeriode = Math.max(rajalPeriode, visitRajalTotal);
      igdPeriode = Math.max(igdPeriode, visitIgdTotal);
    }
  }

  return {
    startDate,
    endDate,
    totalTT,
    pasienDirawat,
    ttKosong,
    masukPeriode: reportSummary.totals.pasienMasuk,
    keluarPeriode: reportSummary.totals.keluarHidupDanMati,
    rajalPeriode,
    igdPeriode,
  };
}

export interface TopDiseaseAccumulator {
  kodeIcd10: string;
  namaPenyakit: string;
  lakiLaki: number;
  perempuan: number;
  kasusBaru: number;
  kasusLama: number;
  totalKasus: number;
  baruLakiLaki: number;
  baruPerempuan: number;
  matiLakiLaki: number;
  matiPerempuan: number;
  matiTotal: number;
}

export function accumulateTopDiseaseEntry(
  map: Map<string, TopDiseaseAccumulator>,
  params: {
    kodeIcd10: string;
    namaPenyakit: string;
    isFemale: boolean;
    isNewCase: boolean;
    isDeceased?: boolean;
  }
): void {
  const current = map.get(params.kodeIcd10) ?? {
    kodeIcd10: params.kodeIcd10,
    namaPenyakit: params.namaPenyakit,
    lakiLaki: 0,
    perempuan: 0,
    kasusBaru: 0,
    kasusLama: 0,
    totalKasus: 0,
    baruLakiLaki: 0,
    baruPerempuan: 0,
    matiLakiLaki: 0,
    matiPerempuan: 0,
    matiTotal: 0,
  };
  current.totalKasus += 1;
  if (params.isFemale) current.perempuan += 1;
  else current.lakiLaki += 1;
  if (params.isNewCase) {
    current.kasusBaru += 1;
    if (params.isFemale) current.baruPerempuan += 1;
    else current.baruLakiLaki += 1;
  } else {
    current.kasusLama += 1;
  }
  if (params.isDeceased) {
    current.matiTotal += 1;
    if (params.isFemale) current.matiPerempuan += 1;
    else current.matiLakiLaki += 1;
  }
  if (
    current.namaPenyakit === current.kodeIcd10 &&
    params.namaPenyakit !== params.kodeIcd10
  ) {
    current.namaPenyakit = params.namaPenyakit;
  }
  map.set(params.kodeIcd10, current);
}

export function finalizeTopDiseaseBucket(
  map: Map<string, TopDiseaseAccumulator>,
  sortBy: 'totalKasus' | 'kasusBaru' = 'totalKasus'
): { rows: TopDiseaseRow[]; totalCases: number } {
  const entries = Array.from(map.values()).sort((a, b) => {
    if (sortBy === 'kasusBaru') {
      return (
        b.kasusBaru - a.kasusBaru ||
        b.totalKasus - a.totalKasus ||
        a.kodeIcd10.localeCompare(b.kodeIcd10)
      );
    }
    return (
      b.totalKasus - a.totalKasus ||
      b.kasusBaru - a.kasusBaru ||
      a.kodeIcd10.localeCompare(b.kodeIcd10)
    );
  });
  const totalCases = entries.reduce(
    (sum, e) => sum + (sortBy === 'kasusBaru' ? e.kasusBaru : e.totalKasus),
    0
  );
  const rows: TopDiseaseRow[] = entries.slice(0, 10).map((e, idx) => {
    const primaryVal = sortBy === 'kasusBaru' ? e.kasusBaru : e.totalKasus;
    return {
      rank: idx + 1,
      kodeIcd10: e.kodeIcd10,
      namaPenyakit: e.namaPenyakit,
      lakiLaki: e.lakiLaki,
      perempuan: e.perempuan,
      kasusBaru: e.kasusBaru,
      kasusLama: e.kasusLama,
      totalKasus: e.totalKasus,
      persentase: totalCases > 0 ? round1((primaryVal / totalCases) * 100) : 0,
      baruLakiLaki: e.baruLakiLaki,
      baruPerempuan: e.baruPerempuan,
      matiLakiLaki: e.matiLakiLaki,
      matiPerempuan: e.matiPerempuan,
      matiTotal: e.matiTotal,
    };
  });
  return { rows, totalCases };
}

function finalizeLocalTopDiseaseCategory(
  category: TopDiseaseCategory,
  map: Map<string, TopDiseaseAccumulator>,
  sortBy: 'totalKasus' | 'kasusBaru' = 'totalKasus'
): TopDiseasesCategorySummary {
  const { rows, totalCases } = finalizeTopDiseaseBucket(map, sortBy);
  return {
    category,
    rows,
    totalCasesInCategory: totalCases,
  };
}

/**
 * Offline fallback aggregating Top 10 Diagnoses:
 * - RL 4.2 Rawat Inap (+ 6 consolidated rooms)
 * - RL 5.2 Kasus Baru Rawat Jalan & RL 5.3 Kunjungan Rawat Jalan (Poliklinik + IGD combined, matching SIMRS Rl51/Rl52/Rl53)
 * - RL 4.3 Kematian Rawat Inap from local census sheets (`meninggalKurang48` + `meninggalLebih48`)
 */
export function calculateTopDiseasesFromLocalRecords(
  records: MedicalRecordFile[],
  censusSheets: DailyCensusSheet[],
  startDate: string,
  endDate: string,
  periodLabel: string
): TopDiseasesReportPayload {
  const ranapBucket = new Map<string, TopDiseaseAccumulator>();
  const ralanAllBucket = new Map<string, TopDiseaseAccumulator>();
  const kematianBucket = new Map<string, TopDiseaseAccumulator>();
  const roomBuckets = new Map<string, Map<string, TopDiseaseAccumulator>>();
  for (const rm of TOP_DISEASE_RANAP_ROOMS) {
    roomBuckets.set(rm.id, new Map());
  }

  for (const rec of records) {
    const recDate = (rec.tglPulang || rec.tglMasuk || '').slice(0, 10);
    if (!recDate || recDate < startDate || recDate > endDate) continue;
    const rawKode = (rec.diagnosaKode ?? '').trim();
    const rawNama = (rec.diagnosaNama ?? '').trim();
    const kode = normalizeSirsIcd3Code(rawKode);
    if (!kode || isSirsRlExcludedIcd3(kode)) continue;

    const nama = rawNama && rawNama !== '-' ? rawNama : kode;
    const svc = getRecordServiceType(rec);
    const entryParams = {
      kodeIcd10: kode,
      namaPenyakit: nama,
      isFemale: rec.jenisKelamin === 'P',
      isNewCase: rec.statusPenyakit !== 'Lama',
    };
    if (svc === 'ranap') {
      accumulateTopDiseaseEntry(ranapBucket, entryParams);
      const reportingId = resolveReportingWardId(rec.ruangId);
      const roomMap = roomBuckets.get(reportingId);
      if (roomMap) {
        accumulateTopDiseaseEntry(roomMap, entryParams);
      }
    } else {
      if (isSirsRl5ExcludedIcd3(kode)) continue;
      accumulateTopDiseaseEntry(ralanAllBucket, entryParams);
    }
  }

  for (const sheet of censusSheets) {
    if (!sheet.tanggal || sheet.tanggal < startDate || sheet.tanggal > endDate) {
      continue;
    }
    const deceased = [...sheet.meninggalKurang48, ...sheet.meninggalLebih48];
    for (const p of deceased) {
      const diag = (p.diagnosaKeluar ?? '').trim();
      if (!diag || diag === '-') continue;
      const icdMatch = diag.toUpperCase().match(/^([A-Z]\d{2})/);
      if (icdMatch && isSirsRlExcludedIcd3(icdMatch[1])) continue;
      const key = diag.toUpperCase();
      const current = kematianBucket.get(key) ?? {
        kodeIcd10: icdMatch ? icdMatch[1] : '-',
        namaPenyakit: diag,
        lakiLaki: 0,
        perempuan: 0,
        kasusBaru: 0,
        kasusLama: 0,
        totalKasus: 0,
        baruLakiLaki: 0,
        baruPerempuan: 0,
        matiLakiLaki: 0,
        matiPerempuan: 0,
        matiTotal: 0,
      };
      current.totalKasus += 1;
      current.matiTotal += 1;
      if (p.jenisKelamin === 'P') {
        current.perempuan += 1;
        current.baruPerempuan += 1;
        current.matiPerempuan += 1;
      } else if (p.jenisKelamin === 'L') {
        current.lakiLaki += 1;
        current.baruLakiLaki += 1;
        current.matiLakiLaki += 1;
      }
      current.kasusBaru += 1;
      kematianBucket.set(key, current);
    }
  }

  const ranapRooms: TopDiseaseRoomSummary[] = TOP_DISEASE_RANAP_ROOMS.map((rm) => {
    const finalized = finalizeTopDiseaseBucket(roomBuckets.get(rm.id) ?? new Map());
    return {
      roomId: rm.id,
      roomName: rm.nama,
      totalCases: finalized.totalCases,
      rows: finalized.rows,
    };
  });

  return {
    startDate,
    endDate,
    periodLabel,
    source: 'local_cache',
    generatedAt: new Date().toISOString(),
    categories: {
      ranap: finalizeLocalTopDiseaseCategory('ranap', ranapBucket, 'totalKasus'),
      rl52: finalizeLocalTopDiseaseCategory('rl52', ralanAllBucket, 'kasusBaru'),
      rl53: finalizeLocalTopDiseaseCategory('rl53', ralanAllBucket, 'totalKasus'),
      kematian: finalizeLocalTopDiseaseCategory('kematian', kematianBucket, 'totalKasus'),
    },
    ranapRooms,
  };
}

/**
 * Computes pooled Option 1 RME completeness metrics (`Terisi / Wajib`) across audited records.
 * Used identically by server RME aggregation, cache normalization, Dashboard KPIs, and KLPCM cards.
 */
export function summarizeRmeServiceOption1(
  rows: ReadonlyArray<
    Pick<RmePatientAuditRow, 'filledCount' | 'totalMandatory' | 'isComplete'>
  >
): RmeServiceSummary {
  const audited = rows.filter((r) => r.totalMandatory > 0);
  const totalBerkas = audited.length;
  if (totalBerkas === 0) {
    return {
      totalBerkas: 0,
      lengkapCount: 0,
      klpcmCount: 0,
      lengkapPct: 0,
      klpcmPct: 0,
      avgCompletenessPct: 0,
      filledDocsTotal: 0,
      mandatoryDocsTotal: 0,
      missingDocsTotal: 0,
      docsFilledPct: 0,
      docsMissingPct: 0,
    };
  }

  let lengkapCount = 0;
  let filledDocsTotal = 0;
  let mandatoryDocsTotal = 0;
  for (const r of audited) {
    if (r.isComplete) lengkapCount += 1;
    filledDocsTotal += Math.max(0, r.filledCount);
    mandatoryDocsTotal += Math.max(0, r.totalMandatory);
  }
  const klpcmCount = totalBerkas - lengkapCount;
  const lengkapPct = round1((lengkapCount / totalBerkas) * 100);
  const klpcmPct = round1(100 - lengkapPct);
  const missingDocsTotal = Math.max(0, mandatoryDocsTotal - filledDocsTotal);
  const docsFilledPct =
    mandatoryDocsTotal > 0 ? round1((filledDocsTotal / mandatoryDocsTotal) * 100) : 0;
  const docsMissingPct = mandatoryDocsTotal > 0 ? round1(100 - docsFilledPct) : 0;

  return {
    totalBerkas,
    lengkapCount,
    klpcmCount,
    lengkapPct,
    klpcmPct,
    avgCompletenessPct: docsFilledPct,
    filledDocsTotal,
    mandatoryDocsTotal,
    missingDocsTotal,
    docsFilledPct,
    docsMissingPct,
  };
}

export interface KlpcmCardsComputedStats {
  overall: RmeServiceSummary;
  ranap: RmeServiceSummary;
  rajal: RmeServiceSummary;
  igd: RmeServiceSummary;
  allPeriodTotalBerkas: number;
  isFiltered: boolean;
}

/**
 * Computes synchronized Option 1 metrics for all 4 KLPCM cards from the active filtered scope.
 */
export function computeKlpcmCardsStats(
  allPatients: ReadonlyArray<RmePatientAuditRow>,
  scopedPatients: ReadonlyArray<RmePatientAuditRow>,
  serviceScope: RmeServiceScope
): KlpcmCardsComputedStats {
  const auditedAll = allPatients.filter((p) => p.totalMandatory > 0);
  const auditedScoped = scopedPatients.filter((p) => p.totalMandatory > 0);
  const overall = summarizeRmeServiceOption1(auditedScoped);
  const ranap = summarizeRmeServiceOption1(
    auditedScoped.filter((p) => p.layanan === 'ranap')
  );
  const rajal = summarizeRmeServiceOption1(
    auditedScoped.filter((p) => p.layanan === 'rajal')
  );
  const igd = summarizeRmeServiceOption1(
    auditedScoped.filter((p) => p.layanan === 'igd')
  );

  return {
    overall,
    ranap,
    rajal,
    igd,
    allPeriodTotalBerkas: auditedAll.length,
    isFiltered:
      serviceScope !== 'all' || auditedScoped.length !== auditedAll.length,
  };
}

/**
 * Normalizes any ICD-10 diagnosis code to its 3-character SIRS RL category (`LEFT(kd_penyakit, 3)`).
 */
export function normalizeSirsIcd3Code(rawCode: string): string {
  const cleaned = String(rawCode ?? '')
    .trim()
    .toUpperCase();
  if (!cleaned || cleaned === '-') return '';
  return cleaned.slice(0, 3);
}

/**
 * Matches SIMRS Khanza `laporan.sirs.Rl42.excluded(kd)` rule:
 * excludes normal delivery (`O80`, `O82`) and external causes / symptoms / factors (`R, V, W, X, Y, Z`).
 */
export function isSirsRlExcludedIcd3(rawCode: string): boolean {
  const kd = normalizeSirsIcd3Code(rawCode);
  if (!kd) return true;
  if (kd === 'O80' || kd === 'O82') return true;
  const first = kd.charAt(0);
  return (
    first === 'R' ||
    first === 'V' ||
    first === 'W' ||
    first === 'X' ||
    first === 'Y' ||
    first === 'Z'
  );
}

/**
 * Matches Juknis SIRS Revisi 6.3 RL 5.1 Poin 14 & RL 5.2/5.3:
 * excludes general RL codes (`O80`, `O82`, `R, V, W, X, Y, Z`) PLUS non-outpatient obstetric/stillbirth codes
 * (`O60–O75`, `O81`, `O83–O84`, `O85–O92`, `P95`).
 */
export function isSirsRl5ExcludedIcd3(rawCode: string): boolean {
  if (isSirsRlExcludedIcd3(rawCode)) return true;
  const kd = normalizeSirsIcd3Code(rawCode);
  if (kd === 'O81' || kd === 'O83' || kd === 'O84' || kd === 'P95') return true;
  if (kd >= 'O60' && kd <= 'O75') return true;
  if (kd >= 'O85' && kd <= 'O92') return true;
  return false;
}

/**
 * Formats patient street address cleanly alongside kelurahan/kecamatan/kabupaten without placeholders or duplicate segments.
 */
export function formatPatientFullAddress(
  alamat?: string | null,
  kelurahan?: string | null,
  kecamatan?: string | null,
  kabupaten?: string | null
): string {
  const base = String(alamat ?? '').trim().replace(/,+$/, '').trim();
  const segments: string[] = [];
  if (base && base !== '-' && base !== '--') {
    segments.push(base);
  }
  const upperBase = base.toUpperCase();
  for (const partRaw of [kelurahan, kecamatan, kabupaten]) {
    const part = String(partRaw ?? '').trim();
    if (!part || part === '-' || part === '--') continue;
    const upperPart = part.toUpperCase();
    if (upperPart === 'LAINNYA') continue;
    if (upperBase && upperBase.includes(upperPart)) continue;
    if (segments.some((s) => s.toUpperCase() === upperPart)) continue;
    segments.push(part);
  }
  return segments.length > 0 ? segments.join(', ') : '-';
}

/**
 * Formats numeric Rupiah totals using Indonesian dot thousands separators (`Rp 2.426.998`).
 */
export function formatRupiahId(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rp ${safe.toLocaleString('id-ID')}`;
}

export interface KtpKkRowsSummary {
  totalPatients: number;
  ranapCount: number;
  rajalCount: number;
  totalBiaya: number;
  totalLamaRawat: number;
}

export function summarizeKtpKkRows(
  rows: ReadonlyArray<SimrsKtpKkPatientRow>
): KtpKkRowsSummary {
  let ranapCount = 0;
  let rajalCount = 0;
  let totalBiaya = 0;
  let totalLamaRawat = 0;
  for (const row of rows) {
    if (row.layanan === 'ranap') ranapCount += 1;
    else rajalCount += 1;
    totalBiaya += Number(row.totalBiaya) || 0;
    if (row.layanan === 'ranap' && row.lamaRawat !== null && row.lamaRawat > 0) {
      totalLamaRawat += row.lamaRawat;
    }
  }
  return {
    totalPatients: rows.length,
    ranapCount,
    rajalCount,
    totalBiaya,
    totalLamaRawat,
  };
}

/**
 * Returns the canonical persistence key for a manual KTP/KK Keterangan note.
 */
export function getKtpKkNoteKey(
  layanan: 'ranap' | 'rajal',
  noRawat: string
): string {
  return `${layanan}::${noRawat}`;
}

export function summarizeDeceasedRows(
  rows: ReadonlyArray<SimrsDeceasedPatientRow>
): KtpKkRowsSummary {
  let ranapCount = 0;
  let rajalCount = 0;
  let totalBiaya = 0;
  let totalLamaRawat = 0;
  for (const row of rows) {
    if (row.layanan === 'ranap') ranapCount += 1;
    else rajalCount += 1;
    totalBiaya += Number(row.totalBiaya) || 0;
    if (row.layanan === 'ranap' && row.lamaRawat !== null && row.lamaRawat > 0) {
      totalLamaRawat += row.lamaRawat;
    }
  }
  return {
    totalPatients: rows.length,
    ranapCount,
    rajalCount,
    totalBiaya,
    totalLamaRawat,
  };
}

/**
 * Returns the canonical persistence key for manual Data Pasien Meninggal fields (Jam Meninggal & Keterangan).
 */
export function getDeceasedNoteKey(
  layanan: 'ranap' | 'rajal',
  noRawat: string
): string {
  return `${layanan}::${noRawat}`;
}

function estimateSingleLineWidthPx(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (ch === ' ') {
      width += 3.4;
    } else if (/[ilI1.,:;'!|`]/.test(ch)) {
      width += 3.7;
    } else if (/[fjrt()\[\]{}\/\\-]/.test(ch)) {
      width += 4.5;
    } else if (/[WMGOQ@%&#]/.test(ch)) {
      width += 8.6;
    } else if (/[A-Z]/.test(ch)) {
      width += 7.3;
    } else if (/[wm]/.test(ch)) {
      width += 8.2;
    } else {
      width += 6.2;
    }
  }
  return width;
}

/**
 * Estimates the KETERANGAN column width in px based on the longest line among visible notes.
 * Clamped to `[minPx, maxPx]` so empty tables stay compact and very long notes wrap cleanly.
 */
export function estimateKtpKkKeteranganWidthPx(
  values: ReadonlyArray<string>,
  options?: { minPx?: number; maxPx?: number }
): number {
  const minPx = options?.minPx ?? 92;
  const maxPx = options?.maxPx ?? 460;
  let maxLinePx = 0;
  for (const raw of values) {
    if (!raw) continue;
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const est = estimateSingleLineWidthPx(line);
      if (est > maxLinePx) maxLinePx = est;
    }
  }
  if (maxLinePx <= 0) return minPx;
  const padded = Math.ceil(maxLinePx + 26);
  return Math.min(maxPx, Math.max(minPx, padded));
}



