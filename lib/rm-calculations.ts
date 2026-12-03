import type {
  CensusDipindahkanPatientRow,
  CensusKeluarPatientRow,
  CensusMasukPatientRow,
  CensusMeninggalPatientRow,
  ChecklistItem,
  DailyCensusEntry,
  DailyCensusSheet,
  DoctorMaster,
  MedicalRecordFile,
  OutpatientExpeditionRow,
  RecordStatus,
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

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
