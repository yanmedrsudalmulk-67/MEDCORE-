import {
  getRecordDoctorName,
  getRecordUnitName,
  type DoctorMaster,
  type MedicalRecordFile,
  type OptimusBinaryState,
  type OptimusKelengkapan24Row,
  type OptimusRekamMedisBundle,
  type OptimusReviewPulangRow,
  type OptimusReviewRmRow,
  type OptimusTriState,
  type WardMaster,
} from './rm-types';
import {
  calculateReturnDays,
  getLocalTodayIso,
} from './rm-calculations';

export const OPTIMUS_BASE_URL = 'https://optimus.rsudalmulkmobile.xyz';
export const OPTIMUS_UNIT_ID = 'Rekam Medis';
export const OPTIMUS_CATEGORY_ID = 'IMP-Unit';
export const OPTIMUS_INDICATOR_ID = '11110004-4a04-4000-9000-000000000004';
export const OPTIMUS_INDICATOR_TITLE =
  'Kelengkapan Pengisian Rekam Medik Elektronik 24 Jam Setelah Selesai Pelayanan';
export const OPTIMUS_TARGET = '100%';

export const OPTIMUS_ROOM_OPTIONS = [
  'IGD',
  'Ranap Aisyah Anak',
  'Ranap Aisyah Bedah',
  'Ranap Fatimah',
  'Ranap Khadijah',
  'Emergency Kebidanan',
  'Ranap Usman',
  'ICU',
  'IBS',
  'Rawat Jalan',
  'Radiologi',
  'Laboratorium',
  'Farmasi',
  'Laundry / CSSD',
  'Keamanan',
  'Kebersihan / Kesling',
  'PONEK',
  'IPSRS',
  'Rekam Medis',
  'Prognas',
  'Gizi',
] as const;

export type OptimusReviewPulangKey = Exclude<
  keyof OptimusReviewPulangRow,
  'id' | 'no_rm' | 'ruangan' | 'dpjp' | 'keterangan'
>;

export type OptimusReviewRmKey = Exclude<
  keyof OptimusReviewRmRow,
  'id' | 'no_rm' | 'ruangan' | 'dpjp' | 'keterangan'
>;

export type OptimusKelengkapan24ColKey =
  | 'c1_identitas'
  | 'c2_riwayat'
  | 'c3_resume'
  | 'c4_instruksi'
  | 'c5_kembali_24j'
  | 'c6_kembali_lebih_24j';

export interface OptimusFieldDef<K extends string> {
  key: K;
  label: string;
  group?: string;
}

/**
 * Exact 26-column definition matching OPTIMUS `1. Review Ringkasan Pulang` (`I`).
 */
export const OPTIMUS_REVIEW_PULANG_FIELDS: ReadonlyArray<
  OptimusFieldDef<OptimusReviewPulangKey>
> = [
  { key: 'tgl_masuk', label: 'TGL MASUK' },
  { key: 'tgl_keluar_meninggal', label: 'TGL KELUAR / MENINGGAL' },
  { key: 'ruang_rawat_terakhir', label: 'RUANG RAWAT TERAKHIR' },
  { key: 'diagnosa_waktu_masuk', label: 'DIAGNOSA / MASALAH WAKTU MASUK' },
  { key: 'alasan_dirawat', label: 'ALASAN DIRAWAT' },
  { key: 'ringkasan_riwayat', label: 'RINGKASAN RIWAYAT PENYAKIT' },
  { key: 'pem_fisik', label: 'PEM. FISIK' },
  { key: 'pem_penunjang_lab', label: 'LAB', group: 'PEM. PENUNJANG' },
  { key: 'pem_penunjang_rad', label: 'RADIOLOGI', group: 'PEM. PENUNJANG' },
  { key: 'terapi_selama_rs', label: 'TERAPI / PENGOBATAN SELAMA DI RS' },
  { key: 'perkembangan_perawatan', label: 'PERKEMBANGAN SETELAH PERAWATAN' },
  { key: 'alergi_obat', label: 'ALERGI (REAKSI OBAT)' },
  { key: 'diagnosa_utama', label: 'DIAGNOSA UTAMA' },
  { key: 'diagnosa_sekunder', label: 'DIAGNOSA SEKUNDER' },
  { key: 'tindakan_prosedur', label: 'TINDAKAN/ PROSEDUR' },
  { key: 'kondisi_waktu_keluar', label: 'KONDISI WAKTU KELUAR' },
  { key: 'pengobatan_dilanjutkan', label: 'PENGOBATAN DILANJUTKAN' },
  { key: 'tanggal_kontrol', label: 'TANGGAL KONTROL' },
  { key: 'terapi_pulang', label: 'TERAPI PULANG' },
  { key: 'edukasi_tindak_lanjut', label: 'EDUKASI / INSTRUKSI TINDAK LANJUT' },
  { key: 'tindakan_kedaruratan', label: 'TINDAKAN JIKA ADA KEDARURATAN' },
  {
    key: 'autentikasi_pasien_nama',
    label: 'NAMA',
    group: 'AUTENTIKASI PASIEN / KELUARGA',
  },
  {
    key: 'autentikasi_pasien_ttd',
    label: 'TTD',
    group: 'AUTENTIKASI PASIEN / KELUARGA',
  },
  { key: 'tanggal_ttd', label: 'TANGGAL' },
  { key: 'autentikasi_dpjp_nama', label: 'NAMA DPJP', group: 'AUTENTIKASI' },
  { key: 'autentikasi_dpjp_ttd', label: 'TTD DPJP', group: 'AUTENTIKASI' },
];

/**
 * Exact 25-column definition matching OPTIMUS `2. Review Rekam Medis` (`M`).
 */
export const OPTIMUS_REVIEW_RM_FIELDS: ReadonlyArray<
  OptimusFieldDef<OptimusReviewRmKey>
> = [
  { key: 'pengembalian_24_jam', label: 'PENGEMBALIAN 24 JAM' },
  { key: 'pengembalian_lebih_24_jam', label: 'PENGEMBALIAN >24 JAM' },
  {
    key: 'pengkajian_keperawatan_nama',
    label: 'NAMA PERAWAT',
    group: 'PENGKAJIAN AWAL KEPERAWATAN',
  },
  {
    key: 'asesmen_medis_identitas',
    label: 'NAMA & NO REKAM MEDIS',
    group: 'ASESMEN AWAL MEDIS',
  },
  {
    key: 'asesmen_medis_tanggal',
    label: 'TANGGAL',
    group: 'ASESMEN AWAL MEDIS',
  },
  {
    key: 'asesmen_medis_diagnosa',
    label: 'DIAGNOSA',
    group: 'ASESMEN AWAL MEDIS',
  },
  {
    key: 'asesmen_medis_ttd',
    label: 'TTD DOKTER',
    group: 'ASESMEN AWAL MEDIS',
  },
  {
    key: 'unsur_nyeri_awal',
    label: 'ASSESMEN AWAL NYERI',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_nyeri_ulang',
    label: 'ASSESMEN ULANG NYERI',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_nyeri_tata_laksana',
    label: 'TATA LAKSANA NYERI',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_jatuh_awal',
    label: 'ASSESMEN AWAL RESIKO JATUH',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_jatuh_ulang',
    label: 'ASSESMEN ULANG RESIKO JATUH',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_cppt',
    label: 'CPPT',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_verifikasi_dpjp',
    label: 'VERIFIKASI DPJP',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_kelengkapan_tanggal',
    label: 'KELENGKAPAN PENGISIAN TANGGAL',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_kelengkapan_jam',
    label: 'KELENGKAPAN PENGISIAN JAM',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_rekonsiliasi_obat',
    label: 'REKONSILIASI OBAT',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_keterbacaan_tulisan',
    label: 'KETERBACAAN TULISAN',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_komunikasi_sbar',
    label: 'KOMUNIKASI EFEKTI /S-BAR',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_singkatan',
    label: 'PENGGUNAAN SINGKATAN',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'unsur_simbol',
    label: 'PENGGUNAAN SIMBOL',
    group: 'PERSYARATAN UNSUR DOKUMEN SESUAI FORMULIR YANG DITETAPKAN',
  },
  {
    key: 'ic_ttd_pemberi',
    label: 'TTD PEMBERI INFORMASI',
    group: 'INFORMED CONSENT',
  },
  {
    key: 'ic_ttd_penerima',
    label: 'TTD PENERIMA INFORMASI',
    group: 'INFORMED CONSENT',
  },
  {
    key: 'gc_ttd_pemberi',
    label: 'TTD PEMBERI INFORMASI',
    group: 'GENERAL CONSENT',
  },
  {
    key: 'gc_ttd_penerima',
    label: 'TTD PENERIMA INFORMASI',
    group: 'GENERAL CONSENT',
  },
];

export const OPTIMUS_KELENGKAPAN_24_FIELDS: ReadonlyArray<{
  key: OptimusKelengkapan24ColKey;
  code: string;
  label: string;
}> = [
  { key: 'c1_identitas', code: '1', label: 'Identitas Pasien' },
  { key: 'c2_riwayat', code: '2', label: 'Riwayat Keluar Masuk' },
  { key: 'c3_resume', code: '3', label: 'Resume' },
  { key: 'c4_instruksi', code: '4', label: 'Instruksi Dokter' },
  { key: 'c5_kembali_24j', code: '5', label: 'Kembali dalam waktu 24 jam' },
  { key: 'c6_kembali_lebih_24j', code: '6', label: 'Kembali lebih dari 24 jam' },
];

function makeOptimusRowId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

export function createEmptyReviewPulangRow(): OptimusReviewPulangRow {
  return {
    id: makeOptimusRowId('rp'),
    no_rm: '',
    ruangan: '',
    dpjp: '',
    keterangan: '',
    tgl_masuk: '',
    tgl_keluar_meninggal: '',
    ruang_rawat_terakhir: '',
    diagnosa_waktu_masuk: '',
    alasan_dirawat: '',
    ringkasan_riwayat: '',
    pem_fisik: '',
    pem_penunjang_lab: '',
    pem_penunjang_rad: '',
    terapi_selama_rs: '',
    perkembangan_perawatan: '',
    alergi_obat: '',
    diagnosa_utama: '',
    diagnosa_sekunder: '',
    tindakan_prosedur: '',
    kondisi_waktu_keluar: '',
    pengobatan_dilanjutkan: '',
    tanggal_kontrol: '',
    terapi_pulang: '',
    edukasi_tindak_lanjut: '',
    tindakan_kedaruratan: '',
    autentikasi_pasien_nama: '',
    autentikasi_pasien_ttd: '',
    tanggal_ttd: '',
    autentikasi_dpjp_nama: '',
    autentikasi_dpjp_ttd: '',
  };
}

