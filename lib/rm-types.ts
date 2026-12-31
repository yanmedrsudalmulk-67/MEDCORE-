export type RecordStatus = 'belum_diaudit' | 'belum_lengkap' | 'ke_dpjp' | 'lengkap';

export type AvatarKey =
  | 'staff_rina'
  | 'doctor_hendra'
  | 'doctor_nadia'
  | 'doctor_budi'
  | 'doctor_hijrah'
  | 'doctor_niko'
  | 'doctor_dhyniek'
  | 'doctor_ferry'
  | 'doctor_haris'
  | 'doctor_billy'
  | 'doctor_muthiah';

export type CensusClass = '1' | '2' | '3' | 'NON_KELAS' | '';
export type CensusPaymentRecapBucket = 'B' | 'K' | 'THL' | 'T';

export interface SimrsJaminanOption {
  kdPj: string;
  label: string;
  simrsName: string;
  recapBucket: CensusPaymentRecapBucket;
}

export const SIMRS_JAMINAN_OPTIONS = [
  { kdPj: 'BPJ', label: 'BPJS', simrsName: 'BPJS', recapBucket: 'B' },
  { kdPj: 'A02', label: 'Tunai', simrsName: 'TUNAI', recapBucket: 'T' },
  { kdPj: 'A03', label: 'KTP/KK', simrsName: 'KTP dan KK', recapBucket: 'K' },
  {
    kdPj: 'THL',
    label: 'Jaminan Kesehatan THL',
    simrsName: 'Jaminan Kesehatan THL',
    recapBucket: 'THL',
  },
  {
    kdPj: 'BKK',
    label: 'BPJS Ketenagakerjaan',
    simrsName: 'BPJS Ketenagakerjaan',
    recapBucket: 'B',
  },
  {
    kdPj: 'JRS',
    label: 'Jasa Raharja',
    simrsName: 'Jasa Raharja',
    recapBucket: 'THL',
  },
  { kdPj: 'MCH', label: 'MCU Haji', simrsName: 'MCU Haji', recapBucket: 'T' },
  { kdPj: 'BKD', label: 'BANKESDA', simrsName: 'BANKESDA', recapBucket: 'K' },
  { kdPj: 'BKS', label: 'BANKESOS', simrsName: 'BANKESOS', recapBucket: 'K' },
  { kdPj: 'JMN', label: 'Jaminan', simrsName: 'Jaminan', recapBucket: 'THL' },
  {
    kdPj: 'TCM',
    label: 'Program Nasional TCM',
    simrsName: 'Program Nasional TCM',
    recapBucket: 'B',
  },
  {
    kdPj: 'SPJ',
    label: 'Sinergi Provinsi Jabar',
    simrsName: 'SINERGI PROVINSI JABAR',
    recapBucket: 'K',
  },
] as const satisfies readonly SimrsJaminanOption[];

export type SimrsJaminanLabel = (typeof SIMRS_JAMINAN_OPTIONS)[number]['label'];
export type CensusPayment = CensusPaymentRecapBucket | SimrsJaminanLabel | '';
export type CensusDischargeWay = 'SEMBUH' | 'APS' | 'DIRUJUK' | '';

const LEGACY_PAYMENT_TO_LABEL: Record<CensusPaymentRecapBucket, SimrsJaminanLabel> = {
  B: 'BPJS',
  K: 'KTP/KK',
  THL: 'Jaminan Kesehatan THL',
  T: 'Tunai',
};

const JAMINAN_ALIASES: Record<string, SimrsJaminanLabel> = {
  'ktp dan kk': 'KTP/KK',
  'ktp/kk': 'KTP/KK',
  tunai: 'Tunai',
  bpjs: 'BPJS',
  'bpjs ketenagakerjaan': 'BPJS Ketenagakerjaan',
  'jaminan kesehatan thl': 'Jaminan Kesehatan THL',
  'asuransi jasa raharja': 'Jasa Raharja',
  'jasa raharja': 'Jasa Raharja',
  'mcu haji': 'MCU Haji',
  mcu: 'MCU Haji',
  bankesda: 'BANKESDA',
  bankesos: 'BANKESOS',
  jaminan: 'Jaminan',
  'program nasional tcm': 'Program Nasional TCM',
  'sinergi provinsi jabar': 'Sinergi Provinsi Jabar',
};

type TypedSimrsJaminanOption = (typeof SIMRS_JAMINAN_OPTIONS)[number];

const JAMINAN_OPTION_BY_LABEL = new Map<string, TypedSimrsJaminanOption>(
  SIMRS_JAMINAN_OPTIONS.map((opt) => [opt.label.toLowerCase(), opt])
);

const JAMINAN_OPTION_BY_KDPJ = new Map<string, TypedSimrsJaminanOption>(
  SIMRS_JAMINAN_OPTIONS.map((opt) => [opt.kdPj.toUpperCase(), opt])
);

/**
 * Normalizes legacy codes ('B','K','THL','T') or SIMRS aliases into the canonical dropdown label.
 */
export function normalizeCensusPaymentLabel(value: string): SimrsJaminanLabel | '' {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const upper = trimmed.toUpperCase();
  if (upper in LEGACY_PAYMENT_TO_LABEL) {
    return LEGACY_PAYMENT_TO_LABEL[upper as CensusPaymentRecapBucket];
  }
  const byKdPj = JAMINAN_OPTION_BY_KDPJ.get(upper);
  if (byKdPj) return byKdPj.label;
  const alias = JAMINAN_ALIASES[trimmed.toLowerCase()];
  if (alias) return alias;
  const exact = JAMINAN_OPTION_BY_LABEL.get(trimmed.toLowerCase());
  return (exact?.label as SimrsJaminanLabel | undefined) ?? '';
}

/**
 * Maps any CensusPayment value (legacy 'B'|'K'|'THL'|'T' or full dropdown label) into REKAPITULASI buckets.
 */
export function getCensusPaymentRecapBucket(
  value: string
): CensusPaymentRecapBucket | '' {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const upper = trimmed.toUpperCase();
  if (upper === 'B' || upper === 'K' || upper === 'THL' || upper === 'T') {
    return upper;
  }
  const normalized = normalizeCensusPaymentLabel(trimmed);
  if (!normalized) return '';
  return JAMINAN_OPTION_BY_LABEL.get(normalized.toLowerCase())?.recapBucket ?? '';
}

