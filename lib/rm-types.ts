export type RecordStatus = 'belum_lengkap' | 'ke_dpjp' | 'lengkap';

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
export type CensusPayment = 'B' | 'K' | 'THL' | 'T' | '';
export type CensusDischargeWay = 'SEMBUH' | 'APS' | 'DIRUJUK' | '';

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
    id: 'group-aisyah',
    nama: 'Ranap Aisyah',
    sheets: [
      { id: 'ranap-aisyah-anak', label: 'Ranap Aisyah Anak', defaultTT: 4 },
      { id: 'ranap-aisyah-dewasa', label: 'Ranap Aisyah Dewasa', defaultTT: 12 },
    ],
  },
  {
    id: 'group-fatimah',
    nama: 'Ranap Fatimah',
    sheets: [{ id: 'ranap-fatimah', label: 'Ranap Fatimah', defaultTT: 16 }],
  },
  {
    id: 'group-khadijah',
    nama: 'Ranap Khadijah',
    sheets: [
      { id: 'ranap-khadijah-dewasa', label: 'Ranap Khadijah Dewasa', defaultTT: 12 },
      { id: 'ranap-khadijah-bayi', label: 'Ranap Khadijah Bayi', defaultTT: 10 },
    ],
  },
  {
    id: 'group-usman',
    nama: 'Ranap Usman',
    sheets: [
      { id: 'ranap-usman', label: 'Ranap Usman', defaultTT: 16 },
      {
        id: 'ranap-usman-isolasi',
        label: 'Ranap Usman Isolasi',
        defaultTT: 8,
      },
    ],
  },
  {
    id: 'group-icu',
    nama: 'ICU',
    sheets: [{ id: 'ranap-icu', label: 'ICU', defaultTT: 8 }],
  },
];

export function getCensusSheetLabel(sheetId: string): string {
  for (const group of CENSUS_WARD_GROUPS) {
    const found = group.sheets.find((s) => s.id === sheetId);
    if (found) return found.label;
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
  masuk: CensusMasukPatientRow[];
  keluar: CensusKeluarPatientRow[];
  pindahan: CensusMasukPatientRow[];
  dipindahkan: CensusDipindahkanPatientRow[];
  meninggalKurang48: CensusMeninggalPatientRow[];
  meninggalLebih48: CensusMeninggalPatientRow[];
}

export interface ChecklistItem {
  id: string;
  label: string;
  category: 'Medis' | 'Keperawatan' | 'Administrasi';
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
  ruangId: string;
  dpjpId: string;
  tglMasuk: string; // YYYY-MM-DD
  tglPulang: string; // YYYY-MM-DD
  tglKembaliRM: string; // YYYY-MM-DD
  diagnosaKode: string; // ICD-10 e.g. I21.9
  diagnosaNama: string;
  checklist: ChecklistItem[];
  status: RecordStatus;
  petugasAssembling: string;
  catatanTambahan: ExtraNote[];
  updatedAt: string;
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
  role: 'Koordinator RM' | 'Petugas Assembling' | 'Petugas Pelaporan';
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
  'Poli MCU',
  'Poli Vaksin Internasional',
  'Poli Syaraf',
  'Poli Arafah',
] as const;

export type OutpatientPoli = (typeof OUTPATIENT_POLI_OPTIONS)[number];

export const OUTPATIENT_JAMINAN_OPTIONS = [
  'KTP/KK',
  'Tunai',
  'BPJS',
  'BPJS Ketenagakerjaan',
  'Asuransi Jasa Raharja',
  'MCU Haji',
  'MCU',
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
}

export type VisitReportSheetTab = 'kunjungan_rajal_ranap' | 'kota_luar_kota';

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
  census: DailyCensusEntry[];
  censusSheets: DailyCensusSheet[];
  expeditionRows: OutpatientExpeditionRow[];
  visitReports: HospitalVisitReportsData;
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

export type CensusReportPeriodType = 'bulanan' | 'triwulan' | 'semester' | 'tahunan';

export interface CensusReportPeriodSelection {
  type: CensusReportPeriodType;
  year: number;
  month: number; // 1..12 (used when type === 'bulanan')
  quarter: 1 | 2 | 3 | 4; // used when type === 'triwulan'
  semester: 1 | 2; // used when type === 'semester'
}


