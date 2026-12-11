import crypto from 'node:crypto';
import {
  KLPCM_IGD_UNIT,
  KLPCM_RAJAL_UNITS,
  type CensusClass,
  type CensusDipindahkanPatientRow,
  type CensusDischargeWay,
  type CensusKeluarPatientRow,
  type CensusMasukPatientRow,
  type CensusMeninggalPatientRow,
  type DailyCensusSheet,
  type DoctorMaster,
  type HospitalVisitReportsData,
  type MedicalRecordFile,
  type OutpatientExpeditionRow,
  type OutpatientPoli,
  type VisitReportCountsRow,
} from './rm-types';

const KHANZA_AES_KEY = Buffer.from('Bar12345Bar12345', 'utf8');
const KHANZA_AES_IV = Buffer.from('sayangsamakhanza', 'utf8');

/**
 * Decrypts Khanza `AESsecurity.EnkripsiAES` strings (AES-128-CBC + PKCS5/PKCS7, Base64).
 * Handles unpadded Base64 entries found in `setting/database.xml`.
 */
export function decryptKhanzaAes(cipherBase64: string): string {
  const cleaned = cipherBase64.trim();
  if (!cleaned) return '';
  try {
    const padLen = (4 - (cleaned.length % 4)) % 4;
    const padded = cleaned + '='.repeat(padLen);
    const decipher = crypto.createDecipheriv(
      'aes-128-cbc',
      KHANZA_AES_KEY,
      KHANZA_AES_IV
    );
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(padded, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function encryptKhanzaAes(plainText: string): string {
  const cipher = crypto.createCipheriv(
    'aes-128-cbc',
    KHANZA_AES_KEY,
    KHANZA_AES_IV
  );
  const encrypted = Buffer.concat([
    cipher.update(Buffer.from(plainText, 'utf8')),
    cipher.final(),
  ]);
  return encrypted.toString('base64');
}

export function isValidSqlDate(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return (
    /^\d{4}-\d{2}-\d{2}/.test(trimmed) && !trimmed.startsWith('0000-00-00')
  );
}

/**
 * Computes patient age in completed years using Khanza `umurdaftar`/`sttsumur` or `tgl_lahir`.
 * Patients measured in days ('Hr') or months ('Bl') resolve to 0 years (< 18 -> pediatric).
 */
export function computePatientAgeYears(
  umurDaftar?: number | null,
  sttsUmur?: string | null,
  tglLahir?: string | null,
  refDate?: string | null
): number | null {
  const unit = (sttsUmur ?? '').trim();
  if (unit === 'Hr' || unit === 'Bl') {
    return 0;
  }
  if (
    unit === 'Th' &&
    typeof umurDaftar === 'number' &&
    Number.isFinite(umurDaftar) &&
    umurDaftar >= 0
  ) {
    return Math.floor(umurDaftar);
  }
  if (isValidSqlDate(tglLahir) && isValidSqlDate(refDate)) {
    const birth = String(tglLahir).slice(0, 10);
    const ref = String(refDate).slice(0, 10);
    const [by, bm, bd] = birth.split('-').map(Number);
    const [ry, rm, rd] = ref.split('-').map(Number);
    let age = ry - by;
    if (rm < bm || (rm === bm && rd < bd)) {
      age -= 1;
    }
    if (age >= 0 && age < 150) {
      return age;
    }
  }
  if (typeof umurDaftar === 'number' && Number.isFinite(umurDaftar) && umurDaftar >= 0) {
    return Math.floor(umurDaftar);
  }
  return null;
}

const AISYAH_CODES = new Set(['B0010', 'B0078', 'B0079', 'B0086', 'B0096']);
const FATIMAH_CODES = new Set(['B0005', 'B0080', 'B0081', 'B0115', 'B0083']);
const KHADIJAH_DEWASA_CODES = new Set([
  'B0070',
  'B0072',
  'B0117',
  'B0074',
  'B0076',
  'B0009',
]);
const KHADIJAH_BAYI_CODES = new Set([
  'B0071',
  'B0073',
  'B0075',
  'B0077',
  'B0012',
  'B0120',
  'B0020',
]);
const USMAN_REGULAR_CODES = new Set([
  'B0098',
  'B0099',
  'B0100',
  'B0101',
  'B0102',
  'B0103',
  'B0104',
  'B0105',
  'B0106',
  'B0107',
  'B0108',
]);
const USMAN_ISOLASI_CODES = new Set([
  'B0109',
  'B0110',
  'B0111',
  'B0112',
  'B0113',
  'B0114',
  'B0013',
]);
const ICU_CODES = new Set([
  'B0067',
  'B0092',
  'B0093',
  'B0043',
  'B0095',
  'B0094',
]);

export const TRACKED_INPATIENT_BANGSAL_CODES: string[] = [
  ...AISYAH_CODES,
  ...FATIMAH_CODES,
  ...KHADIJAH_DEWASA_CODES,
  ...KHADIJAH_BAYI_CODES,
  ...USMAN_REGULAR_CODES,
  ...USMAN_ISOLASI_CODES,
  ...ICU_CODES,
];

/**
 * Validated RSUD Al-Mulk room routing:
 * - Aisyah 1..5 -> Anak (<18 th) vs Dewasa (>=18 th) based on SIMRS patient age
 * - Fatimah 1..5 only -> Ranap Fatimah
 * - Khadijah 1,2,3,3A,3B,Isolasi -> Khadijah Dewasa
 * - Rooming In Khadijah + Perinatologi/Inkubator -> Khadijah Bayi
 * - Usman 1..11 (incl. HCU) -> Ranap Usman
 * - Usman 12..17 Isolasi + Usman Bin Affan Isolasi -> Ranap Usman Isolasi
 * - ICU/PICU/HCU/Khalid I -> ICU
 */
export function mapSimrsBangsalToSheetId(
  kdBangsal: string,
  nmBangsal: string,
  ageYears: number | null
): string | null {
  const kd = kdBangsal.trim().toUpperCase();
  const nm = nmBangsal.trim().toUpperCase();

  if (AISYAH_CODES.has(kd) || /^AISYAH\s+[1-5]$/.test(nm)) {
    return ageYears !== null && ageYears < 18
      ? 'ranap-aisyah-anak'
      : 'ranap-aisyah-dewasa';
  }
  if (FATIMAH_CODES.has(kd) || /^FATIMAH\s+[1-5]$/.test(nm)) {
    return 'ranap-fatimah';
  }
  if (
    KHADIJAH_DEWASA_CODES.has(kd) ||
    /^KHADIJAH\s+(1|2|3|3A|3B|\(ISOLASI\))$/.test(nm)
  ) {
    return 'ranap-khadijah-dewasa';
  }
  if (
    KHADIJAH_BAYI_CODES.has(kd) ||
    /^ROOMING IN KHADIJAH\s+(1|2|3A|3B)$/.test(nm) ||
    nm === 'PERINATOLOGI' ||
    nm === 'PERINATALOGI II' ||
    nm === 'INKUBATOR'
  ) {
    return 'ranap-khadijah-bayi';
  }
  if (
    USMAN_REGULAR_CODES.has(kd) ||
    /^USMAN\s+([1-9]|10|11)(\s*\(HCU\))?$/.test(nm)
  ) {
    return 'ranap-usman';
  }
  if (
    USMAN_ISOLASI_CODES.has(kd) ||
    /^USMAN\s+(1[2-7]\s*\(ISOLASI\)|BIN AFFAN\s*\(ISOLASI\))$/.test(nm)
  ) {
    return 'ranap-usman-isolasi';
  }
  if (
    ICU_CODES.has(kd) ||
    nm === 'ICU' ||
    nm === 'ICU DENGAN VENTILATOR' ||
    nm === 'ICU TANPA VENTILATOR' ||
    nm === 'KHALID BIN WALID I (ICU)' ||
    nm === 'HCU TANPA VENTILATOR' ||
    nm === 'PICU DENGAN VENTILATOR'
  ) {
    return 'ranap-icu';
  }
  return null;
}

const ROOM_CLASS_BY_CODE: Record<string, CensusClass> = {
  // Ranap Aisyah: 1->K1, 2->K2, 3..5->K3
  B0010: '1', // AISYAH 1
  B0078: '2', // AISYAH 2
  B0079: '3', // AISYAH 3
  B0086: '3', // AISYAH 4
  B0096: '3', // AISYAH 5
  // Ranap Fatimah: 1..2->K1, 3..4->K2, 5->K3
  B0005: '1', // FATIMAH 1
  B0080: '1', // FATIMAH 2
  B0081: '2', // FATIMAH 3
  B0115: '2', // FATIMAH 4
  B0083: '3', // FATIMAH 5
  // Ranap Khadijah Dewasa: 1->K1, 2->K2, 3/3A/3B->K3, Isolasi->NON_KELAS
  B0070: '1', // KHADIJAH 1
  B0072: '2', // KHADIJAH 2
  B0117: '3', // KHADIJAH 3
  B0074: '3', // KHADIJAH 3A
  B0076: '3', // KHADIJAH 3B
  B0009: 'NON_KELAS', // KHADIJAH (ISOLASI)
  // Ranap Khadijah Bayi / Perinatologi: NON_KELAS
  B0012: 'NON_KELAS', // PERINATOLOGI
  B0120: 'NON_KELAS', // PERINATALOGI II
  B0020: 'NON_KELAS', // INKUBATOR
  B0071: 'NON_KELAS', // ROOMING IN KHADIJAH 1
  B0073: 'NON_KELAS', // ROOMING IN KHADIJAH 2
  B0075: 'NON_KELAS', // ROOMING IN KHADIJAH 3A
  B0077: 'NON_KELAS', // ROOMING IN KHADIJAH 3B
  // Ranap Usman: 1..5->K1, 7..11->K2, 6(HCU)->NON_KELAS, 12..17 & Usman Bin Affan->NON_KELAS
  B0098: '1', // USMAN 1
  B0099: '1', // USMAN 2
  B0100: '1', // USMAN 3
  B0101: '1', // USMAN 4
  B0102: '1', // USMAN 5
  B0103: 'NON_KELAS', // USMAN 6 (HCU)
  B0104: '2', // USMAN 7
  B0105: '2', // USMAN 8
  B0106: '2', // USMAN 9
  B0107: '2', // USMAN 10
  B0108: '2', // USMAN 11
  B0109: 'NON_KELAS', // USMAN 12 (ISOLASI)
  B0110: 'NON_KELAS', // USMAN 13 (ISOLASI)
  B0111: 'NON_KELAS', // USMAN 14 (ISOLASI)
  B0112: 'NON_KELAS', // USMAN 15 (ISOLASI)
  B0113: 'NON_KELAS', // USMAN 16 (ISOLASI)
  B0114: 'NON_KELAS', // USMAN 17 (ISOLASI)
  B0013: 'NON_KELAS', // USMAN BIN AFFAN (ISOLASI)
  // Ruang Intensif (ICU / PICU / HCU): NON_KELAS
  B0067: 'NON_KELAS', // ICU
  B0092: 'NON_KELAS', // ICU Dengan Ventilator
  B0093: 'NON_KELAS', // ICU Tanpa Ventilator
  B0043: 'NON_KELAS', // KHALID BIN WALID I (ICU)
  B0095: 'NON_KELAS', // HCU Tanpa Ventilator
  B0094: 'NON_KELAS', // PICU Dengan Ventilator
};

/**
 * Resolves RSUD Al-Mulk's official inpatient class strictly from the room (`kd_bangsal` / `nm_bangsal`).
 * Staff can still override titip-kelas manually in the UI (`manualClassOverride`).
 */
export function mapSimrsBangsalToDefaultClass(
  kdBangsal: string,
  nmBangsal: string
): CensusClass {
  const byCode = ROOM_CLASS_BY_CODE[kdBangsal.trim().toUpperCase()];
  if (byCode) return byCode;

  const nm = nmBangsal.trim().toUpperCase();
  if (!nm) return '';
  if (nm === 'AISYAH 1') return '1';
  if (nm === 'AISYAH 2') return '2';
  if (/^AISYAH\s+[3-5]$/.test(nm)) return '3';
  if (/^FATIMAH\s+[12]$/.test(nm)) return '1';
  if (/^FATIMAH\s+[34]$/.test(nm)) return '2';
  if (nm === 'FATIMAH 5') return '3';
  if (nm === 'KHADIJAH 1') return '1';
  if (nm === 'KHADIJAH 2') return '2';
  if (/^KHADIJAH\s+(3|3A|3B)$/.test(nm)) return '3';
  if (
    nm === 'KHADIJAH (ISOLASI)' ||
    /^ROOMING IN KHADIJAH\s+(1|2|3A|3B)$/.test(nm) ||
    nm === 'PERINATOLOGI' ||
    nm === 'PERINATALOGI II' ||
    nm === 'INKUBATOR'
  ) {
    return 'NON_KELAS';
  }
  if (/^USMAN\s+[1-5]$/.test(nm)) return '1';
  if (/^USMAN\s+([7-9]|10|11)$/.test(nm)) return '2';
  if (
    /^USMAN\s+6\s*\(HCU\)$/.test(nm) ||
    /^USMAN\s+(1[2-7]\s*\(ISOLASI\)|BIN AFFAN\s*\(ISOLASI\))$/.test(nm)
  ) {
    return 'NON_KELAS';
  }
  if (
    nm === 'ICU' ||
    nm === 'ICU DENGAN VENTILATOR' ||
    nm === 'ICU TANPA VENTILATOR' ||
    nm === 'KHALID BIN WALID I (ICU)' ||
    nm === 'HCU TANPA VENTILATOR' ||
    nm === 'PICU DENGAN VENTILATOR'
  ) {
    return 'NON_KELAS';
  }
  return '';
}

export function mapSimrsKelasToCensusClass(
  sepKlsRawat?: string | null,
  kamarKelas?: string | null,
  sheetId?: string,
  kdBangsal?: string | null,
  nmBangsal?: string | null
): CensusClass {
  const roomDefault = mapSimrsBangsalToDefaultClass(
    kdBangsal ?? '',
    nmBangsal ?? ''
  );
  if (roomDefault) {
    return roomDefault;
  }
  const km = (kamarKelas ?? '').trim().toUpperCase();
  if (/\bKELAS\s*(3|III)\b/.test(km)) return '3';
  if (/\bKELAS\s*(2|II)\b/.test(km)) return '2';
  if (/\bKELAS\s*(1|I)\b/.test(km)) return '1';
  const sep = (sepKlsRawat ?? '').trim();
  if (sep === '1' || sep === '2' || sep === '3') {
    return sep;
  }
  if (
    sheetId === 'ranap-usman-isolasi' ||
    sheetId === 'ranap-khadijah-bayi' ||
    sheetId === 'ranap-icu'
  ) {
    return 'NON_KELAS';
  }
  return '';
}

export function mapSimrsDischargeWay(
  sttsPulang: string,
  hasRujuk = false
): CensusDischargeWay {
  const s = sttsPulang.trim().toLowerCase();
  if (hasRujuk || s.includes('rujuk')) return 'DIRUJUK';
  if (
    s === 'aps' ||
    s.includes('permintaan sendiri') ||
    s.includes('pulang paksa')
  ) {
    return 'APS';
  }
  if (!s || s === '-' || s === 'pindah kamar' || s === 'meninggal' || s === '+') {
    return '';
  }
  return 'SEMBUH';
}

export function mapDischargeWayToSimrsSttsPulang(
  way: CensusDischargeWay
): string | null {
  if (way === 'SEMBUH') return 'Sembuh';
  if (way === 'APS') return 'APS';
  if (way === 'DIRUJUK') return 'Rujuk';
  return null;
}

export type ClassifiedOutcomeSection =
  | 'keluar'
  | 'dipindahkan'
  | 'meninggalKurang48'
  | 'meninggalLebih48'
  | null;

export function classifyInpatientOutcome(params: {
  sttsPulang: string;
  tglKeluar?: string | null;
  jamKeluar?: string | null;
  firstMasukTgl?: string | null;
  firstMasukJam?: string | null;
  hasRujuk?: boolean;
  hasPasienMati?: boolean;
}): { section: ClassifiedOutcomeSection; caraPulang: CensusDischargeWay } {
  const stts = params.sttsPulang.trim();
  const sttsLower = stts.toLowerCase();

  if (!isValidSqlDate(params.tglKeluar) || stts === '-' || stts === '') {
    return { section: null, caraPulang: '' };
  }
  if (sttsLower === 'pindah kamar') {
    return { section: 'dipindahkan', caraPulang: '' };
  }
  if (sttsLower === 'meninggal' || stts === '+' || params.hasPasienMati) {
    const startMs = isValidSqlDate(params.firstMasukTgl)
      ? Date.parse(
          `${String(params.firstMasukTgl).slice(0, 10)}T${
            params.firstMasukJam && /^\d{2}:\d{2}/.test(params.firstMasukJam)
              ? params.firstMasukJam.slice(0, 8)
              : '00:00:00'
          }`
        )
      : Number.NaN;
    const endMs = Date.parse(
      `${String(params.tglKeluar).slice(0, 10)}T${
        params.jamKeluar && /^\d{2}:\d{2}/.test(params.jamKeluar)
          ? params.jamKeluar.slice(0, 8)
          : '00:00:00'
      }`
    );
    const diffHours =
      !Number.isNaN(startMs) && !Number.isNaN(endMs)
        ? (endMs - startMs) / 3_600_000
        : 48;
    return {
      section: diffHours < 48 ? 'meninggalKurang48' : 'meninggalLebih48',
      caraPulang: '',
    };
  }

  return {
    section: 'keluar',
    caraPulang: mapSimrsDischargeWay(stts, params.hasRujuk),
  };
}

const POLI_CODE_TO_EXPEDITION: Record<string, OutpatientPoli> = {
  IGDK: 'IGD',
  IGD: 'IGD',
  UGD: 'IGD',
  P001: 'Poli Umum',
  P003: 'Poli Anak',
  P006: 'Laboratorium',
  U0012: 'Poli Dots',
  U0013: 'Poli Arafah',
  U0014: 'Poli Gigi',
  U0016: 'Poli Penyakit Dalam',
  U0017: 'Poli KIA',
  U0018: 'Poli Obgyn',
  U0019: 'Rawat Jalan',
  U0020: 'Medical Check Up (MCU)',
  U0021: 'Poli Geriatri',
  U0022: 'Emergency Kebidanan (EK)',
  U0023: 'Medical Check Up Covid (MCU)',
  U0024: 'Radiologi',
  U0025: 'Poli Bedah',
  U0026: 'Poli Saraf',
  U0027: 'MOW / MOP',
  U0028: 'Iterasi Obat',
  U0029: 'Medical Check Up Vaksin Internasional',
  U0030: 'Kesehatan Lingkungan',
};

export function mapSimrsPoliToExpeditionPoli(
  kdPoli: string,
  nmPoli: string
): OutpatientPoli | '' {
  const byCode = POLI_CODE_TO_EXPEDITION[kdPoli.trim().toUpperCase()];
  if (byCode) return byCode;
  const upper = nmPoli.trim().toUpperCase();
  if (
    upper === 'IGD' ||
    upper === 'UGD' ||
    upper.includes('IGD') ||
    upper.includes('GAWAT DARURAT')
  ) {
    return 'IGD';
  }
  if (upper.includes('EMERGENCY KEBIDANAN') || upper === 'EK') {
    return 'Emergency Kebidanan (EK)';
  }
  if (upper.includes('PENYAKIT DALAM')) return 'Poli Penyakit Dalam';
  if (upper.includes('ANAK')) return 'Poli Anak';
  if (upper.includes('LABORATORIUM') || upper.includes('LABORAT')) {
    return 'Laboratorium';
  }
  if (upper.includes('RADIOLOGI')) return 'Radiologi';
  if (upper.includes('BEDAH')) return 'Poli Bedah';
  if (upper.includes('OBGYN') || upper.includes('KANDUNGAN')) return 'Poli Obgyn';
  if (upper.includes('KIA')) return 'Poli KIA';
  if (upper.includes('GERIATRI')) return 'Poli Geriatri';
  if (upper.includes('DOTS')) return 'Poli Dots';
  if (upper.includes('GIGI')) return 'Poli Gigi';
  if (upper.includes('VAKSIN')) return 'Medical Check Up Vaksin Internasional';
  if (upper.includes('COVID')) return 'Medical Check Up Covid (MCU)';
  if (upper.includes('MCU') || upper.includes('MEDICAL CHECK')) {
    return 'Medical Check Up (MCU)';
  }
  if (upper.includes('SARAF') || upper.includes('SYARAF')) return 'Poli Saraf';
  if (upper.includes('ARAFAH')) return 'Poli Arafah';
  if (upper.includes('MOW') || upper.includes('MOP')) return 'MOW / MOP';
  if (upper.includes('ITERASI')) return 'Iterasi Obat';
  if (upper.includes('KESEHATAN LINGKUNGAN') || upper.includes('KESLING')) {
    return 'Kesehatan Lingkungan';
  }
  if (upper.includes('RAWAT JALAN')) return 'Rawat Jalan';
  if (upper.includes('UMUM')) return 'Poli Umum';
  return '';
}

const POLI_CODE_TO_VISIT_ROW: Record<string, string> = {
  U0016: 'vj-1', // PENYAKIT DALAM
  P003: 'vj-2', // ANAK
  U0025: 'vj-3', // BEDAH
  U0018: 'vj-4', // OBGYN
  U0014: 'vj-5', // GIGI
  U0026: 'vj-6', // SARAF
  P001: 'vj-7', // UMUM
  U0013: 'vj-8', // ARAFAH
  U0012: 'vj-9', // DOTS
  U0020: 'vj-10', // MCU
  U0023: 'vj-10', // MCU COVID
  P006: 'vj-11', // LABORATORIUM
  U0024: 'vj-12', // RADIOLOGI
  U0029: 'vj-13', // MCU VAKSIN
  U0027: 'vj-14', // MOW/MOP
  IGDK: 'vj-15', // IGD
};

export function mapSimrsPoliToVisitReportRowId(
  kdPoli: string,
  nmPoli: string
): string | null {
  const byCode = POLI_CODE_TO_VISIT_ROW[kdPoli.trim().toUpperCase()];
  if (byCode) return byCode;
  const upper = nmPoli.trim().toUpperCase();
  if (upper.includes('PENYAKIT DALAM')) return 'vj-1';
  if (upper.includes('ANAK')) return 'vj-2';
  if (upper.includes('BEDAH')) return 'vj-3';
  if (upper.includes('OBGYN') || upper.includes('KANDUNGAN')) return 'vj-4';
  if (upper.includes('GIGI')) return 'vj-5';
  if (upper.includes('SARAF') || upper.includes('SYARAF')) return 'vj-6';
  if (upper.includes('UMUM')) return 'vj-7';
  if (upper.includes('ARAFAH')) return 'vj-8';
  if (upper.includes('DOTS')) return 'vj-9';
  if (upper.includes('VAKSIN')) return 'vj-13';
  if (upper.includes('MCU') || upper.includes('MEDICAL CHECK')) return 'vj-10';
  if (upper.includes('LABORAT')) return 'vj-11';
  if (upper.includes('RADIOLOGI')) return 'vj-12';
  if (upper.includes('MOW')) return 'vj-14';
  if (upper.includes('IGD') || upper.includes('UGD')) return 'vj-15';
  return null;
}

const PENJAB_TO_VISIT_COL: Record<string, keyof VisitReportCountsRow> = {
  A03: 'ktpKk',
  A02: 'tunai',
  BPJ: 'bpjs',
  BKS: 'bankesos',
  BKD: 'bankesos',
  SPJ: 'bankesos',
  TCM: 'prognasTcm',
  JMN: 'jaminan',
  BKK: 'ketenagaKerjaan',
  THL: 'jaminanThl',
  JRS: 'jasaRaharja',
  MCH: 'mcuHaji',
};

export function mapSimrsPenjabToVisitColumn(
  kdPj: string,
  pngJawab?: string
): keyof VisitReportCountsRow | null {
  const byCode = PENJAB_TO_VISIT_COL[kdPj.trim().toUpperCase()];
  if (byCode) return byCode;
  const upper = (pngJawab ?? '').trim().toUpperCase();
  if (upper.includes('KTP')) return 'ktpKk';
  if (upper.includes('TUNAI') || upper === 'UMUM') return 'tunai';
  if (upper.includes('KETENAGAKERJAAN')) return 'ketenagaKerjaan';
  if (upper.includes('BPJS')) return 'bpjs';
  if (upper.includes('BANKESOS') || upper.includes('BANKESDA') || upper.includes('SINERGI')) {
    return 'bankesos';
  }
  if (upper.includes('TCM')) return 'prognasTcm';
  if (upper.includes('THL')) return 'jaminanThl';
  if (upper.includes('RAHARJA')) return 'jasaRaharja';
  if (upper.includes('MCU')) return 'mcuHaji';
  if (upper.includes('JAMINAN')) return 'jaminan';
  return null;
}

export function isDalamKotaSukabumi(
  nmKab?: string | null,
  alamat?: string | null
): boolean {
  const kab = (nmKab ?? '').trim().toUpperCase();
  if (kab) {
    if (/\bKAB(?:UPATEN)?\b/.test(kab)) return false;
    return kab.includes('KOTA SUKABUMI') || kab === 'SUKABUMI';
  }
  const addr = (alamat ?? '').trim().toUpperCase();
  return addr.includes('KOTA SUKABUMI');
}

function findExistingCensusMatch<T extends CensusMasukPatientRow>(
  existingRows: T[],
  incomingRow: T
): T | undefined {
  if (incomingRow.simrsNoRawat) {
    const byRawat = existingRows.find(
      (r) =>
        r.simrsNoRawat === incomingRow.simrsNoRawat &&
        (!incomingRow.simrsKdKamar ||
          !r.simrsKdKamar ||
          r.simrsKdKamar === incomingRow.simrsKdKamar)
    );
    if (byRawat) return byRawat;
  }
  if (incomingRow.noRM) {
    return existingRows.find(
      (r) => !r.simrsNoRawat && r.noRM.trim() === incomingRow.noRM.trim()
    );
  }
  return undefined;
}

function mergeCensusRowArray<T extends CensusMasukPatientRow>(
  existingRows: T[],
  incomingRows: T[]
): T[] {
  const matchedExistingIds = new Set<string>();
  const merged = incomingRows.map((inc) => {
    const prev = findExistingCensusMatch(existingRows, inc);
    if (!prev) return inc;
    matchedExistingIds.add(prev.id);
    const keepManualClass =
      prev.manualClassOverride || (!inc.kelas && Boolean(prev.kelas));
    return {
      ...inc,
      id: prev.id,
      kelas: keepManualClass ? prev.kelas : inc.kelas,
      manualClassOverride: keepManualClass || undefined,
    };
  });

  // Preserve purely manual rows entered locally (those without simrsNoRawat)
  const manualOnly = existingRows.filter(
    (r) =>
      !r.simrsNoRawat &&
      !matchedExistingIds.has(r.id) &&
      (r.noRM.trim() !== '' || r.namaPasien.trim() !== '')
  );

  return [...merged, ...manualOnly];
}

/**
 * Merges SIMRS-pulled DailyCensusSheet with existing local hybrid overrides:
 * - Preserves manual `kelas` overrides when SIMRS lacks class info or staff locked manual class
 * - Preserves purely manual local patient rows (without `simrsNoRawat`)
 * - Preserves manual `tempatTidurTersedia` if SIMRS returned 0
 */
export function mergeSimrsCensusSheet(
  existing: DailyCensusSheet | undefined,
  incoming: DailyCensusSheet
): DailyCensusSheet {
  if (!existing) return incoming;
  return {
    ...incoming,
    id: existing.id || incoming.id,
    tempatTidurTersedia:
      incoming.tempatTidurTersedia > 0
        ? incoming.tempatTidurTersedia
        : existing.tempatTidurTersedia,
    masuk: mergeCensusRowArray<CensusMasukPatientRow>(
      existing.masuk,
      incoming.masuk
    ),
    keluar: mergeCensusRowArray<CensusKeluarPatientRow>(
      existing.keluar,
      incoming.keluar
    ),
    pindahan: mergeCensusRowArray<CensusMasukPatientRow>(
      existing.pindahan,
      incoming.pindahan
    ),
    dipindahkan: mergeCensusRowArray<CensusDipindahkanPatientRow>(
      existing.dipindahkan,
      incoming.dipindahkan
    ),
    meninggalKurang48: mergeCensusRowArray<CensusMeninggalPatientRow>(
      existing.meninggalKurang48,
      incoming.meninggalKurang48
    ),
    meninggalLebih48: mergeCensusRowArray<CensusMeninggalPatientRow>(
      existing.meninggalLebih48,
      incoming.meninggalLebih48
    ),
  };
}

/**
 * Merges SIMRS OutpatientExpeditionRows for a single target date into the full expedition list,
 * keeping all other dates intact and preserving manual local notes & manual rows.
 */
export function mergeSimrsExpeditionRows(
  existingAll: OutpatientExpeditionRow[],
  targetDate: string,
  incomingForDate: OutpatientExpeditionRow[]
): OutpatientExpeditionRow[] {
  const otherDates = existingAll.filter((r) => r.tanggal !== targetDate);
  const existingForDate = existingAll.filter((r) => r.tanggal === targetDate);
  const matchedIds = new Set<string>();

  const mergedDate = incomingForDate.map((inc) => {
    const prev = existingForDate.find(
      (r) =>
        (inc.simrsNoRawat && r.simrsNoRawat === inc.simrsNoRawat) ||
        (!r.simrsNoRawat &&
          r.noRM.trim() === inc.noRM.trim() &&
          r.namaPoli === inc.namaPoli)
    );
    if (!prev) return inc;
    matchedIds.add(prev.id);
    return {
      ...inc,
      id: prev.id,
      namaPoli: inc.namaPoli || prev.namaPoli,
      jamPenyediaanRM: inc.jamPenyediaanRM || prev.jamPenyediaanRM,
      keterangan: prev.keterangan || inc.keterangan,
      pengembalian: inc.pengembalian || prev.pengembalian,
    };
  });

  const manualOnlyForDate = existingForDate.filter(
    (r) => !r.simrsNoRawat && !matchedIds.has(r.id)
  );

  return [...otherDates, ...mergedDate, ...manualOnlyForDate];
}

const DOKTER_CODE_TO_MASTER_ID: Record<string, string> = {
  D00163: 'doc-hijrah',
  D00055: 'doc-niko',
  D00059: 'doc-dhyniek',
  D0000035: 'doc-ferry',
  D00374: 'doc-haris',
  D00373: 'doc-billy',
  D00375: 'doc-muthiah',
  D00387: 'doc-asep',
};

function extractDoctorCoreTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/\b(dr|sp|pd|og|n|b|a|rad|m\.?kes|finasim|s\.?ked)\b/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

/**
 * Maps SIMRS `kd_dokter` / `nm_dokter` into MEDCORE RM's DoctorMaster ID.
 */
export function mapSimrsDokterToDoctorId(
  kdDokter: string,
  nmDokter: string,
  doctors: DoctorMaster[]
): string {
  const mappedId = DOKTER_CODE_TO_MASTER_ID[kdDokter.trim().toUpperCase()];
  if (mappedId && doctors.some((d) => d.id === mappedId)) {
    return mappedId;
  }
  const simrsTokens = extractDoctorCoreTokens(nmDokter);
  if (simrsTokens.length > 0) {
    let bestId = '';
    let bestScore = 0;
    for (const doc of doctors) {
      const docTokens = new Set(extractDoctorCoreTokens(doc.nama));
      let score = 0;
      for (const t of simrsTokens) {
        if (docTokens.has(t)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestId = doc.id;
      }
    }
    if (bestScore > 0 && bestId) {
      return bestId;
    }
  }
  return doctors[0]?.id ?? '';
}

const KLPCM_RAJAL_UNIT_BY_NAME = new Map<string, string>(
  KLPCM_RAJAL_UNITS.map((u) => [u.nama.toUpperCase(), u.id])
);

const EXCLUDED_KLPCM_POLI_CODES = new Set(['P006', 'U0024']);

const EXPEDITION_TO_KLPCM_ALIAS: Record<string, { id: string; nama: string }> = {
  'Poli Saraf': { id: 'poli-syaraf', nama: 'Poli Saraf' },
  'Medical Check Up (MCU)': { id: 'poli-mcu', nama: 'Medical Check Up (MCU)' },
  'Medical Check Up Covid (MCU)': { id: 'poli-mcu', nama: 'Medical Check Up Covid (MCU)' },
  'Medical Check Up Vaksin Internasional': {
    id: 'poli-vaksin-internasional',
    nama: 'Medical Check Up Vaksin Internasional',
  },
};

/**
 * Maps SIMRS Khanza `kd_poli` / `nm_poli` into a KLPCM unit (`rajal` or `igd`).
 * Excludes diagnostic/pharmacy support units (Lab, Radiologi, Farmasi) matching JakSIMPUS rules.
 */
export function mapSimrsPoliToKlpcmUnit(
  kdPoli: string,
  nmPoli: string
): { layanan: 'rajal' | 'igd'; ruangId: string; unitNama: string } | null {
  const kd = kdPoli.trim().toUpperCase();
  const nm = nmPoli.trim();
  const upper = nm.toUpperCase();

  if (
    EXCLUDED_KLPCM_POLI_CODES.has(kd) ||
    upper.includes('LABORAT') ||
    upper.includes('RADIOLOGI') ||
    upper.includes('FARMASI') ||
    upper.includes('APOTEK')
  ) {
    return null;
  }

  if (
    kd === 'IGDK' ||
    upper === 'IGD' ||
    upper === 'UGD' ||
    upper.includes('IGD') ||
    upper.includes('GAWAT DARURAT')
  ) {
    return {
      layanan: 'igd',
      ruangId: KLPCM_IGD_UNIT.id,
      unitNama: KLPCM_IGD_UNIT.nama,
    };
  }

  if (kd === 'U0027' || upper.includes('MOW') || upper.includes('MOP')) {
    return {
      layanan: 'rajal',
      ruangId: 'poli-mow-mop',
      unitNama: 'Poli MOW/MOP',
    };
  }

  const mappedPoli = mapSimrsPoliToExpeditionPoli(kd, nm);
  if (mappedPoli) {
    const klpcmAlias = EXPEDITION_TO_KLPCM_ALIAS[mappedPoli];
    if (klpcmAlias) {
      return {
        layanan: 'rajal',
        ruangId: klpcmAlias.id,
        unitNama: klpcmAlias.nama,
      };
    }
    const id =
      KLPCM_RAJAL_UNIT_BY_NAME.get(mappedPoli.toUpperCase()) ??
      `poli-${mappedPoli.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    return {
      layanan: 'rajal',
      ruangId: id,
      unitNama: mappedPoli,
    };
  }

  if (!nm && !kd) return null;
  const fallbackName = nm || `Poli ${kd}`;
  const slug = fallbackName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return {
    layanan: 'rajal',
    ruangId: slug.startsWith('poli-') ? slug : `poli-${slug || kd.toLowerCase()}`,
    unitNama: fallbackName,
  };
}

/**
 * Resolves SIMRS doctor for KLPCM across Ranap, Rajal, and IGD.
 * Unlike `mapSimrsDokterToDoctorId`, keeps the original SIMRS doctor name & stable ID
 * when the doctor (e.g. IGD / Poli Umum / Poli Gigi) is not in the inpatient specialist master.
 */
export function resolveSimrsDoctorForKlpcm(
  kdDokter: string,
  nmDokter: string,
  doctors: DoctorMaster[]
): { dpjpId: string; namaDokter: string } {
  const cleanCode = kdDokter.trim().toUpperCase();
  const cleanName = nmDokter.trim();

  const mappedCodeId = DOKTER_CODE_TO_MASTER_ID[cleanCode];
  if (mappedCodeId) {
    const found = doctors.find((d) => d.id === mappedCodeId);
    if (found) return { dpjpId: found.id, namaDokter: found.nama };
  }

  const simrsTokens = extractDoctorCoreTokens(cleanName);
  if (simrsTokens.length > 0) {
    let bestDoc: DoctorMaster | undefined;
    let bestScore = 0;
    for (const doc of doctors) {
      const docTokens = new Set(extractDoctorCoreTokens(doc.nama));
      let score = 0;
      for (const t of simrsTokens) {
        if (docTokens.has(t)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestDoc = doc;
      }
    }
    if (bestScore > 0 && bestDoc) {
      return { dpjpId: bestDoc.id, namaDokter: bestDoc.nama };
    }
  }

  if (cleanCode || cleanName) {
    const stableSlug = (cleanCode || cleanName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return {
      dpjpId: `simrs-doc-${stableSlug}`,
      namaDokter: cleanName || cleanCode,
    };
  }

  const fallback = doctors[0];
  return {
    dpjpId: fallback?.id ?? 'doc-unassigned',
    namaDokter: fallback?.nama ?? 'Dokter Belum Tercatat',
  };
}

/**
 * Merges SIMRS-pulled KLPCM records with local manual 3-tupoksi checklists, statuses, and manual rows.
 */
export function mergeSimrsAssemblingRecords(
  existing: MedicalRecordFile[],
  incoming: MedicalRecordFile[],
  options?: {
    windowStart?: string;
    windowEnd?: string;
    deletedNoRawat?: Iterable<string>;
  }
): MedicalRecordFile[] {
  const deletedSet = new Set(options?.deletedNoRawat ?? []);
  const filteredIncoming =
    deletedSet.size > 0
      ? incoming.filter((inc) => !inc.simrsNoRawat || !deletedSet.has(inc.simrsNoRawat))
      : incoming;

  const matchedIds = new Set<string>();

  const mergedIncoming = filteredIncoming.map((inc) => {
    const prev = existing.find(
      (r) =>
        (inc.simrsNoRawat && r.simrsNoRawat === inc.simrsNoRawat) ||
        (!r.simrsNoRawat &&
          r.noRM.trim() === inc.noRM.trim() &&
          r.tglPulang === inc.tglPulang &&
          r.ruangId === inc.ruangId)
    );
    if (!prev) return inc;
    matchedIds.add(prev.id);
    return {
      ...inc,
      id: prev.id,
      tglKembaliRM:
        inc.tglKembaliRM && inc.tglKembaliRM !== inc.tglPulang
          ? inc.tglKembaliRM
          : prev.tglKembaliRM || inc.tglKembaliRM,
      checklist: prev.checklist,
      status: prev.status,
      petugasAssembling: prev.petugasAssembling || inc.petugasAssembling,
      catatanTambahan: prev.catatanTambahan,
    };
  });

  const windowStart = options?.windowStart;
  const windowEnd = options?.windowEnd;

  const preservedExisting = existing.filter((r) => {
    if (matchedIds.has(r.id)) return false;
    if (r.simrsNoRawat && deletedSet.has(r.simrsNoRawat)) return false;
    if (!r.simrsNoRawat) return true;
    // Preserve SIMRS records from outside the currently synced date window
    if (windowStart && windowEnd && (r.tglPulang < windowStart || r.tglPulang > windowEnd)) {
      return true;
    }
    return false;
  });

  return [...mergedIncoming, ...preservedExisting];
}

/**
 * Merges SIMRS-pulled Visit Reports (Kunjungan Rajal & Ranap + Kota & Luar Kota)
 * while preserving rows that RM staff manually edited for the same period/year.
 */
export function mergeSimrsVisitReports(
  existing: HospitalVisitReportsData | undefined,
  incoming: HospitalVisitReportsData,
  options?: {
    manualVisitReportRowKeys?: Iterable<string>;
    manualCityVisitKeys?: Iterable<string>;
  }
): HospitalVisitReportsData {
  if (!existing) return incoming;

  const manualRowSet = new Set(options?.manualVisitReportRowKeys ?? []);
  const manualCitySet = new Set(options?.manualCityVisitKeys ?? []);

  const incomingLabel = incoming.kunjunganBulanLabel.trim().toUpperCase();
  const existingLabel = existing.kunjunganBulanLabel.trim().toUpperCase();

  let kunjunganRows = incoming.kunjunganRows;
  if (existingLabel === incomingLabel && manualRowSet.size > 0) {
    const existingById = new Map(existing.kunjunganRows.map((r) => [r.id, r]));
    kunjunganRows = incoming.kunjunganRows.map((row) => {
      const key = `${incomingLabel}::${row.id}`;
      if (manualRowSet.has(key)) {
        return existingById.get(row.id) ?? row;
      }
      return row;
    });
  }

  let kotaLuarKotaRows = incoming.kotaLuarKotaRows;
  if (existing.kotaLuarKotaYear === incoming.kotaLuarKotaYear && manualCitySet.size > 0) {
    const existingCityById = new Map(
      existing.kotaLuarKotaRows.map((r) => [r.id, r])
    );
    kotaLuarKotaRows = incoming.kotaLuarKotaRows.map((row) => {
      const key = `${incoming.kotaLuarKotaYear}::${row.id}`;
      if (manualCitySet.has(key)) {
        return existingCityById.get(row.id) ?? row;
      }
      return row;
    });
  }

  return {
    ...incoming,
    kunjunganRows,
    kotaLuarKotaRows,
  };
}