export function mapPaymentLabelToSimrsKdPj(value: string): string | null {
  const normalized = normalizeCensusPaymentLabel(value);
  if (!normalized) return null;
  return JAMINAN_OPTION_BY_LABEL.get(normalized.toLowerCase())?.kdPj ?? null;
}

export function mapSimrsPenjabToPaymentLabel(
  kdPj: string,
  pngJawab?: string
): CensusPayment {
  const byCode = JAMINAN_OPTION_BY_KDPJ.get(kdPj.trim().toUpperCase());
  if (byCode) return byCode.label;
  if (pngJawab) {
    const normalized = normalizeCensusPaymentLabel(pngJawab);
    if (normalized) return normalized;
  }
  return '';
}

export type CensusSheetSectionKey =
  | 'masuk'
  | 'keluar'
  | 'pindahan'
  | 'dipindahkan'
  | 'meninggalKurang48'
  | 'meninggalLebih48';

export interface CensusMasukPatientRow {
  id: string;
  noRM: string;
  namaPasien: string;
  kelas: CensusClass;
  jenisKelamin: 'L' | 'P' | '';
  umur: number | '';
  simrsNoRawat?: string;
  simrsKdKamar?: string;
  simrsTglMasuk?: string;
  simrsFirstMasukTgl?: string;
  simrsJamMasuk?: string;
  simrsSynced?: boolean;
  manualClassOverride?: boolean;
}

export interface CensusKeluarPatientRow extends CensusMasukPatientRow {
  pembayaran: CensusPayment;
  los: number | '';
  diagnosaKeluar: string;
  caraPulang: CensusDischargeWay;
}

export interface CensusDipindahkanPatientRow extends CensusMasukPatientRow {
  pembayaran: CensusPayment;
}

export interface CensusMeninggalPatientRow extends CensusMasukPatientRow {
  pembayaran: CensusPayment;
  los?: number | '';
  diagnosaKeluar: string;
}

export interface CensusSheetTabOption {
  id: string;
  label: string;
  defaultTT: number;
}

export interface CensusWardGroup {
  id: string;
  nama: string;
  sheets: CensusSheetTabOption[];
}

export const CENSUS_WARD_GROUPS: CensusWardGroup[] = [
  {
    id: 'group-umum',
    nama: 'Umum',
    sheets: [
      { id: 'ranap-aisyah', label: 'Ranap Aisyah', defaultTT: 14 },
      { id: 'ranap-fatimah', label: 'Ranap Fatimah', defaultTT: 12 },
      { id: 'ranap-usman', label: 'Ranap Usman', defaultTT: 10 },
      { id: 'ranap-khadijah-dewasa', label: 'Ranap Khadijah', defaultTT: 4 },
    ],
  },
  {
    id: 'group-icu',
    nama: 'Intensif',
    sheets: [
      { id: 'ranap-icu', label: 'ICU', defaultTT: 4 },
      { id: 'ranap-hcu', label: 'HCU', defaultTT: 1 },
      { id: 'ranap-picu', label: 'PICU', defaultTT: 1 },
    ],
  },
  {
    id: 'group-perinatologi',
    nama: 'Perinatologi',
    sheets: [{ id: 'ranap-khadijah-bayi', label: 'Perinatologi', defaultTT: 1 }],
  },
  {
    id: 'group-isolasi',
    nama: 'Isolasi',
    sheets: [{ id: 'ranap-usman-isolasi', label: 'Isolasi', defaultTT: 6 }],
  },
];

export function getCensusSheetLabel(sheetId: string): string {
  for (const group of CENSUS_WARD_GROUPS) {
    const found = group.sheets.find((s) => s.id === sheetId);
    if (found) return found.label;
  }
  if (sheetId === 'ranap-aisyah-anak' || sheetId === 'ranap-aisyah-dewasa') {
    return 'Ranap Aisyah';
  }
  return sheetId;
}

export interface DailyCensusSheet {
  id: string;
  tanggal: string; // YYYY-MM-DD
  ruangId: string;
  pasienSebelumnyaL: number;
  pasienSebelumnyaP: number;
  tempatTidurTersedia: number;
  simrsSyncedAt?: string;
  masuk: CensusMasukPatientRow[];
  keluar: CensusKeluarPatientRow[];
  pindahan: CensusMasukPatientRow[];
  dipindahkan: CensusDipindahkanPatientRow[];
  meninggalKurang48: CensusMeninggalPatientRow[];
  meninggalLebih48: CensusMeninggalPatientRow[];
}

export type KlpcmServiceType = 'ranap' | 'rajal' | 'igd';
export type KlpcmTupoksi = 'pendaftaran' | 'perawat_bidan' | 'dokter';

export interface KlpcmTupoksiMeta {
  id: KlpcmTupoksi;
  label: string;
  penanggungJawab: string;
  shortLabel: string;
}

export const KLPCM_TUPOKSI_META: readonly KlpcmTupoksiMeta[] = [
  {
    id: 'pendaftaran',
    label: 'Komponen Identitas',
    penanggungJawab: 'Petugas Pendaftaran',
    shortLabel: 'Pendaftaran',
  },
  {
    id: 'perawat_bidan',
    label: 'Komponen Tanda Vital & Asesmen Awal',
    penanggungJawab: 'Perawat / Bidan',
    shortLabel: 'Perawat / Bidan',
  },
  {
    id: 'dokter',
    label: 'Komponen Klinis',
    penanggungJawab: 'Dokter / DPJP',
    shortLabel: 'Dokter / DPJP',
  },
] as const;

export interface KlpcmElementMeta {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  tupoksi: KlpcmTupoksi;
  category: 'Medis' | 'Keperawatan' | 'Administrasi';
  conditional: boolean;
}

