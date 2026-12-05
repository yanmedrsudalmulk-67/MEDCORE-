import type {
  CensusDipindahkanPatientRow,
  CensusKeluarPatientRow,
  CensusMasukPatientRow,
  CensusMeninggalPatientRow,
  CensusReportPeriodSelection,
  ChecklistItem,
  CityVisitMonthRow,
  DailyCensusEntry,
  DailyCensusSheet,
  DoctorMaster,
  MedicalRecordFile,
  OutpatientExpeditionRow,
  RecordStatus,
  VisitReportCountsRow,
  WardMaster,
} from './rm-types';
import { OUTPATIENT_POLI_OPTIONS } from './rm-types';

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
  incompleteCount: number;
  dpjpCount: number;
  completeCount: number;
  klpcmRate: number; // % of records NOT yet complete (incomplete + ke_dpjp)
  completenessRate: number; // % of records complete
  onTimeCount: number;
  onTimeRate: number; // % returned <= 2 days
  avgReturnDays: number;
}

export function calculateAssemblingKPIs(records: MedicalRecordFile[]): AssemblingKPIs {
  const totalRecords = records.length;
  if (totalRecords === 0) {
    return {
      totalRecords: 0,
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

  for (const rec of records) {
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
 * Standard Indonesian Hospital SHRI daily row calculation:
 * totalKeluar = keluarHidup + meninggalKurang48 + meninggalLebih48
 * pasienAkhir = pasienAwal + pasienMasuk + pasienPindahan - pasienDipindahkan - totalKeluar
 * hariPerawatan (HP) = pasienAkhir (plus same-day admits/discharges approximated if 0)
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
  // In Indonesian SHRI, Hari Perawatan (HP) for a day equals patients remaining at census midnight
  // plus any patients admitted and discharged on the same day. Here we use pasienAkhir (min 0).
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
  const targetWards =
    filterWardId && filterWardId !== 'all'
      ? wards.filter((w) => w.id === filterWardId)
      : wards;
  const filteredEntries =
    filterWardId && filterWardId !== 'all'
      ? entries.filter((e) => e.ruangId === filterWardId)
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
  };
}

function summarizeBasicSection(rows: CensusMasukPatientRow[]): BasicSectionTotal {
  let kelas1 = 0;
  let kelas2 = 0;
  let kelas3 = 0;
  let nonKelas = 0;
  let umurL = 0;
  let umurP = 0;

  for (const r of rows) {
    if (r.kelas === '1') kelas1 += 1;
    else if (r.kelas === '2') kelas2 += 1;
    else if (r.kelas === '3') kelas3 += 1;
    else if (r.kelas === 'NON_KELAS') nonKelas += 1;

    if (r.jenisKelamin === 'L' && r.umur !== '') umurL += 1;
    else if (r.jenisKelamin === 'P' && r.umur !== '') umurP += 1;
  }

  return { kelas1, kelas2, kelas3, nonKelas, umurL, umurP };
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
    if (r.pembayaran === 'B') payB += 1;
    else if (r.pembayaran === 'K') payK += 1;
    else if (r.pembayaran === 'THL') payTHL += 1;
    else if (r.pembayaran === 'T') payT += 1;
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
    totalLos += Math.max(0, Number(r.los) || 0);
    if (r.caraPulang === 'SEMBUH') sembuh += 1;
    else if (r.caraPulang === 'APS') aps += 1;
    else if (r.caraPulang === 'DIRUJUK') dirujuk += 1;
  }

  return { ...pay, totalLos, sembuh, aps, dirujuk };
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
      totalLos: keluarTotals.totalLos,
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
  ndr: number; // % (M>=48h / D * 100, 2 decimals)
  gdr: number; // % (M_total / D * 100, 2 decimals)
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

  const sheetMap = new Map<string, DailyCensusSheet>();
  const entryMap = new Map<string, DailyCensusEntry>();
  const wardDateSets = new Map<string, Set<string>>();
  const allDatesInPeriod = new Set<string>();

  for (const s of sheets) {
    if (s.tanggal < startDate || s.tanggal > endDate) continue;
    sheetMap.set(`${s.ruangId}::${s.tanggal}`, s);
    allDatesInPeriod.add(s.tanggal);
    const set = wardDateSets.get(s.ruangId) ?? new Set<string>();
    set.add(s.tanggal);
    wardDateSets.set(s.ruangId, set);
  }

  for (const e of entries) {
    if (e.tanggal < startDate || e.tanggal > endDate) continue;
    entryMap.set(`${e.ruangId}::${e.tanggal}`, e);
    allDatesInPeriod.add(e.tanggal);
    const set = wardDateSets.get(e.ruangId) ?? new Set<string>();
    set.add(e.tanggal);
    wardDateSets.set(e.ruangId, set);
  }

  const rows: CensusReportWardRow[] = wards.map((ward) => {
    const dates = Array.from(wardDateSets.get(ward.id) ?? []).sort((a, b) =>
      a.localeCompare(b)
    );
    const defaultBucket = getWardDefaultClassBucket(ward.kelas);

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
        dayHp = daySisa + daySameDay;

        classAllocation = allocateHpToClassBuckets(
          dayHp,
          {
            vip: 0,
            kelas1: summary.recap.kelas1,
            kelas2: summary.recap.kelas2,
            kelas3: summary.recap.kelas3,
            nonKelas: summary.recap.nonKelas,
          },
          defaultBucket
        );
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

  const totals: CensusReportTotals = {
    pasienAwal: rows.reduce((s, r) => s + r.pasienAwal, 0),
    pasienMasuk: rows.reduce((s, r) => s + r.pasienMasuk, 0),
    // Inter-ward transfers net to 0 across the whole hospital per official SHRI monthly recap rules
    pasienPindahan: 0,
    pasienDipindahkan: 0,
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
    ndr: d > 0 ? round2((m48 / d) * 100) : 0,
    gdr: d > 0 ? round2((mTotal / d) * 100) : 0,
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


