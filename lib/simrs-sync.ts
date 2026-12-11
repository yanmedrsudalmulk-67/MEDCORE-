import type { Connection, RowDataPacket } from 'mysql2/promise';
import {
  CENSUS_WARD_GROUPS,
  TOP_DISEASE_RANAP_ROOMS,
  type CensusDipindahkanPatientRow,
  type CensusKeluarPatientRow,
  type CensusMasukPatientRow,
  type CensusMeninggalPatientRow,
  type CensusReportPeriodSelection,
  type CityVisitMonthRow,
  type DailyCensusEntry,
  type DailyCensusSheet,
  type DoctorMaster,
  type MedicalRecordFile,
  type OptimusRekamMedisBundle,
  type OutpatientExpeditionRow,
  type SimrsPendingMutation,
  type TopDiseaseCategory,
  type TopDiseaseRoomSummary,
  type TopDiseaseRow,
  type TopDiseasesCategorySummary,
  type TopDiseasesReportPayload,
  type VisitReportCountsRow,
  mapPaymentLabelToSimrsKdPj,
  mapSimrsPenjabToPaymentLabel,
  resolveReportingWardId,
} from './rm-types';
import {
  MONTH_NAMES_ID,
  type TopDiseaseAccumulator,
  accumulateTopDiseaseEntry,
  finalizeTopDiseaseBucket,
  formatPeriodKey,
  getCensusReportPeriodMeta,
  getLocalDateTimeSql,
  getLocalTodayIso,
  isSirsRlExcludedIcd3,
  normalizeSirsIcd3Code,
  syncSheetToDailyCensusEntry,
} from './rm-calculations';
import {
  buildSimrsOptimusBundleFromSnapshots,
  createEmptyOptimusBundle,
  mapSimrsUnitToOptimusRoom,
  type SimrsModuleAdoptionFlags,
  type SimrsRanapOptimusSnapshot,
} from './optimus-rm';
import {
  createEmptyVisitReportsState,
  createKlpcmChecklist,
} from './rm-seed';
import {
  classifyInpatientOutcome,
  computePatientAgeYears,
  isDalamKotaSukabumi,
  isValidSqlDate,
  mapDischargeWayToSimrsSttsPulang,
  mapSimrsBangsalToSheetId,
  mapSimrsKelasToCensusClass,
  mapSimrsPenjabToVisitColumn,
  mapSimrsPoliToExpeditionPoli,
  mapSimrsPoliToKlpcmUnit,
  mapSimrsPoliToVisitReportRowId,
  resolveSimrsDoctorForKlpcm,
} from './simrs-mapping';
import { getCensusSheetLabel } from './rm-types';

const ALLOWED_SIMRS_KDPJ = new Set([
  'BPJ',
  'A02',
  'A03',
  'THL',
  'BKK',
  'JRS',
  'MCH',
  'BKD',
  'BKS',
  'JMN',
  'TCM',
  'SPJ',
]);

interface RawInpatientStayRow extends RowDataPacket {
  no_rawat: string;
  kd_kamar: string;
  tgl_masuk: string | null;
  jam_masuk: string | null;
  tgl_keluar: string | null;
  jam_keluar: string | null;
  lama: number | null;
  stts_pulang: string | null;
  diagnosa_awal: string | null;
  diagnosa_akhir: string | null;
  no_rkm_medis: string;
  kd_pj: string;
  umurdaftar: number | null;
  sttsumur: string | null;
  nm_pasien: string | null;
  jk: 'L' | 'P' | null;
  tgl_lahir: string | null;
  kd_bangsal: string;
  kamar_kelas: string | null;
  nm_bangsal: string | null;
  png_jawab: string | null;
  sep_klsrawat: string | null;
  icd_diag: string | null;
  first_masuk_dt: string | null;
  is_pindahan: number;
  has_rujuk: number;
  has_mati: number;
}

interface RawBedCountRow extends RowDataPacket {
  kd_bangsal: string;
  nm_bangsal: string | null;
  total_tt: number;
}

interface RawExpeditionRow extends RowDataPacket {
  no_rawat: string;
  tgl_registrasi: string;
  jam_reg: string | null;
  no_rkm_medis: string;
  kd_poli: string | null;
  nm_poli: string | null;
  kd_pj: string;
  png_jawab: string | null;
  stts: string | null;
  nm_pasien: string | null;
  mutasi_status: string | null;
  mutasi_dikirim: string | null;
  mutasi_kembali: string | null;
  is_ranap: number;
}

interface RawVisitRajalRow extends RowDataPacket {
  kd_poli: string | null;
  nm_poli: string | null;
  kd_pj: string;
  png_jawab: string | null;
  jk: 'L' | 'P' | null;
  stts_daftar: string | null;
  cnt: number;
}

interface RawVisitRanapRow extends RowDataPacket {
  kd_pj: string;
  png_jawab: string | null;
  jk: 'L' | 'P' | null;
  stts_daftar: string | null;
  cnt: number;
}

interface RawCityVisitRow extends RowDataPacket {
  bulan_num: number;
  jk: 'L' | 'P' | null;
  nm_kab: string | null;
  alamat: string | null;
  cnt: number;
}

function getAllSheetDefaults(): Map<string, number> {
  const map = new Map<string, number>();
  for (const g of CENSUS_WARD_GROUPS) {
    for (const s of g.sheets) {
      map.set(s.id, s.defaultTT);
    }
  }
  return map;
}

export async function fetchSheetBedCapacities(
  conn: Connection
): Promise<Map<string, number>> {
  const defaults = getAllSheetDefaults();
  const counts = new Map<string, number>();

  const [rows] = await conn.query<RawBedCountRow[]>(
    `SELECT b.kd_bangsal, b.nm_bangsal, COUNT(k.kd_kamar) AS total_tt
     FROM bangsal b
     JOIN kamar k ON k.kd_bangsal = b.kd_bangsal
     WHERE b.status = '1' AND k.statusdata = '1'
     GROUP BY b.kd_bangsal, b.nm_bangsal`
  );

  let totalAisyahBeds = 0;
  for (const r of rows) {
    const mapped = mapSimrsBangsalToSheetId(
      r.kd_bangsal,
      r.nm_bangsal ?? '',
      25
    );
    if (!mapped) continue;
    const bedCount = Number(r.total_tt) || 0;
    if (mapped === 'ranap-aisyah-dewasa') {
      totalAisyahBeds += bedCount;
    } else {
      counts.set(mapped, (counts.get(mapped) ?? 0) + bedCount);
    }
  }

  if (totalAisyahBeds > 0) {
    const anakDefault = defaults.get('ranap-aisyah-anak') ?? 4;
    const anakBeds = Math.min(anakDefault, totalAisyahBeds);
    counts.set('ranap-aisyah-anak', anakBeds);
    counts.set(
      'ranap-aisyah-dewasa',
      Math.max(1, totalAisyahBeds - anakBeds)
    );
  }

  for (const [id, fallback] of defaults.entries()) {
    if (!counts.has(id) || (counts.get(id) ?? 0) <= 0) {
      counts.set(id, fallback);
    }
  }

  return counts;
}

async function queryInpatientStaysForWindow(
  conn: Connection,
  startDate: string,
  endDate: string
): Promise<RawInpatientStayRow[]> {
  const [rows] = await conn.query<RawInpatientStayRow[]>(
    `SELECT
       ki.no_rawat,
       ki.kd_kamar,
       ki.tgl_masuk,
       ki.jam_masuk,
       ki.tgl_keluar,
       ki.jam_keluar,
       ki.lama,
       ki.stts_pulang,
       ki.diagnosa_awal,
       ki.diagnosa_akhir,
       rp.no_rkm_medis,
       rp.kd_pj,
       rp.umurdaftar,
       rp.sttsumur,
       p.nm_pasien,
       p.jk,
       p.tgl_lahir,
       k.kd_bangsal,
       k.kelas AS kamar_kelas,
       b.nm_bangsal,
       pj.png_jawab,
       (SELECT MAX(bs.klsrawat) FROM bridging_sep bs WHERE bs.no_rawat = ki.no_rawat) AS sep_klsrawat,
       (SELECT CONCAT(dp.kd_penyakit, IF(py.nm_penyakit IS NOT NULL AND py.nm_penyakit != '', CONCAT(' - ', py.nm_penyakit), ''))
        FROM diagnosa_pasien dp
        LEFT JOIN penyakit py ON py.kd_penyakit = dp.kd_penyakit
        WHERE dp.no_rawat = ki.no_rawat AND dp.status = 'Ranap'
        ORDER BY dp.prioritas ASC LIMIT 1) AS icd_diag,
       (SELECT MIN(CONCAT(ki2.tgl_masuk, ' ', IFNULL(ki2.jam_masuk, '00:00:00')))
        FROM kamar_inap ki2
        WHERE ki2.no_rawat = ki.no_rawat AND ki2.tgl_masuk != '0000-00-00') AS first_masuk_dt,
       EXISTS(
         SELECT 1 FROM kamar_inap ki_prev
         WHERE ki_prev.no_rawat = ki.no_rawat
           AND ki_prev.stts_pulang = 'Pindah Kamar'
           AND (
             ki_prev.tgl_keluar < ki.tgl_masuk
             OR (ki_prev.tgl_keluar = ki.tgl_masuk AND ki_prev.jam_keluar <= ki.jam_masuk)
           )
       ) AS is_pindahan,
       EXISTS(SELECT 1 FROM rujuk rj WHERE rj.no_rawat = ki.no_rawat) AS has_rujuk,
       EXISTS(SELECT 1 FROM pasien_mati pm WHERE pm.no_rkm_medis = rp.no_rkm_medis AND pm.tanggal >= ki.tgl_masuk) AS has_mati
     FROM kamar_inap ki
     JOIN reg_periksa rp ON rp.no_rawat = ki.no_rawat
     JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
     JOIN kamar k ON k.kd_kamar = ki.kd_kamar
     JOIN bangsal b ON b.kd_bangsal = k.kd_bangsal
     LEFT JOIN penjab pj ON pj.kd_pj = rp.kd_pj
     WHERE ki.tgl_masuk <= ?
       AND (ki.tgl_keluar IS NULL OR ki.tgl_keluar = '0000-00-00' OR ki.tgl_keluar >= ?)
     ORDER BY ki.tgl_masuk ASC, ki.jam_masuk ASC`,
    [endDate, startDate]
  );
  return rows;
}