export const KLPCM_ELEMENTS_META: readonly KlpcmElementMeta[] = [
  {
    id: 'identitas_pasien',
    label: 'Identitas Pasien',
    shortLabel: 'Identitas',
    description: 'Nama, No. RM/NIK, Tanggal Lahir & Jenis Kelamin',
    tupoksi: 'pendaftaran',
    category: 'Administrasi',
    conditional: false,
  },
  {
    id: 'ttv_lengkap',
    label: 'Tanda Vital (TTV)',
    shortLabel: 'TTV',
    description: 'TD, Nadi, RR, Suhu, Berat Badan & Tinggi Badan',
    tupoksi: 'perawat_bidan',
    category: 'Keperawatan',
    conditional: false,
  },
  {
    id: 'asesmen_awal_keperawatan',
    label: 'Asesmen Awal & Alergi',
    shortLabel: 'Asesmen & Alergi',
    description: 'Riwayat alergi, skrining nyeri, gizi & risiko jatuh',
    tupoksi: 'perawat_bidan',
    category: 'Keperawatan',
    conditional: false,
  },
  {
    id: 'anamnesa',
    label: 'Anamnesa',
    shortLabel: 'Anamnesa',
    description: 'Keluhan utama & riwayat penyakit pasien',
    tupoksi: 'dokter',
    category: 'Medis',
    conditional: false,
  },
  {
    id: 'pemeriksaan_fisik',
    label: 'Pemeriksaan Fisik / CPPT',
    shortLabel: 'Pem. Fisik',
    description: 'Hasil pemeriksaan klinis fisik atau catatan CPPT',
    tupoksi: 'dokter',
    category: 'Medis',
    conditional: false,
  },
  {
    id: 'diagnosa_icd10',
    label: 'Diagnosis ICD-10',
    shortLabel: 'ICD-10',
    description: 'Penulisan diagnosa utama beserta kode ICD-10',
    tupoksi: 'dokter',
    category: 'Medis',
    conditional: false,
  },
  {
    id: 'terapi_tindakan',
    label: 'Terapi / Tindakan & KIE',
    shortLabel: 'Terapi & KIE',
    description: 'Resep obat, tindakan medis atau catatan edukasi/KIE',
    tupoksi: 'dokter',
    category: 'Medis',
    conditional: false,
  },
  {
    id: 'resume_status_pulang',
    label: 'Resume, Pulang & TTD DPJP',
    shortLabel: 'Resume & TTD',
    description: 'Resume medis, status pulang & tanda tangan DPJP',
    tupoksi: 'dokter',
    category: 'Medis',
    conditional: false,
  },
  {
    id: 'informed_consent',
    label: 'Persetujuan Tindakan',
    shortLabel: 'Informed Consent',
    description: 'Informed consent tertulis khusus tindakan invasif/operasi',
    tupoksi: 'dokter',
    category: 'Medis',
    conditional: true,
  },
] as const;

export interface KlpcmUnitOption {
  id: string;
  nama: string;
  layanan: KlpcmServiceType;
}

export const KLPCM_RAJAL_UNITS: readonly KlpcmUnitOption[] = [
  { id: 'poli-umum', nama: 'Poli Umum', layanan: 'rajal' },
  { id: 'poli-penyakit-dalam', nama: 'Poli Penyakit Dalam', layanan: 'rajal' },
  { id: 'poli-bedah', nama: 'Poli Bedah', layanan: 'rajal' },
  { id: 'poli-anak', nama: 'Poli Anak', layanan: 'rajal' },
  { id: 'poli-obgyn', nama: 'Poli Obgyn', layanan: 'rajal' },
  { id: 'poli-dots', nama: 'Poli Dots', layanan: 'rajal' },
  { id: 'poli-gigi', nama: 'Poli Gigi', layanan: 'rajal' },
  { id: 'poli-mcu', nama: 'Poli MCU', layanan: 'rajal' },
  { id: 'poli-vaksin-internasional', nama: 'Poli Vaksin Internasional', layanan: 'rajal' },
  { id: 'poli-syaraf', nama: 'Poli Syaraf', layanan: 'rajal' },
  { id: 'poli-arafah', nama: 'Poli Arafah', layanan: 'rajal' },
  { id: 'poli-mow-mop', nama: 'Poli MOW/MOP', layanan: 'rajal' },
] as const;

export const KLPCM_IGD_UNIT: KlpcmUnitOption = {
  id: 'unit-igd',
  nama: 'IGD',
  layanan: 'igd',
};

export interface ChecklistItem {
  id: string;
  label: string;
  category: 'Medis' | 'Keperawatan' | 'Administrasi';
  tupoksi?: KlpcmTupoksi;
  completed: boolean;
  required: boolean;
}

export interface ExtraNote {
  id: string;
  text: string;
  author: string;
  createdAt: string;
}

export interface MedicalRecordFile {
  id: string;
  noRM: string;
  namaPasien: string;
  usia: number;
  jenisKelamin: 'L' | 'P';
  layanan?: KlpcmServiceType;
  ruangId: string;
  unitNama?: string;
  dpjpId: string;
  namaDokter?: string;
  tglMasuk: string; // YYYY-MM-DD
  tglPulang: string; // YYYY-MM-DD
  tglKembaliRM: string; // YYYY-MM-DD
  diagnosaKode: string; // ICD-10 e.g. I21.9
  diagnosaNama: string;
  statusPenyakit?: 'Baru' | 'Lama';
  checklist: ChecklistItem[];
  status: RecordStatus;
  petugasAssembling: string;
  catatanTambahan: ExtraNote[];
  updatedAt: string;
  simrsNoRawat?: string;
  simrsSynced?: boolean;
}

export function getRecordServiceType(rec: MedicalRecordFile): KlpcmServiceType {
  if (rec.layanan === 'ranap' || rec.layanan === 'rajal' || rec.layanan === 'igd') {
    return rec.layanan;
  }
  if (rec.ruangId === KLPCM_IGD_UNIT.id || rec.unitNama?.toUpperCase() === 'IGD') {
    return 'igd';
  }
  if (rec.ruangId.startsWith('poli-')) {
    return 'rajal';
  }
  return 'ranap';
}

export function getRecordServiceLabel(layanan: KlpcmServiceType): string {
  if (layanan === 'igd') return 'IGD';
  if (layanan === 'rajal') return 'Rawat Jalan';
  return 'Rawat Inap';
}

export function getRecordUnitName(
  rec: MedicalRecordFile,
  wardMap: ReadonlyMap<string, WardMaster>
): string {
  const fromWard = wardMap.get(rec.ruangId)?.nama;
  if (fromWard) return fromWard;
  const fromRajal = KLPCM_RAJAL_UNITS.find((u) => u.id === rec.ruangId)?.nama;
  if (fromRajal) return fromRajal;
  if (rec.ruangId === KLPCM_IGD_UNIT.id) return KLPCM_IGD_UNIT.nama;
  if (rec.unitNama && rec.unitNama.trim()) return rec.unitNama.trim();
  const fromSheet = getCensusSheetLabel(rec.ruangId);
  return fromSheet !== rec.ruangId ? fromSheet : rec.ruangId;
}