export function createEmptyReviewRmRow(): OptimusReviewRmRow {
  return {
    id: makeOptimusRowId('rm'),
    no_rm: '',
    ruangan: '',
    dpjp: '',
    keterangan: '',
    pengembalian_24_jam: '',
    pengembalian_lebih_24_jam: '',
    pengkajian_keperawatan_nama: '',
    asesmen_medis_identitas: '',
    asesmen_medis_tanggal: '',
    asesmen_medis_diagnosa: '',
    asesmen_medis_ttd: '',
    unsur_nyeri_awal: '',
    unsur_nyeri_ulang: '',
    unsur_nyeri_tata_laksana: '',
    unsur_jatuh_awal: '',
    unsur_jatuh_ulang: '',
    unsur_cppt: '',
    unsur_verifikasi_dpjp: '',
    unsur_kelengkapan_tanggal: '',
    unsur_kelengkapan_jam: '',
    unsur_rekonsiliasi_obat: '',
    unsur_keterbacaan_tulisan: '',
    unsur_komunikasi_sbar: '',
    unsur_singkatan: '',
    unsur_simbol: '',
    ic_ttd_pemberi: '',
    ic_ttd_penerima: '',
    gc_ttd_pemberi: '',
    gc_ttd_penerima: '',
  };
}

export function computeOptimusKelengkapan24Total(
  row: Pick<
    OptimusKelengkapan24Row,
    | 'c1_identitas'
    | 'c2_riwayat'
    | 'c3_resume'
    | 'c4_instruksi'
    | 'c5_kembali_24j'
    | 'c6_kembali_lebih_24j'
  >
): 0 | 1 {
  return row.c1_identitas === '1' &&
    row.c2_riwayat === '1' &&
    row.c3_resume === '1' &&
    row.c4_instruksi === '1' &&
    row.c5_kembali_24j === '1' &&
    row.c6_kembali_lebih_24j !== '1'
    ? 1
    : 0;
}

export function resolveOptimus24RoomName(
  row: Pick<OptimusKelengkapan24Row, 'ruangan' | 'keterangan'>
): string {
  if (row.ruangan && row.ruangan.trim()) {
    return row.ruangan.trim();
  }
  const raw = (row.keterangan || '').trim();
  if (!raw || /^(lengkap|tidak lengkap)$/i.test(raw)) return '';
  return raw.replace(/^(SIMRS|KLPCM)\s+/i, '').trim();
}

export function createEmptyKelengkapan24Row(
  defaultDate: string = getLocalTodayIso()
): OptimusKelengkapan24Row {
  return {
    id: makeOptimusRowId('k24'),
    tanggal: defaultDate,
    nama_pasien: '',
    no_rm: '',
    ruangan: '',
    c1_identitas: '',
    c2_riwayat: '',
    c3_resume: '',
    c4_instruksi: '',
    c5_kembali_24j: '',
    c6_kembali_lebih_24j: '',
    total: 0,
    keterangan: '',
  };
}

export function createEmptyOptimusBundle(
  periodKey: string
): OptimusRekamMedisBundle {
  return {
    periodKey,
    keterangan: '',
    review_pulang: [],
    review_rm: [],
    kelengkapan_24jam: [],
    penyediaan_rm_rajal: '00:02:00',
    penyediaan_rm_ranap: '00:03:00',
    hasil_analisis: '',
  };
}

/**
 * Matches OPTIMUS `K(e)` initializer with 1 blank editable row ready per sheet.
 */
export function createStarterOptimusBundle(
  periodKey: string,
  defaultDate: string = getLocalTodayIso()
): OptimusRekamMedisBundle {
  return {
    periodKey,
    keterangan: '',
    review_pulang: [createEmptyReviewPulangRow()],
    review_rm: [createEmptyReviewRmRow()],
    kelengkapan_24jam: [createEmptyKelengkapan24Row(defaultDate)],
    penyediaan_rm_rajal: '00:02:00',
    penyediaan_rm_ranap: '00:03:00',
    hasil_analisis: '',
  };
}

function normalizeTriState(v: unknown): OptimusTriState {
  if (v === '1' || v === 1) return '1';
  if (v === '0' || v === 0) return '0';
  if (v === 'TD' || v === 'td') return 'TD';
  return '';
}

function normalizeBinaryState(v: unknown): OptimusBinaryState {
  if (v === '1' || v === 1) return '1';
  if (v === '0' || v === 0) return '0';
  return '';
}

export function normalizeOptimusBundle(
  periodKey: string,
  raw: unknown
): OptimusRekamMedisBundle {
  const base = createEmptyOptimusBundle(periodKey);
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  const reviewPulangRaw = Array.isArray(obj.review_pulang)
    ? obj.review_pulang
    : [];
  const review_pulang: OptimusReviewPulangRow[] = reviewPulangRaw.map((item) => {
    const r = (item && typeof item === 'object' ? item : {}) as Record<
      string,
      unknown
    >;
    const row = createEmptyReviewPulangRow();
    row.id = typeof r.id === 'string' && r.id ? r.id : row.id;
    row.no_rm = typeof r.no_rm === 'string' ? r.no_rm : '';
    row.ruangan = typeof r.ruangan === 'string' ? r.ruangan : '';
    row.dpjp = typeof r.dpjp === 'string' ? r.dpjp : '';
    row.keterangan = typeof r.keterangan === 'string' ? r.keterangan : '';
    for (const f of OPTIMUS_REVIEW_PULANG_FIELDS) {
      row[f.key] = normalizeTriState(r[f.key]);
    }
    return row;
  });

  const reviewRmRaw = Array.isArray(obj.review_rm) ? obj.review_rm : [];
  const review_rm: OptimusReviewRmRow[] = reviewRmRaw.map((item) => {
    const r = (item && typeof item === 'object' ? item : {}) as Record<
      string,
      unknown
    >;
    const row = createEmptyReviewRmRow();
    row.id = typeof r.id === 'string' && r.id ? r.id : row.id;
    row.no_rm = typeof r.no_rm === 'string' ? r.no_rm : '';
    row.ruangan = typeof r.ruangan === 'string' ? r.ruangan : '';
    row.dpjp = typeof r.dpjp === 'string' ? r.dpjp : '';
    row.keterangan = typeof r.keterangan === 'string' ? r.keterangan : '';
    for (const f of OPTIMUS_REVIEW_RM_FIELDS) {
      row[f.key] = normalizeTriState(r[f.key]);
    }
    return row;
  });

  const kelengkapanRaw = Array.isArray(obj.kelengkapan_24jam)
    ? obj.kelengkapan_24jam
    : [];
  const kelengkapan_24jam: OptimusKelengkapan24Row[] = kelengkapanRaw.map(
    (item) => {
      const r = (item && typeof item === 'object' ? item : {}) as Record<
        string,
        unknown
      >;
      const row = createEmptyKelengkapan24Row();
      row.id = typeof r.id === 'string' && r.id ? r.id : row.id;
      row.tanggal =
        typeof r.tanggal === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.tanggal)
          ? r.tanggal.slice(0, 10)
          : `${periodKey}-01`;
      row.nama_pasien = typeof r.nama_pasien === 'string' ? r.nama_pasien : '';
      row.no_rm = typeof r.no_rm === 'string' ? r.no_rm : '';
      row.c1_identitas = normalizeBinaryState(r.c1_identitas);
      row.c2_riwayat = normalizeBinaryState(r.c2_riwayat);
      row.c3_resume = normalizeBinaryState(r.c3_resume);
      row.c4_instruksi = normalizeBinaryState(r.c4_instruksi);
      row.c5_kembali_24j = normalizeBinaryState(r.c5_kembali_24j);
      row.c6_kembali_lebih_24j = normalizeBinaryState(r.c6_kembali_lebih_24j);
      row.total = computeOptimusKelengkapan24Total(row);
      row.keterangan = typeof r.keterangan === 'string' ? r.keterangan : '';
      row.ruangan = resolveOptimus24RoomName({
        ruangan: typeof r.ruangan === 'string' ? r.ruangan : '',
        keterangan: row.keterangan,
      });
      return row;
    }
  );

  return {
    periodKey,
    keterangan: typeof obj.keterangan === 'string' ? obj.keterangan : '',
    review_pulang,
    review_rm,
    kelengkapan_24jam,
    penyediaan_rm_rajal:
      typeof obj.penyediaan_rm_rajal === 'string' &&
      obj.penyediaan_rm_rajal.trim()
        ? obj.penyediaan_rm_rajal.trim()
        : '00:02:00',
    penyediaan_rm_ranap:
      typeof obj.penyediaan_rm_ranap === 'string' &&
      obj.penyediaan_rm_ranap.trim()
        ? obj.penyediaan_rm_ranap.trim()
        : '00:03:00',
    hasil_analisis:
      typeof obj.hasil_analisis === 'string' ? obj.hasil_analisis : '',
    rekomendasi:
      typeof obj.rekomendasi === 'string' ? obj.rekomendasi : undefined,
    tindak_lanjut:
      typeof obj.tindak_lanjut === 'string' ? obj.tindak_lanjut : undefined,
    remoteRecordId:
      typeof obj.remoteRecordId === 'string' ? obj.remoteRecordId : undefined,
    lastPulledAt:
      typeof obj.lastPulledAt === 'string' ? obj.lastPulledAt : undefined,
    lastPushedAt:
      typeof obj.lastPushedAt === 'string' ? obj.lastPushedAt : undefined,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
    manualRowIds: Array.isArray(obj.manualRowIds)
      ? obj.manualRowIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : undefined,
    dismissedRowIds: Array.isArray(obj.dismissedRowIds)
      ? obj.dismissedRowIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : undefined,
  };
}

export function isKelengkapan24RowFilled(row: OptimusKelengkapan24Row): boolean {
  return Boolean(
    row.no_rm.trim() ||
      row.nama_pasien.trim() ||
      row.c1_identitas ||
      row.c2_riwayat ||
      row.c3_resume ||
      row.c4_instruksi ||
      row.c5_kembali_24j ||
      row.c6_kembali_lebih_24j
  );
}

export function isReviewRmRowFilled(row: OptimusReviewRmRow): boolean {
  if (row.no_rm.trim() || row.ruangan.trim()) return true;
  return OPTIMUS_REVIEW_RM_FIELDS.some((f) => Boolean(row[f.key]));
}

export function isReviewPulangRowFilled(row: OptimusReviewPulangRow): boolean {
  if (row.no_rm.trim() || row.ruangan.trim()) return true;
  return OPTIMUS_REVIEW_PULANG_FIELDS.some((f) => Boolean(row[f.key]));
}

export interface OptimusColumnCounts {
  ada: number;
  tidakAda: number;
  tidakDiperlukan: number;
  jumlah: number;
}