function buildDailySheetsFromRows(
  rows: RawInpatientStayRow[],
  targetDate: string,
  bedCapacities: Map<string, number>,
  syncedAtIso: string
): DailyCensusSheet[] {
  const sheetMap = new Map<string, DailyCensusSheet>();

  for (const g of CENSUS_WARD_GROUPS) {
    for (const s of g.sheets) {
      sheetMap.set(s.id, {
        id: `sheet-${s.id}-${targetDate}`,
        tanggal: targetDate,
        ruangId: s.id,
        pasienSebelumnyaL: 0,
        pasienSebelumnyaP: 0,
        tempatTidurTersedia: bedCapacities.get(s.id) ?? s.defaultTT,
        simrsSyncedAt: syncedAtIso,
        masuk: [],
        keluar: [],
        pindahan: [],
        dipindahkan: [],
        meninggalKurang48: [],
        meninggalLebih48: [],
      });
    }
  }

  for (const row of rows) {
    const masukTgl = isValidSqlDate(row.tgl_masuk)
      ? String(row.tgl_masuk).slice(0, 10)
      : '';
    const keluarTgl = isValidSqlDate(row.tgl_keluar)
      ? String(row.tgl_keluar).slice(0, 10)
      : '';

    if (!masukTgl || masukTgl > targetDate) continue;
    if (keluarTgl && keluarTgl < targetDate) continue;

    const ageYears = computePatientAgeYears(
      row.umurdaftar,
      row.sttsumur,
      row.tgl_lahir,
      masukTgl || targetDate
    );
    const sheetId = mapSimrsBangsalToSheetId(
      row.kd_bangsal,
      row.nm_bangsal ?? '',
      ageYears
    );
    if (!sheetId) continue;
    const sheet = sheetMap.get(sheetId);
    if (!sheet) continue;

    const jk: 'L' | 'P' | '' =
      row.jk === 'L' || row.jk === 'P' ? row.jk : '';
    const kelas = mapSimrsKelasToCensusClass(
      row.sep_klsrawat,
      row.kamar_kelas,
      sheetId,
      row.kd_bangsal,
      row.nm_bangsal
    );
    const payment = mapSimrsPenjabToPaymentLabel(
      row.kd_pj,
      row.png_jawab ?? undefined
    );
    const baseRow: CensusMasukPatientRow = {
      id: `simrs-${sheetId}-${row.no_rawat}-${row.kd_kamar}-${targetDate}`,
      noRM: (row.no_rkm_medis ?? '').trim().toUpperCase(),
      namaPasien: (row.nm_pasien ?? '').trim().toUpperCase(),
      kelas,
      jenisKelamin: jk,
      umur: ageYears ?? '',
      simrsNoRawat: row.no_rawat,
      simrsKdKamar: row.kd_kamar,
      simrsTglMasuk: masukTgl,
      simrsJamMasuk: row.jam_masuk ? String(row.jam_masuk).slice(0, 8) : undefined,
      simrsSynced: true,
    };

    // Carried-over patient from days before targetDate
    if (masukTgl < targetDate) {
      if (jk === 'L') sheet.pasienSebelumnyaL += 1;
      else if (jk === 'P') sheet.pasienSebelumnyaP += 1;
    }

    // Admitted or transferred into this room on targetDate
    if (masukTgl === targetDate) {
      if (Number(row.is_pindahan) === 1) {
        sheet.pindahan.push({
          ...baseRow,
          id: `${baseRow.id}-pin`,
        });
      } else {
        sheet.masuk.push({
          ...baseRow,
          id: `${baseRow.id}-msk`,
        });
      }
    }

    // Discharged, transferred out, or deceased on targetDate
    if (keluarTgl === targetDate) {
      const firstParts = (row.first_masuk_dt ?? '').trim().split(/\s+/);
      const firstMasukTgl = isValidSqlDate(firstParts[0])
        ? firstParts[0]
        : masukTgl;
      const firstMasukJam = firstParts[1] ?? row.jam_masuk ?? '00:00:00';

      const outcome = classifyInpatientOutcome({
        sttsPulang: row.stts_pulang ?? '',
        tglKeluar: keluarTgl,
        jamKeluar: row.jam_keluar,
        firstMasukTgl,
        firstMasukJam,
        hasRujuk: Number(row.has_rujuk) === 1,
        hasPasienMati: Number(row.has_mati) === 1,
      });

      const diagnosaText = (
        row.diagnosa_akhir?.trim() ||
        row.icd_diag?.trim() ||
        row.diagnosa_awal?.trim() ||
        ''
      ).toUpperCase();

      if (outcome.section === 'dipindahkan') {
        const dipRow: CensusDipindahkanPatientRow = {
          ...baseRow,
          id: `${baseRow.id}-dpd`,
          pembayaran: payment,
        };
        sheet.dipindahkan.push(dipRow);
      } else if (outcome.section === 'meninggalKurang48') {
        const mkRow: CensusMeninggalPatientRow = {
          ...baseRow,
          id: `${baseRow.id}-mk48`,
          pembayaran: payment,
          diagnosaKeluar: diagnosaText,
        };
        sheet.meninggalKurang48.push(mkRow);
      } else if (outcome.section === 'meninggalLebih48') {
        const mlRow: CensusMeninggalPatientRow = {
          ...baseRow,
          id: `${baseRow.id}-ml48`,
          pembayaran: payment,
          diagnosaKeluar: diagnosaText,
        };
        sheet.meninggalLebih48.push(mlRow);
      } else if (outcome.section === 'keluar') {
        const losRaw = Number(row.lama);
        const los = Number.isFinite(losRaw) && losRaw >= 0 ? Math.round(losRaw) : 1;
        const kelRow: CensusKeluarPatientRow = {
          ...baseRow,
          id: `${baseRow.id}-klr`,
          pembayaran: payment,
          los,
          diagnosaKeluar: diagnosaText,
          caraPulang: outcome.caraPulang,
        };
        sheet.keluar.push(kelRow);
      }
    }
  }

  return Array.from(sheetMap.values());
}

function resolveConfiguredSheetCapacities(
  wardBedOverrides?: Map<string, number>
): Map<string, number> {
  const capacities = getAllSheetDefaults();
  if (wardBedOverrides) {
    for (const [id, tt] of wardBedOverrides.entries()) {
      if (tt > 0) capacities.set(id, tt);
    }
  }
  return capacities;
}

export async function pullDailyCensusSheetsFromSimrs(
  conn: Connection,
  targetDate: string,
  wardBedOverrides?: Map<string, number>
): Promise<DailyCensusSheet[]> {
  const bedCapacities = resolveConfiguredSheetCapacities(wardBedOverrides);
  const rows = await queryInpatientStaysForWindow(conn, targetDate, targetDate);
  return buildDailySheetsFromRows(
    rows,
    targetDate,
    bedCapacities,
    new Date().toISOString()
  );
}

function listDatesInRange(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return result;
  for (let ms = start; ms <= end; ms += 86_400_000) {
    result.push(new Date(ms).toISOString().slice(0, 10));
  }
  return result;
}

export async function pullPeriodCensusFromSimrs(
  conn: Connection,
  selection: CensusReportPeriodSelection,
  activeStaffName: string,
  wardBedOverrides?: Map<string, number>
): Promise<{ sheets: DailyCensusSheet[]; entries: DailyCensusEntry[] }> {
  const meta = getCensusReportPeriodMeta(selection);
  const todayIso = getLocalTodayIso();
  const effectiveEnd =
    meta.endDate > todayIso && meta.startDate <= todayIso
      ? todayIso
      : meta.endDate;

  const bedCapacities = resolveConfiguredSheetCapacities(wardBedOverrides);
  const rows = await queryInpatientStaysForWindow(
    conn,
    meta.startDate,
    effectiveEnd
  );

  if (rows.length === 0) {
    return { sheets: [], entries: [] };
  }

  const dates = listDatesInRange(meta.startDate, effectiveEnd);
  const syncedAt = new Date().toISOString();
  const sheets: DailyCensusSheet[] = [];
  const entries: DailyCensusEntry[] = [];

  for (const d of dates) {
    const daySheets = buildDailySheetsFromRows(
      rows,
      d,
      bedCapacities,
      syncedAt
    );
    for (const sheet of daySheets) {
      const hasActivity =
        sheet.pasienSebelumnyaL > 0 ||
        sheet.pasienSebelumnyaP > 0 ||
        sheet.masuk.length > 0 ||
        sheet.keluar.length > 0 ||
        sheet.pindahan.length > 0 ||
        sheet.dipindahkan.length > 0 ||
        sheet.meninggalKurang48.length > 0 ||
        sheet.meninggalLebih48.length > 0;
      if (hasActivity) {
        sheets.push(sheet);
        entries.push(syncSheetToDailyCensusEntry(sheet, activeStaffName));
      }
    }
  }

  return { sheets, entries };
}

export async function pullExpeditionRowsFromSimrs(
  conn: Connection,
  targetDate: string
): Promise<OutpatientExpeditionRow[]> {
  const [rows] = await conn.query<RawExpeditionRow[]>(
    `SELECT
       rp.no_rawat,
       rp.tgl_registrasi,
       rp.jam_reg,
       rp.no_rkm_medis,
       rp.kd_poli,
       po.nm_poli,
       rp.kd_pj,
       pj.png_jawab,
       rp.stts,
       p.nm_pasien,
       mb.status AS mutasi_status,
       mb.dikirim AS mutasi_dikirim,
       mb.kembali AS mutasi_kembali,
       EXISTS(SELECT 1 FROM kamar_inap ki WHERE ki.no_rawat = rp.no_rawat) AS is_ranap
     FROM reg_periksa rp
     JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
     LEFT JOIN poliklinik po ON po.kd_poli = rp.kd_poli
     LEFT JOIN penjab pj ON pj.kd_pj = rp.kd_pj
     LEFT JOIN mutasi_berkas mb ON mb.no_rawat = rp.no_rawat
     WHERE rp.status_lanjut = 'Ralan'
       AND rp.tgl_registrasi = ?
       AND rp.stts != 'Batal'
     ORDER BY rp.jam_reg ASC, rp.no_rawat ASC`,
    [targetDate]
  );

  return rows.map((row) => {
    const dikirimTime =
      row.mutasi_dikirim && !String(row.mutasi_dikirim).startsWith('0000-00-00')
        ? String(row.mutasi_dikirim).slice(11, 16)
        : '';
    const regTime = row.jam_reg ? String(row.jam_reg).slice(0, 5) : '';
    const returned =
      row.mutasi_status === 'Sudah Kembali' ||
      Boolean(
        row.mutasi_kembali &&
          !String(row.mutasi_kembali).startsWith('0000-00-00')
      );

    let ket = '';
    if (Number(row.is_ranap) === 1 || row.stts === 'Dirawat') {
      ket = 'DIRAWAT';
    } else if (row.stts === 'Dirujuk') {
      ket = 'RUJUK';
    } else if (row.mutasi_status === 'Tidak Ada') {
      ket = 'TIDAK ADA';
    }

    const mappedPayment = mapSimrsPenjabToPaymentLabel(
      row.kd_pj,
      row.png_jawab ?? undefined
    );

    return {
      id: `simrs-exp-${row.no_rawat}`,
      tanggal: String(row.tgl_registrasi).slice(0, 10),
      namaPoli: mapSimrsPoliToExpeditionPoli(
        row.kd_poli ?? '',
        row.nm_poli ?? ''
      ),
      noRM: (row.no_rkm_medis ?? '').trim().toUpperCase(),
      namaPasien: (row.nm_pasien ?? '').trim().toUpperCase(),
      jaminan: (mappedPayment || '') as OutpatientExpeditionRow['jaminan'],
      jamPenyediaanRM: dikirimTime || regTime || '08:00',
      keterangan: ket,
      pengembalian: returned,
      petugasInput: 'SIMRS Khanza',
      simrsNoRawat: row.no_rawat,
      simrsSynced: true,
    };
  });
}