export const CENSUS_REPORT_SIRS_GROUPS: ReadonlyArray<{
  id: string;
  nama: string;
  kelas: string;
  wardIds: string[];
}> = [
  {
    id: 'sirs-umum',
    nama: 'UMUM',
    kelas: 'Aisyah, Fatimah, Usman Non-Isolasi & Khadijah',
    wardIds: [
      'ranap-aisyah-anak',
      'ranap-aisyah-dewasa',
      'ranap-aisyah',
      'ranap-fatimah',
      'ranap-usman',
      'ranap-khadijah-dewasa',
    ],
  },
  {
    id: 'sirs-icu',
    nama: 'ICU',
    kelas: 'ICU · Non Kelas',
    wardIds: ['ranap-icu'],
  },
  {
    id: 'sirs-hcu',
    nama: 'HCU',
    kelas: 'HCU · Non Kelas',
    wardIds: ['ranap-hcu'],
  },
  {
    id: 'sirs-picu',
    nama: 'PICU',
    kelas: 'PICU · Non Kelas',
    wardIds: ['ranap-picu'],
  },
  {
    id: 'sirs-perinatologi',
    nama: 'PERINATOLOGI',
    kelas: 'Ruang Bayi · Non Kelas',
    wardIds: ['ranap-khadijah-bayi'],
  },
  {
    id: 'sirs-isolasi',
    nama: 'ISOLASI',
    kelas: 'Ranap Usman Isolasi · Non Kelas',
    wardIds: ['ranap-usman-isolasi'],
  },
];

export const REPORTING_WARD_GROUPS: Record<
  string,
  { id: string; nama: string; kelas: string; childIds: string[] }
> = {
  'ranap-aisyah-anak': {
    id: 'ranap-aisyah',
    nama: 'Ranap Aisyah',
    kelas: 'Kelas I–III · Anak & Dewasa',
    childIds: ['ranap-aisyah', 'ranap-aisyah-anak', 'ranap-aisyah-dewasa'],
  },
  'ranap-aisyah-dewasa': {
    id: 'ranap-aisyah',
    nama: 'Ranap Aisyah',
    kelas: 'Kelas I–III · Anak & Dewasa',
    childIds: ['ranap-aisyah', 'ranap-aisyah-anak', 'ranap-aisyah-dewasa'],
  },
  'ranap-aisyah': {
    id: 'ranap-aisyah',
    nama: 'Ranap Aisyah',
    kelas: 'Kelas I–III · Anak & Dewasa',
    childIds: ['ranap-aisyah', 'ranap-aisyah-anak', 'ranap-aisyah-dewasa'],
  },
  'ranap-usman': {
    id: 'ranap-usman',
    nama: 'Ranap Usman',
    kelas: 'Kelas I–II, HCU & Isolasi',
    childIds: ['ranap-usman', 'ranap-usman-isolasi'],
  },
  'ranap-usman-isolasi': {
    id: 'ranap-usman',
    nama: 'Ranap Usman',
    kelas: 'Kelas I–II, HCU & Isolasi',
    childIds: ['ranap-usman', 'ranap-usman-isolasi'],
  },
  'ranap-icu': {
    id: 'ranap-icu',
    nama: 'ICU',
    kelas: 'ICU, HCU & PICU · Non Kelas',
    childIds: ['ranap-icu', 'ranap-hcu', 'ranap-picu'],
  },
  'ranap-hcu': {
    id: 'ranap-icu',
    nama: 'ICU',
    kelas: 'ICU, HCU & PICU · Non Kelas',
    childIds: ['ranap-icu', 'ranap-hcu', 'ranap-picu'],
  },
  'ranap-picu': {
    id: 'ranap-icu',
    nama: 'ICU',
    kelas: 'ICU, HCU & PICU · Non Kelas',
    childIds: ['ranap-icu', 'ranap-hcu', 'ranap-picu'],
  },
};

/** Maps granular Sensus Harian room IDs (`ranap-aisyah-anak`, `ranap-aisyah-dewasa`, `ranap-usman-isolasi`) into consolidated reporting room IDs (`ranap-aisyah`, `ranap-usman`). */
export function resolveReportingWardId(ruangId: string): string {
  return REPORTING_WARD_GROUPS[ruangId]?.id ?? ruangId;
}

/** Returns all underlying Sensus Harian room IDs belonging to a consolidated reporting ward ID. */
export function expandReportingWardChildIds(reportingWardId: string): string[] {
  return REPORTING_WARD_GROUPS[reportingWardId]?.childIds ?? [reportingWardId];
}

/** Consolidates granular Sensus Harian wards into 6 reporting wards (merging Ranap Aisyah and Ranap Usman). */
export function consolidateWardsForReporting(wards: WardMaster[]): WardMaster[] {
  const merged = new Map<string, WardMaster>();
  for (const w of wards) {
    const group = REPORTING_WARD_GROUPS[w.id];
    const targetId = group?.id ?? w.id;
    const existing = merged.get(targetId);
    if (existing) {
      existing.jumlahTT += Math.max(0, w.jumlahTT);
    } else {
      merged.set(targetId, {
        id: targetId,
        nama: group?.nama ?? w.nama,
        kelas: group?.kelas ?? w.kelas,
        jumlahTT: Math.max(0, w.jumlahTT),
      });
    }
  }
  return Array.from(merged.values());
}

/** Resolves display unit name using consolidated inpatient rooms (Ranap Aisyah, Ranap Usman). Preserves raw `getRecordUnitName` for OPTIMUS. */
export function getReportingRecordUnitName(
  rec: MedicalRecordFile,
  wardMap: ReadonlyMap<string, WardMaster>
): string {
  const group = REPORTING_WARD_GROUPS[rec.ruangId];
  if (group) return group.nama;
  return getRecordUnitName(rec, wardMap);
}

export function getRecordDoctorName(
  rec: MedicalRecordFile,
  doctorMap: ReadonlyMap<string, DoctorMaster>
): string {
  const fromMaster = doctorMap.get(rec.dpjpId)?.nama;
  if (fromMaster) return fromMaster;
  if (rec.namaDokter && rec.namaDokter.trim()) return rec.namaDokter.trim();
  return rec.dpjpId || 'Dokter Belum Tercatat';
}

export interface DailyCensusEntry {
  id: string;
  tanggal: string; // YYYY-MM-DD
  ruangId: string;
  pasienAwal: number;
  pasienMasuk: number;
  pasienPindahan: number;
  pasienDipindahkan: number;
  keluarHidup: number;
  meninggalKurang48: number;
  meninggalLebih48: number;
  lamaDirawat: number;
  petugasInput: string;
}

