import {
  KLPCM_ELEMENTS_META,
  type ChecklistItem,
  type DoctorMaster,
  type HospitalVisitReportsData,
  type MedikaStoreState,
  type StaffMember,
  type VisitReportCountsRow,
  type WardMaster,
} from './rm-types';
import { getLocalCurrentMonthYear, MONTH_NAMES_ID } from './rm-calculations';

export function createDefaultChecklist(
  flags?: Partial<Record<string, boolean>>
): ChecklistItem[] {
  return [
    {
      id: 'resume_medis',
      label: 'Resume Medis',
      category: 'Medis',
      completed: flags?.resume_medis ?? true,
      required: true,
    },
    {
      id: 'asesmen_awal',
      label: 'Asesmen Awal Medis',
      category: 'Medis',
      completed: flags?.asesmen_awal ?? true,
      required: true,
    },
    {
      id: 'cppt_ttd',
      label: 'CPPT & TTD DPJP',
      category: 'Medis',
      completed: flags?.cppt_ttd ?? false,
      required: true,
    },
    {
      id: 'informed_consent',
      label: 'Informed Consent',
      category: 'Administrasi',
      completed: flags?.informed_consent ?? true,
      required: true,
    },
    {
      id: 'ringkasan_masuk',
      label: 'Ringkasan Masuk Keluar',
      category: 'Administrasi',
      completed: flags?.ringkasan_masuk ?? true,
      required: true,
    },
    {
      id: 'asuhan_keperawatan',
      label: 'Catatan Keperawatan',
      category: 'Keperawatan',
      completed: flags?.asuhan_keperawatan ?? true,
      required: true,
    },
  ];
}

/**
 * Builds the 3-Tupoksi KLPCM checklist (8 core elements + 1 conditional Informed Consent).
 * Set `defaultCompleted: true` for exception-based ("uncheck only what is missing") audit workflows.
 */
export function createKlpcmChecklist(
  flags?: Partial<Record<string, boolean>>,
  options?: { hasInvasiveAction?: boolean; defaultCompleted?: boolean }
): ChecklistItem[] {
  const hasInvasiveAction = Boolean(options?.hasInvasiveAction);
  const defaultCompleted = Boolean(options?.defaultCompleted);
  return KLPCM_ELEMENTS_META.map((meta) => {
    const explicit = flags?.[meta.id];
    const completed =
      typeof explicit === 'boolean'
        ? explicit
        : meta.conditional
          ? hasInvasiveAction && defaultCompleted
          : defaultCompleted;
    return {
      id: meta.id,
      label: meta.label,
      category: meta.category,
      tupoksi: meta.tupoksi,
      completed,
      required: meta.conditional ? hasInvasiveAction : true,
    };
  });
}

export const RSUD_WARDS_MASTER: WardMaster[] = [
  { id: 'ranap-aisyah', nama: 'Ranap Aisyah', kelas: 'Kelas I–III · Anak & Dewasa', jumlahTT: 14 },
  { id: 'ranap-fatimah', nama: 'Ranap Fatimah', kelas: 'Kelas I–III', jumlahTT: 12 },
  { id: 'ranap-usman', nama: 'Ranap Usman', kelas: 'Kelas I–II', jumlahTT: 10 },
  { id: 'ranap-usman-isolasi', nama: 'Ranap Usman Isolasi', kelas: 'Isolasi · Non Kelas', jumlahTT: 6 },
  { id: 'ranap-khadijah-dewasa', nama: 'Ranap Khadijah', kelas: 'Kelas I–III', jumlahTT: 4 },
  { id: 'ranap-khadijah-bayi', nama: 'Ruang Perinatologi', kelas: 'Perinatologi · Non Kelas', jumlahTT: 1 },
  { id: 'ranap-icu', nama: 'ICU', kelas: 'ICU · Non Kelas', jumlahTT: 4 },
  { id: 'ranap-hcu', nama: 'HCU', kelas: 'HCU · Non Kelas', jumlahTT: 1 },
  { id: 'ranap-picu', nama: 'PICU', kelas: 'PICU · Non Kelas', jumlahTT: 1 },
];