function createZeroedVisitRow(
  template: VisitReportCountsRow
): VisitReportCountsRow {
  return {
    ...template,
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
  };
}

export async function pullVisitReportsFromSimrs(
  conn: Connection,
  month: number,
  year: number,
  cityYear: number
): Promise<{
  kunjunganBulanLabel: string;
  kunjunganRows: VisitReportCountsRow[];
  kotaLuarKotaYear: number;
  kotaLuarKotaRows: CityVisitMonthRow[];
}> {
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${year}-${String(month).padStart(2, '0')}-${String(
    lastDay
  ).padStart(2, '0')}`;

  const [rajalRows] = await conn.query<RawVisitRajalRow[]>(
    `SELECT
       rp.kd_poli,
       po.nm_poli,
       rp.kd_pj,
       pj.png_jawab,
       p.jk,
       rp.stts_daftar,
       COUNT(*) AS cnt
     FROM reg_periksa rp
     JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
     LEFT JOIN poliklinik po ON po.kd_poli = rp.kd_poli
     LEFT JOIN penjab pj ON pj.kd_pj = rp.kd_pj
     WHERE rp.status_lanjut = 'Ralan'
       AND rp.tgl_registrasi BETWEEN ? AND ?
       AND rp.stts != 'Batal'
     GROUP BY rp.kd_poli, po.nm_poli, rp.kd_pj, pj.png_jawab, p.jk, rp.stts_daftar`,
    [startDate, endDate]
  );

  const [ranapMasukRows] = await conn.query<RawVisitRanapRow[]>(
    `SELECT
       rp.kd_pj,
       pj.png_jawab,
       p.jk,
       rp.stts_daftar,
       COUNT(*) AS cnt
     FROM (
       SELECT ki.no_rawat, MIN(ki.tgl_masuk) AS first_tgl_masuk
       FROM kamar_inap ki
       WHERE ki.tgl_masuk IS NOT NULL
         AND ki.tgl_masuk != '0000-00-00'
       GROUP BY ki.no_rawat
       HAVING first_tgl_masuk BETWEEN ? AND ?
     ) fi
     JOIN reg_periksa rp ON rp.no_rawat = fi.no_rawat
     JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
     LEFT JOIN penjab pj ON pj.kd_pj = rp.kd_pj
     GROUP BY rp.kd_pj, pj.png_jawab, p.jk, rp.stts_daftar`,
    [startDate, endDate]
  );

  const [ranapKeluarRows] = await conn.query<RawVisitRanapRow[]>(
    `SELECT
       rp.kd_pj,
       pj.png_jawab,
       p.jk,
       rp.stts_daftar,
       COUNT(DISTINCT ki.no_rawat) AS cnt
     FROM kamar_inap ki
     JOIN reg_periksa rp ON rp.no_rawat = ki.no_rawat
     JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
     LEFT JOIN penjab pj ON pj.kd_pj = rp.kd_pj
     WHERE ki.tgl_keluar BETWEEN ? AND ?
       AND ki.stts_pulang != 'Pindah Kamar'
       AND ki.stts_pulang != '-'
     GROUP BY rp.kd_pj, pj.png_jawab, p.jk, rp.stts_daftar`,
    [startDate, endDate]
  );

  const kunjunganRows = createEmptyVisitReportsState().kunjunganRows.map(
    createZeroedVisitRow
  );
  const rowMap = new Map(kunjunganRows.map((r) => [r.id, r]));

  function accumulateRow(
    targetRow: VisitReportCountsRow | undefined,
    kdPj: string,
    pngJawab: string | null,
    jk: 'L' | 'P' | null,
    sttsDaftar: string | null,
    count: number
  ) {
    if (!targetRow || count <= 0) return;
    const payCol = mapSimrsPenjabToVisitColumn(kdPj, pngJawab ?? undefined);
    if (payCol) {
      (targetRow[payCol] as number) += count;
    }
    if (jk === 'L') targetRow.lakiLaki += count;
    else if (jk === 'P') targetRow.perempuan += count;

    if (sttsDaftar === 'Baru') targetRow.baru += count;
    else targetRow.lama += count;
  }

  for (const r of rajalRows) {
    const rowId = mapSimrsPoliToVisitReportRowId(
      r.kd_poli ?? '',
      r.nm_poli ?? ''
    );
    accumulateRow(
      rowId ? rowMap.get(rowId) : undefined,
      r.kd_pj,
      r.png_jawab,
      r.jk,
      r.stts_daftar,
      Number(r.cnt) || 0
    );
  }
  for (const r of ranapMasukRows) {
    accumulateRow(
      rowMap.get('vi-1'),
      r.kd_pj,
      r.png_jawab,
      r.jk,
      r.stts_daftar,
      Number(r.cnt) || 0
    );
  }
  for (const r of ranapKeluarRows) {
    accumulateRow(
      rowMap.get('vi-2'),
      r.kd_pj,
      r.png_jawab,
      r.jk,
      r.stts_daftar,
      Number(r.cnt) || 0
    );
  }

  const cityStart = `${cityYear}-01-01`;
  const cityEnd = `${cityYear}-12-31`;
  const [cityRowsRaw] = await conn.query<RawCityVisitRow[]>(
    `SELECT
       MONTH(rp.tgl_registrasi) AS bulan_num,
       p.jk,
       kab.nm_kab,
       p.alamat,
       COUNT(*) AS cnt
     FROM reg_periksa rp
     JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
     LEFT JOIN kabupaten kab ON kab.kd_kab = p.kd_kab
     WHERE rp.status_lanjut = 'Ralan'
       AND rp.tgl_registrasi BETWEEN ? AND ?
       AND rp.stts != 'Batal'
     GROUP BY MONTH(rp.tgl_registrasi), p.jk, kab.nm_kab, p.alamat`,
    [cityStart, cityEnd]
  );

  const kotaLuarKotaRows: CityVisitMonthRow[] = MONTH_NAMES_ID.map(
    (name, idx) => ({
      id: `klk-${idx + 1}`,
      no: idx + 1,
      bulan: name.toUpperCase(),
      dalamKotaL: 0,
      dalamKotaP: 0,
      luarKotaL: 0,
      luarKotaP: 0,
    })
  );

  for (const cr of cityRowsRaw) {
    const monthIdx = Number(cr.bulan_num) - 1;
    const target = kotaLuarKotaRows[monthIdx];
    if (!target) continue;
    const count = Number(cr.cnt) || 0;
    const dalamKota = isDalamKotaSukabumi(cr.nm_kab, cr.alamat);
    if (dalamKota) {
      if (cr.jk === 'L') target.dalamKotaL += count;
      else if (cr.jk === 'P') target.dalamKotaP += count;
    } else {
      if (cr.jk === 'L') target.luarKotaL += count;
      else if (cr.jk === 'P') target.luarKotaP += count;
    }
  }

  const monthName = (MONTH_NAMES_ID[month - 1] ?? 'DESEMBER').toUpperCase();
  return {
    kunjunganBulanLabel: `${monthName} ${year}`,
    kunjunganRows,
    kotaLuarKotaYear: cityYear,
    kotaLuarKotaRows,
  };
}

function chunkArray<T>(items: T[], size = 400): T[][] {
  if (items.length <= size) return items.length > 0 ? [items] : [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

interface RawAssemblingDischargeRow extends RowDataPacket {
  no_rawat: string;
  kd_kamar: string;
  kd_bangsal: string;
  nm_bangsal: string | null;
  tgl_masuk: string | null;
  tgl_keluar: string | null;
  jam_keluar: string | null;
  diagnosa_akhir: string | null;
  diagnosa_awal: string | null;
  no_rkm_medis: string;
  umurdaftar: number | null;
  sttsumur: string | null;
  tgl_registrasi: string | null;
  kd_dokter: string | null;
  nm_dokter_reg: string | null;
  nm_pasien: string;
  jk: 'L' | 'P' | null;
  tgl_lahir: string | null;
  mutasi_kembali: string | null;
}

interface RawKlpcmOutpatientRow extends RowDataPacket {
  no_rawat: string;
  tgl_registrasi: string | null;
  jam_reg: string | null;
  no_rkm_medis: string;
  umurdaftar: number | null;
  sttsumur: string | null;
  kd_poli: string | null;
  nm_poli: string | null;
  kd_dokter: string | null;
  nm_dokter: string | null;
  nm_pasien: string;
  jk: 'L' | 'P' | null;
  tgl_lahir: string | null;
  mutasi_kembali: string | null;
}

/**
 * Pulls Rawat Inap (discharged), Rawat Jalan, and IGD visits from SIMRS Khanza for KLPCM tracking.
 * Checklists start unchecked so RM staff verify physical + hybrid medical records per 3 tupoksi.
 */
export async function pullAssemblingRecordsFromSimrs(
  conn: Connection,
  startDate: string,
  endDate: string,
  doctors: DoctorMaster[],
  actorName: string
): Promise<MedicalRecordFile[]> {
  const [rows] = await conn.query<RawAssemblingDischargeRow[]>(
    `SELECT
       ki.no_rawat,
       ki.kd_kamar,
       k.kd_bangsal,
       b.nm_bangsal,
       ki.tgl_masuk,
       ki.tgl_keluar,
       ki.jam_keluar,
       ki.diagnosa_akhir,
       ki.diagnosa_awal,
       rp.no_rkm_medis,
       rp.umurdaftar,
       rp.sttsumur,
       rp.tgl_registrasi,
       rp.kd_dokter,
       d.nm_dokter AS nm_dokter_reg,
       p.nm_pasien,
       p.jk,
       p.tgl_lahir,
       mb.kembali AS mutasi_kembali
     FROM kamar_inap ki
     JOIN reg_periksa rp ON rp.no_rawat = ki.no_rawat
     JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
     JOIN kamar k ON k.kd_kamar = ki.kd_kamar
     JOIN bangsal b ON b.kd_bangsal = k.kd_bangsal
     LEFT JOIN dokter d ON d.kd_dokter = rp.kd_dokter
     LEFT JOIN mutasi_berkas mb ON mb.no_rawat = ki.no_rawat
     WHERE ki.tgl_keluar BETWEEN ? AND ?
       AND ki.stts_pulang != 'Pindah Kamar'
       AND ki.stts_pulang != '-'
     ORDER BY ki.tgl_keluar DESC, ki.jam_keluar DESC`,
    [startDate, endDate]
  );

  const uniqueRanapByRawat = new Map<string, RawAssemblingDischargeRow>();
  for (const r of rows) {
    if (!uniqueRanapByRawat.has(r.no_rawat)) {
      uniqueRanapByRawat.set(r.no_rawat, r);
    }
  }

  const [ralanRows] = await conn.query<RawKlpcmOutpatientRow[]>(
    `SELECT
       rp.no_rawat,
       rp.tgl_registrasi,
       rp.jam_reg,
       rp.no_rkm_medis,
       rp.umurdaftar,
       rp.sttsumur,
       rp.kd_poli,
       po.nm_poli,
       rp.kd_dokter,
       d.nm_dokter,
       p.nm_pasien,
       p.jk,
       p.tgl_lahir,
       mb.kembali AS mutasi_kembali
     FROM reg_periksa rp
     JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
     LEFT JOIN poliklinik po ON po.kd_poli = rp.kd_poli
     LEFT JOIN dokter d ON d.kd_dokter = rp.kd_dokter
     LEFT JOIN mutasi_berkas mb ON mb.no_rawat = rp.no_rawat
     WHERE rp.status_lanjut = 'Ralan'
       AND rp.tgl_registrasi BETWEEN ? AND ?
       AND rp.stts != 'Batal'
     ORDER BY rp.tgl_registrasi DESC, rp.jam_reg DESC`,
    [startDate, endDate]
  );

  const uniqueRalanByRawat = new Map<string, RawKlpcmOutpatientRow>();
  for (const rr of ralanRows) {
    if (!uniqueRanapByRawat.has(rr.no_rawat) && !uniqueRalanByRawat.has(rr.no_rawat)) {
      uniqueRalanByRawat.set(rr.no_rawat, rr);
    }
  }

  const ranapRawatList = Array.from(uniqueRanapByRawat.keys());
  const allRawatList = [
    ...ranapRawatList,
    ...Array.from(uniqueRalanByRawat.keys()),
  ];
  if (allRawatList.length === 0) return [];

  const firstMasukMap = new Map<string, string>();
  const dpjpMap = new Map<string, { kdDokter: string; nmDokter: string }>();
  const diagnosaMap = new Map<string, { kode: string; nama: string }>();

  if (ranapRawatList.length > 0) {
    for (const chunk of chunkArray(ranapRawatList, 400)) {
      const ranapPlaceholders = chunk.map(() => '?').join(',');
      try {
        const [firstRows] = await conn.query<RowDataPacket[]>(
          `SELECT no_rawat, MIN(tgl_masuk) AS first_tgl
           FROM kamar_inap
           WHERE no_rawat IN (${ranapPlaceholders})
           GROUP BY no_rawat`,
          chunk
        );
        for (const fr of firstRows) {
          if (fr.no_rawat && isValidSqlDate(String(fr.first_tgl ?? ''))) {
            firstMasukMap.set(String(fr.no_rawat), String(fr.first_tgl).slice(0, 10));
          }
        }
      } catch {
        // Ignore optional first admission query error
      }

      try {
        const [dpjpRows] = await conn.query<RowDataPacket[]>(
          `SELECT dr.no_rawat, dr.kd_dokter, d.nm_dokter
           FROM dpjp_ranap dr
           LEFT JOIN dokter d ON d.kd_dokter = dr.kd_dokter
           WHERE dr.no_rawat IN (${ranapPlaceholders})`,
          chunk
        );
        for (const dr of dpjpRows) {
          const key = String(dr.no_rawat ?? '');
          if (key && !dpjpMap.has(key)) {
            dpjpMap.set(key, {
              kdDokter: String(dr.kd_dokter ?? ''),
              nmDokter: String(dr.nm_dokter ?? ''),
            });
          }
        }
      } catch {
        // Ignore if dpjp_ranap is absent
      }
    }
  }

  for (const chunk of chunkArray(allRawatList, 400)) {
    const allPlaceholders = chunk.map(() => '?').join(',');
    try {
      const [diagRows] = await conn.query<RowDataPacket[]>(
        `SELECT dp.no_rawat, dp.kd_penyakit, pen.nm_penyakit
         FROM diagnosa_pasien dp
         LEFT JOIN penyakit pen ON pen.kd_penyakit = dp.kd_penyakit
         WHERE dp.no_rawat IN (${allPlaceholders})
         ORDER BY dp.prioritas ASC`,
        chunk
      );
      for (const dg of diagRows) {
        const key = String(dg.no_rawat ?? '');
        if (key && !diagnosaMap.has(key)) {
          diagnosaMap.set(key, {
            kode: String(dg.kd_penyakit ?? '').trim(),
            nama: String(dg.nm_penyakit ?? '').trim(),
          });
        }
      }
    } catch {
      // Ignore optional diagnosa_pasien lookup error
    }
  }

  const results: MedicalRecordFile[] = [];

  for (const r of uniqueRanapByRawat.values()) {
    const refDate = isValidSqlDate(r.tgl_keluar)
      ? String(r.tgl_keluar).slice(0, 10)
      : endDate;
    const ageYears = computePatientAgeYears(
      r.umurdaftar,
      r.sttsumur,
      r.tgl_lahir,
      refDate
    );
    const sheetId = mapSimrsBangsalToSheetId(
      r.kd_bangsal ?? '',
      r.nm_bangsal ?? '',
      ageYears
    );
    if (!sheetId) continue;

    const firstMasuk =
      firstMasukMap.get(r.no_rawat) ||
      (isValidSqlDate(r.tgl_masuk)
        ? String(r.tgl_masuk).slice(0, 10)
        : refDate);
    const tglKembaliRM = isValidSqlDate(r.mutasi_kembali)
      ? String(r.mutasi_kembali).slice(0, 10)
      : refDate;
    const dpjp = dpjpMap.get(r.no_rawat);
    const resolvedDoc = resolveSimrsDoctorForKlpcm(
      dpjp?.kdDokter || r.kd_dokter || '',
      dpjp?.nmDokter || r.nm_dokter_reg || '',
      doctors
    );
    const icd = diagnosaMap.get(r.no_rawat);
    const diagnosaKode = icd?.kode || '-';
    const diagnosaNama =
      icd?.nama ||
      (r.diagnosa_akhir && r.diagnosa_akhir.trim() && r.diagnosa_akhir.trim() !== '-'
        ? r.diagnosa_akhir.trim()
        : r.diagnosa_awal?.trim() || '-');

    results.push({
      id: `simrs-rec-${r.no_rawat.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      noRM: (r.no_rkm_medis ?? '').trim(),
      namaPasien: (r.nm_pasien ?? '').trim(),
      usia: ageYears ?? 0,
      jenisKelamin: r.jk === 'P' ? 'P' : 'L',
      layanan: 'ranap',
      ruangId: sheetId,
      unitNama: getCensusSheetLabel(sheetId),
      dpjpId: resolvedDoc.dpjpId,
      namaDokter: resolvedDoc.namaDokter,
      tglMasuk: firstMasuk,
      tglPulang: refDate,
      tglKembaliRM,
      diagnosaKode,
      diagnosaNama,
      checklist: createKlpcmChecklist(undefined, {
        hasInvasiveAction: false,
        defaultCompleted: true,
      }),
      status: 'belum_diaudit',
      petugasAssembling: actorName,
      catatanTambahan: [],
      updatedAt: new Date().toISOString(),
      simrsNoRawat: r.no_rawat,
      simrsSynced: true,
    });
  }

  for (const rr of uniqueRalanByRawat.values()) {
    const unit = mapSimrsPoliToKlpcmUnit(rr.kd_poli ?? '', rr.nm_poli ?? '');
    if (!unit) continue;

    const visitDate = isValidSqlDate(rr.tgl_registrasi)
      ? String(rr.tgl_registrasi).slice(0, 10)
      : endDate;
    const ageYears = computePatientAgeYears(
      rr.umurdaftar,
      rr.sttsumur,
      rr.tgl_lahir,
      visitDate
    );
    const tglKembaliRM = isValidSqlDate(rr.mutasi_kembali)
      ? String(rr.mutasi_kembali).slice(0, 10)
      : visitDate;
    const resolvedDoc = resolveSimrsDoctorForKlpcm(
      rr.kd_dokter ?? '',
      rr.nm_dokter ?? '',
      doctors
    );
    const icd = diagnosaMap.get(rr.no_rawat);

    results.push({
      id: `simrs-rec-${rr.no_rawat.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      noRM: (rr.no_rkm_medis ?? '').trim(),
      namaPasien: (rr.nm_pasien ?? '').trim(),
      usia: ageYears ?? 0,
      jenisKelamin: rr.jk === 'P' ? 'P' : 'L',
      layanan: unit.layanan,
      ruangId: unit.ruangId,
      unitNama: unit.unitNama,
      dpjpId: resolvedDoc.dpjpId,
      namaDokter: resolvedDoc.namaDokter,
      tglMasuk: visitDate,
      tglPulang: visitDate,
      tglKembaliRM,
      diagnosaKode: icd?.kode || '-',
      diagnosaNama: icd?.nama || '-',
      checklist: createKlpcmChecklist(undefined, {
        hasInvasiveAction: false,
        defaultCompleted: true,
      }),
      status: 'belum_diaudit',
      petugasAssembling: actorName,
      catatanTambahan: [],
      updatedAt: new Date().toISOString(),
      simrsNoRawat: rr.no_rawat,
      simrsSynced: true,
    });
  }

  return results;
}

/**
 * Safely executes RM-domain two-way write-backs to SIMRS Khanza (`reg_periksa.kd_pj`,
 * `kamar_inap.diagnosa_akhir`/`stts_pulang`, `mutasi_berkas`).
 * Never alters billing tariff or cost columns (`trf_kamar`, `ttl_biaya`).
 */
export async function applySimrsMutation(
  conn: Connection,
  mutation: SimrsPendingMutation
): Promise<void> {
  if (!mutation.noRawat.trim()) {
    throw new Error('no_rawat SIMRS tidak valid.');
  }

  if (mutation.type === 'update_jaminan') {
    const kdPj =
      mutation.payload.kdPj?.trim().toUpperCase() ||
      mapPaymentLabelToSimrsKdPj(mutation.payload.paymentLabel ?? '');
    if (!kdPj || !ALLOWED_SIMRS_KDPJ.has(kdPj)) {
      throw new Error(`Kode jaminan SIMRS tidak dikenali: ${kdPj || '-'}`);
    }
    await conn.query('UPDATE reg_periksa SET kd_pj = ? WHERE no_rawat = ?', [
      kdPj,
      mutation.noRawat,
    ]);
    return;
  }

  if (mutation.type === 'update_diagnosa_pulang') {
    const diag =
      mutation.payload.diagnosaKeluar !== undefined
        ? mutation.payload.diagnosaKeluar.trim().slice(0, 100)
        : null;
    const stts = mutation.payload.caraPulang
      ? mapDischargeWayToSimrsSttsPulang(mutation.payload.caraPulang)
      : null;

    if (diag === null && stts === null) return;

    const whereClauses = ['no_rawat = ?'];
    const params: Array<string | null> = [];
    const setClauses: string[] = [];

    if (diag !== null) {
      setClauses.push('diagnosa_akhir = ?');
      params.push(diag);
    }
    if (stts !== null) {
      setClauses.push('stts_pulang = ?');
      params.push(stts);
    }

    params.push(mutation.noRawat);
    if (mutation.payload.kdKamar) {
      whereClauses.push('kd_kamar = ?');
      params.push(mutation.payload.kdKamar);
    }
    if (mutation.payload.tglMasuk) {
      whereClauses.push('tgl_masuk = ?');
      params.push(mutation.payload.tglMasuk);
    }

    await conn.query(
      `UPDATE kamar_inap SET ${setClauses.join(', ')} WHERE ${whereClauses.join(
        ' AND '
      )}`,
      params
    );
    return;
  }

  if (mutation.type === 'update_mutasi_berkas') {
    const tanggal =
      mutation.payload.tanggal && isValidSqlDate(mutation.payload.tanggal)
        ? mutation.payload.tanggal
        : getLocalTodayIso();
    const jam =
      mutation.payload.jamPenyediaanRM &&
      /^\d{2}:\d{2}/.test(mutation.payload.jamPenyediaanRM)
        ? mutation.payload.jamPenyediaanRM.slice(0, 5)
        : '08:00';
    const dikirimDt = `${tanggal} ${jam}:00`;
    const returned = Boolean(mutation.payload.pengembalian);
    const nowDt = getLocalDateTimeSql();
    const explicitKembaliDt =
      mutation.payload.tglKembaliRM && isValidSqlDate(mutation.payload.tglKembaliRM)
        ? `${mutation.payload.tglKembaliRM.slice(0, 10)} 12:00:00`
        : null;
    const kembaliDt = explicitKembaliDt ?? nowDt;
    const status = returned ? 'Sudah Kembali' : 'Sudah Dikirim';

    const [existingRows] = await conn.query<RowDataPacket[]>(
      'SELECT no_rawat, kembali FROM mutasi_berkas WHERE no_rawat = ? LIMIT 1',
      [mutation.noRawat]
    );

    if (existingRows.length > 0) {
      if (returned) {
        if (explicitKembaliDt) {
          await conn.query(
            `UPDATE mutasi_berkas
             SET status = 'Sudah Kembali',
                 dikirim = COALESCE(dikirim, ?),
                 kembali = ?
             WHERE no_rawat = ?`,
            [dikirimDt, explicitKembaliDt, mutation.noRawat]
          );
        } else {
          await conn.query(
            `UPDATE mutasi_berkas
             SET status = 'Sudah Kembali',
                 dikirim = COALESCE(dikirim, ?),
                 kembali = COALESCE(NULLIF(kembali, '0000-00-00 00:00:00'), ?)
             WHERE no_rawat = ?`,
            [dikirimDt, nowDt, mutation.noRawat]
          );
        }
      } else {
        await conn.query(
          `UPDATE mutasi_berkas
           SET status = ?,
               dikirim = ?,
               kembali = NULL
           WHERE no_rawat = ?`,
          [status, dikirimDt, mutation.noRawat]
        );
      }
      return;
    }

    try {
      await conn.query(
        `INSERT INTO mutasi_berkas (no_rawat, status, dikirim, diterima, kembali, tidakada, ranap)
         VALUES (?, ?, ?, NULL, ?, NULL, '0000-00-00 00:00:00')`,
        [mutation.noRawat, status, dikirimDt, returned ? kembaliDt : null]
      );
    } catch {
      // Fallback when MySQL server enables strict NO_ZERO_DATE mode
      await conn.query(
        `INSERT INTO mutasi_berkas (no_rawat, status, dikirim, diterima, kembali, tidakada, ranap)
         VALUES (?, ?, ?, NULL, ?, NULL, ?)`,
        [mutation.noRawat, status, dikirimDt, returned ? kembaliDt : null, dikirimDt]
      );
    }
  }
}

interface RawTopDiseaseAggRow extends RowDataPacket {
  kd_penyakit: string;
  nm_penyakit: string | null;
  baru_l?: number;
  baru_p?: number;
  laki_laki: number;
  perempuan: number;
  kasus_baru: number;
  kasus_lama: number;
  total_kasus: number;
}

function buildTopDiseaseCategorySummary(
  category: TopDiseaseCategory,
  rawRows: RawTopDiseaseAggRow[],
  sortBy: 'totalKasus' | 'kasusBaru' = 'totalKasus'
): TopDiseasesCategorySummary {
  const sorted = [...rawRows].sort((a, b) => {
    const aBaru = Number(a.kasus_baru) || 0;
    const bBaru = Number(b.kasus_baru) || 0;
    const aTotal = Number(a.total_kasus) || 0;
    const bTotal = Number(b.total_kasus) || 0;
    const aKd = String(a.kd_penyakit ?? '').trim();
    const bKd = String(b.kd_penyakit ?? '').trim();
    if (sortBy === 'kasusBaru') {
      return bBaru - aBaru || bTotal - aTotal || aKd.localeCompare(bKd);
    }
    return bTotal - aTotal || bBaru - aBaru || aKd.localeCompare(bKd);
  });

  let totalCasesInCategory = 0;
  for (const r of sorted) {
    totalCasesInCategory +=
      sortBy === 'kasusBaru'
        ? Number(r.kasus_baru) || 0
        : Number(r.total_kasus) || 0;
  }

  const rows: TopDiseaseRow[] = sorted.slice(0, 10).map((r, idx) => {
    const totalKasus = Number(r.total_kasus) || 0;
    const kasusBaru = Number(r.kasus_baru) || 0;
    const primaryVal = sortBy === 'kasusBaru' ? kasusBaru : totalKasus;
    const pct =
      totalCasesInCategory > 0
        ? Math.round((primaryVal / totalCasesInCategory) * 1000) / 10
        : 0;
    return {
      rank: idx + 1,
      kodeIcd10: String(r.kd_penyakit ?? '').trim() || '-',
      namaPenyakit:
        String(r.nm_penyakit ?? '').trim() ||
        String(r.kd_penyakit ?? '').trim() ||
        '-',
      lakiLaki: Number(r.laki_laki) || 0,
      perempuan: Number(r.perempuan) || 0,
      kasusBaru,
      kasusLama: Number(r.kasus_lama) || 0,
      totalKasus,
      persentase: pct,
      baruLakiLaki: Number(r.baru_l) || 0,
      baruPerempuan: Number(r.baru_p) || 0,
    };
  });

  return {
    category,
    rows,
    totalCasesInCategory,
  };
}

interface RawTopDiseaseRanapPatientRow extends RowDataPacket {
  no_rawat: string;
  kd_penyakit: string;
  nm_penyakit: string | null;
  status_penyakit: string | null;
  jk: string | null;
  tgl_lahir: string | null;
  umurdaftar: number | null;
  sttsumur: string | null;
  stts_daftar: string | null;
  tgl_keluar: string | null;
  kd_bangsal: string | null;
  nm_bangsal: string | null;
}

/**
 * Pulls Top 10 Diagnoses:
 * - RL 4.2 Rawat Inap (+ 6 consolidated rooms) using MedCore per-visit deduplication (no Pindah Kamar double-count)
 * - RL 5.2 Kasus Baru Rawat Jalan & RL 5.3 Kunjungan Rawat Jalan matching SIMRS `Rl51`/`Rl52`/`Rl53` (Poli + IGD combined)
 * - RL 4.3 10 Besar Kematian Rawat Inap
 * Excludes `R, V, W, X, Y, Z, O80, O82` on morbidity tabs (matches `Rl42.excluded`).
 */
export async function pullTopDiseasesFromSimrs(
  conn: Connection,
  startDate: string,
  endDate: string,
  periodLabel: string
): Promise<TopDiseasesReportPayload> {
  const [ranapPatientRows, rl5MatriksRes, kematianRes] = await Promise.all([
    conn
      .query<RawTopDiseaseRanapPatientRow[]>(
        `SELECT
           dp.no_rawat,
           dp.kd_penyakit,
           COALESCE(NULLIF(TRIM(pen.nm_penyakit), ''), dp.kd_penyakit) AS nm_penyakit,
           dp.status_penyakit,
           p.jk,
           p.tgl_lahir,
           rp.umurdaftar,
           rp.sttsumur,
           rp.stts_daftar,
           ki.tgl_keluar,
           k.kd_bangsal,
           b.nm_bangsal
         FROM diagnosa_pasien dp
         JOIN reg_periksa rp ON rp.no_rawat = dp.no_rawat
         JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
         JOIN kamar_inap ki ON ki.no_rawat = rp.no_rawat
         LEFT JOIN kamar k ON k.kd_kamar = ki.kd_kamar
         LEFT JOIN bangsal b ON b.kd_bangsal = k.kd_bangsal
         LEFT JOIN penyakit pen ON pen.kd_penyakit = dp.kd_penyakit
         WHERE dp.prioritas = 1
           AND dp.status = 'Ranap'
           AND rp.stts != 'Batal'
           AND ki.tgl_keluar BETWEEN ? AND ?
           AND ki.stts_pulang != 'Pindah Kamar'
           AND ki.stts_pulang != '-'
           AND TRIM(dp.kd_penyakit) NOT IN ('', '-')
         ORDER BY ki.tgl_keluar DESC, ki.jam_keluar DESC`,
        [startDate, endDate]
      )
      .then(([rows]) => rows)
      .catch(() => [] as RawTopDiseaseRanapPatientRow[]),
    conn
      .query<RawTopDiseaseAggRow[]>(
        `SELECT
           LEFT(UPPER(TRIM(dp.kd_penyakit)), 3) AS kd_penyakit,
           MAX(COALESCE(NULLIF(TRIM(pen.nm_penyakit), ''), dp.kd_penyakit)) AS nm_penyakit,
           CAST(SUM(CASE WHEN dp.status_penyakit = 'Baru' AND p.jk = 'L' THEN 1 ELSE 0 END) AS SIGNED) AS baru_l,
           CAST(SUM(CASE WHEN dp.status_penyakit = 'Baru' AND p.jk = 'P' THEN 1 ELSE 0 END) AS SIGNED) AS baru_p,
           CAST(SUM(CASE WHEN dp.status_penyakit = 'Baru' THEN 1 ELSE 0 END) AS SIGNED) AS kasus_baru,
           CAST(SUM(CASE WHEN p.jk = 'L' THEN 1 ELSE 0 END) AS SIGNED) AS laki_laki,
           CAST(SUM(CASE WHEN p.jk = 'P' THEN 1 ELSE 0 END) AS SIGNED) AS perempuan,
           CAST(SUM(CASE WHEN COALESCE(dp.status_penyakit, '') != 'Baru' THEN 1 ELSE 0 END) AS SIGNED) AS kasus_lama,
           COUNT(*) AS total_kasus
         FROM diagnosa_pasien dp
         JOIN reg_periksa rp ON rp.no_rawat = dp.no_rawat
         JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
         LEFT JOIN penyakit pen ON pen.kd_penyakit = dp.kd_penyakit
         WHERE dp.prioritas = 1
           AND dp.status = 'Ralan'
           AND rp.tgl_registrasi BETWEEN ? AND ?
           AND TRIM(dp.kd_penyakit) NOT IN ('', '-')
           AND LEFT(UPPER(TRIM(dp.kd_penyakit)), 1) NOT IN ('R', 'V', 'W', 'X', 'Y', 'Z')
           AND LEFT(UPPER(TRIM(dp.kd_penyakit)), 3) NOT IN ('O80', 'O82')
         GROUP BY LEFT(UPPER(TRIM(dp.kd_penyakit)), 3)`,
        [startDate, endDate]
      )
      .then(([rows]) => rows)
      .catch(() => [] as RawTopDiseaseAggRow[]),
    conn
      .query<RawTopDiseaseAggRow[]>(
        `SELECT
           LEFT(UPPER(TRIM(dp.kd_penyakit)), 3) AS kd_penyakit,
           MAX(COALESCE(NULLIF(TRIM(pen.nm_penyakit), ''), dp.kd_penyakit)) AS nm_penyakit,
           COUNT(DISTINCT CASE WHEN p.jk = 'L' THEN dp.no_rawat END) AS laki_laki,
           COUNT(DISTINCT CASE WHEN p.jk = 'P' THEN dp.no_rawat END) AS perempuan,
           COUNT(DISTINCT CASE WHEN dp.status_penyakit = 'Baru' THEN dp.no_rawat END) AS kasus_baru,
           COUNT(DISTINCT CASE WHEN COALESCE(dp.status_penyakit, '') != 'Baru' THEN dp.no_rawat END) AS kasus_lama,
           COUNT(DISTINCT dp.no_rawat) AS total_kasus
         FROM diagnosa_pasien dp
         JOIN reg_periksa rp ON rp.no_rawat = dp.no_rawat
         JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
         JOIN kamar_inap ki ON ki.no_rawat = rp.no_rawat
         LEFT JOIN penyakit pen ON pen.kd_penyakit = dp.kd_penyakit
         WHERE dp.prioritas = 1
           AND dp.status = 'Ranap'
           AND rp.stts != 'Batal'
           AND ki.tgl_keluar BETWEEN ? AND ?
           AND ki.stts_pulang != 'Pindah Kamar'
           AND (
             LOWER(TRIM(ki.stts_pulang)) IN ('meninggal', '+')
             OR LOWER(TRIM(ki.stts_pulang)) LIKE '%meninggal%'
             OR LOWER(TRIM(ki.stts_pulang)) LIKE '%mati%'
           )
           AND TRIM(dp.kd_penyakit) NOT IN ('', '-')
         GROUP BY LEFT(UPPER(TRIM(dp.kd_penyakit)), 3)
         ORDER BY total_kasus DESC, kd_penyakit ASC`,
        [startDate, endDate]
      )
      .then(([rows]) => rows)
      .catch(() => [] as RawTopDiseaseAggRow[]),
  ]);

  const seenRanapVisits = new Set<string>();
  const ranapAllBucket = new Map<string, TopDiseaseAccumulator>();
  const ranapRoomBuckets = new Map<string, Map<string, TopDiseaseAccumulator>>();
  for (const rm of TOP_DISEASE_RANAP_ROOMS) {
    ranapRoomBuckets.set(rm.id, new Map());
  }

  for (const r of ranapPatientRows) {
    const visitKey = String(r.no_rawat ?? '').trim();
    if (!visitKey || seenRanapVisits.has(visitKey)) continue;
    seenRanapVisits.add(visitKey);

    const kode = normalizeSirsIcd3Code(String(r.kd_penyakit ?? ''));
    if (isSirsRlExcludedIcd3(kode)) continue;

    const nama = String(r.nm_penyakit ?? '').trim() || kode;
    const entryParams = {
      kodeIcd10: kode,
      namaPenyakit: nama,
      isFemale: String(r.jk ?? '').trim().toUpperCase() === 'P',
      isNewCase: String(r.status_penyakit ?? '').trim() === 'Baru',
    };
    accumulateTopDiseaseEntry(ranapAllBucket, entryParams);

    const age = computePatientAgeYears(
      r.umurdaftar,
      r.sttsumur,
      r.tgl_lahir ? String(r.tgl_lahir) : null,
      r.tgl_keluar ? String(r.tgl_keluar) : null
    );
    const sheetId = mapSimrsBangsalToSheetId(
      String(r.kd_bangsal ?? ''),
      String(r.nm_bangsal ?? ''),
      age
    );
    if (sheetId) {
      const reportingId = resolveReportingWardId(sheetId);
      const roomBucket = ranapRoomBuckets.get(reportingId);
      if (roomBucket) {
        accumulateTopDiseaseEntry(roomBucket, entryParams);
      }
    }
  }

  const finalizedRanapAll = finalizeTopDiseaseBucket(ranapAllBucket);
  const ranapRooms: TopDiseaseRoomSummary[] = TOP_DISEASE_RANAP_ROOMS.map((rm) => {
    const finalizedRoom = finalizeTopDiseaseBucket(
      ranapRoomBuckets.get(rm.id) ?? new Map()
    );
    return {
      roomId: rm.id,
      roomName: rm.nama,
      totalCases: finalizedRoom.totalCases,
      rows: finalizedRoom.rows,
    };
  });

  return {
    startDate,
    endDate,
    periodLabel,
    source: 'simrs',
    generatedAt: new Date().toISOString(),
    categories: {
      ranap: {
        category: 'ranap',
        rows: finalizedRanapAll.rows,
        totalCasesInCategory: finalizedRanapAll.totalCases,
      },
      rl52: buildTopDiseaseCategorySummary('rl52', rl5MatriksRes, 'kasusBaru'),
      rl53: buildTopDiseaseCategorySummary('rl53', rl5MatriksRes, 'totalKasus'),
      kematian: buildTopDiseaseCategorySummary('kematian', kematianRes, 'totalKasus'),
    },
    ranapRooms,
  };
}

function isNonEmptyEhrText(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  const trimmed = String(val).trim();
  return trimmed !== '' && trimmed !== '-' && trimmed !== '0';
}

function computeReturnedWithin24Hours(
  tglKeluar: string,
  jamKeluar: string,
  mutasiKembaliRaw: unknown
): boolean | null {
  if (!mutasiKembaliRaw) return null;
  const rawStr = String(mutasiKembaliRaw).trim();
  if (!rawStr || rawStr.startsWith('0000-00-00') || !isValidSqlDate(rawStr.slice(0, 10))) {
    return null;
  }
  const keluarDate = isValidSqlDate(tglKeluar) ? tglKeluar.slice(0, 10) : '';
  if (!keluarDate) return null;
  const keluarTime = /^\d{2}:\d{2}/.test(jamKeluar) ? jamKeluar.slice(0, 8) : '12:00:00';
  const kembaliTime =
    rawStr.length >= 19 && /^\d{2}:\d{2}/.test(rawStr.slice(11, 19))
      ? rawStr.slice(11, 19)
      : '12:00:00';
  const tOut = Date.parse(`${keluarDate}T${keluarTime}`);
  const tBack = Date.parse(`${rawStr.slice(0, 10)}T${kembaliTime}`);
  if (Number.isNaN(tOut) || Number.isNaN(tBack)) {
    return rawStr.slice(0, 10) <= keluarDate;
  }
  return tBack - tOut <= 24 * 60 * 60 * 1000;
}

async function queryOptionalChunkedRows<T extends RowDataPacket>(
  conn: Connection,
  rawatList: string[],
  buildSql: (placeholders: string) => string
): Promise<T[]> {
  const allRows: T[] = [];
  for (const chunk of chunkArray(rawatList, 400)) {
    const placeholders = chunk.map(() => '?').join(',');
    try {
      const [rows] = await conn.query<T[]>(buildSql(placeholders), chunk);
      allRows.push(...rows);
    } catch {
      // Optional SIMRS Khanza table might not exist on all versions
    }
  }
  return allRows;
}

/**
 * Pulls all discharged Rawat Inap patients in a given month from SIMRS Khanza
 * and inspects Khanza EHR tables (`resume_pasien_ranap`, `pemeriksaan_ranap`,
 * `penilaian_awal_keperawatan_*`, `penilaian_medis_*`, `periksa_lab`, `periksa_radiologi`,
 * `mutasi_berkas`, `persetujuan_*`, `rekonsiliasi_obat`, etc.) to auto-populate Mutu RM.
 */
export async function pullOptimusRanapQualityFromSimrs(
  conn: Connection,
  year: number,
  month: number,
  doctors: DoctorMaster[]
): Promise<OptimusRekamMedisBundle> {
  const periodKey = formatPeriodKey(year, month);
  const lastDay = new Date(year, month, 0).getDate();
  const startDate = `${periodKey}-01`;
  const endDate = `${periodKey}-${String(lastDay).padStart(2, '0')}`;

  interface RawDischargeBase extends RowDataPacket {
    no_rawat: string;
    kd_kamar: string;
    kd_bangsal: string | null;
    nm_bangsal: string | null;
    tgl_masuk: string;
    tgl_keluar: string;
    jam_keluar: string | null;
    stts_pulang: string | null;
    diagnosa_awal: string | null;
    diagnosa_akhir: string | null;
    no_rkm_medis: string;
    nm_pasien: string;
    umurdaftar: number | null;
    sttsumur: string | null;
    tgl_lahir: string | null;
    kd_dokter: string | null;
    nm_dokter_reg: string | null;
    mutasi_kembali: string | null;
  }

  const [dischargeRows] = await conn.query<RawDischargeBase[]>(
    `SELECT
       ki.no_rawat,
       ki.kd_kamar,
       k.kd_bangsal,
       b.nm_bangsal,
       ki.tgl_masuk,
       ki.tgl_keluar,
       ki.jam_keluar,
       ki.stts_pulang,
       ki.diagnosa_awal,
       ki.diagnosa_akhir,
       rp.no_rkm_medis,
       p.nm_pasien,
       rp.umurdaftar,
       rp.sttsumur,
       p.tgl_lahir,
       rp.kd_dokter,
       d.nm_dokter AS nm_dokter_reg,
       mb.kembali AS mutasi_kembali
     FROM kamar_inap ki
     JOIN reg_periksa rp ON rp.no_rawat = ki.no_rawat
     JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
     JOIN kamar k ON k.kd_kamar = ki.kd_kamar
     JOIN bangsal b ON b.kd_bangsal = k.kd_bangsal
     LEFT JOIN dokter d ON d.kd_dokter = rp.kd_dokter
     LEFT JOIN mutasi_berkas mb ON mb.no_rawat = ki.no_rawat
     WHERE ki.tgl_keluar BETWEEN ? AND ?
       AND ki.stts_pulang != 'Pindah Kamar'
       AND ki.stts_pulang != '-'
     ORDER BY ki.tgl_keluar DESC, ki.jam_keluar DESC`,
    [startDate, endDate]
  );

  const uniqueRanap = new Map<string, RawDischargeBase>();
  for (const r of dischargeRows) {
    if (uniqueRanap.has(r.no_rawat)) continue;
    const refDate = isValidSqlDate(r.tgl_keluar)
      ? String(r.tgl_keluar).slice(0, 10)
      : endDate;
    const age = computePatientAgeYears(r.umurdaftar, r.sttsumur, r.tgl_lahir, refDate);
    const sheetId = mapSimrsBangsalToSheetId(r.kd_bangsal ?? '', r.nm_bangsal ?? '', age);
    if (!sheetId) continue;
    uniqueRanap.set(r.no_rawat, r);
  }

  const rawatList = Array.from(uniqueRanap.keys());
  if (rawatList.length === 0) {
    return createEmptyOptimusBundle(periodKey);
  }

  interface FirstMasukRow extends RowDataPacket {
    no_rawat: string;
    first_tgl: string | null;
  }
  interface DpjpRow extends RowDataPacket {
    no_rawat: string;
    kd_dokter: string | null;
    nm_dokter: string | null;
  }
  interface ResumeRanapRow extends RowDataPacket {
    no_rawat: string;
    kd_dokter: string | null;
    nm_dokter: string | null;
    diagnosa_awal: string | null;
    alasan: string | null;
    keluhan_utama: string | null;
    pemeriksaan_fisik: string | null;
    jalannya_penyakit: string | null;
    pemeriksaan_penunjang: string | null;
    hasil_laborat: string | null;
    tindakan_dan_operasi: string | null;
    obat_di_rs: string | null;
    diagnosa_utama: string | null;
    kd_diagnosa_utama: string | null;
    diagnosa_sekunder: string | null;
    diagnosa_sekunder2: string | null;
    diagnosa_sekunder3: string | null;
    diagnosa_sekunder4: string | null;
    prosedur_utama: string | null;
    alergi: string | null;
    edukasi: string | null;
    cara_keluar: string | null;
    keadaan: string | null;
    dilanjutkan: string | null;
    kontrol: string | null;
    obat_pulang: string | null;
  }
  interface DiagFlagRow extends RowDataPacket {
    no_rawat: string;
    has_primary: number;
    has_secondary: number;
  }
  interface NoRawatRow extends RowDataPacket {
    no_rawat: string;
  }
  interface CpptAggRow extends RowDataPacket {
    no_rawat: string;
    cnt: number;
    has_dt_tm: number;
    has_doc: number;
  }
  interface MedisAwalRow extends RowDataPacket {
    no_rawat: string;
    has_tgl: number;
    has_diag: number;
    has_doc: number;
  }
  interface KepAwalRow extends RowDataPacket {
    no_rawat: string;
    has_nyeri: number;
    has_jatuh: number;
  }
  interface ConsentRow extends RowDataPacket {
    no_rawat: string;
    has_photo: number;
  }

  const [
    firstMasukRows,
    dpjpRows,
    resumeRows,
    diagRows,
    prosedurRows,
    labRows,
    radRows,
    obatRsRows,
    resepPulangRows,
    cpptRows,
    medisRanapRows,
    medisObRows,
    medisIgdRows,
    kepRanapRows,
    kepNeoRows,
    kepKebRows,
    kepIgdRows,
    nyeriUlangRows,
    jatuhDewasaRows,
    jatuhAnakRows,
    jatuhLansiaRows,
    jatuhNeoRows,
    rekonRows,
    icRows,
    gcRows,
    berkasRows,
  ] = await Promise.all([
    queryOptionalChunkedRows<FirstMasukRow>(
      conn,
      rawatList,
      (p) => `SELECT no_rawat, MIN(tgl_masuk) AS first_tgl FROM kamar_inap WHERE no_rawat IN (${p}) GROUP BY no_rawat`
    ),
    queryOptionalChunkedRows<DpjpRow>(
      conn,
      rawatList,
      (p) => `SELECT dr.no_rawat, dr.kd_dokter, d.nm_dokter FROM dpjp_ranap dr LEFT JOIN dokter d ON d.kd_dokter = dr.kd_dokter WHERE dr.no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<ResumeRanapRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT r.*, d.nm_dokter
         FROM resume_pasien_ranap r
         LEFT JOIN dokter d ON d.kd_dokter = r.kd_dokter
         WHERE r.no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<DiagFlagRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT no_rawat,
                MAX(CASE WHEN prioritas = 1 AND TRIM(kd_penyakit) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_primary,
                MAX(CASE WHEN prioritas > 1 AND TRIM(kd_penyakit) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_secondary
         FROM diagnosa_pasien
         WHERE no_rawat IN (${p})
         GROUP BY no_rawat`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM prosedur_pasien WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM periksa_lab WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM periksa_radiologi WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM detail_pemberian_obat WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM resep_pulang WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<CpptAggRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT pr.no_rawat,
                COUNT(*) AS cnt,
                MAX(CASE WHEN pr.tgl_perawatan IS NOT NULL AND pr.jam_rawat IS NOT NULL THEN 1 ELSE 0 END) AS has_dt_tm,
                MAX(CASE WHEN d.kd_dokter IS NOT NULL THEN 1 ELSE 0 END) AS has_doc
         FROM pemeriksaan_ranap pr
         LEFT JOIN dokter d ON d.kd_dokter = pr.nip
         WHERE pr.no_rawat IN (${p})
         GROUP BY pr.no_rawat`
    ),
    queryOptionalChunkedRows<MedisAwalRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT no_rawat,
                MAX(CASE WHEN tanggal IS NOT NULL THEN 1 ELSE 0 END) AS has_tgl,
                MAX(CASE WHEN TRIM(COALESCE(diagnosis,'')) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_diag,
                MAX(CASE WHEN TRIM(COALESCE(kd_dokter,'')) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_doc
         FROM penilaian_medis_ranap WHERE no_rawat IN (${p}) GROUP BY no_rawat`
    ),
    queryOptionalChunkedRows<MedisAwalRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT no_rawat,
                MAX(CASE WHEN tanggal IS NOT NULL THEN 1 ELSE 0 END) AS has_tgl,
                MAX(CASE WHEN TRIM(COALESCE(diagnosis,'')) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_diag,
                MAX(CASE WHEN TRIM(COALESCE(kd_dokter,'')) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_doc
         FROM penilaian_medis_ranap_kandungan WHERE no_rawat IN (${p}) GROUP BY no_rawat`
    ),
    queryOptionalChunkedRows<MedisAwalRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT no_rawat,
                MAX(CASE WHEN tanggal IS NOT NULL THEN 1 ELSE 0 END) AS has_tgl,
                MAX(CASE WHEN TRIM(COALESCE(diagnosis,'')) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_diag,
                MAX(CASE WHEN TRIM(COALESCE(kd_dokter,'')) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_doc
         FROM penilaian_medis_igd WHERE no_rawat IN (${p}) GROUP BY no_rawat`
    ),
    queryOptionalChunkedRows<KepAwalRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT no_rawat,
                MAX(CASE WHEN TRIM(COALESCE(penilaian_nyeri,'')) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_nyeri,
                MAX(CASE WHEN COALESCE(penilaian_jatuhmorse_totalnilai,0) > 0 OR COALESCE(penilaian_jatuhsydney_totalnilai,0) > 0 OR TRIM(COALESCE(penilaian_jatuhmorse_skala1,'')) != '' THEN 1 ELSE 0 END) AS has_jatuh
         FROM penilaian_awal_keperawatan_ranap WHERE no_rawat IN (${p}) GROUP BY no_rawat`
    ),
    queryOptionalChunkedRows<KepAwalRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT no_rawat,
                MAX(CASE WHEN TRIM(COALESCE(skala_nips_keterangan,'')) != '' OR COALESCE(skala_nips_total,0) >= 0 THEN 1 ELSE 0 END) AS has_nyeri,
                MAX(CASE WHEN TRIM(COALESCE(penilaian_humptydumpty_hasil,'')) != '' THEN 1 ELSE 0 END) AS has_jatuh
         FROM penilaian_awal_keperawatan_ranap_neonatus WHERE no_rawat IN (${p}) GROUP BY no_rawat`
    ),
    queryOptionalChunkedRows<KepAwalRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT no_rawat,
                MAX(CASE WHEN TRIM(COALESCE(penilaian_nyeri,'')) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_nyeri,
                MAX(CASE WHEN TRIM(COALESCE(penilaian_jatuh_totalnilai,'')) != '' THEN 1 ELSE 0 END) AS has_jatuh
         FROM penilaian_awal_keperawatan_kebidanan_ranap WHERE no_rawat IN (${p}) GROUP BY no_rawat`
    ),
    queryOptionalChunkedRows<KepAwalRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT no_rawat,
                MAX(CASE WHEN TRIM(COALESCE(nyeri,'')) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_nyeri,
                MAX(CASE WHEN TRIM(COALESCE(hasil,'')) NOT IN ('','-') THEN 1 ELSE 0 END) AS has_jatuh
         FROM penilaian_awal_keperawatan_igd WHERE no_rawat IN (${p}) GROUP BY no_rawat`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM penilaian_ulang_nyeri WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM penilaian_lanjutan_resiko_jatuh_dewasa WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM penilaian_lanjutan_resiko_jatuh_anak WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM penilaian_lanjutan_resiko_jatuh_lansia WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM penilaian_risiko_jatuh_neonatus WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM rekonsiliasi_obat WHERE no_rawat IN (${p})`
    ),
    queryOptionalChunkedRows<ConsentRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT pt.no_rawat,
                MAX(CASE WHEN b.photo IS NOT NULL AND TRIM(b.photo) != '' THEN 1 ELSE 0 END) AS has_photo
         FROM persetujuan_penolakan_tindakan pt
         LEFT JOIN bukti_persetujuan_penolakan_tindakan_penerimainformasi b ON b.no_pernyataan = pt.no_pernyataan
         WHERE pt.no_rawat IN (${p})
         GROUP BY pt.no_rawat`
    ),
    queryOptionalChunkedRows<ConsentRow>(
      conn,
      rawatList,
      (p) =>
        `SELECT su.no_rawat,
                MAX(CASE WHEN b.photo IS NOT NULL AND TRIM(b.photo) != '' THEN 1 ELSE 0 END) AS has_photo
         FROM surat_persetujuan_umum su
         LEFT JOIN surat_persetujuan_umum_pembuat_pernyataan b ON b.no_surat = su.no_surat
         WHERE su.no_rawat IN (${p})
         GROUP BY su.no_rawat`
    ),
    queryOptionalChunkedRows<NoRawatRow>(
      conn,
      rawatList,
      (p) => `SELECT DISTINCT no_rawat FROM berkas_digital_perawatan WHERE no_rawat IN (${p})`
    ),
  ]);

  const firstMasukMap = new Map<string, string>();
  for (const r of firstMasukRows) {
    if (r.no_rawat && isValidSqlDate(String(r.first_tgl ?? ''))) {
      firstMasukMap.set(String(r.no_rawat), String(r.first_tgl).slice(0, 10));
    }
  }
  const dpjpMap = new Map<string, { kdDokter: string; nmDokter: string }>();
  for (const d of dpjpRows) {
    if (d.no_rawat && !dpjpMap.has(d.no_rawat)) {
      dpjpMap.set(d.no_rawat, {
        kdDokter: String(d.kd_dokter ?? ''),
        nmDokter: String(d.nm_dokter ?? ''),
      });
    }
  }
  const resumeMap = new Map<string, ResumeRanapRow>();
  for (const rs of resumeRows) {
    if (rs.no_rawat && !resumeMap.has(rs.no_rawat)) {
      resumeMap.set(rs.no_rawat, rs);
    }
  }
  const diagMap = new Map<string, DiagFlagRow>();
  for (const dg of diagRows) {
    diagMap.set(dg.no_rawat, dg);
  }
  const prosedurSet = new Set(prosedurRows.map((r) => r.no_rawat));
  const labSet = new Set(labRows.map((r) => r.no_rawat));
  const radSet = new Set(radRows.map((r) => r.no_rawat));
  const obatRsSet = new Set(obatRsRows.map((r) => r.no_rawat));
  const resepPulangSet = new Set(resepPulangRows.map((r) => r.no_rawat));
  const cpptMap = new Map(cpptRows.map((r) => [r.no_rawat, r]));

  const medisMap = new Map<string, MedisAwalRow>();
  for (const row of [...medisRanapRows, ...medisObRows, ...medisIgdRows]) {
    if (!medisMap.has(row.no_rawat)) {
      medisMap.set(row.no_rawat, row);
    }
  }
  const kepMap = new Map<string, KepAwalRow>();
  for (const row of [...kepRanapRows, ...kepNeoRows, ...kepKebRows, ...kepIgdRows]) {
    if (!kepMap.has(row.no_rawat)) {
      kepMap.set(row.no_rawat, row);
    }
  }

  const nyeriUlangSet = new Set(nyeriUlangRows.map((r) => r.no_rawat));
  const jatuhUlangSet = new Set([
    ...jatuhDewasaRows.map((r) => r.no_rawat),
    ...jatuhAnakRows.map((r) => r.no_rawat),
    ...jatuhLansiaRows.map((r) => r.no_rawat),
    ...jatuhNeoRows.map((r) => r.no_rawat),
  ]);
  const rekonSet = new Set(rekonRows.map((r) => r.no_rawat));
  const icMap = new Map(icRows.map((r) => [r.no_rawat, Boolean(r.has_photo)]));
  const gcMap = new Map(gcRows.map((r) => [r.no_rawat, Boolean(r.has_photo)]));
  const berkasSet = new Set(berkasRows.map((r) => r.no_rawat));

  let hasAnyMutasiKembali = false;
  const snapshots: SimrsRanapOptimusSnapshot[] = [];

  for (const r of uniqueRanap.values()) {
    const tglKeluar = isValidSqlDate(r.tgl_keluar)
      ? String(r.tgl_keluar).slice(0, 10)
      : endDate;
    const tglMasuk =
      firstMasukMap.get(r.no_rawat) ||
      (isValidSqlDate(r.tgl_masuk) ? String(r.tgl_masuk).slice(0, 10) : tglKeluar);
    const jamKeluar = r.jam_keluar ? String(r.jam_keluar) : '';
    const returnedWithin24h = computeReturnedWithin24Hours(
      tglKeluar,
      jamKeluar,
      r.mutasi_kembali
    );
    if (returnedWithin24h !== null) {
      hasAnyMutasiKembali = true;
    }

    const age = computePatientAgeYears(
      r.umurdaftar,
      r.sttsumur,
      r.tgl_lahir,
      tglKeluar
    );
    const sheetId = mapSimrsBangsalToSheetId(
      r.kd_bangsal ?? '',
      r.nm_bangsal ?? '',
      age
    );
    const dpjp = dpjpMap.get(r.no_rawat);
    const res = resumeMap.get(r.no_rawat);
    const resolvedDoc = resolveSimrsDoctorForKlpcm(
      res?.kd_dokter || dpjp?.kdDokter || r.kd_dokter || '',
      res?.nm_dokter || dpjp?.nmDokter || r.nm_dokter_reg || '',
      doctors
    );
    const unitLabel = sheetId ? getCensusSheetLabel(sheetId) : (r.nm_bangsal ?? '');
    const ruangan = mapSimrsUnitToOptimusRoom(sheetId ?? '', unitLabel);

    const dg = diagMap.get(r.no_rawat);
    const cppt = cpptMap.get(r.no_rawat);
    const medis = medisMap.get(r.no_rawat);
    const kep = kepMap.get(r.no_rawat);

    snapshots.push({
      noRawat: r.no_rawat,
      noRM: (r.no_rkm_medis ?? '').trim(),
      namaPasien: (r.nm_pasien ?? '').trim(),
      ruangan,
      dpjp: resolvedDoc.namaDokter,
      tglMasuk,
      tglKeluar,
      jamKeluar,
      sttsPulang: String(r.stts_pulang ?? ''),
      hasResumeRow: Boolean(res),
      hasDiagnosaAwal:
        isNonEmptyEhrText(res?.diagnosa_awal) || isNonEmptyEhrText(r.diagnosa_awal),
      hasAlasanDirawat: isNonEmptyEhrText(res?.alasan),
      hasKeluhanRiwayat: isNonEmptyEhrText(res?.keluhan_utama),
      hasPemFisik: isNonEmptyEhrText(res?.pemeriksaan_fisik),
      hasLabOrder: labSet.has(r.no_rawat),
      hasLabInResume: isNonEmptyEhrText(res?.hasil_laborat),
      hasRadOrder: radSet.has(r.no_rawat),
      hasRadInResume: isNonEmptyEhrText(res?.pemeriksaan_penunjang),
      hasTerapiRs:
        isNonEmptyEhrText(res?.obat_di_rs) || (!res && obatRsSet.has(r.no_rawat)),
      hasPerkembangan: isNonEmptyEhrText(res?.jalannya_penyakit),
      hasAlergiInfo: isNonEmptyEhrText(res?.alergi),
      hasDiagnosaUtama:
        isNonEmptyEhrText(res?.diagnosa_utama) ||
        isNonEmptyEhrText(res?.kd_diagnosa_utama) ||
        Boolean(dg?.has_primary),
      hasDiagnosaSekunderRecord: Boolean(dg?.has_secondary),
      hasDiagnosaSekunderText:
        isNonEmptyEhrText(res?.diagnosa_sekunder) ||
        isNonEmptyEhrText(res?.diagnosa_sekunder2) ||
        isNonEmptyEhrText(res?.diagnosa_sekunder3) ||
        isNonEmptyEhrText(res?.diagnosa_sekunder4),
      hasProsedurRecord: prosedurSet.has(r.no_rawat),
      hasProsedurText:
        isNonEmptyEhrText(res?.tindakan_dan_operasi) ||
        isNonEmptyEhrText(res?.prosedur_utama),
      hasKondisiKeluar:
        isNonEmptyEhrText(res?.keadaan) || isNonEmptyEhrText(res?.cara_keluar),
      hasPengobatanDilanjutkan: isNonEmptyEhrText(res?.dilanjutkan),
      hasTanggalKontrol: isNonEmptyEhrText(res?.kontrol),
      hasTerapiPulangRecord: resepPulangSet.has(r.no_rawat),
      hasTerapiPulangText: isNonEmptyEhrText(res?.obat_pulang),
      hasEdukasi: isNonEmptyEhrText(res?.edukasi),
      hasResumeDigitalSigned: berkasSet.has(r.no_rawat),
      returnedWithin24h,
      hasKeperawatanAwal: Boolean(kep),
      hasMedisAwal: Boolean(medis),
      hasMedisTanggal: Boolean(medis?.has_tgl),
      hasMedisDiagnosa: Boolean(medis?.has_diag),
      hasMedisDokter: Boolean(medis?.has_doc),
      hasNyeriAwal: Boolean(kep?.has_nyeri),
      hasNyeriUlang: nyeriUlangSet.has(r.no_rawat),
      hasNyeriTataLaksana: nyeriUlangSet.has(r.no_rawat) || Boolean(cppt?.cnt),
      hasJatuhAwal: Boolean(kep?.has_jatuh),
      hasJatuhUlang: jatuhUlangSet.has(r.no_rawat),
      hasCppt: Boolean(cppt?.cnt),
      hasCpptDateAndTime: Boolean(cppt?.has_dt_tm),
      hasCpptDokterVerify: Boolean(cppt?.has_doc),
      hasRekonsiliasiObat: rekonSet.has(r.no_rawat),
      hasInformedConsent: icMap.has(r.no_rawat),
      hasInformedConsentPhoto: icMap.get(r.no_rawat) ?? false,
      hasGeneralConsent: gcMap.has(r.no_rawat),
      hasGeneralConsentPhoto: gcMap.get(r.no_rawat) ?? false,
    });
  }

  const adoption: SimrsModuleAdoptionFlags = {
    hasAnyResumeRanap: resumeMap.size > 0,
    hasAnyKeperawatanAwal: kepMap.size > 0,
    hasAnyMedisAwal: medisMap.size > 0,
    hasAnyNyeriUlang: nyeriUlangSet.size > 0,
    hasAnyJatuhUlang: jatuhUlangSet.size > 0,
    hasAnyRekonsiliasi: rekonSet.size > 0,
    hasAnyInformedConsent: icMap.size > 0,
    hasAnyGeneralConsent: gcMap.size > 0,
    hasAnyMutasiKembali,
    hasAnyCppt: cpptMap.size > 0,
    hasAnyDigitalBerkas: berkasSet.size > 0,
  };

  return buildSimrsOptimusBundleFromSnapshots(periodKey, snapshots, adoption);
}