export interface WardMaster {
  id: string;
  nama: string;
  kelas: string;
  jumlahTT: number;
}

export interface DoctorMaster {
  id: string;
  nama: string;
  spesialisasi: string;
  avatarKey: AvatarKey;
}

export interface StaffMember {
  id: string;
  nama: string;
  jabatan: string;
  role: 'Ka. Unit RM' | 'Koordinator RM' | 'Petugas Assembling' | 'Petugas Pelaporan';
  avatarKey: AvatarKey;
}

export interface ActivityLogItem {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
}

export const OUTPATIENT_POLI_OPTIONS = [
  'Poli Umum',
  'Poli Penyakit Dalam',
  'Poli Bedah',
  'Poli Anak',
  'Poli Obgyn',
  'Poli Dots',
  'Poli Gigi',
  'Poli KIA',
  'Poli Geriatri',
  'Poli Saraf',
  'Poli Arafah',
  'Medical Check Up (MCU)',
  'Medical Check Up Covid (MCU)',
  'Medical Check Up Vaksin Internasional',
  'Emergency Kebidanan (EK)',
  'Rawat Jalan',
  'Laboratorium',
  'Radiologi',
  'MOW / MOP',
  'Iterasi Obat',
  'Kesehatan Lingkungan',
  'IGD',
] as const;

export type OutpatientPoli = (typeof OUTPATIENT_POLI_OPTIONS)[number];

const EXPEDITION_POLI_ALIASES: Record<string, OutpatientPoli> = {
  'poli mcu': 'Medical Check Up (MCU)',
  'poli syaraf': 'Poli Saraf',
  'poli vaksin internasional': 'Medical Check Up Vaksin Internasional',
  'poli kia': 'Poli KIA',
  'poli dots': 'Poli Dots',
  'mow / mop': 'MOW / MOP',
  'mow/mop': 'MOW / MOP',
  'emergency kebidanan (ek)': 'Emergency Kebidanan (EK)',
  'medical check up (mcu)': 'Medical Check Up (MCU)',
  'medical check up covid (mcu)': 'Medical Check Up Covid (MCU)',
  'medical check up vaksin internasional': 'Medical Check Up Vaksin Internasional',
  igd: 'IGD',
};

const EXPEDITION_POLI_BY_LOWER = new Map<string, OutpatientPoli>(
  OUTPATIENT_POLI_OPTIONS.map((p) => [p.toLowerCase(), p])
);

/**
 * Normalizes legacy or differently cased outpatient poli labels into canonical `OUTPATIENT_POLI_OPTIONS`.
 */
export function normalizeExpeditionPoliName(raw?: string | null): OutpatientPoli | '' {
  const cleaned = (raw ?? '').trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  const alias = EXPEDITION_POLI_ALIASES[lower];
  if (alias) return alias;
  return EXPEDITION_POLI_BY_LOWER.get(lower) ?? '';
}

export const OUTPATIENT_JAMINAN_OPTIONS = [
  'BPJS',
  'Tunai',
  'KTP/KK',
  'Jaminan Kesehatan THL',
  'BPJS Ketenagakerjaan',
  'Asuransi Jasa Raharja',
  'Jasa Raharja',
  'MCU Haji',
  'MCU',
  'BANKESDA',
  'BANKESOS',
  'Jaminan',
  'Program Nasional TCM',
  'Sinergi Provinsi Jabar',
] as const;

export type OutpatientJaminan = (typeof OUTPATIENT_JAMINAN_OPTIONS)[number];

export interface OutpatientExpeditionRow {
  id: string;
  tanggal: string; // YYYY-MM-DD
  namaPoli: OutpatientPoli | '';
  noRM: string;
  namaPasien: string;
  jaminan: OutpatientJaminan | '';
  jamPenyediaanRM: string; // HH:MM
  keterangan: string;
  pengembalian: boolean;
  petugasInput: string;
  simrsNoRawat?: string;
  simrsSynced?: boolean;
}

export type VisitReportSheetTab =
  | 'kunjungan_rajal_ranap'
  | 'kota_luar_kota'
  | 'ktp_kk'
  | 'pasien_meninggal';

export type CensusReportSheetTab =
  | 'rekap_sensus'
  | 'rl31_indikator'
  | 'rekap_smf';

export type SmfCategoryId =
  | 'penyakit_dalam'
  | 'bedah'
  | 'saraf'
  | 'anak'
  | 'obgyn'
  | 'umum_lainnya';

export interface SmfCensusRow {
  no: number;
  smfId: SmfCategoryId;
  label: string;
  doctors: string[];
  pasienAwal: number;
  pasienMasuk: number;
  keluarHidup: number;
  matiKurang48: number;
  matiLebih48: number;
  pasienMati: number;
  keluarHidupDanMati: number;
  hariPerawatan: number;
  lamaDirawat: number;
  masukKeluarHariSama: number;
  pasienSisa: number;
  alos: number | null; // hari
  ndr: number | null; // ‰ (per 1000 keluar)
  gdr: number | null; // ‰ (per 1000 keluar)
}

export interface SmfCensusReportPayload {
  startDate: string;
  endDate: string;
  periodDays: number;
  periodLabel: string;
  bannerLabel: string;
  source: 'simrs' | 'cache' | 'local';
  offline?: boolean;
  fromCache?: boolean;
  generatedAt: string;
  recordedDatesCount: number;
  rows: SmfCensusRow[];
  totals: {
    pasienAwal: number;
    pasienMasuk: number;
    keluarHidup: number;
    matiKurang48: number;
    matiLebih48: number;
    pasienMati: number;
    keluarHidupDanMati: number;
    hariPerawatan: number;
    lamaDirawat: number;
    masukKeluarHariSama: number;
    pasienSisa: number;
    alos: number | null;
    ndr: number | null;
    gdr: number | null;
  };
}

export type Rl31ServiceCategory =
  | 'non_intensif'
  | 'icu'
  | 'nicu'
  | 'picu'
  | 'intensif_lainnya';