export const RSUD_DOCTORS_MASTER: DoctorMaster[] = [
  {
    id: 'doc-hijrah',
    nama: 'dr. Hijrah Saputra WR, Sp.PD',
    spesialisasi: 'Penyakit Dalam',
    avatarKey: 'doctor_hijrah',
  },
  {
    id: 'doc-niko',
    nama: 'dr. Niko Adhi Husni, Sp.PD., M.Kes., FINASIM',
    spesialisasi: 'Penyakit Dalam',
    avatarKey: 'doctor_niko',
  },
  {
    id: 'doc-dhyniek',
    nama: 'dr. Dhyniek Nurul F.L.A., Sp.A',
    spesialisasi: 'Kesehatan Anak',
    avatarKey: 'doctor_dhyniek',
  },
  {
    id: 'doc-ferry',
    nama: 'dr. Ferry Sudarsono, Sp.B',
    spesialisasi: 'Bedah',
    avatarKey: 'doctor_ferry',
  },
  {
    id: 'doc-haris',
    nama: 'dr. Haris Nur, Sp.N',
    spesialisasi: 'Neurologi (Syaraf)',
    avatarKey: 'doctor_haris',
  },
  {
    id: 'doc-billy',
    nama: 'dr. Billy Nusa Anggara T., Sp.OG',
    spesialisasi: 'Obstetri & Ginekologi',
    avatarKey: 'doctor_billy',
  },
  {
    id: 'doc-muthiah',
    nama: 'dr. Muthiah Nurul Izzah, Sp.OG',
    spesialisasi: 'Obstetri & Ginekologi',
    avatarKey: 'doctor_muthiah',
  },
  {
    id: 'doc-asep',
    nama: 'dr. Asep Tajul Mutaqin, Sp.B',
    spesialisasi: 'Bedah',
    avatarKey: 'doctor_hendra',
  },
];

export const RSUD_STAFF_MASTER: StaffMember[] = [
  {
    id: 'staff-siti',
    nama: 'Siti Hindun, S.Tr',
    jabatan: 'Kepala Unit Rekam Medis',
    role: 'Ka. Unit RM',
    avatarKey: 'staff_rina',
  },
];

const VISIT_REPORT_TEMPLATE: Array<{
  id: string;
  no: number;
  label: string;
  group: 'rajal' | 'ranap';
}> = [
  { id: 'vj-1', no: 1, label: 'PENYAKIT DALAM', group: 'rajal' },
  { id: 'vj-2', no: 2, label: 'ANAK', group: 'rajal' },
  { id: 'vj-3', no: 3, label: 'BEDAH', group: 'rajal' },
  { id: 'vj-4', no: 4, label: 'OBGYN', group: 'rajal' },
  { id: 'vj-5', no: 5, label: 'GIGI', group: 'rajal' },
  { id: 'vj-6', no: 6, label: 'SARAF', group: 'rajal' },
  { id: 'vj-7', no: 7, label: 'UMUM', group: 'rajal' },
  { id: 'vj-8', no: 8, label: 'ARAFAH', group: 'rajal' },
  { id: 'vj-9', no: 9, label: 'DOTS', group: 'rajal' },
  { id: 'vj-10', no: 10, label: 'MCU', group: 'rajal' },
  { id: 'vj-11', no: 11, label: 'LABORATORIUM', group: 'rajal' },
  { id: 'vj-12', no: 12, label: 'RADIOLOGI', group: 'rajal' },
  { id: 'vj-13', no: 13, label: 'MCU VAKSIN', group: 'rajal' },
  { id: 'vj-14', no: 14, label: 'MOW/MOP', group: 'rajal' },
  { id: 'vj-15', no: 15, label: 'IGD', group: 'rajal' },
  { id: 'vi-1', no: 1, label: 'RAWAT INAP (TANGGAL MASUK)', group: 'ranap' },
  { id: 'vi-2', no: 2, label: 'RAWAT INAP (TANGGAL KELUAR)', group: 'ranap' },
];

export function createEmptyVisitReportsState(
  now: Date = new Date()
): HospitalVisitReportsData {
  const { year, upperMonthYearLabel } = getLocalCurrentMonthYear(now);
  const kunjunganRows: VisitReportCountsRow[] = VISIT_REPORT_TEMPLATE.map(
    (tpl) => ({
      ...tpl,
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
      lakiLaki: 0,
      perempuan: 0,
      lama: 0,
      baru: 0,
    })
  );

  const kotaLuarKotaRows = MONTH_NAMES_ID.map((name, idx) => ({
    id: `klk-${idx + 1}`,
    no: idx + 1,
    bulan: name.toUpperCase(),
    dalamKotaL: 0,
    dalamKotaP: 0,
    luarKotaL: 0,
    luarKotaP: 0,
  }));

  return {
    kunjunganBulanLabel: upperMonthYearLabel,
    kunjunganRows,
    kotaLuarKotaYear: year,
    kotaLuarKotaRows,
  };
}

export function createCleanInitialState(
  now: Date = new Date()
): MedikaStoreState {
  return {
    wards: RSUD_WARDS_MASTER.map((w) => ({ ...w })),
    doctors: RSUD_DOCTORS_MASTER.map((d) => ({ ...d })),
    staff: RSUD_STAFF_MASTER.map((s) => ({ ...s })),
    activeStaffId: 'staff-siti',
    records: [],
    census: [],
    censusSheets: [],
    expeditionRows: [],
    visitReports: createEmptyVisitReportsState(now),
    activityLog: [],
  };
}

export const INITIAL_MEDIKA_STATE: MedikaStoreState = createCleanInitialState();