/**
 * Computes ADA ('1'), TIDAK ADA ('0'), TIDAK DIPERLUKAN ('TD'), and JUMLAH matching OPTIMUS `U(rows, key)`.
 */
export function countOptimusColumnStats<T>(
  rows: ReadonlyArray<T>,
  key: keyof T
): OptimusColumnCounts {
  let ada = 0;
  let tidakAda = 0;
  let tidakDiperlukan = 0;
  for (const row of rows) {
    const val = row[key] as unknown;
    if (val === '1') ada += 1;
    else if (val === '0') tidakAda += 1;
    else if (val === 'TD') tidakDiperlukan += 1;
  }
  return {
    ada,
    tidakAda,
    tidakDiperlukan,
    jumlah: ada + tidakAda + tidakDiperlukan,
  };
}

export interface OptimusAchievementSummary {
  numerator: number;
  denominator: number;
  percentage: number;
  source: 'kelengkapan_24jam' | 'review_rm' | 'review_pulang' | 'empty';
  sourceLabel: string;
  filledPulangCount: number;
  filledRmCount: number;
  filled24Count: number;
}

/**
 * Computes Numerator, Denominator, and % Capaian matching live OPTIMUS priority `L(bundle)`:
 * 1) filled kelengkapan_24jam rows (total === 1)
 * 2) else filled review_rm rows (pengembalian_24_jam === '1')
 * 3) else filled review_pulang rows (all 26 items are '1' or 'TD')
 */
export function computeOptimusAchievement(
  bundle: OptimusRekamMedisBundle
): OptimusAchievementSummary {
  const filled24 = bundle.kelengkapan_24jam.filter(isKelengkapan24RowFilled);
  const filledRm = bundle.review_rm.filter(isReviewRmRowFilled);
  const filledPulang = bundle.review_pulang.filter(isReviewPulangRowFilled);

  if (filled24.length > 0) {
    const numerator = filled24.filter(
      (r) => computeOptimusKelengkapan24Total(r) === 1
    ).length;
    const denominator = filled24.length;
    return {
      numerator,
      denominator,
      percentage: Number(((numerator / denominator) * 100).toFixed(2)),
      source: 'kelengkapan_24jam',
      sourceLabel: 'Kelengkapan RM 24 Jam',
      filledPulangCount: filledPulang.length,
      filledRmCount: filledRm.length,
      filled24Count: filled24.length,
    };
  }

  if (filledRm.length > 0) {
    const numerator = filledRm.filter(
      (r) => r.pengembalian_24_jam === '1'
    ).length;
    const denominator = filledRm.length;
    return {
      numerator,
      denominator,
      percentage: Number(((numerator / denominator) * 100).toFixed(2)),
      source: 'review_rm',
      sourceLabel: 'Close Review Rekam Medis (24 Jam)',
      filledPulangCount: filledPulang.length,
      filledRmCount: filledRm.length,
      filled24Count: filled24.length,
    };
  }

  if (filledPulang.length > 0) {
    const numerator = filledPulang.filter((r) =>
      OPTIMUS_REVIEW_PULANG_FIELDS.every(
        (f) => r[f.key] === '1' || r[f.key] === 'TD'
      )
    ).length;
    const denominator = filledPulang.length;
    return {
      numerator,
      denominator,
      percentage: Number(((numerator / denominator) * 100).toFixed(2)),
      source: 'review_pulang',
      sourceLabel: 'Close Review Ringkasan Pasien Pulang',
      filledPulangCount: filledPulang.length,
      filledRmCount: filledRm.length,
      filled24Count: filled24.length,
    };
  }

  return {
    numerator: 0,
    denominator: 0,
    percentage: 0,
    source: 'empty',
    sourceLabel: 'Kelengkapan RM 24 Jam',
    filledPulangCount: 0,
    filledRmCount: 0,
    filled24Count: 0,
  };
}

export interface OptimusQuantItemStat {
  ada: number;
  tidakAda: number;
  jumlah: number;
  pctOk: number;
  pctNo: number;
}

export interface OptimusQuantSectionItem {
  no: string;
  label: string;
  stat: OptimusQuantItemStat;
}

export interface OptimusQuantSection {
  title: string;
  items: OptimusQuantSectionItem[];
  avg: number;
}

export interface OptimusQuantitativeRecap {
  summaryRows: Array<{
    no: number;
    label: string;
    pctOk: number;
    pctNo: number;
  }>;
  overallAvg: number;
  rm1x24: OptimusQuantItemStat;
  identitasItems: OptimusQuantSectionItem[];
  avgIdentitas: number;
  hasIdentitasData: boolean;
  totalCoreAvg: number;
  totalCoreNoAvg: number;
  hasTotalCoreAvg: boolean;
  rekonsiliasiObat: OptimusQuantItemStat;
  sampleCounts: {
    reviewPulang: number;
    reviewRm: number;
    kelengkapan24: number;
    primarySample: number;
  };
  sections: OptimusQuantSection[];
  totalTableRows: number;
}

export interface OptimusAutoNarrative {
  hasilAnalisis: string;
  rekomendasi: string;
  tindakLanjut: string;
}

function calcStat<T>(rows: ReadonlyArray<T>, key: keyof T): OptimusQuantItemStat {
  const c = countOptimusColumnStats(rows, key);
  const jumlah = c.ada + c.tidakAda;
  const pctOk = jumlah > 0 ? (c.ada / jumlah) * 100 : 0;
  const pctNo = jumlah > 0 ? (c.tidakAda / jumlah) * 100 : 0;
  return {
    ada: c.ada,
    tidakAda: c.tidakAda,
    jumlah,
    pctOk,
    pctNo,
  };
}

function calcSectionAvg(items: ReadonlyArray<OptimusQuantSectionItem>): number {
  const evaluated = items.filter((item) => item.stat.jumlah > 0);
  if (evaluated.length === 0) return 0;
  return (
    evaluated.reduce((sum, item) => sum + item.stat.pctOk, 0) / evaluated.length
  );
}

/**
 * Exact replica of OPTIMUS Tab 3 `Rekapitulasi Kuantitatif` (`y` memo in OPTIMUS):
 * - Top left summary table: 1. KELENGKAPAN RM 1X24 JAM, 2. INFORMED CONSENT, 3. GENERAL CONSENT, AVERAGE
 * - Detailed 53-row tbody: Row 1 (`Kelengkapan Pengisian RME 1x24 jam`) + 5 grouped sections (headers + 42 items + 5 AVERAGE rows).
 */