export interface Rl31ServiceCategoryRow {
  no: number;
  category: Rl31ServiceCategory;
  label: string;
  description: string;
  jumlahTT: number;
  hariPerawatan: number;
  lamaDirawat: number;
  keluarHidup: number;
  matiKurang48: number;
  matiLebih48: number;
  pasienMati: number;
  keluarHidupDanMati: number;
  pasienAwal: number;
  pasienMasuk: number;
  pasienPindahan: number;
  pasienDipindahkan: number;
  pasienSisa: number;
  masukKeluarHariSama: number;
  bor: number | null; // %
  alos: number | null; // hari
  bto: number | null; // kali
  toi: number | null; // hari
  ndr: number | null; // ‰ (per 1000 keluar)
  gdr: number | null; // ‰ (per 1000 keluar)
  includedRooms?: string[];
}

export interface Rl31AverageRow {
  no: 77;
  label: 'Rata-rata';
  bor: number | null;
  alos: number | null;
  bto: number | null;
  toi: number | null;
  ndr: number | null;
  gdr: number | null;
  filledCounts: {
    bor: number;
    alos: number;
    bto: number;
    toi: number;
    ndr: number;
    gdr: number;
  };
}

export interface Rl31ReportPayload {
  startDate: string;
  endDate: string;
  periodDays: number;
  periodLabel: string;
  bannerLabel: string;
  source: 'simrs' | 'cache' | 'local';
  offline?: boolean;
  fromCache?: boolean;
  generatedAt: string;
  recordedDatesCount: number;
  totalTT: number;
  rows: Rl31ServiceCategoryRow[];
  average: Rl31AverageRow;
}

export type KtpKkServiceFilter = 'all' | 'ranap' | 'rajal';

export interface SimrsKtpKkPatientRow {
  noRawat: string;
  noRM: string;
  namaPasien: string;
  alamat: string;
  layanan: 'ranap' | 'rajal';
  tglMasuk: string;
  jamMasuk: string;
  tglKeluar: string;
  jamKeluar: string;
  totalBiaya: number;
  lamaRawat: number | null;
  diagnosaKode?: string;
  diagnosaNama?: string;
  diagnosa?: string;
  namaDpjp: string;
  unitNama?: string;
  statusPulang?: string;
}

export interface SimrsKtpKkReportPayload {
  startDate: string;
  endDate: string;
  periodLabel: string;
  source: 'simrs' | 'cache';
  offline?: boolean;
  fromCache?: boolean;
  generatedAt: string;
  rows: SimrsKtpKkPatientRow[];
}

export type DeceasedServiceFilter = 'all' | 'ranap' | 'rajal';

export interface SimrsDeceasedPatientRow {
  noRawat: string;
  noRM: string;
  namaPasien: string;
  alamat: string;
  layanan: 'ranap' | 'rajal';
  isIgd?: boolean;
  tglMasuk: string;
  jamMasuk: string;
  tglKeluar: string;
  jamKeluar: string;
  tglMeninggal?: string;
  jamMeninggalSimrs?: string;
  tempatMeninggal?: string;
  totalBiaya: number;
  lamaRawat: number | null;
  diagnosaKode?: string;
  diagnosaNama?: string;
  diagnosa?: string;
  namaDpjp: string;
  unitNama?: string;
  statusPulang?: string;
}

export interface SimrsDeceasedReportPayload {
  startDate: string;
  endDate: string;
  periodLabel: string;
  source: 'simrs' | 'cache';
  offline?: boolean;
  fromCache?: boolean;
  generatedAt: string;
  rows: SimrsDeceasedPatientRow[];
}

export interface VisitReportCountsRow {
  id: string;
  no: number;
  label: string;
  group: 'rajal' | 'ranap';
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
  lakiLaki: number;
  perempuan: number;
  lama: number;
  baru: number;
}

export interface CityVisitMonthRow {
  id: string;
  no: number;
  bulan: string;
  dalamKotaL: number;
  dalamKotaP: number;
  luarKotaL: number;
  luarKotaP: number;
}

export interface HospitalVisitReportsData {
  kunjunganBulanLabel: string;
  kunjunganRows: VisitReportCountsRow[];
  kotaLuarKotaYear: number;
  kotaLuarKotaRows: CityVisitMonthRow[];
}

export interface MedikaStoreState {
  records: MedicalRecordFile[];
  deletedSimrsNoRawat?: string[];
  census: DailyCensusEntry[];
  censusSheets: DailyCensusSheet[];
  expeditionRows: OutpatientExpeditionRow[];
  visitReports: HospitalVisitReportsData;
  manualVisitReportRowKeys?: string[];
  manualCityVisitKeys?: string[];
  ktpKkKeterangan?: Record<string, string>;
  deceasedJamMeninggal?: Record<string, string>;
  deceasedKeterangan?: Record<string, string>;
  optimusBundles?: Record<string, OptimusRekamMedisBundle>;
  wards: WardMaster[];
  doctors: DoctorMaster[];
  staff: StaffMember[];
  activeStaffId: string;
  activityLog: ActivityLogItem[];
}

export type ActiveTab =
  | 'ringkasan'
  | 'assembling'
  | 'sensus'
  | 'ekspedisi'
  | 'laporan'
  | 'pengaturan';

export type SensusSubTab = 'harian' | 'laporan';
export type KlpcmSubTab = 'monitoring' | 'optimus';
export type LaporanSubTab = 'kunjungan' | 'penyakit';

export type TopDiseaseCategory = 'ranap' | 'rl52' | 'rl53' | 'kematian';

export interface TopDiseaseRow {
  rank: number;
  kodeIcd10: string;
  namaPenyakit: string;
  lakiLaki: number;
  perempuan: number;
  kasusBaru: number;
  kasusLama: number;
  totalKasus: number;
  persentase: number;
  baruLakiLaki?: number;
  baruPerempuan?: number;
  matiLakiLaki?: number;
  matiPerempuan?: number;
  matiTotal?: number;
}

export interface TopDiseasesCategorySummary {
  category: TopDiseaseCategory;
  rows: TopDiseaseRow[];
  totalCasesInCategory: number;
}

export interface TopDiseaseRoomSummary {
  roomId: string;
  roomName: string;
  totalCases: number;
  rows: TopDiseaseRow[];
}

export const TOP_DISEASE_RANAP_ROOMS: ReadonlyArray<{ id: string; nama: string }> = [
  { id: 'ranap-aisyah', nama: 'Ranap Aisyah' },
  { id: 'ranap-fatimah', nama: 'Ranap Fatimah' },
  { id: 'ranap-usman', nama: 'Ranap Usman' },
  { id: 'ranap-khadijah-dewasa', nama: 'Ranap Khadijah' },
  { id: 'ranap-khadijah-bayi', nama: 'Ruang Perinatologi' },
  { id: 'ranap-icu', nama: 'ICU' },
];

export interface TopDiseasesReportPayload {
  startDate: string;
  endDate: string;
  periodLabel: string;
  source: 'simrs' | 'local_cache';
  generatedAt: string;
  offline?: boolean;
  fromCache?: boolean;
  cacheFallbackFromPeriod?: boolean;
  categories: Record<TopDiseaseCategory, TopDiseasesCategorySummary>;
  ranapRooms?: TopDiseaseRoomSummary[];
}

export type OptimusTriState = '' | '1' | '0' | 'TD';
export type OptimusBinaryState = '' | '1' | '0';

export interface OptimusReviewPulangRow {
  id: string;
  no_rm: string;
  ruangan: string;
  dpjp: string;
  keterangan: string;
  tgl_masuk: OptimusTriState;
  tgl_keluar_meninggal: OptimusTriState;
  ruang_rawat_terakhir: OptimusTriState;
  diagnosa_waktu_masuk: OptimusTriState;
  alasan_dirawat: OptimusTriState;
  ringkasan_riwayat: OptimusTriState;
  pem_fisik: OptimusTriState;
  pem_penunjang_lab: OptimusTriState;
  pem_penunjang_rad: OptimusTriState;
  terapi_selama_rs: OptimusTriState;
  perkembangan_perawatan: OptimusTriState;
  alergi_obat: OptimusTriState;
  diagnosa_utama: OptimusTriState;
  diagnosa_sekunder: OptimusTriState;
  tindakan_prosedur: OptimusTriState;
  kondisi_waktu_keluar: OptimusTriState;
  pengobatan_dilanjutkan: OptimusTriState;
  tanggal_kontrol: OptimusTriState;
  terapi_pulang: OptimusTriState;
  edukasi_tindak_lanjut: OptimusTriState;
  tindakan_kedaruratan: OptimusTriState;
  autentikasi_pasien_nama: OptimusTriState;
  autentikasi_pasien_ttd: OptimusTriState;
  tanggal_ttd: OptimusTriState;
  autentikasi_dpjp_nama: OptimusTriState;
  autentikasi_dpjp_ttd: OptimusTriState;
}

export interface OptimusReviewRmRow {
  id: string;
  no_rm: string;
  ruangan: string;
  dpjp: string;
  keterangan: string;
  pengembalian_24_jam: OptimusTriState;
  pengembalian_lebih_24_jam: OptimusTriState;
  pengkajian_keperawatan_nama: OptimusTriState;
  asesmen_medis_identitas: OptimusTriState;
  asesmen_medis_tanggal: OptimusTriState;
  asesmen_medis_diagnosa: OptimusTriState;
  asesmen_medis_ttd: OptimusTriState;
  unsur_nyeri_awal: OptimusTriState;
  unsur_nyeri_ulang: OptimusTriState;
  unsur_nyeri_tata_laksana: OptimusTriState;
  unsur_jatuh_awal: OptimusTriState;
  unsur_jatuh_ulang: OptimusTriState;
  unsur_cppt: OptimusTriState;
  unsur_verifikasi_dpjp: OptimusTriState;
  unsur_kelengkapan_tanggal: OptimusTriState;
  unsur_kelengkapan_jam: OptimusTriState;
  unsur_rekonsiliasi_obat: OptimusTriState;
  unsur_keterbacaan_tulisan: OptimusTriState;
  unsur_komunikasi_sbar: OptimusTriState;
  unsur_singkatan: OptimusTriState;
  unsur_simbol: OptimusTriState;
  ic_ttd_pemberi: OptimusTriState;
  ic_ttd_penerima: OptimusTriState;
  gc_ttd_pemberi: OptimusTriState;
  gc_ttd_penerima: OptimusTriState;
}

export interface OptimusKelengkapan24Row {
  id: string;
  tanggal: string; // YYYY-MM-DD
  nama_pasien: string;
  no_rm: string;
  ruangan?: string;
  c1_identitas: OptimusBinaryState;
  c2_riwayat: OptimusBinaryState;
  c3_resume: OptimusBinaryState;
  c4_instruksi: OptimusBinaryState;
  c5_kembali_24j: OptimusBinaryState;
  c6_kembali_lebih_24j: OptimusBinaryState;
  total: 0 | 1;
  keterangan: string;
}

export interface OptimusRekamMedisBundle {
  periodKey: string; // YYYY-MM
  keterangan: string;
  review_pulang: OptimusReviewPulangRow[];
  review_rm: OptimusReviewRmRow[];
  kelengkapan_24jam: OptimusKelengkapan24Row[];
  penyediaan_rm_rajal: string; // HH:MM:SS e.g. '00:02:00'
  penyediaan_rm_ranap: string; // HH:MM:SS e.g. '00:03:00'
  hasil_analisis: string;
  rekomendasi?: string;
  tindak_lanjut?: string;
  remoteRecordId?: string;
  lastPulledAt?: string;
  lastPushedAt?: string;
  updatedAt?: string;
  manualRowIds?: string[];
  dismissedRowIds?: string[];
}

export type CensusReportPeriodType = 'bulanan' | 'triwulan' | 'semester' | 'tahunan';

export interface CensusReportPeriodSelection {
  type: CensusReportPeriodType;
  year: number;
  month: number; // 1..12 (used when type === 'bulanan')
  quarter: 1 | 2 | 3 | 4; // used when type === 'triwulan'
  semester: 1 | 2; // used when type === 'semester'
}

export type SimrsConnectionMode = 'rs_lan' | 'local_xampp';

export interface SimrsSyncStatus {
  mode: SimrsConnectionMode;
  connected: boolean;
  authenticated: boolean;
  pendingVerification?: boolean;
  username?: string;
  officerName?: string;
  sourceLabel: string;
  lastSyncAt?: string;
  lastError?: string;
  latencyMs?: number;
  pendingOutboxCount: number;
}

export type SimrsMutationType =
  | 'update_jaminan'
  | 'update_diagnosa_pulang'
  | 'update_mutasi_berkas';

export interface SimrsPendingMutation {
  id: string;
  type: SimrsMutationType;
  noRawat: string;
  noRM?: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
  label: string;
  payload: {
    kdPj?: string;
    paymentLabel?: string;
    diagnosaKeluar?: string;
    caraPulang?: CensusDischargeWay;
    kdKamar?: string;
    tglMasuk?: string;
    jamMasuk?: string;
    pengembalian?: boolean;
    jamPenyediaanRM?: string;
    tanggal?: string;
    tglKembaliRM?: string;
  };
}