export function computeOptimusQuantitativeRecap(
  bundle: OptimusRekamMedisBundle
): OptimusQuantitativeRecap {
  const filledPulang = bundle.review_pulang.filter(isReviewPulangRowFilled);
  const filledRm = bundle.review_rm.filter(isReviewRmRowFilled);
  const filled24 = bundle.kelengkapan_24jam.filter(isKelengkapan24RowFilled);

  const p = (key: OptimusReviewPulangKey) => calcStat(filledPulang, key);
  const rm = (key: OptimusReviewRmKey) => calcStat(filledRm, key);

  const rm1x24 = rm('pengembalian_24_jam');
  const rekonsiliasiObat = rm('unsur_rekonsiliasi_obat');

  // Section 2: Identitas Pasien derived truthfully from filled bundle rows
  const nameSource = filled24;
  const nameAda = nameSource.filter((r) => r.nama_pasien.trim().length > 0).length;
  const nameJumlah = nameSource.length;
  const nameTidakAda = Math.max(0, nameJumlah - nameAda);

  const rmNoSource = filled24.length > 0 ? filled24 : filledPulang;
  const rmNoAda = rmNoSource.filter((r) => r.no_rm.trim().length > 0).length;
  const rmNoJumlah = rmNoSource.length;
  const rmNoTidakAda = Math.max(0, rmNoJumlah - rmNoAda);

  const identitasItems: OptimusQuantSectionItem[] = [
    {
      no: 'a',
      label: 'Nama pasien',
      stat: {
        ada: nameAda,
        tidakAda: nameTidakAda,
        jumlah: nameJumlah,
        pctOk: nameJumlah > 0 ? (nameAda / nameJumlah) * 100 : 0,
        pctNo: nameJumlah > 0 ? (nameTidakAda / nameJumlah) * 100 : 0,
      },
    },
    {
      no: 'b',
      label: 'No Rekam Medis',
      stat: {
        ada: rmNoAda,
        tidakAda: rmNoTidakAda,
        jumlah: rmNoJumlah,
        pctOk: rmNoJumlah > 0 ? (rmNoAda / rmNoJumlah) * 100 : 0,
        pctNo: rmNoJumlah > 0 ? (rmNoTidakAda / rmNoJumlah) * 100 : 0,
      },
    },
  ];
  const hasIdentitasData = identitasItems.some((item) => item.stat.jumlah > 0);
  const avgIdentitas = calcSectionAvg(identitasItems);

  const anamnesisItems: OptimusQuantSectionItem[] = [
    { no: 'A', label: 'Tanggal Masuk', stat: p('tgl_masuk') },
    {
      no: 'B',
      label: 'Tanggal Keluar / Meninggal',
      stat: p('tgl_keluar_meninggal'),
    },
    { no: 'C', label: 'Ruang Rawat Terakhir', stat: p('ruang_rawat_terakhir') },
    {
      no: 'D',
      label: 'Diagnosa / Masalah Waktu Masuk',
      stat: p('diagnosa_waktu_masuk'),
    },
    { no: 'E', label: 'Alasan Dirawat', stat: p('alasan_dirawat') },
    { no: 'F', label: 'Ringkasan Riwayat Penyakit', stat: p('ringkasan_riwayat') },
    { no: 'G', label: 'Pemeriksaan Fisik', stat: p('pem_fisik') },
    { no: 'H', label: 'Hasil Lab', stat: p('pem_penunjang_lab') },
    { no: 'I', label: 'Hasil Radiologi', stat: p('pem_penunjang_rad') },
    {
      no: 'J',
      label: 'Terapi / Pengobatan Selama di RS',
      stat: p('terapi_selama_rs'),
    },
    {
      no: 'K',
      label: 'Perkembangan Setelah Perawatan',
      stat: p('perkembangan_perawatan'),
    },
    { no: 'L', label: 'Alergi (Reaksi Obat)', stat: p('alergi_obat') },
    { no: 'M', label: 'Diagnosa Utama', stat: p('diagnosa_utama') },
    { no: 'N', label: 'Diagnosa Sekunder', stat: p('diagnosa_sekunder') },
    { no: 'O', label: 'Tindakan / Prosedur', stat: p('tindakan_prosedur') },
    { no: 'P', label: 'Kondisi Waktu Keluar', stat: p('kondisi_waktu_keluar') },
    {
      no: 'Q',
      label: 'Pengobatan Dilanjutkan',
      stat: p('pengobatan_dilanjutkan'),
    },
    { no: 'R', label: 'Tanggal Kontrol', stat: p('tanggal_kontrol') },
    { no: 'S', label: 'Terapi Pulang', stat: p('terapi_pulang') },
    { no: 'T', label: 'Tanggal', stat: p('tanggal_ttd') },
    {
      no: 'U',
      label: 'Nama Penanggung Jawab',
      stat: p('autentikasi_pasien_nama'),
    },
    {
      no: 'V',
      label: 'TTD Penanggung Jawab',
      stat: p('autentikasi_pasien_ttd'),
    },
    { no: 'W', label: 'Nama DPJP', stat: p('autentikasi_dpjp_nama') },
    { no: 'X', label: 'Tanda Tangan DPJP', stat: p('autentikasi_dpjp_ttd') },
  ];

  const rencanaItems: OptimusQuantSectionItem[] = [
    { no: 'a', label: 'CPPT', stat: rm('unsur_cppt') },
    { no: 'b', label: 'Verifikasi DPJP', stat: rm('unsur_verifikasi_dpjp') },
    {
      no: 'c',
      label: 'Kelengkapan Pengisian Tanggal',
      stat: rm('unsur_kelengkapan_tanggal'),
    },
    {
      no: 'd',
      label: 'Kelengkapan Pengisian Jam',
      stat: rm('unsur_kelengkapan_jam'),
    },
    {
      no: 'f',
      label: 'Keterbacaan Tulisan',
      stat: rm('unsur_keterbacaan_tulisan'),
    },
    { no: 'g', label: 'Penggunaan Singkatan', stat: rm('unsur_singkatan') },
    { no: 'h', label: 'Penggunaan Simbol', stat: rm('unsur_simbol') },
    {
      no: 'i',
      label: 'Komunikasi Efektif / S-BAR',
      stat: rm('unsur_komunikasi_sbar'),
    },
  ];

  const icItems: OptimusQuantSectionItem[] = [
    { no: 'j', label: 'TTD Pemberi Informasi', stat: rm('ic_ttd_pemberi') },
    { no: 'k', label: 'TTD Penerima Informasi', stat: rm('ic_ttd_penerima') },
  ];

  const gcItems: OptimusQuantSectionItem[] = [
    { no: '1', label: 'TTD Pemberi Informasi', stat: rm('gc_ttd_pemberi') },
    { no: '2', label: 'TTD Penerima Informasi', stat: rm('gc_ttd_penerima') },
  ];

  const kepItems: OptimusQuantSectionItem[] = [
    {
      no: '1',
      label: 'Nama Perawat',
      stat: rm('pengkajian_keperawatan_nama'),
    },
    { no: '2', label: 'Assesmen Awal Nyeri', stat: rm('unsur_nyeri_awal') },
    { no: '3', label: 'Assesmen Ulang Nyeri', stat: rm('unsur_nyeri_ulang') },
    {
      no: '4',
      label: 'Tata Laksana Nyeri',
      stat: rm('unsur_nyeri_tata_laksana'),
    },
    {
      no: '5',
      label: 'Assesmen Awal Resiko Jatuh',
      stat: rm('unsur_jatuh_awal'),
    },
    {
      no: '6',
      label: 'Assesmen Ulang Resiko Jatuh',
      stat: rm('unsur_jatuh_ulang'),
    },
  ];

  const avgAnam = calcSectionAvg(anamnesisItems);
  const avgRencana = calcSectionAvg(rencanaItems);
  const avgIc = calcSectionAvg(icItems);
  const avgGc = calcSectionAvg(gcItems);
  const avgKep = calcSectionAvg(kepItems);

  const sections: OptimusQuantSection[] = [
    { title: '3. Anamnesis Dan Resume', items: anamnesisItems, avg: avgAnam },
    {
      title: '4. Rencana Asuhan, Pelaksanaan Asuhan, Tindak Lanjut',
      items: rencanaItems,
      avg: avgRencana,
    },
    { title: 'Informed Consent', items: icItems, avg: avgIc },
    { title: 'General Consent', items: gcItems, avg: avgGc },
    { title: 'Pengkajian Keperawatan', items: kepItems, avg: avgKep },
  ];

  const summaryRows = [
    {
      no: 1,
      label: 'KELENGKAPAN RM 1X24 JAM',
      pctOk: rm1x24.pctOk,
      pctNo: 100 - rm1x24.pctOk,
    },
    {
      no: 2,
      label: 'INFORMED CONSENT',
      pctOk: avgIc,
      pctNo: 100 - avgIc,
    },
    {
      no: 3,
      label: 'GENERAL CONSENT',
      pctOk: avgGc,
      pctNo: 100 - avgGc,
    },
  ];

  const overallAvg = (rm1x24.pctOk + avgIc + avgGc) / 3;
  const coreEvaluatedAvgs: number[] = [];
  if (rm1x24.jumlah > 0) coreEvaluatedAvgs.push(rm1x24.pctOk);
  if (hasIdentitasData) coreEvaluatedAvgs.push(avgIdentitas);
  if (anamnesisItems.some((i) => i.stat.jumlah > 0)) {
    coreEvaluatedAvgs.push(avgAnam);
  }
  if (rencanaItems.some((i) => i.stat.jumlah > 0)) {
    coreEvaluatedAvgs.push(avgRencana);
  }
  const hasTotalCoreAvg = coreEvaluatedAvgs.length > 0;
  const totalCoreAvg = hasTotalCoreAvg
    ? coreEvaluatedAvgs.reduce((sum, v) => sum + v, 0) / coreEvaluatedAvgs.length
    : 0;
  const totalCoreNoAvg = hasTotalCoreAvg ? Math.max(0, 100 - totalCoreAvg) : 0;
  const primarySample = Math.max(
    filledPulang.length,
    filledRm.length,
    filled24.length
  );

  const totalTableRows =
    1 +
    sections.reduce((sum, sec) => sum + 1 + sec.items.length + 1, 0);

  return {
    summaryRows,
    overallAvg,
    rm1x24,
    identitasItems,
    avgIdentitas,
    hasIdentitasData,
    totalCoreAvg,
    totalCoreNoAvg,
    hasTotalCoreAvg,
    rekonsiliasiObat,
    sampleCounts: {
      reviewPulang: filledPulang.length,
      reviewRm: filledRm.length,
      kelengkapan24: filled24.length,
      primarySample,
    },
    sections,
    totalTableRows,
  };
}

function fmtIdPct(value: number): string {
  return `${value.toFixed(2).replace('.', ',')}%`;
}

function getLowestIncompleteItems(
  items: ReadonlyArray<OptimusQuantSectionItem>,
  limit = 4
): OptimusQuantSectionItem[] {
  return items
    .filter((i) => i.stat.jumlah > 0 && i.stat.tidakAda > 0)
    .sort((a, b) => a.stat.pctOk - b.stat.pctOk || b.stat.tidakAda - a.stat.tidakAda)
    .slice(0, limit);
}

/**
 * Generates regulation-aligned Indonesian medical record narratives (Hasil Analisis,
 * Rekomendasi, Tindak Lanjut) dynamically from real quantitative recap metrics.
 * References: Permenkes RI No. 24 Tahun 2022, Kepmenkes RI No. 129/Menkes/SK/II/2008 (SPM RS),
 * and STARKES Kemenkes RI (Standar MRMIK).
 */
export function generateOptimusQuantNarrative(
  recap: OptimusQuantitativeRecap,
  periodLabel: string
): OptimusAutoNarrative {
  const sampleTotal = recap.sampleCounts.primarySample;
  if (sampleTotal === 0) {
    return {
      hasilAnalisis: `Belum terdapat sampel berkas Rekam Medis Rawat Inap yang terevaluasi untuk periode ${periodLabel}.`,
      rekomendasi:
        'Lakukan penarikan/input data audit Review Ringkasan Pulang, Review Rekam Medis, dan Kelengkapan 24 Jam agar hasil analisis mutu dapat disusun sesuai Permenkes RI No. 24 Tahun 2022 dan Kepmenkes No. 129/Menkes/SK/II/2008.',
      tindakLanjut:
        'Koordinasikan sinkronisasi data SIMRS Khanza bersama petugas Unit Rekam Medis sebelum penyusunan laporan bulanan MRMIK.',
    };
  }

  const anamSec = recap.sections[0];
  const rencanaSec = recap.sections[1];
  const icSec = recap.sections[2];
  const gcSec = recap.sections[3];
  const kepSec = recap.sections[4];

  const hasAnam = anamSec.items.some((i) => i.stat.jumlah > 0);
  const hasRencana = rencanaSec.items.some((i) => i.stat.jumlah > 0);
  const hasIc = icSec.items.some((i) => i.stat.jumlah > 0);
  const hasGc = gcSec.items.some((i) => i.stat.jumlah > 0);
  const hasKep = kepSec.items.some((i) => i.stat.jumlah > 0);

  const analysisLines: string[] = [
    `Berdasarkan hasil analisis kuantitatif rekam medis rawat inap periode ${periodLabel} dengan jumlah sampel sebanyak ${sampleTotal} berkas, dapat disimpulkan sebagai berikut:`,
  ];

  if (recap.rm1x24.jumlah > 0) {
    const status1x24 =
      recap.rm1x24.pctOk >= 100
        ? 'telah memenuhi standar 100% sesuai Kepmenkes RI No. 129/Menkes/SK/II/2008 tentang SPM Rumah Sakit.'
        : `belum memenuhi standar 100% sesuai Kepmenkes RI No. 129/Menkes/SK/II/2008 tentang Standar Pelayanan Minimal (SPM) Rumah Sakit dan Permenkes RI No. 24 Tahun 2022 terkait ketepatan waktu penyelesaian Rekam Medis Elektronik.`;
    analysisLines.push(
      `- Kelengkapan Pengisian RME 1x24 jam: sebanyak ${recap.rm1x24.ada} berkas (${fmtIdPct(recap.rm1x24.pctOk)}) selesai tepat waktu dan ${recap.rm1x24.tidakAda} berkas (${fmtIdPct(recap.rm1x24.pctNo)}) dari ${recap.rm1x24.jumlah} berkas melebihi batas 24 jam, sehingga ${status1x24}`
    );
  }

  if (recap.hasIdentitasData) {
    const idGaps = getLowestIncompleteItems(recap.identitasItems, 2);
    analysisLines.push(
      idGaps.length === 0
        ? `- Identitas Pasien: capaian rata-rata ${fmtIdPct(recap.avgIdentitas)} (lengkap seluruhnya pada sampel yang dievaluasi).`
        : `- Identitas Pasien: capaian rata-rata ${fmtIdPct(recap.avgIdentitas)}; terdapat ketidaklengkapan pada ${idGaps.map((i) => `${i.label} (${i.stat.tidakAda} berkas / ${fmtIdPct(i.stat.pctNo)})`).join(', ')}.`
    );
  }

  if (hasAnam) {
    const anamGaps = getLowestIncompleteItems(anamSec.items, 4);
    analysisLines.push(
      anamGaps.length === 0
        ? `- Anamnesis Dan Resume (Ringkasan Pasien Pulang): capaian rata-rata ${fmtIdPct(anamSec.avg)} (lengkap seluruhnya).`
        : `- Anamnesis Dan Resume (Ringkasan Pasien Pulang): capaian rata-rata ${fmtIdPct(anamSec.avg)} (tidak lengkap ${fmtIdPct(100 - anamSec.avg)}). Unsur prioritas belum lengkap meliputi: ${anamGaps.map((i) => `${i.label} (${i.stat.tidakAda}/${i.stat.jumlah} berkas; ${fmtIdPct(i.stat.pctNo)})`).join(', ')}.`
    );
  }

  if (hasRencana) {
    const renGaps = getLowestIncompleteItems(rencanaSec.items, 4);
    analysisLines.push(
      renGaps.length === 0
        ? `- Rencana Asuhan, Pelaksanaan Asuhan & Tindak Lanjut (CPPT/Dokumentasi): capaian rata-rata ${fmtIdPct(rencanaSec.avg)} (lengkap seluruhnya).`
        : `- Rencana Asuhan, Pelaksanaan Asuhan & Tindak Lanjut: capaian rata-rata ${fmtIdPct(rencanaSec.avg)} (tidak lengkap ${fmtIdPct(100 - rencanaSec.avg)}). Ketidaklengkapan terbesar pada: ${renGaps.map((i) => `${i.label} (${i.stat.tidakAda}/${i.stat.jumlah} berkas; ${fmtIdPct(i.stat.pctNo)})`).join(', ')}.`
    );
  }

  if (recap.hasTotalCoreAvg) {
    analysisLines.push(
      `- Total Average Kelengkapan Pengisian Rekam Medis (unsur A–D): ${fmtIdPct(recap.totalCoreAvg)} lengkap dan ${fmtIdPct(recap.totalCoreNoAvg)} tidak lengkap.`
    );
  }

  if (hasIc) {
    const icGaps = getLowestIncompleteItems(icSec.items, 2);
    analysisLines.push(
      icGaps.length === 0
        ? `- Informed Consent: capaian rata-rata ${fmtIdPct(icSec.avg)} (memenuhi standar SPM 100%).`
        : `- Informed Consent: capaian rata-rata ${fmtIdPct(icSec.avg)} (belum mencapai standar SPM 100%), dengan kekurangan pada ${icGaps.map((i) => `${i.label} (${i.stat.tidakAda}/${i.stat.jumlah} berkas; ${fmtIdPct(i.stat.pctNo)})`).join(', ')}.`
    );
  } else {
    analysisLines.push(
      '- Informed Consent: belum terdapat data evaluasi/digitalisasi formulir terhubung pada periode ini.'
    );
  }

  if (hasGc) {
    const gcGaps = getLowestIncompleteItems(gcSec.items, 2);
    analysisLines.push(
      gcGaps.length === 0
        ? `- General Consent: capaian rata-rata ${fmtIdPct(gcSec.avg)} (lengkap seluruhnya).`
        : `- General Consent: capaian rata-rata ${fmtIdPct(gcSec.avg)}, dengan kekurangan pada ${gcGaps.map((i) => `${i.label} (${i.stat.tidakAda}/${i.stat.jumlah} berkas; ${fmtIdPct(i.stat.pctNo)})`).join(', ')}.`
    );
  } else {
    analysisLines.push(
      '- General Consent: belum terdapat data evaluasi/digitalisasi formulir terhubung pada periode ini.'
    );
  }

  if (hasKep) {
    const kepGaps = getLowestIncompleteItems(kepSec.items, 4);
    analysisLines.push(
      kepGaps.length === 0
        ? `- Pengkajian Keperawatan: capaian rata-rata ${fmtIdPct(kepSec.avg)} (lengkap seluruhnya).`
        : `- Pengkajian Keperawatan: capaian rata-rata ${fmtIdPct(kepSec.avg)} (tidak lengkap ${fmtIdPct(100 - kepSec.avg)}), dengan temuan pada: ${kepGaps.map((i) => `${i.label} (${i.stat.tidakAda}/${i.stat.jumlah} berkas; ${fmtIdPct(i.stat.pctNo)})`).join(', ')}.`
    );
  }

  if (recap.rekonsiliasiObat.jumlah > 0 && recap.rekonsiliasiObat.tidakAda > 0) {
    analysisLines.push(
      `- Rekonsiliasi Obat: sebanyak ${recap.rekonsiliasiObat.tidakAda} dari ${recap.rekonsiliasiObat.jumlah} berkas (${fmtIdPct(recap.rekonsiliasiObat.pctNo)}) belum terdokumentasi lengkap.`
    );
  }

  // Rekomendasi (prioritized by real < 100% gaps)
  const rekLines: string[] = [];
  if (recap.rm1x24.jumlah > 0 && recap.rm1x24.pctOk < 100) {
    rekLines.push(
      '1. Meningkatkan kepatuhan penyelesaian, pengesahan, dan pengembalian Rekam Medis Elektronik Rawat Inap ≤ 1x24 jam setelah pasien pulang sesuai Permenkes RI No. 24 Tahun 2022 dan Kepmenkes RI No. 129/Menkes/SK/II/2008.'
    );
  }
  if (hasAnam && anamSec.avg < 100) {
    rekLines.push(
      `${rekLines.length + 1}. Mengoptimalkan kelengkapan pengisian Ringkasan Pasien Pulang (resume medis) oleh DPJP — terutama riwayat alergi obat, diagnosa utama, rencana pengobatan lanjutan, tanggal kontrol, dan terapi pulang — serta pengesahan tanda tangan elektronik (TTE).`
    );
  }
  if (hasRencana && rencanaSec.avg < 100) {
    rekLines.push(
      `${rekLines.length + 1}. Memperkuat verifikasi CPPT oleh DPJP ≤ 1x24 jam, kelengkapan pencantuman tanggal/jam, serta penerapan komunikasi efektif S-BAR sesuai standar STARKES (MRMIK & SKP).`
    );
  }
  if (!hasIc || icSec.avg < 100 || !hasGc || gcSec.avg < 100) {
    rekLines.push(
      `${rekLines.length + 1}. Memastikan seluruh formulir General Consent dan Informed Consent dilengkapi autentikasi pemberi dan penerima informasi (100% standar SPM) serta terdokumentasi/terunggah ke berkas digital SIMRS Khanza.`
    );
  }
  if (hasKep && kepSec.avg < 100) {
    rekLines.push(
      `${rekLines.length + 1}. Mendorong kepatuhan perawat ruangan dalam pendokumentasian pengkajian awal dan ulang nyeri, tata laksana nyeri, serta asesmen ulang risiko jatuh secara berkesinambungan.`
    );
  }
  if (recap.rekonsiliasiObat.jumlah > 0 && recap.rekonsiliasiObat.pctOk < 100) {
    rekLines.push(
      `${rekLines.length + 1}. Menguatkan koordinasi Instalasi Farmasi dengan DPJP/perawat untuk melengkapi dokumentasi rekonsiliasi obat saat admisi, pindah ruang, dan pulang.`
    );
  }
  if (rekLines.length === 0) {
    rekLines.push(
      '1. Mempertahankan capaian kelengkapan pengisian Rekam Medis Elektronik 100% sesuai standar SPM (Kepmenkes No. 129/Menkes/SK/II/2008) dan Permenkes RI No. 24 Tahun 2022 melalui audit mutu berkala.'
    );
  }

  // Tindak Lanjut (PDCA / RTL)
  const tlLines: string[] = [
    '1. Menyampaikan umpan balik (feedback) hasil audit kuantitatif per ruangan dan per DPJP melalui rapat koordinasi rutin bersama Komite Medik, Bidang Keperawatan, dan Instalasi Farmasi.',
    '2. Melakukan penguatan validasi kolom wajib (mandatory field) serta pengingat otomatis (alert) pada modul RME SIMRS Khanza sebelum status pasien ditutup pulang.',
    '3. Menugaskan petugas assembling/MRMIK melakukan pemantauan harian berkas belum lengkap (KLPCM) dan pendampingan langsung ke unit dengan capaian terendah.',
    '4. Melakukan evaluasi ulang (re-audit) pada periode bulan berikutnya untuk memverifikasi penurunan angka ketidaklengkapan menuju target mutu 100% (Standar STARKES MRMIK).',
  ];

  return {
    hasilAnalisis: analysisLines.join('\n'),
    rekomendasi: rekLines.join('\n'),
    tindakLanjut: tlLines.join('\n'),
  };
}

export function mapSimrsUnitToOptimusRoom(
  ruangId?: string,
  unitNama?: string
): string {
  const id = (ruangId ?? '').trim().toLowerCase();
  const nm = (unitNama ?? '').trim().toUpperCase();

  if (id === 'ranap-aisyah-anak') return 'Ranap Aisyah Anak';
  if (id === 'ranap-aisyah-dewasa') return 'Ranap Aisyah Bedah';
  if (id === 'ranap-fatimah') return 'Ranap Fatimah';
  if (id === 'ranap-khadijah-dewasa' || id === 'ranap-khadijah-bayi') {
    return 'Ranap Khadijah';
  }
  if (id === 'ranap-usman' || id === 'ranap-usman-isolasi') {
    return 'Ranap Usman';
  }
  if (id === 'ranap-icu') return 'ICU';
  if (id === 'unit-igd' || nm === 'IGD' || nm.includes('GAWAT DARURAT')) {
    return 'IGD';
  }
  if (id.startsWith('poli-') || nm.startsWith('POLI')) return 'Rawat Jalan';
  if (nm.includes('AISYAH') && nm.includes('ANAK')) return 'Ranap Aisyah Anak';
  if (nm.includes('AISYAH')) return 'Ranap Aisyah Bedah';
  if (nm.includes('FATIMAH')) return 'Ranap Fatimah';
  if (nm.includes('KHADIJAH') || nm.includes('PERINATOLOGI')) return 'Ranap Khadijah';
  if (nm.includes('USMAN')) return 'Ranap Usman';
  if (nm.includes('ICU') || nm.includes('PICU') || nm.includes('HCU')) return 'ICU';
  return 'Rekam Medis';
}

function isChecklistItemDone(rec: MedicalRecordFile, id: string): boolean {
  const found = rec.checklist.find((c) => c.id === id);
  if (!found) return false;
  return !found.required || found.completed;
}