// ---------------------------------------------------------------------------
// SIMRS RME Automated KLPCM Audit & Status Data RME Types
// ---------------------------------------------------------------------------

export type RmeServiceScope = 'all' | 'ranap' | 'rajal' | 'igd';
export type RmeDateBasis = 'tgl_keluar' | 'tgl_masuk';
export type RmeVisitCategory = 'Semua' | 'Baru-Baru' | 'Lama-Baru' | 'Lama-Lama';

export interface RmePatientAuditRow {
  noRawat: string;
  noRM: string;
  namaPasien: string;
  jenisKelamin: 'L' | 'P';
  umurText: string;
  layanan: KlpcmServiceType;
  kdUnit: string;
  nmUnitSimrs: string;
  reportingUnitId: string;
  reportingUnitNama: string;
  kdKamar?: string;
  kelas?: string;
  tglMasuk: string;
  jamMasuk: string;
  tglPulang: string;
  tglKembaliRM?: string;
  statusPulang: string;
  kategori: RmeVisitCategory;
  kdPj: string;
  penjamin: string;
  dpjp: string;
  diagnosaKode: string;
  diagnosaNama: string;
  filledCount: number;
  totalMandatory: number;
  missingCount: number;
  completenessPct: number;
  isComplete: boolean;
  missingDocNames: string[];
  filledDocNames: string[];
}

export interface RmeServiceSummary {
  totalBerkas: number;
  lengkapCount: number;
  klpcmCount: number;
  lengkapPct: number;
  klpcmPct: number;
  avgCompletenessPct: number;
  filledDocsTotal: number;
  mandatoryDocsTotal: number;
  missingDocsTotal: number;
  docsFilledPct: number;
  docsMissingPct: number;
}

export interface RmeRecapUnitRow {
  layanan: KlpcmServiceType;
  unitId: string;
  unitNama: string;
  totalBerkas: number;
  lengkapCount: number;
  klpcmCount: number;
  lengkapPct: number;
  klpcmPct: number;
  avgCompletenessPct: number;
  onTimeRate: number | null;
}

export interface RmeRecapDoctorRow {
  namaDokter: string;
  totalBerkas: number;
  lengkapCount: number;
  klpcmCount: number;
  lengkapPct: number;
  klpcmPct: number;
  avgCompletenessPct: number;
}

export interface RmeRecapDocumentRow {
  nmDokumen: string;
  jenisRawat: 'Ranap' | 'Ralan' | 'IGD';
  totalWajib: number;
  terisiCount: number;
  belumCount: number;
  kepatuhanPct: number;
  klpcmPct: number;
}

export interface RmeRecapPenjaminRow {
  kdPj: string;
  penjamin: string;
  totalBerkas: number;
  lengkapCount: number;
  klpcmCount: number;
  lengkapPct: number;
  klpcmPct: number;
  avgCompletenessPct: number;
}

export interface RmeMonthlyTrendPoint {
  periodKey: string; // YYYY-MM
  totalBerkas: number;
  lengkapCount: number;
  klpcmCount: number;
  lengkapPct: number | null;
  avgCompletenessPct: number | null;
  filledDocsTotal?: number;
  mandatoryDocsTotal?: number;
  docsFilledPct?: number | null;
}

export interface RmeAuditRecapPayload {
  startDate: string;
  endDate: string;
  dateBasis: RmeDateBasis;
  syncedAt: string;
  offline: boolean;
  fromCache?: boolean;
  cacheFallbackFromPeriod?: boolean;
  kpis: {
    totalBerkas: number;
    lengkapCount: number;
    klpcmCount: number;
    lengkapPct: number;
    klpcmPct: number;
    avgCompletenessPct: number;
    filledDocsTotal: number;
    mandatoryDocsTotal: number;
    missingDocsTotal: number;
    docsFilledPct: number;
    docsMissingPct: number;
    standarMutuTercapai: boolean;
    onTimeRate: number | null;
    avgReturnDays: number | null;
    byService: {
      ranap: RmeServiceSummary;
      rajal: RmeServiceSummary;
      igd: RmeServiceSummary;
    };
  };
  patients: RmePatientAuditRow[];
  byUnit: RmeRecapUnitRow[];
  byDoctor: RmeRecapDoctorRow[];
  byDocument: RmeRecapDocumentRow[];
  byPenjamin: RmeRecapPenjaminRow[];
  monthlyTrend?: RmeMonthlyTrendPoint[];
}

export interface RmePatientDetailItem {
  id: string;
  nmDokumen: string;
  statusText: string;
  isMandatory: boolean;
  isFilled: boolean;
  previewKey: string;
  matchedTables: string[];
  prioritasText?: string;
}

export interface RmePatientDetailPayload {
  noRawat: string;
  layanan: KlpcmServiceType;
  header: {
    noRawat: string;
    noRM: string;
    namaPasien: string;
    jenisKelaminLabel: string;
    umurText: string;
    tglMasukLabel: string;
    ruangAtauPoliLabel: string;
    kamarKelasLabel?: string;
    statusPulangLabel: string;
    statusPulangTone: 'blue' | 'green' | 'orange' | 'red' | 'amber' | 'slate';
    dpjpUtama: string;
    penjamin: string;
    kdPj: string;
    statusPasienRs?: 'PASIEN BARU' | 'PASIEN LAMA';
    statusKunjungan?: 'KUNJUNGAN BARU' | 'KUNJUNGAN LAMA';
    kategoriLabel?: string;
  };
  summary: {
    filledCount: number;
    totalMandatory: number;
    missingCount: number;
    completenessPct: number;
    isComplete: boolean;
    hasMapping: boolean;
  };
  missingMandatory: RmePatientDetailItem[];
  filledMandatory: RmePatientDetailItem[];
  supportingDocs: RmePatientDetailItem[];
  verificationMessage: string;
  loadedAt: string;
  offline?: boolean;
  fromCache?: boolean;
}

export interface RmePreviewSection {
  heading: string;
  type: 'kv' | 'table';
  rows?: Array<{
    label: string;
    value: string;
    badgeTone?: 'green' | 'blue' | 'red' | 'amber' | 'slate';
  }>;
  columns?: string[];
  tableRows?: string[][];
}

export interface RmeDocumentPreviewPayload {
  noRawat: string;
  previewKey: string;
  title: string;
  subtitle?: string;
  recordCount: number;
  sections: RmePreviewSection[];
}