function resolvePeriodRanapRecords(
  records: MedicalRecordFile[],
  periodKey: string
): MedicalRecordFile[] {
  const inMonth = records.filter(
    (rec) =>
      (rec.tglPulang && rec.tglPulang.startsWith(periodKey)) ||
      (rec.tglKembaliRM && rec.tglKembaliRM.startsWith(periodKey))
  );
  const inMonthRanap = inMonth.filter((rec) => rec.layanan === 'ranap');
  return inMonthRanap.length > 0 ? inMonthRanap : inMonth;
}

/**
 * Converts MEDCORE KLPCM records in a given `YYYY-MM` period into Tab 4 (`kelengkapan_24jam`) rows.
 * Samples all discharged Rawat Inap patients in the period (falling back to all period records if none).
 */
export function mapKlpcmRecordsToOptimus24Rows(
  records: MedicalRecordFile[],
  periodKey: string
): OptimusKelengkapan24Row[] {
  const source = resolvePeriodRanapRecords(records, periodKey);

  return source.map((rec) => {
    const c1: OptimusBinaryState = isChecklistItemDone(rec, 'identitas_pasien')
      ? '1'
      : '0';
    const c2: OptimusBinaryState =
      isChecklistItemDone(rec, 'anamnesa') &&
      isChecklistItemDone(rec, 'pemeriksaan_fisik')
        ? '1'
        : '0';
    const c3: OptimusBinaryState =
      isChecklistItemDone(rec, 'resume_status_pulang') &&
      isChecklistItemDone(rec, 'diagnosa_icd10')
        ? '1'
        : '0';
    const c4: OptimusBinaryState =
      isChecklistItemDone(rec, 'terapi_tindakan') &&
      isChecklistItemDone(rec, 'ttv_lengkap')
        ? '1'
        : '0';
    const within24 =
      calculateReturnDays(
        rec.tglPulang || `${periodKey}-01`,
        rec.tglKembaliRM || rec.tglPulang || `${periodKey}-01`
      ) <= 1;
    const c5: OptimusBinaryState = within24 ? '1' : '0';
    const c6: OptimusBinaryState = within24 ? '0' : '1';
    const total = computeOptimusKelengkapan24Total({
      c1_identitas: c1,
      c2_riwayat: c2,
      c3_resume: c3,
      c4_instruksi: c4,
      c5_kembali_24j: c5,
      c6_kembali_lebih_24j: c6,
    });
    return {
      id: `k24-klpcm-${rec.id}`,
      tanggal: (rec.tglPulang || rec.tglKembaliRM || `${periodKey}-01`).slice(
        0,
        10
      ),
      nama_pasien: rec.namaPasien,
      no_rm: rec.noRM,
      ruangan: mapSimrsUnitToOptimusRoom(rec.ruangId, rec.unitNama) || rec.unitNama || '',
      c1_identitas: c1,
      c2_riwayat: c2,
      c3_resume: c3,
      c4_instruksi: c4,
      c5_kembali_24j: c5,
      c6_kembali_lebih_24j: c6,
      total,
      keterangan: total === 1 ? 'Lengkap' : 'Tidak Lengkap',
    };
  });
}

export interface SimrsModuleAdoptionFlags {
  hasAnyResumeRanap: boolean;
  hasAnyKeperawatanAwal: boolean;
  hasAnyMedisAwal: boolean;
  hasAnyNyeriUlang: boolean;
  hasAnyJatuhUlang: boolean;
  hasAnyRekonsiliasi: boolean;
  hasAnyInformedConsent: boolean;
  hasAnyGeneralConsent: boolean;
  hasAnyMutasiKembali: boolean;
  hasAnyCppt: boolean;
  hasAnyDigitalBerkas: boolean;
}

export interface SimrsRanapOptimusSnapshot {
  noRawat: string;
  noRM: string;
  namaPasien: string;
  ruangan: string;
  dpjp: string;
  tglMasuk: string;
  tglKeluar: string;
  jamKeluar: string;
  sttsPulang: string;
  hasResumeRow: boolean;
  hasDiagnosaAwal: boolean;
  hasAlasanDirawat: boolean;
  hasKeluhanRiwayat: boolean;
  hasPemFisik: boolean;
  hasLabOrder: boolean;
  hasLabInResume: boolean;
  hasRadOrder: boolean;
  hasRadInResume: boolean;
  hasTerapiRs: boolean;
  hasPerkembangan: boolean;
  hasAlergiInfo: boolean;
  hasDiagnosaUtama: boolean;
  hasDiagnosaSekunderRecord: boolean;
  hasDiagnosaSekunderText: boolean;
  hasProsedurRecord: boolean;
  hasProsedurText: boolean;
  hasKondisiKeluar: boolean;
  hasPengobatanDilanjutkan: boolean;
  hasTanggalKontrol: boolean;
  hasTerapiPulangRecord: boolean;
  hasTerapiPulangText: boolean;
  hasEdukasi: boolean;
  hasResumeDigitalSigned: boolean;
  returnedWithin24h: boolean | null;
  hasKeperawatanAwal: boolean;
  hasMedisAwal: boolean;
  hasMedisTanggal: boolean;
  hasMedisDiagnosa: boolean;
  hasMedisDokter: boolean;
  hasNyeriAwal: boolean;
  hasNyeriUlang: boolean;
  hasNyeriTataLaksana: boolean;
  hasJatuhAwal: boolean;
  hasJatuhUlang: boolean;
  hasCppt: boolean;
  hasCpptDateAndTime: boolean;
  hasCpptDokterVerify: boolean;
  hasRekonsiliasiObat: boolean;
  hasInformedConsent: boolean;
  hasInformedConsentPhoto: boolean;
  hasGeneralConsent: boolean;
  hasGeneralConsentPhoto: boolean;
}

function slugifyNoRawat(noRawat: string): string {
  return noRawat.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

function flagState(
  moduleAdopted: boolean,
  present: boolean,
  notApplicable = false
): OptimusTriState {
  if (notApplicable) return 'TD';
  if (present) return '1';
  return moduleAdopted ? '0' : '';
}

/**
 * Converts live SIMRS Khanza discharged Rawat Inap snapshots into a full 4-tab OPTIMUS bundle.
 */
export function buildSimrsOptimusBundleFromSnapshots(
  periodKey: string,
  snapshots: SimrsRanapOptimusSnapshot[],
  adoption: SimrsModuleAdoptionFlags
): OptimusRekamMedisBundle {
  const bundle = createEmptyOptimusBundle(periodKey);
  const review_pulang: OptimusReviewPulangRow[] = [];
  const review_rm: OptimusReviewRmRow[] = [];
  const kelengkapan_24jam: OptimusKelengkapan24Row[] = [];

  for (const s of snapshots) {
    const slug = slugifyNoRawat(s.noRawat || s.noRM);
    const isDeceased = /meninggal/i.test(s.sttsPulang);

    const rp = { ...createEmptyReviewPulangRow(), id: `rp-simrs-${slug}` };
    rp.no_rm = s.noRM;
    rp.ruangan = s.ruangan;
    rp.dpjp = s.dpjp;
    rp.keterangan = `SIMRS ${s.noRawat}`;
    rp.tgl_masuk = s.tglMasuk ? '1' : '0';
    rp.tgl_keluar_meninggal = s.tglKeluar ? '1' : '0';
    rp.ruang_rawat_terakhir = s.ruangan ? '1' : '0';
    rp.diagnosa_waktu_masuk = flagState(adoption.hasAnyResumeRanap, s.hasDiagnosaAwal);
    rp.alasan_dirawat = flagState(adoption.hasAnyResumeRanap, s.hasAlasanDirawat);
    rp.ringkasan_riwayat = flagState(adoption.hasAnyResumeRanap, s.hasKeluhanRiwayat);
    rp.pem_fisik = flagState(adoption.hasAnyResumeRanap, s.hasPemFisik);
    rp.pem_penunjang_lab = flagState(
      adoption.hasAnyResumeRanap,
      s.hasLabInResume,
      !s.hasLabOrder && !s.hasLabInResume
    );
    rp.pem_penunjang_rad = flagState(
      adoption.hasAnyResumeRanap,
      s.hasRadInResume,
      !s.hasRadOrder && !s.hasRadInResume
    );
    rp.terapi_selama_rs = flagState(adoption.hasAnyResumeRanap, s.hasTerapiRs);
    rp.perkembangan_perawatan = flagState(adoption.hasAnyResumeRanap, s.hasPerkembangan);
    rp.alergi_obat = flagState(adoption.hasAnyResumeRanap, s.hasAlergiInfo);
    rp.diagnosa_utama = flagState(adoption.hasAnyResumeRanap, s.hasDiagnosaUtama);
    rp.diagnosa_sekunder = flagState(
      adoption.hasAnyResumeRanap,
      s.hasDiagnosaSekunderText,
      !s.hasDiagnosaSekunderRecord && !s.hasDiagnosaSekunderText
    );
    rp.tindakan_prosedur = flagState(
      adoption.hasAnyResumeRanap,
      s.hasProsedurText,
      !s.hasProsedurRecord && !s.hasProsedurText
    );
    rp.kondisi_waktu_keluar = flagState(adoption.hasAnyResumeRanap, s.hasKondisiKeluar);
    rp.pengobatan_dilanjutkan = flagState(
      adoption.hasAnyResumeRanap,
      s.hasPengobatanDilanjutkan
    );
    rp.tanggal_kontrol = flagState(
      adoption.hasAnyResumeRanap,
      s.hasTanggalKontrol,
      isDeceased
    );
    rp.terapi_pulang = flagState(
      adoption.hasAnyResumeRanap,
      s.hasTerapiPulangText,
      !s.hasTerapiPulangRecord && !s.hasTerapiPulangText
    );
    rp.edukasi_tindak_lanjut = flagState(adoption.hasAnyResumeRanap, s.hasEdukasi);
    rp.tindakan_kedaruratan = s.hasEdukasi ? '1' : '';
    rp.autentikasi_pasien_nama = s.hasResumeDigitalSigned ? '1' : '';
    rp.autentikasi_pasien_ttd = s.hasResumeDigitalSigned ? '1' : '';
    rp.tanggal_ttd = s.hasResumeDigitalSigned || s.hasResumeRow ? '1' : '';
    rp.autentikasi_dpjp_nama = s.dpjp ? '1' : flagState(adoption.hasAnyResumeRanap, s.hasResumeRow);
    rp.autentikasi_dpjp_ttd = s.hasResumeDigitalSigned ? '1' : '';
    review_pulang.push(rp);

    const rm = { ...createEmptyReviewRmRow(), id: `rm-simrs-${slug}` };
    rm.no_rm = s.noRM;
    rm.ruangan = s.ruangan;
    rm.dpjp = s.dpjp;
    rm.keterangan = `SIMRS ${s.noRawat}`;
    if (s.returnedWithin24h !== null) {
      rm.pengembalian_24_jam = s.returnedWithin24h ? '1' : '0';
      rm.pengembalian_lebih_24_jam = s.returnedWithin24h ? '0' : '1';
    } else if (adoption.hasAnyMutasiKembali) {
      rm.pengembalian_24_jam = '0';
      rm.pengembalian_lebih_24_jam = '1';
    }
    rm.pengkajian_keperawatan_nama = flagState(
      adoption.hasAnyKeperawatanAwal,
      s.hasKeperawatanAwal
    );
    rm.asesmen_medis_identitas = flagState(adoption.hasAnyMedisAwal, s.hasMedisAwal);
    rm.asesmen_medis_tanggal = flagState(adoption.hasAnyMedisAwal, s.hasMedisTanggal);
    rm.asesmen_medis_diagnosa = flagState(adoption.hasAnyMedisAwal, s.hasMedisDiagnosa);
    rm.asesmen_medis_ttd = flagState(adoption.hasAnyMedisAwal, s.hasMedisDokter);
    rm.unsur_nyeri_awal = flagState(
      adoption.hasAnyKeperawatanAwal,
      s.hasNyeriAwal || s.hasNyeriUlang
    );
    rm.unsur_nyeri_ulang = flagState(
      adoption.hasAnyNyeriUlang,
      s.hasNyeriUlang,
      adoption.hasAnyNyeriUlang && !s.hasNyeriUlang && !s.hasNyeriAwal
    );
    rm.unsur_nyeri_tata_laksana = flagState(
      adoption.hasAnyNyeriUlang,
      s.hasNyeriTataLaksana,
      adoption.hasAnyNyeriUlang && !s.hasNyeriTataLaksana && !s.hasNyeriAwal
    );
    rm.unsur_jatuh_awal = flagState(adoption.hasAnyKeperawatanAwal, s.hasJatuhAwal);
    rm.unsur_jatuh_ulang = flagState(adoption.hasAnyJatuhUlang, s.hasJatuhUlang);
    rm.unsur_cppt = flagState(adoption.hasAnyCppt, s.hasCppt);
    rm.unsur_verifikasi_dpjp = flagState(adoption.hasAnyCppt, s.hasCpptDokterVerify);
    rm.unsur_kelengkapan_tanggal = flagState(adoption.hasAnyCppt, s.hasCpptDateAndTime);
    rm.unsur_kelengkapan_jam = flagState(adoption.hasAnyCppt, s.hasCpptDateAndTime);
    rm.unsur_rekonsiliasi_obat = flagState(
      adoption.hasAnyRekonsiliasi,
      s.hasRekonsiliasiObat
    );
    rm.ic_ttd_pemberi = flagState(
      adoption.hasAnyInformedConsent,
      s.hasInformedConsent,
      adoption.hasAnyInformedConsent && !s.hasInformedConsent && !s.hasProsedurRecord
    );
    rm.ic_ttd_penerima = flagState(
      adoption.hasAnyInformedConsent,
      s.hasInformedConsentPhoto || s.hasInformedConsent,
      adoption.hasAnyInformedConsent && !s.hasInformedConsent && !s.hasProsedurRecord
    );
    rm.gc_ttd_pemberi = flagState(adoption.hasAnyGeneralConsent, s.hasGeneralConsent);
    rm.gc_ttd_penerima = flagState(
      adoption.hasAnyGeneralConsent,
      s.hasGeneralConsentPhoto || s.hasGeneralConsent
    );
    review_rm.push(rm);

    const c1: OptimusBinaryState = s.noRM ? '1' : '0';
    const c2: OptimusBinaryState =
      s.hasCppt || s.hasKeperawatanAwal ? '1' : adoption.hasAnyCppt ? '0' : '1';
    const c3: OptimusBinaryState =
      s.hasResumeRow || s.hasDiagnosaUtama ? '1' : adoption.hasAnyResumeRanap ? '0' : '1';
    const c4: OptimusBinaryState =
      s.hasCppt || s.hasTerapiRs || s.hasMedisAwal ? '1' : adoption.hasAnyCppt ? '0' : '1';
    const within24 = s.returnedWithin24h !== false;
    const c5: OptimusBinaryState = within24 ? '1' : '0';
    const c6: OptimusBinaryState = within24 ? '0' : '1';
    const total24 = computeOptimusKelengkapan24Total({
      c1_identitas: c1,
      c2_riwayat: c2,
      c3_resume: c3,
      c4_instruksi: c4,
      c5_kembali_24j: c5,
      c6_kembali_lebih_24j: c6,
    });
    kelengkapan_24jam.push({
      id: `k24-simrs-${slug}`,
      tanggal: s.tglKeluar || `${periodKey}-01`,
      nama_pasien: s.namaPasien,
      no_rm: s.noRM,
      ruangan: s.ruangan,
      c1_identitas: c1,
      c2_riwayat: c2,
      c3_resume: c3,
      c4_instruksi: c4,
      c5_kembali_24j: c5,
      c6_kembali_lebih_24j: c6,
      total: total24,
      keterangan: total24 === 1 ? 'Lengkap' : 'Tidak Lengkap',
    });
  }

  return {
    ...bundle,
    review_pulang,
    review_rm,
    kelengkapan_24jam,
    updatedAt: new Date().toISOString(),
  };
}

function mergeSimrsTabRows<T extends { id: string; no_rm: string }>(
  existingRows: T[],
  incomingSimrsRows: T[],
  manualRowIds: ReadonlySet<string>,
  dismissedRowIds: ReadonlySet<string>,
  isFilledFn: (row: T) => boolean
): T[] {
  const existingById = new Map(existingRows.map((r) => [r.id, r]));
  const preservedManual = existingRows.filter(
    (r) =>
      !r.id.includes('-simrs-') &&
      !r.id.includes('-klpcm-') &&
      isFilledFn(r)
  );
  const manualRmSet = new Set(
    preservedManual.map((r) => r.no_rm.trim().toUpperCase()).filter(Boolean)
  );

  const mergedIncoming: T[] = [];
  for (const inc of incomingSimrsRows) {
    if (dismissedRowIds.has(inc.id)) continue;
    const normRm = inc.no_rm.trim().toUpperCase();
    if (normRm && manualRmSet.has(normRm)) continue;
    const prev = existingById.get(inc.id);
    if (prev && manualRowIds.has(prev.id)) {
      mergedIncoming.push(prev);
    } else {
      mergedIncoming.push(inc);
    }
  }

  return [...mergedIncoming, ...preservedManual];
}

/**
 * Merges live SIMRS Khanza OPTIMUS rows into an existing period bundle while preserving
 * manual RM rows, manually audited SIMRS rows (`manualRowIds`), and deleted rows (`dismissedRowIds`).
 */
export function mergeSimrsOptimusBundle(
  existing: OptimusRekamMedisBundle | undefined,
  incoming: OptimusRekamMedisBundle
): OptimusRekamMedisBundle {
  if (!existing) return incoming;
  const manualSet = new Set(existing.manualRowIds ?? []);
  const dismissedSet = new Set(existing.dismissedRowIds ?? []);

  return {
    ...existing,
    periodKey: incoming.periodKey,
    review_pulang: mergeSimrsTabRows(
      existing.review_pulang,
      incoming.review_pulang,
      manualSet,
      dismissedSet,
      isReviewPulangRowFilled
    ),
    review_rm: mergeSimrsTabRows(
      existing.review_rm,
      incoming.review_rm,
      manualSet,
      dismissedSet,
      isReviewRmRowFilled
    ),
    kelengkapan_24jam: mergeSimrsTabRows(
      existing.kelengkapan_24jam,
      incoming.kelengkapan_24jam,
      manualSet,
      dismissedSet,
      isKelengkapan24RowFilled
    ),
    updatedAt: new Date().toISOString(),
  };
}

function buildBaselineReviewPulangFromKlpcm(
  rec: MedicalRecordFile,
  roomName: string,
  doctorName: string
): OptimusReviewPulangRow {
  const row = { ...createEmptyReviewPulangRow(), id: `rp-klpcm-${rec.id}` };
  row.no_rm = rec.noRM;
  row.ruangan = roomName;
  row.dpjp = doctorName;
  row.keterangan = rec.unitNama ? `KLPCM ${rec.unitNama}` : '';
  row.tgl_masuk = rec.tglMasuk ? '1' : '';
  row.tgl_keluar_meninggal = rec.tglPulang ? '1' : '';
  row.ruang_rawat_terakhir = roomName ? '1' : '';
  if (rec.diagnosaKode && rec.diagnosaKode !== '-') {
    row.diagnosa_utama = '1';
  }
  if (rec.status !== 'belum_diaudit') {
    row.ringkasan_riwayat = isChecklistItemDone(rec, 'anamnesa') ? '1' : '0';
    row.pem_fisik = isChecklistItemDone(rec, 'pemeriksaan_fisik') ? '1' : '0';
    row.terapi_selama_rs = isChecklistItemDone(rec, 'terapi_tindakan') ? '1' : '0';
    row.diagnosa_utama = isChecklistItemDone(rec, 'diagnosa_icd10') ? '1' : '0';
    row.kondisi_waktu_keluar = isChecklistItemDone(rec, 'resume_status_pulang') ? '1' : '0';
    row.autentikasi_dpjp_nama = isChecklistItemDone(rec, 'resume_status_pulang') ? '1' : '0';
  }
  return row;
}

function buildBaselineReviewRmFromKlpcm(
  rec: MedicalRecordFile,
  roomName: string,
  doctorName: string,
  periodKey: string
): OptimusReviewRmRow {
  const row = { ...createEmptyReviewRmRow(), id: `rm-klpcm-${rec.id}` };
  row.no_rm = rec.noRM;
  row.ruangan = roomName;
  row.dpjp = doctorName;
  row.keterangan = rec.unitNama ? `KLPCM ${rec.unitNama}` : '';
  const within24 =
    calculateReturnDays(
      rec.tglPulang || `${periodKey}-01`,
      rec.tglKembaliRM || rec.tglPulang || `${periodKey}-01`
    ) <= 1;
  row.pengembalian_24_jam = within24 ? '1' : '0';
  row.pengembalian_lebih_24_jam = within24 ? '0' : '1';
  if (rec.status !== 'belum_diaudit') {
    row.asesmen_medis_identitas = isChecklistItemDone(rec, 'identitas_pasien') ? '1' : '0';
    row.asesmen_medis_diagnosa = isChecklistItemDone(rec, 'diagnosa_icd10') ? '1' : '0';
    row.unsur_cppt = isChecklistItemDone(rec, 'pemeriksaan_fisik') ? '1' : '0';
    const icItem = rec.checklist.find((c) => c.id === 'informed_consent');
    if (icItem) {
      const icVal: OptimusTriState = !icItem.required
        ? 'TD'
        : icItem.completed
        ? '1'
        : '0';
      row.ic_ttd_pemberi = icVal;
      row.ic_ttd_penerima = icVal;
    }
  }
  return row;
}

/**
 * Automatically merges live KLPCM + SIMRS patient records (all discharged Rawat Inap in `periodKey`)
 * into all 4 tabs of the Mutu RM bundle while preserving SIMRS EHR rows, manual edits, and dismissed rows.
 */
export function mergeKlpcmIntoOptimusBundle(
  bundle: OptimusRekamMedisBundle,
  records: MedicalRecordFile[],
  periodKey: string,
  options?: {
    dismissedIds?: ReadonlySet<string>;
    wards?: WardMaster[];
    doctors?: DoctorMaster[];
  }
): OptimusRekamMedisBundle {
  const dismissed = new Set<string>([
    ...(bundle.dismissedRowIds ?? []),
    ...(options?.dismissedIds ?? []),
  ]);
  const manualSet = new Set(bundle.manualRowIds ?? []);
  const ranapRecords = resolvePeriodRanapRecords(records, periodKey);
  const klpcm24Rows = mapKlpcmRecordsToOptimus24Rows(records, periodKey).filter(
    (r) => !dismissed.has(r.id)
  );

  const wardMap = options?.wards
    ? new Map(options.wards.map((w) => [w.id, w]))
    : null;
  const doctorMap = options?.doctors
    ? new Map(options.doctors.map((d) => [d.id, d]))
    : null;

  const recByNormRm = new Map<string, MedicalRecordFile>();
  for (const r of records) {
    const key = r.noRM.trim().toUpperCase();
    if (key && !recByNormRm.has(key)) {
      recByNormRm.set(key, r);
    }
  }

  let next24 = bundle.kelengkapan_24jam;
  if (klpcm24Rows.length > 0) {
    const existingById = new Map(
      bundle.kelengkapan_24jam.map((r) => [r.id, r])
    );
    const preserved24 = bundle.kelengkapan_24jam.filter(
      (r) => !r.id.startsWith('k24-klpcm-') && isKelengkapan24RowFilled(r)
    );
    const coveredRmSet = new Set(
      preserved24.map((r) => r.no_rm.trim().toUpperCase()).filter(Boolean)
    );

    const syncedKlpcm: OptimusKelengkapan24Row[] = [];
    for (const kr of klpcm24Rows) {
      const normRm = kr.no_rm.trim().toUpperCase();
      if (normRm && coveredRmSet.has(normRm)) continue;
      const prev = existingById.get(kr.id);
      if (prev && manualSet.has(prev.id)) {
        syncedKlpcm.push(prev);
      } else {
        syncedKlpcm.push(
          prev
            ? {
                ...kr,
                keterangan: prev.keterangan || kr.keterangan,
              }
            : kr
        );
      }
    }
    next24 = [...preserved24, ...syncedKlpcm].map((row) => {
      const existingRoom = resolveOptimus24RoomName(row);
      if (existingRoom) {
        return row.ruangan === existingRoom ? row : { ...row, ruangan: existingRoom };
      }
      const match = recByNormRm.get(row.no_rm.trim().toUpperCase());
      if (!match) return row;
      const unitName = wardMap
        ? getRecordUnitName(match, wardMap)
        : (match.unitNama ?? '');
      const resolvedRoom = mapSimrsUnitToOptimusRoom(match.ruangId, unitName);
      return resolvedRoom ? { ...row, ruangan: resolvedRoom } : row;
    });
  } else {
    next24 = next24.map((row) => {
      const existingRoom = resolveOptimus24RoomName(row);
      if (existingRoom) {
        return row.ruangan === existingRoom ? row : { ...row, ruangan: existingRoom };
      }
      const match = recByNormRm.get(row.no_rm.trim().toUpperCase());
      if (!match) return row;
      const unitName = wardMap
        ? getRecordUnitName(match, wardMap)
        : (match.unitNama ?? '');
      const resolvedRoom = mapSimrsUnitToOptimusRoom(match.ruangId, unitName);
      return resolvedRoom ? { ...row, ruangan: resolvedRoom } : row;
    });
  }

  const enrichRow = <
    T extends { no_rm: string; ruangan: string; dpjp: string },
  >(
    row: T
  ): T => {
    const norm = row.no_rm.trim().toUpperCase();
    if (!norm || (row.ruangan && row.dpjp)) return row;
    const match = recByNormRm.get(norm);
    if (!match) return row;
    const unitName = wardMap
      ? getRecordUnitName(match, wardMap)
      : (match.unitNama ?? '');
    const doctorName = doctorMap
      ? getRecordDoctorName(match, doctorMap)
      : (match.namaDokter ?? '');
    const resolvedRoom = mapSimrsUnitToOptimusRoom(match.ruangId, unitName);
    return {
      ...row,
      ruangan: row.ruangan || resolvedRoom,
      dpjp: row.dpjp || doctorName,
    };
  };

  let nextPulang = bundle.review_pulang.map(enrichRow);
  let nextRm = bundle.review_rm.map(enrichRow);

  if (ranapRecords.length > 0) {
    const preservedPulang = nextPulang.filter(
      (r) => !r.id.startsWith('rp-klpcm-') && isReviewPulangRowFilled(r)
    );
    const existingPulangById = new Map(nextPulang.map((r) => [r.id, r]));
    const coveredPulangRm = new Set(
      preservedPulang.map((r) => r.no_rm.trim().toUpperCase()).filter(Boolean)
    );
    const klpcmPulang: OptimusReviewPulangRow[] = [];
    for (const rec of ranapRecords) {
      const rowId = `rp-klpcm-${rec.id}`;
      if (dismissed.has(rowId)) continue;
      const normRm = rec.noRM.trim().toUpperCase();
      if (normRm && coveredPulangRm.has(normRm)) continue;
      const existing = existingPulangById.get(rowId);
      if (existing && manualSet.has(existing.id)) {
        klpcmPulang.push(existing);
        continue;
      }
      const unitName = wardMap
        ? getRecordUnitName(rec, wardMap)
        : (rec.unitNama ?? '');
      const doctorName = doctorMap
        ? getRecordDoctorName(rec, doctorMap)
        : (rec.namaDokter ?? '');
      const roomName = mapSimrsUnitToOptimusRoom(rec.ruangId, unitName);
      klpcmPulang.push(
        buildBaselineReviewPulangFromKlpcm(rec, roomName, doctorName)
      );
    }
    if (preservedPulang.length > 0 || klpcmPulang.length > 0) {
      nextPulang = [...preservedPulang, ...klpcmPulang];
    }

    const preservedRm = nextRm.filter(
      (r) => !r.id.startsWith('rm-klpcm-') && isReviewRmRowFilled(r)
    );
    const existingRmById = new Map(nextRm.map((r) => [r.id, r]));
    const coveredRm = new Set(
      preservedRm.map((r) => r.no_rm.trim().toUpperCase()).filter(Boolean)
    );
    const klpcmRm: OptimusReviewRmRow[] = [];
    for (const rec of ranapRecords) {
      const rowId = `rm-klpcm-${rec.id}`;
      if (dismissed.has(rowId)) continue;
      const normRm = rec.noRM.trim().toUpperCase();
      if (normRm && coveredRm.has(normRm)) continue;
      const existing = existingRmById.get(rowId);
      if (existing && manualSet.has(existing.id)) {
        klpcmRm.push(existing);
        continue;
      }
      const unitName = wardMap
        ? getRecordUnitName(rec, wardMap)
        : (rec.unitNama ?? '');
      const doctorName = doctorMap
        ? getRecordDoctorName(rec, doctorMap)
        : (rec.namaDokter ?? '');
      const roomName = mapSimrsUnitToOptimusRoom(rec.ruangId, unitName);
      klpcmRm.push(
        buildBaselineReviewRmFromKlpcm(rec, roomName, doctorName, periodKey)
      );
    }
    if (preservedRm.length > 0 || klpcmRm.length > 0) {
      nextRm = [...preservedRm, ...klpcmRm];
    }
  }

  return {
    ...bundle,
    kelengkapan_24jam: next24,
    review_pulang: nextPulang,
    review_rm: nextRm,
  };
}

export interface OptimusIndicatorInputPayload {
  id: string;
  unit_id: string;
  sub_unit: null;
  category_id: string;
  indicator_id: string;
  input_date: string;
  numerator_value: number;
  denominator_value: number;
  target: string;
  achievement_percentage: number;
  notes: string;
  attachment_url: null;
  created_at: string;
}

export function buildOptimusIndicatorInputPayload(params: {
  year: number;
  month: number;
  bundle: OptimusRekamMedisBundle;
  existingId?: string;
}): OptimusIndicatorInputPayload {
  const { year, month, bundle, existingId } = params;
  const mm = String(Math.max(1, Math.min(12, Math.floor(month)))).padStart(
    2,
    '0'
  );
  const periodPrefix = `${year}-${mm}`;
  const filled24 = bundle.kelengkapan_24jam.filter(isKelengkapan24RowFilled);
  const firstRowDate =
    filled24[0]?.tanggal &&
    /^\d{4}-\d{2}-\d{2}/.test(filled24[0].tanggal) &&
    filled24[0].tanggal.startsWith(periodPrefix)
      ? filled24[0].tanggal.slice(0, 10)
      : '';
  const todayIso = getLocalTodayIso();
  const input_date =
    firstRowDate ||
    (todayIso.startsWith(periodPrefix) ? todayIso : `${periodPrefix}-01`);

  const achievement = computeOptimusAchievement(bundle);

  const rekam_medis_details = {
    review_pulang: bundle.review_pulang,
    review_rm: bundle.review_rm,
    kelengkapan_24jam: bundle.kelengkapan_24jam,
    penyediaan_rm_rajal: bundle.penyediaan_rm_rajal || '00:02:00',
    penyediaan_rm_ranap: bundle.penyediaan_rm_ranap || '00:03:00',
    hasil_analisis: bundle.hasil_analisis || '',
  };

  return {
    id:
      existingId?.trim() ||
      `medcore-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 7)}`,
    unit_id: OPTIMUS_UNIT_ID,
    sub_unit: null,
    category_id: OPTIMUS_CATEGORY_ID,
    indicator_id: OPTIMUS_INDICATOR_ID,
    input_date,
    numerator_value: achievement.numerator,
    denominator_value: achievement.denominator,
    target: OPTIMUS_TARGET,
    achievement_percentage: achievement.percentage,
    notes: JSON.stringify({
      keterangan: bundle.keterangan || '',
      rekam_medis_details,
    }),
    attachment_url: null,
    created_at: new Date().toISOString(),
  };
}
