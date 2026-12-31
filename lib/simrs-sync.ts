import type { Connection, RowDataPacket } from 'mysql2/promise';
import {
  CENSUS_WARD_GROUPS,
  TOP_DISEASE_RANAP_ROOMS,
  consolidateWardsForReporting,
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
  type Rl31ReportPayload,
  type Rl31ServiceCategory,
  type SimrsDeceasedPatientRow,
  type SimrsDeceasedReportPayload,
  type SimrsKtpKkPatientRow,
  type SimrsKtpKkReportPayload,
  type SimrsPendingMutation,
  type SmfCategoryId,
  type SmfCensusReportPayload,
  type TopDiseaseCategory,
  type TopDiseaseRoomSummary,
  type TopDiseaseRow,
  type TopDiseasesCategorySummary,
  type TopDiseasesReportPayload,
  type VisitReportCountsRow,
  type WardMaster,
  mapPaymentLabelToSimrsKdPj,
  mapSimrsPenjabToPaymentLabel,
  resolveReportingWardId,
} from './rm-types';
import {
  MONTH_NAMES_ID,
  RL31_SERVICE_CATEGORY_DEFS,
  SMF_CATEGORY_DEFS,
  type LiveBedOccupancyPayload,
  type Rl31CategoryRawStats,
  type SmfCategoryRawStats,
  type TopDiseaseAccumulator,
  type WardOccupancyRow,
  accumulateTopDiseaseEntry,
  buildRl31RowFromAccumulators,
  buildSmfRowFromAccumulators,
  calculateDaysBetween,
  calculateLOS,
  computeRl31AverageRow,
  finalizeSmfReportTotals,
  finalizeTopDiseaseBucket,
  formatPatientFullAddress,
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
  mapSimrsBangsalToRl31Category,
  mapSimrsBangsalToSheetId,
  mapSimrsKelasToCensusClass,
  mapSimrsPenjabToVisitColumn,
  mapSimrsPoliToExpeditionPoli,
  mapSimrsPoliToKlpcmUnit,
  mapSimrsPoliToVisitReportRowId,
  mapSimrsSpecialistToSmfId,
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

  for (const r of rows) {
    const rawMapped = mapSimrsBangsalToSheetId(
      r.kd_bangsal,
      r.nm_bangsal ?? '',
      25
    );
    if (!rawMapped) continue;
    const mapped =
      rawMapped === 'ranap-aisyah-anak' || rawMapped === 'ranap-aisyah-dewasa'
        ? 'ranap-aisyah'
        : rawMapped;
    const bedCount = Number(r.total_tt) || 0;
    counts.set(mapped, (counts.get(mapped) ?? 0) + bedCount);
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
           AND NOT (
             ki_prev.kd_kamar = ki.kd_kamar
             AND ki_prev.tgl_masuk = ki.tgl_masuk
             AND ki_prev.jam_masuk = ki.jam_masuk
           )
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
    const rawSheetId = mapSimrsBangsalToSheetId(
      row.kd_bangsal,
      row.nm_bangsal ?? '',
      ageYears
    );
    const sheetId =
      rawSheetId === 'ranap-aisyah-anak' || rawSheetId === 'ranap-aisyah-dewasa'
        ? 'ranap-aisyah'
        : rawSheetId;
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
          simrsFirstMasukTgl: firstMasukTgl,
          pembayaran: payment,
        };
        sheet.dipindahkan.push(dipRow);
      } else if (outcome.section === 'meninggalKurang48') {
        // Juknis SIRS Rev. 6.3 RL 3.2 no. 14: Lama Dirawat pasien meninggal (min. 1 hari bila masuk & keluar hari sama)
        const los = calculateLOS(firstMasukTgl, keluarTgl);
        const mkRow: CensusMeninggalPatientRow = {
          ...baseRow,
          id: `${baseRow.id}-mk48`,
          simrsFirstMasukTgl: firstMasukTgl,
          pembayaran: payment,
          los,
          diagnosaKeluar: diagnosaText,
        };
        sheet.meninggalKurang48.push(mkRow);
      } else if (outcome.section === 'meninggalLebih48') {
        const los = calculateLOS(firstMasukTgl, keluarTgl);
        const mlRow: CensusMeninggalPatientRow = {
          ...baseRow,
          id: `${baseRow.id}-ml48`,
          simrsFirstMasukTgl: firstMasukTgl,
          pembayaran: payment,
          los,
          diagnosaKeluar: diagnosaText,
        };
        sheet.meninggalLebih48.push(mlRow);
      } else if (outcome.section === 'keluar' || (outcome.section === null && isValidSqlDate(keluarTgl))) {
        // Juknis SIRS Rev. 6.3 RL 3.2 no. 14: Lama Dirawat = tanggal keluar - tanggal masuk (min. 1 hari bila hari sama).
        // If SIMRS has a valid tgl_keluar while stts_pulang is still '-', emit into keluar with empty caraPulang
        // so sisa(t) === awal(t+1) invariant never loses patients between consecutive days.
        const los = calculateLOS(firstMasukTgl, keluarTgl);
        const kelRow: CensusKeluarPatientRow = {
          ...baseRow,
          id: `${baseRow.id}-klr`,
          simrsFirstMasukTgl: firstMasukTgl,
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
): Promise<{
  sheets: DailyCensusSheet[];
  entries: DailyCensusEntry[];
  coveredRange: { startDate: string; endDate: string };
}> {
  const meta = getCensusReportPeriodMeta(selection);
  const todayIso = getLocalTodayIso();
  const effectiveEnd =
    meta.endDate > todayIso && meta.startDate <= todayIso
      ? todayIso
      : meta.endDate;
  const coveredRange = { startDate: meta.startDate, endDate: effectiveEnd };

  const bedCapacities = resolveConfiguredSheetCapacities(wardBedOverrides);
  const rows = await queryInpatientStaysForWindow(
    conn,
    meta.startDate,
    effectiveEnd
  );

  if (rows.length === 0) {
    return { sheets: [], entries: [], coveredRange };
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

  return { sheets, entries, coveredRange };
}

export interface ActiveStayOccupancyInput {
  no_rawat: string;
  kd_kamar: string;
  kd_bangsal: string;
  nm_bangsal: string | null;
  umurdaftar: number | null;
  sttsumur: string | null;
  tgl_lahir: string | null;
  tgl_masuk: string | null;
}

interface RawActiveStayOccupancyRow extends RowDataPacket, ActiveStayOccupancyInput {}

interface RawKamarIsiCountRow extends RowDataPacket {
  isi_cnt: number;
}

/**
 * Pure builder mapping live active `kamar_inap` rows into consolidated Dashboard rooms
 * using the hospital's official SK bed capacities (`wards`, keeping Perinatologi = 1 TT, total = 53 TT).
 * Deduplicates by `no_rawat` (keeping the first row in the DESC-ordered array).
 */
export function buildLiveBedOccupancyFromSimrsRows(
  activeStays: ActiveStayOccupancyInput[],
  wards: WardMaster[],
  syncedAtIso: string,
  options?: { kamarStatusIsiTotal?: number; todayIso?: string }
): LiveBedOccupancyPayload {
  const refDate = options?.todayIso ?? getLocalTodayIso();
  const seenNoRawat = new Set<string>();
  const occupiedByWard = new Map<string, number>();

  for (const stay of activeStays) {
    const nr = (stay.no_rawat ?? '').trim();
    if (nr && seenNoRawat.has(nr)) continue;
    if (nr) seenNoRawat.add(nr);

    const masukTgl = isValidSqlDate(stay.tgl_masuk)
      ? String(stay.tgl_masuk).slice(0, 10)
      : refDate;
    const ageYears = computePatientAgeYears(
      stay.umurdaftar,
      stay.sttsumur,
      stay.tgl_lahir,
      masukTgl
    );
    const rawSheetId = mapSimrsBangsalToSheetId(
      stay.kd_bangsal,
      stay.nm_bangsal ?? '',
      ageYears
    );
    if (!rawSheetId) continue;
    const targetWardId = resolveReportingWardId(rawSheetId);
    occupiedByWard.set(targetWardId, (occupiedByWard.get(targetWardId) ?? 0) + 1);
  }

  const consolidatedWards = consolidateWardsForReporting(wards);
  const rows: WardOccupancyRow[] = consolidatedWards.map((ward) => {
    const kapasitasTT = Math.max(0, ward.jumlahTT);
    const terisiAktual = occupiedByWard.get(ward.id) ?? 0;
    // Juknis SIRS Rev. 6.3 RL 1.3 hal. 15: keterpakaian TT tidak melebihi jumlah TT tersedia
    const terisi = Math.min(kapasitasTT, terisiAktual);
    const overcapacity = Math.max(0, terisiAktual - kapasitasTT);
    const kosong = Math.max(0, kapasitasTT - terisi);
    const occupancyPct =
      kapasitasTT > 0
        ? Math.min(100, Math.round((terisi / kapasitasTT) * 1000) / 10)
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
      tanggalData: refDate,
    };
  });

  const totalTerisi = rows.reduce((sum, r) => sum + r.terisi, 0);
  const totalTT = rows.reduce((sum, r) => sum + r.kapasitasTT, 0);

  return {
    rows,
    totalTerisi,
    totalTT,
    kamarStatusIsiTotal: options?.kamarStatusIsiTotal,
    syncedAt: syncedAtIso,
    source: 'simrs',
  };
}

/**
 * Lightweight realtime query returning active inpatient bed occupancy straight from SIMRS Khanza `kamar_inap`.
 */
export async function pullLiveBedOccupancyFromSimrs(
  conn: Connection,
  wards: WardMaster[]
): Promise<LiveBedOccupancyPayload> {
  const [stayRows] = await conn.query<RawActiveStayOccupancyRow[]>(
    `SELECT
       ki.no_rawat,
       ki.kd_kamar,
       ki.tgl_masuk,
       rp.umurdaftar,
       rp.sttsumur,
       p.tgl_lahir,
       k.kd_bangsal,
       b.nm_bangsal
     FROM kamar_inap ki
     JOIN reg_periksa rp ON rp.no_rawat = ki.no_rawat
     JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
     JOIN kamar k ON k.kd_kamar = ki.kd_kamar
     JOIN bangsal b ON b.kd_bangsal = k.kd_bangsal
     WHERE (ki.tgl_keluar IS NULL OR ki.tgl_keluar = '0000-00-00')
       AND (ki.stts_pulang IS NULL OR ki.stts_pulang = '' OR ki.stts_pulang = '-')
     ORDER BY ki.tgl_masuk DESC, ki.jam_masuk DESC`
  );

  let kamarStatusIsiTotal: number | undefined;
  try {
    const [isiRows] = await conn.query<RawKamarIsiCountRow[]>(
      `SELECT COUNT(k.kd_kamar) AS isi_cnt
       FROM kamar k
       JOIN bangsal b ON b.kd_bangsal = k.kd_bangsal
       WHERE b.status = '1' AND k.statusdata = '1' AND k.status = 'ISI'`
    );
    kamarStatusIsiTotal = Number(isiRows[0]?.isi_cnt ?? 0);
  } catch {
    // Audit metric optional
  }

  return buildLiveBedOccupancyFromSimrsRows(
    stayRows,
    wards,
    new Date().toISOString(),
    { kamarStatusIsiTotal, todayIso: getLocalTodayIso() }
  );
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
       COUNT(DISTINCT CONCAT(rp.no_rkm_medis, '|', rp.tgl_registrasi)) AS cnt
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
  stts_pulang: string | null;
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
           ki.stts_pulang,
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
           AND rp.stts != 'Batal'
           AND rp.tgl_registrasi BETWEEN ? AND ?
           AND TRIM(dp.kd_penyakit) NOT IN ('', '-')
           AND LEFT(UPPER(TRIM(dp.kd_penyakit)), 1) NOT IN ('R', 'V', 'W', 'X', 'Y', 'Z')
           AND LEFT(UPPER(TRIM(dp.kd_penyakit)), 3) NOT IN ('O80', 'O81', 'O82', 'O83', 'O84', 'P95')
           AND NOT (LEFT(UPPER(TRIM(dp.kd_penyakit)), 3) BETWEEN 'O60' AND 'O75')
           AND NOT (LEFT(UPPER(TRIM(dp.kd_penyakit)), 3) BETWEEN 'O85' AND 'O92')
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
           AND LEFT(UPPER(TRIM(dp.kd_penyakit)), 1) NOT IN ('R', 'V', 'W', 'X', 'Y', 'Z')
           AND LEFT(UPPER(TRIM(dp.kd_penyakit)), 3) NOT IN ('O80', 'O82')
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
    const sttsPulangLower = String(r.stts_pulang ?? '').trim().toLowerCase();
    const isDeceased =
      sttsPulangLower === 'meninggal' ||
      sttsPulangLower === '+' ||
      sttsPulangLower.includes('meninggal') ||
      sttsPulangLower.includes('mati');
    const entryParams = {
      kodeIcd10: kode,
      namaPenyakit: nama,
      isFemale: String(r.jk ?? '').trim().toUpperCase() === 'P',
      isNewCase: String(r.status_penyakit ?? '').trim() === 'Baru',
      isDeceased,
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

interface RawKtpKkRanapRow extends RowDataPacket {
  no_rawat: string;
  no_rkm_medis: string;
  nm_pasien: string;
  alamat: string | null;
  nm_kel: string | null;
  nm_kec: string | null;
  nm_kab: string | null;
  tgl_registrasi: string | null;
  jam_reg: string | null;
  reg_dokter_nm: string | null;
  ki_tgl_masuk: string | null;
  ki_jam_masuk: string | null;
  ki_tgl_keluar: string | null;
  ki_jam_keluar: string | null;
  lama: number | null;
  stts_pulang: string | null;
  nm_bangsal: string | null;
  piutang_total: number | null;
  diagnosa_awal: string | null;
  diagnosa_akhir: string | null;
}

interface RawKtpKkRalanRow extends RowDataPacket {
  no_rawat: string;
  no_rkm_medis: string;
  nm_pasien: string;
  alamat: string | null;
  nm_kel: string | null;
  nm_kec: string | null;
  nm_kab: string | null;
  tgl_registrasi: string | null;
  jam_reg: string | null;
  nm_dokter: string | null;
  nm_poli: string | null;
  nota_tgl: string | null;
  nota_jam: string | null;
  mutasi_kembali: string | null;
  piutang_total: number | null;
}

interface RawBillingSumRow extends RowDataPacket {
  no_rawat: string;
  total_biaya: number;
}

interface RawDpjpNameRow extends RowDataPacket {
  no_rawat: string;
  nm_dokter: string;
}

interface RawKtpKkDiagnosaRow extends RowDataPacket {
  no_rawat: string;
  status: string | null;
  prioritas: number | null;
  kd_penyakit: string | null;
  nm_penyakit: string | null;
}

function normalizeSqlDateText(val: unknown): string {
  const s = String(val ?? '').trim().slice(0, 10);
  if (!s || s === '0000-00-00' || !isValidSqlDate(s)) return '';
  return s;
}

function normalizeSqlTimeText(val: unknown): string {
  const s = String(val ?? '').trim();
  if (!s || s === '00:00:00' || s === '-') return '';
  return s.slice(0, 8);
}

/**
 * Pulls Ranap & Rajal patients guaranteed by KTP dan KK (`kd_pj = 'A03'` / `'KTP dan KK'`)
 * from SIMRS Khanza including address, entry/exit timestamps, total billing cost, length of stay, and DPJP.
 */
export async function pullKtpKkPatientsFromSimrs(
  conn: Connection,
  startDate: string,
  endDate: string,
  periodLabel: string
): Promise<SimrsKtpKkReportPayload> {
  const ktpCondition = `(rp.kd_pj = 'A03' OR UPPER(COALESCE(pj.png_jawab, '')) LIKE '%KTP%KK%' OR UPPER(COALESCE(pj.png_jawab, '')) LIKE '%KTP DAN KK%')`;

  const [ranapLegs, ralanRows] = await Promise.all([
    conn
      .query<RawKtpKkRanapRow[]>(
        `SELECT
           rp.no_rawat,
           rp.no_rkm_medis,
           p.nm_pasien,
           p.alamat,
           kel.nm_kel,
           kec.nm_kec,
           kab.nm_kab,
           DATE_FORMAT(rp.tgl_registrasi, '%Y-%m-%d') AS tgl_registrasi,
           TIME_FORMAT(rp.jam_reg, '%H:%i:%s') AS jam_reg,
           dr.nm_dokter AS reg_dokter_nm,
           DATE_FORMAT(ki.tgl_masuk, '%Y-%m-%d') AS ki_tgl_masuk,
           TIME_FORMAT(ki.jam_masuk, '%H:%i:%s') AS ki_jam_masuk,
           DATE_FORMAT(ki.tgl_keluar, '%Y-%m-%d') AS ki_tgl_keluar,
           TIME_FORMAT(ki.jam_keluar, '%H:%i:%s') AS ki_jam_keluar,
           ki.lama,
           ki.stts_pulang,
           ki.diagnosa_awal,
           ki.diagnosa_akhir,
           b.nm_bangsal,
           pp.totalpiutang AS piutang_total
         FROM reg_periksa rp
         JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
         LEFT JOIN kelurahan kel ON kel.kd_kel = p.kd_kel
         LEFT JOIN kecamatan kec ON kec.kd_kec = p.kd_kec
         LEFT JOIN kabupaten kab ON kab.kd_kab = p.kd_kab
         LEFT JOIN penjab pj ON pj.kd_pj = rp.kd_pj
         LEFT JOIN dokter dr ON dr.kd_dokter = rp.kd_dokter
         JOIN kamar_inap ki ON ki.no_rawat = rp.no_rawat
         LEFT JOIN kamar k ON k.kd_kamar = ki.kd_kamar
         LEFT JOIN bangsal b ON b.kd_bangsal = k.kd_bangsal
         LEFT JOIN piutang_pasien pp ON pp.no_rawat = rp.no_rawat
         WHERE ${ktpCondition}
           AND rp.stts != 'Batal'
           AND EXISTS (
             SELECT 1 FROM kamar_inap ki_f
             WHERE ki_f.no_rawat = rp.no_rawat
               AND (
                 ki_f.tgl_keluar BETWEEN ? AND ?
                 OR (ki_f.tgl_keluar = '0000-00-00' AND ki_f.tgl_masuk BETWEEN ? AND ?)
               )
           )
         ORDER BY rp.no_rawat ASC, ki.tgl_masuk ASC, ki.jam_masuk ASC`,
        [startDate, endDate, startDate, endDate]
      )
      .then(([rows]) => rows)
      .catch(() => [] as RawKtpKkRanapRow[]),
    conn
      .query<RawKtpKkRalanRow[]>(
        `SELECT
           rp.no_rawat,
           rp.no_rkm_medis,
           p.nm_pasien,
           p.alamat,
           kel.nm_kel,
           kec.nm_kec,
           kab.nm_kab,
           DATE_FORMAT(rp.tgl_registrasi, '%Y-%m-%d') AS tgl_registrasi,
           TIME_FORMAT(rp.jam_reg, '%H:%i:%s') AS jam_reg,
           dr.nm_dokter,
           po.nm_poli,
           DATE_FORMAT(nj.tanggal, '%Y-%m-%d') AS nota_tgl,
           TIME_FORMAT(nj.jam, '%H:%i:%s') AS nota_jam,
           DATE_FORMAT(mut.kembali, '%Y-%m-%d %H:%i:%s') AS mutasi_kembali,
           pp.totalpiutang AS piutang_total
         FROM reg_periksa rp
         JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
         LEFT JOIN kelurahan kel ON kel.kd_kel = p.kd_kel
         LEFT JOIN kecamatan kec ON kec.kd_kec = p.kd_kec
         LEFT JOIN kabupaten kab ON kab.kd_kab = p.kd_kab
         LEFT JOIN penjab pj ON pj.kd_pj = rp.kd_pj
         LEFT JOIN dokter dr ON dr.kd_dokter = rp.kd_dokter
         LEFT JOIN poliklinik po ON po.kd_poli = rp.kd_poli
         LEFT JOIN nota_jalan nj ON nj.no_rawat = rp.no_rawat
         LEFT JOIN mutasi_berkas mut ON mut.no_rawat = rp.no_rawat
         LEFT JOIN piutang_pasien pp ON pp.no_rawat = rp.no_rawat
         WHERE ${ktpCondition}
           AND rp.status_lanjut = 'Ralan'
           AND rp.stts != 'Batal'
           AND rp.tgl_registrasi BETWEEN ? AND ?
         ORDER BY rp.tgl_registrasi DESC, rp.jam_reg DESC`,
        [startDate, endDate]
      )
      .then(([rows]) => rows)
      .catch(() => [] as RawKtpKkRalanRow[]),
  ]);

  const ranapByRawat = new Map<
    string,
    {
      first: RawKtpKkRanapRow;
      last: RawKtpKkRanapRow;
      totalLama: number;
      hasOpenStay: boolean;
    }
  >();
  for (const leg of ranapLegs) {
    const nr = String(leg.no_rawat ?? '').trim();
    if (!nr) continue;
    const tKel = normalizeSqlDateText(leg.ki_tgl_keluar);
    const existing = ranapByRawat.get(nr);
    if (!existing) {
      ranapByRawat.set(nr, {
        first: leg,
        last: leg,
        totalLama: Number(leg.lama) || 0,
        hasOpenStay: tKel === '',
      });
    } else {
      existing.last = leg;
      existing.totalLama += Number(leg.lama) || 0;
      if (tKel === '') existing.hasOpenStay = true;
    }
  }

  const allRawatList = Array.from(
    new Set([
      ...ranapByRawat.keys(),
      ...ralanRows.map((r) => String(r.no_rawat ?? '').trim()).filter(Boolean),
    ])
  );

  const ranapRawatList = Array.from(ranapByRawat.keys());

  const [billingSums, dpjpRows, bayarInapSums, bayarJalanSums, diagnosaRows] =
    allRawatList.length > 0
      ? await Promise.all([
          queryOptionalChunkedRows<RawBillingSumRow>(
            conn,
            allRawatList,
            (p) =>
              `SELECT no_rawat, SUM(totalbiaya) AS total_biaya FROM billing WHERE no_rawat IN (${p}) GROUP BY no_rawat`
          ),
          ranapRawatList.length > 0
            ? queryOptionalChunkedRows<RawDpjpNameRow>(
                conn,
                ranapRawatList,
                (p) =>
                  `SELECT dp.no_rawat, d.nm_dokter FROM dpjp_ranap dp JOIN dokter d ON d.kd_dokter = dp.kd_dokter WHERE dp.no_rawat IN (${p})`
              )
            : Promise.resolve([] as RawDpjpNameRow[]),
          ranapRawatList.length > 0
            ? queryOptionalChunkedRows<RawBillingSumRow>(
                conn,
                ranapRawatList,
                (p) =>
                  `SELECT no_rawat, SUM(besar_bayar) AS total_biaya FROM detail_nota_inap WHERE no_rawat IN (${p}) GROUP BY no_rawat`
              )
            : Promise.resolve([] as RawBillingSumRow[]),
          queryOptionalChunkedRows<RawBillingSumRow>(
            conn,
            allRawatList,
            (p) =>
              `SELECT no_rawat, SUM(besar_bayar) AS total_biaya FROM detail_nota_jalan WHERE no_rawat IN (${p}) GROUP BY no_rawat`
          ),
          queryOptionalChunkedRows<RawKtpKkDiagnosaRow>(
            conn,
            allRawatList,
            (p) =>
              `SELECT dp.no_rawat, dp.status, dp.prioritas, dp.kd_penyakit, pen.nm_penyakit
               FROM diagnosa_pasien dp
               LEFT JOIN penyakit pen ON pen.kd_penyakit = dp.kd_penyakit
               WHERE dp.no_rawat IN (${p})
                 AND TRIM(COALESCE(dp.kd_penyakit, '')) NOT IN ('', '-')
               ORDER BY dp.prioritas ASC`
          ),
        ])
      : [[], [], [], [], []];

  const billingMap = new Map<string, number>();
  for (const b of billingSums) {
    billingMap.set(b.no_rawat, Number(b.total_biaya) || 0);
  }
  const bayarInapMap = new Map<string, number>();
  for (const b of bayarInapSums) {
    bayarInapMap.set(b.no_rawat, Number(b.total_biaya) || 0);
  }
  const bayarJalanMap = new Map<string, number>();
  for (const b of bayarJalanSums) {
    bayarJalanMap.set(b.no_rawat, Number(b.total_biaya) || 0);
  }

  const dpjpMap = new Map<string, string[]>();
  for (const d of dpjpRows) {
    const nm = String(d.nm_dokter ?? '').trim();
    if (!nm) continue;
    const list = dpjpMap.get(d.no_rawat) ?? [];
    if (!list.includes(nm)) list.push(nm);
    dpjpMap.set(d.no_rawat, list);
  }

  const diagnosaMap = new Map<string, RawKtpKkDiagnosaRow[]>();
  for (const dg of diagnosaRows) {
    const nr = String(dg.no_rawat ?? '').trim();
    if (!nr) continue;
    const list = diagnosaMap.get(nr) ?? [];
    list.push(dg);
    diagnosaMap.set(nr, list);
  }

  const resolvePatientDiagnosis = (
    nr: string,
    preferStatus: 'Ranap' | 'Ralan',
    fallbackTexts: Array<string | null | undefined> = []
  ): { diagnosaKode: string; diagnosaNama: string; diagnosa: string } => {
    const candidates = diagnosaMap.get(nr) ?? [];
    const sorted = [...candidates].sort((a, b) => {
      const aMatch = String(a.status ?? '').trim() === preferStatus ? 0 : 1;
      const bMatch = String(b.status ?? '').trim() === preferStatus ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return (Number(a.prioritas) || 99) - (Number(b.prioritas) || 99);
    });
    const best = sorted[0];
    if (best) {
      const kd = String(best.kd_penyakit ?? '').trim();
      const nm = String(best.nm_penyakit ?? '').trim();
      if (kd && nm) {
        return { diagnosaKode: kd, diagnosaNama: nm, diagnosa: `${kd} - ${nm}` };
      }
      if (kd) {
        return { diagnosaKode: kd, diagnosaNama: '', diagnosa: kd };
      }
    }
    for (const raw of fallbackTexts) {
      const txt = String(raw ?? '').trim();
      if (txt && txt !== '-') {
        return { diagnosaKode: '', diagnosaNama: txt, diagnosa: txt };
      }
    }
    return { diagnosaKode: '', diagnosaNama: '', diagnosa: '-' };
  };

  const combinedRows: SimrsKtpKkPatientRow[] = [];

  for (const [nr, ep] of ranapByRawat.entries()) {
    const { first, last, totalLama, hasOpenStay } = ep;
    const tglMasuk =
      normalizeSqlDateText(first.ki_tgl_masuk) ||
      normalizeSqlDateText(first.tgl_registrasi);
    const jamMasuk =
      normalizeSqlTimeText(first.ki_jam_masuk) ||
      normalizeSqlTimeText(first.jam_reg);
    const tglKeluar = hasOpenStay ? '' : normalizeSqlDateText(last.ki_tgl_keluar);
    const jamKeluar = hasOpenStay ? '' : normalizeSqlTimeText(last.ki_jam_keluar);

    const billVal = billingMap.get(nr) ?? 0;
    const piutangVal = Number(first.piutang_total) || 0;
    const bayarVal = bayarInapMap.get(nr) ?? 0;
    const totalBiaya = billVal > 0 ? billVal : piutangVal > 0 ? piutangVal : bayarVal;

    const dpjpList = dpjpMap.get(nr) ?? [];
    const namaDpjp =
      dpjpList.length > 0
        ? dpjpList.join(', ')
        : String(first.reg_dokter_nm ?? '').trim() || '-';
    const diagInfo = resolvePatientDiagnosis(nr, 'Ranap', [
      last.diagnosa_akhir,
      first.diagnosa_awal,
    ]);

    combinedRows.push({
      noRawat: nr,
      noRM: String(first.no_rkm_medis ?? '').trim(),
      namaPasien: String(first.nm_pasien ?? '').trim() || '-',
      alamat: formatPatientFullAddress(
        first.alamat,
        first.nm_kel,
        first.nm_kec,
        first.nm_kab
      ),
      layanan: 'ranap',
      tglMasuk,
      jamMasuk,
      tglKeluar,
      jamKeluar,
      totalBiaya: Math.round(totalBiaya),
      lamaRawat: totalLama > 0 ? totalLama : hasOpenStay ? null : 1,
      diagnosaKode: diagInfo.diagnosaKode,
      diagnosaNama: diagInfo.diagnosaNama,
      diagnosa: diagInfo.diagnosa,
      namaDpjp,
      unitNama: String(last.nm_bangsal ?? '').trim() || 'Rawat Inap',
      statusPulang: String(last.stts_pulang ?? '').trim(),
    });
  }

  const seenRalan = new Set<string>();
  for (const r of ralanRows) {
    const nr = String(r.no_rawat ?? '').trim();
    if (!nr || seenRalan.has(nr)) continue;
    seenRalan.add(nr);

    const tglMasuk = normalizeSqlDateText(r.tgl_registrasi);
    const jamMasuk = normalizeSqlTimeText(r.jam_reg);
    let tglKeluar = normalizeSqlDateText(r.nota_tgl);
    let jamKeluar = normalizeSqlTimeText(r.nota_jam);
    if (!tglKeluar && r.mutasi_kembali) {
      const mkDate = normalizeSqlDateText(r.mutasi_kembali);
      if (mkDate) {
        tglKeluar = mkDate;
        jamKeluar = normalizeSqlTimeText(String(r.mutasi_kembali).slice(11, 19));
      }
    }

    const billVal = billingMap.get(nr) ?? 0;
    const piutangVal = Number(r.piutang_total) || 0;
    const bayarVal = bayarJalanMap.get(nr) ?? 0;
    const totalBiaya = billVal > 0 ? billVal : piutangVal > 0 ? piutangVal : bayarVal;
    const diagInfo = resolvePatientDiagnosis(nr, 'Ralan');

    combinedRows.push({
      noRawat: nr,
      noRM: String(r.no_rkm_medis ?? '').trim(),
      namaPasien: String(r.nm_pasien ?? '').trim() || '-',
      alamat: formatPatientFullAddress(r.alamat, r.nm_kel, r.nm_kec, r.nm_kab),
      layanan: 'rajal',
      tglMasuk,
      jamMasuk,
      tglKeluar,
      jamKeluar,
      totalBiaya: Math.round(totalBiaya),
      lamaRawat: null,
      diagnosaKode: diagInfo.diagnosaKode,
      diagnosaNama: diagInfo.diagnosaNama,
      diagnosa: diagInfo.diagnosa,
      namaDpjp: String(r.nm_dokter ?? '').trim() || '-',
      unitNama: String(r.nm_poli ?? '').trim() || 'Rawat Jalan',
    });
  }

  combinedRows.sort((a, b) => {
    const cmpDate = b.tglMasuk.localeCompare(a.tglMasuk);
    if (cmpDate !== 0) return cmpDate;
    const cmpTime = b.jamMasuk.localeCompare(a.jamMasuk);
    if (cmpTime !== 0) return cmpTime;
    return b.noRawat.localeCompare(a.noRawat);
  });

  return {
    startDate,
    endDate,
    periodLabel,
    source: 'simrs',
    generatedAt: new Date().toISOString(),
    rows: combinedRows,
  };
}

interface RawDeceasedRalanRow extends RawKtpKkRalanRow {
  kd_poli: string | null;
}

interface RawPasienMatiRow extends RowDataPacket {
  no_rkm_medis: string;
  tanggal: string | null;
  jam: string | null;
  temp_meninggal: string | null;
  keterangan: string | null;
  icd1: string | null;
  nm_penyakit_icd1: string | null;
  nm_pasien: string | null;
  alamat: string | null;
  nm_kel: string | null;
  nm_kec: string | null;
  nm_kab: string | null;
  nm_dokter: string | null;
  matched_no_rawat: string | null;
  matched_status_lanjut: string | null;
  matched_tgl_reg: string | null;
  matched_jam_reg: string | null;
  matched_kd_poli: string | null;
  matched_nm_poli: string | null;
  matched_reg_dokter: string | null;
}

function isIgdPoli(kdPoli?: string | null, nmPoli?: string | null): boolean {
  const kd = String(kdPoli ?? '').trim().toUpperCase();
  const nm = String(nmPoli ?? '').trim().toUpperCase();
  return (
    kd === 'IGDK' ||
    kd === 'IGD' ||
    kd === 'UGD' ||
    nm === 'IGD' ||
    nm === 'UGD' ||
    nm.includes('IGD') ||
    nm.includes('GAWAT DARURAT')
  );
}

/**
 * Pulls all deceased patients (Rawat Inap `kamar_inap.stts_pulang='Meninggal'`,
 * Rawat Jalan/IGD `reg_periksa.stts='Meninggal'`, and standalone `pasien_mati` entries)
 * from SIMRS Khanza for the given date window, enriched with address, timestamps,
 * billing total, length of stay, primary ICD-10 diagnosis, DPJP, and SIMRS death time if recorded.
 */
export async function pullDeceasedPatientsFromSimrs(
  conn: Connection,
  startDate: string,
  endDate: string,
  periodLabel: string
): Promise<SimrsDeceasedReportPayload> {
  const [ranapLegs, ralanRows, pasienMatiRows] = await Promise.all([
    conn
      .query<RawKtpKkRanapRow[]>(
        `SELECT
           rp.no_rawat,
           rp.no_rkm_medis,
           p.nm_pasien,
           p.alamat,
           kel.nm_kel,
           kec.nm_kec,
           kab.nm_kab,
           DATE_FORMAT(rp.tgl_registrasi, '%Y-%m-%d') AS tgl_registrasi,
           TIME_FORMAT(rp.jam_reg, '%H:%i:%s') AS jam_reg,
           dr.nm_dokter AS reg_dokter_nm,
           DATE_FORMAT(ki.tgl_masuk, '%Y-%m-%d') AS ki_tgl_masuk,
           TIME_FORMAT(ki.jam_masuk, '%H:%i:%s') AS ki_jam_masuk,
           DATE_FORMAT(ki.tgl_keluar, '%Y-%m-%d') AS ki_tgl_keluar,
           TIME_FORMAT(ki.jam_keluar, '%H:%i:%s') AS ki_jam_keluar,
           ki.lama,
           ki.stts_pulang,
           ki.diagnosa_awal,
           ki.diagnosa_akhir,
           b.nm_bangsal,
           pp.totalpiutang AS piutang_total
         FROM reg_periksa rp
         JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
         LEFT JOIN kelurahan kel ON kel.kd_kel = p.kd_kel
         LEFT JOIN kecamatan kec ON kec.kd_kec = p.kd_kec
         LEFT JOIN kabupaten kab ON kab.kd_kab = p.kd_kab
         LEFT JOIN dokter dr ON dr.kd_dokter = rp.kd_dokter
         JOIN kamar_inap ki ON ki.no_rawat = rp.no_rawat
         LEFT JOIN kamar k ON k.kd_kamar = ki.kd_kamar
         LEFT JOIN bangsal b ON b.kd_bangsal = k.kd_bangsal
         LEFT JOIN piutang_pasien pp ON pp.no_rawat = rp.no_rawat
         WHERE rp.stts != 'Batal'
           AND EXISTS (
             SELECT 1 FROM kamar_inap ki_m
             WHERE ki_m.no_rawat = rp.no_rawat
               AND (ki_m.stts_pulang LIKE '%Meninggal%' OR ki_m.stts_pulang = '+')
               AND ki_m.tgl_keluar BETWEEN ? AND ?
           )
         ORDER BY rp.no_rawat ASC, ki.tgl_masuk ASC, ki.jam_masuk ASC`,
        [startDate, endDate]
      )
      .then(([rows]) => rows)
      .catch(() => [] as RawKtpKkRanapRow[]),
    conn
      .query<RawDeceasedRalanRow[]>(
        `SELECT
           rp.no_rawat,
           rp.no_rkm_medis,
           p.nm_pasien,
           p.alamat,
           kel.nm_kel,
           kec.nm_kec,
           kab.nm_kab,
           DATE_FORMAT(rp.tgl_registrasi, '%Y-%m-%d') AS tgl_registrasi,
           TIME_FORMAT(rp.jam_reg, '%H:%i:%s') AS jam_reg,
           dr.nm_dokter,
           rp.kd_poli,
           po.nm_poli,
           DATE_FORMAT(nj.tanggal, '%Y-%m-%d') AS nota_tgl,
           TIME_FORMAT(nj.jam, '%H:%i:%s') AS nota_jam,
           DATE_FORMAT(mut.kembali, '%Y-%m-%d %H:%i:%s') AS mutasi_kembali,
           pp.totalpiutang AS piutang_total
         FROM reg_periksa rp
         JOIN pasien p ON p.no_rkm_medis = rp.no_rkm_medis
         LEFT JOIN kelurahan kel ON kel.kd_kel = p.kd_kel
         LEFT JOIN kecamatan kec ON kec.kd_kec = p.kd_kec
         LEFT JOIN kabupaten kab ON kab.kd_kab = p.kd_kab
         LEFT JOIN dokter dr ON dr.kd_dokter = rp.kd_dokter
         LEFT JOIN poliklinik po ON po.kd_poli = rp.kd_poli
         LEFT JOIN nota_jalan nj ON nj.no_rawat = rp.no_rawat
         LEFT JOIN mutasi_berkas mut ON mut.no_rawat = rp.no_rawat
         LEFT JOIN piutang_pasien pp ON pp.no_rawat = rp.no_rawat
         WHERE rp.status_lanjut = 'Ralan'
           AND rp.stts != 'Batal'
           AND (rp.stts LIKE '%Meninggal%' OR rp.stts LIKE '%Mati%' OR rp.stts = 'DOA')
           AND rp.tgl_registrasi BETWEEN ? AND ?
         ORDER BY rp.tgl_registrasi DESC, rp.jam_reg DESC`,
        [startDate, endDate]
      )
      .then(([rows]) => rows)
      .catch(() => [] as RawDeceasedRalanRow[]),
    conn
      .query<RawPasienMatiRow[]>(
        `SELECT
           pm.no_rkm_medis,
           DATE_FORMAT(pm.tanggal, '%Y-%m-%d') AS tanggal,
           TIME_FORMAT(pm.jam, '%H:%i:%s') AS jam,
           pm.temp_meninggal,
           pm.keterangan,
           pm.icd1,
           pen.nm_penyakit AS nm_penyakit_icd1,
           p.nm_pasien,
           p.alamat,
           kel.nm_kel,
           kec.nm_kec,
           kab.nm_kab,
           d.nm_dokter,
           (SELECT rp2.no_rawat FROM reg_periksa rp2
            WHERE rp2.no_rkm_medis = pm.no_rkm_medis
              AND rp2.stts != 'Batal'
              AND rp2.tgl_registrasi <= pm.tanggal
            ORDER BY rp2.tgl_registrasi DESC, rp2.jam_reg DESC LIMIT 1) AS matched_no_rawat,
           (SELECT rp2.status_lanjut FROM reg_periksa rp2
            WHERE rp2.no_rkm_medis = pm.no_rkm_medis
              AND rp2.stts != 'Batal'
              AND rp2.tgl_registrasi <= pm.tanggal
            ORDER BY rp2.tgl_registrasi DESC, rp2.jam_reg DESC LIMIT 1) AS matched_status_lanjut,
           (SELECT DATE_FORMAT(rp2.tgl_registrasi, '%Y-%m-%d') FROM reg_periksa rp2
            WHERE rp2.no_rkm_medis = pm.no_rkm_medis
              AND rp2.stts != 'Batal'
              AND rp2.tgl_registrasi <= pm.tanggal
            ORDER BY rp2.tgl_registrasi DESC, rp2.jam_reg DESC LIMIT 1) AS matched_tgl_reg,
           (SELECT TIME_FORMAT(rp2.jam_reg, '%H:%i:%s') FROM reg_periksa rp2
            WHERE rp2.no_rkm_medis = pm.no_rkm_medis
              AND rp2.stts != 'Batal'
              AND rp2.tgl_registrasi <= pm.tanggal
            ORDER BY rp2.tgl_registrasi DESC, rp2.jam_reg DESC LIMIT 1) AS matched_jam_reg,
           (SELECT rp2.kd_poli FROM reg_periksa rp2
            WHERE rp2.no_rkm_medis = pm.no_rkm_medis
              AND rp2.stts != 'Batal'
              AND rp2.tgl_registrasi <= pm.tanggal
            ORDER BY rp2.tgl_registrasi DESC, rp2.jam_reg DESC LIMIT 1) AS matched_kd_poli,
           (SELECT po2.nm_poli FROM reg_periksa rp2
            LEFT JOIN poliklinik po2 ON po2.kd_poli = rp2.kd_poli
            WHERE rp2.no_rkm_medis = pm.no_rkm_medis
              AND rp2.stts != 'Batal'
              AND rp2.tgl_registrasi <= pm.tanggal
            ORDER BY rp2.tgl_registrasi DESC, rp2.jam_reg DESC LIMIT 1) AS matched_nm_poli,
           (SELECT d2.nm_dokter FROM reg_periksa rp2
            LEFT JOIN dokter d2 ON d2.kd_dokter = rp2.kd_dokter
            WHERE rp2.no_rkm_medis = pm.no_rkm_medis
              AND rp2.stts != 'Batal'
              AND rp2.tgl_registrasi <= pm.tanggal
            ORDER BY rp2.tgl_registrasi DESC, rp2.jam_reg DESC LIMIT 1) AS matched_reg_dokter
         FROM pasien_mati pm
         JOIN pasien p ON p.no_rkm_medis = pm.no_rkm_medis
         LEFT JOIN kelurahan kel ON kel.kd_kel = p.kd_kel
         LEFT JOIN kecamatan kec ON kec.kd_kec = p.kd_kec
         LEFT JOIN kabupaten kab ON kab.kd_kab = p.kd_kab
         LEFT JOIN dokter d ON d.kd_dokter = pm.kd_dokter
         LEFT JOIN penyakit pen ON pen.kd_penyakit = pm.icd1
         WHERE pm.tanggal BETWEEN DATE_SUB(?, INTERVAL 1 DAY) AND DATE_ADD(?, INTERVAL 2 DAY)`,
        [startDate, endDate]
      )
      .then(([rows]) => rows)
      .catch(() => [] as RawPasienMatiRow[]),
  ]);

  const pasienMatiByRm = new Map<string, RawPasienMatiRow>();
  for (const pm of pasienMatiRows) {
    const rm = String(pm.no_rkm_medis ?? '').trim();
    if (rm) pasienMatiByRm.set(rm, pm);
  }

  const ranapByRawat = new Map<
    string,
    {
      first: RawKtpKkRanapRow;
      last: RawKtpKkRanapRow;
      totalLama: number;
      hasOpenStay: boolean;
    }
  >();
  for (const leg of ranapLegs) {
    const nr = String(leg.no_rawat ?? '').trim();
    if (!nr) continue;
    const tKel = normalizeSqlDateText(leg.ki_tgl_keluar);
    const existing = ranapByRawat.get(nr);
    if (!existing) {
      ranapByRawat.set(nr, {
        first: leg,
        last: leg,
        totalLama: Number(leg.lama) || 0,
        hasOpenStay: tKel === '',
      });
    } else {
      existing.last = leg;
      existing.totalLama += Number(leg.lama) || 0;
      if (tKel === '') existing.hasOpenStay = true;
    }
  }

  const coveredRmSet = new Set<string>();
  const coveredRawatSet = new Set<string>();
  for (const [nr, ep] of ranapByRawat.entries()) {
    coveredRawatSet.add(nr);
    coveredRmSet.add(String(ep.first.no_rkm_medis ?? '').trim());
  }
  const uniqueRalanRows: RawDeceasedRalanRow[] = [];
  for (const r of ralanRows) {
    const nr = String(r.no_rawat ?? '').trim();
    if (!nr || coveredRawatSet.has(nr)) continue;
    coveredRawatSet.add(nr);
    coveredRmSet.add(String(r.no_rkm_medis ?? '').trim());
    uniqueRalanRows.push(r);
  }

  // Standalone pasien_mati entries within [startDate, endDate] not yet captured in Ranap/Ralan
  const standalonePmRows: RawPasienMatiRow[] = [];
  for (const pm of pasienMatiRows) {
    const rm = String(pm.no_rkm_medis ?? '').trim();
    const pmDate = normalizeSqlDateText(pm.tanggal);
    const matchedNr = String(pm.matched_no_rawat ?? '').trim();
    if (!rm || !pmDate || pmDate < startDate || pmDate > endDate) continue;
    if (coveredRmSet.has(rm) || (matchedNr && coveredRawatSet.has(matchedNr))) {
      continue;
    }
    coveredRmSet.add(rm);
    if (matchedNr) coveredRawatSet.add(matchedNr);
    standalonePmRows.push(pm);
  }

  const allRawatList = Array.from(coveredRawatSet);
  const ranapRawatList = Array.from(ranapByRawat.keys());

  const [billingSums, dpjpRows, bayarInapSums, bayarJalanSums, diagnosaRows] =
    allRawatList.length > 0
      ? await Promise.all([
          queryOptionalChunkedRows<RawBillingSumRow>(
            conn,
            allRawatList,
            (p) =>
              `SELECT no_rawat, SUM(totalbiaya) AS total_biaya FROM billing WHERE no_rawat IN (${p}) GROUP BY no_rawat`
          ),
          ranapRawatList.length > 0
            ? queryOptionalChunkedRows<RawDpjpNameRow>(
                conn,
                ranapRawatList,
                (p) =>
                  `SELECT dp.no_rawat, d.nm_dokter FROM dpjp_ranap dp JOIN dokter d ON d.kd_dokter = dp.kd_dokter WHERE dp.no_rawat IN (${p})`
              )
            : Promise.resolve([] as RawDpjpNameRow[]),
          ranapRawatList.length > 0
            ? queryOptionalChunkedRows<RawBillingSumRow>(
                conn,
                ranapRawatList,
                (p) =>
                  `SELECT no_rawat, SUM(besar_bayar) AS total_biaya FROM detail_nota_inap WHERE no_rawat IN (${p}) GROUP BY no_rawat`
              )
            : Promise.resolve([] as RawBillingSumRow[]),
          queryOptionalChunkedRows<RawBillingSumRow>(
            conn,
            allRawatList,
            (p) =>
              `SELECT no_rawat, SUM(besar_bayar) AS total_biaya FROM detail_nota_jalan WHERE no_rawat IN (${p}) GROUP BY no_rawat`
          ),
          queryOptionalChunkedRows<RawKtpKkDiagnosaRow>(
            conn,
            allRawatList,
            (p) =>
              `SELECT dp.no_rawat, dp.status, dp.prioritas, dp.kd_penyakit, pen.nm_penyakit
               FROM diagnosa_pasien dp
               LEFT JOIN penyakit pen ON pen.kd_penyakit = dp.kd_penyakit
               WHERE dp.no_rawat IN (${p})
                 AND TRIM(COALESCE(dp.kd_penyakit, '')) NOT IN ('', '-')
               ORDER BY dp.prioritas ASC`
          ),
        ])
      : [[], [], [], [], []];

  const billingMap = new Map<string, number>();
  for (const b of billingSums) {
    billingMap.set(b.no_rawat, Number(b.total_biaya) || 0);
  }
  const bayarInapMap = new Map<string, number>();
  for (const b of bayarInapSums) {
    bayarInapMap.set(b.no_rawat, Number(b.total_biaya) || 0);
  }
  const bayarJalanMap = new Map<string, number>();
  for (const b of bayarJalanSums) {
    bayarJalanMap.set(b.no_rawat, Number(b.total_biaya) || 0);
  }
  const dpjpMap = new Map<string, string[]>();
  for (const d of dpjpRows) {
    const nm = String(d.nm_dokter ?? '').trim();
    if (!nm) continue;
    const list = dpjpMap.get(d.no_rawat) ?? [];
    if (!list.includes(nm)) list.push(nm);
    dpjpMap.set(d.no_rawat, list);
  }
  const diagnosaMap = new Map<string, RawKtpKkDiagnosaRow[]>();
  for (const dg of diagnosaRows) {
    const nr = String(dg.no_rawat ?? '').trim();
    if (!nr) continue;
    const list = diagnosaMap.get(nr) ?? [];
    list.push(dg);
    diagnosaMap.set(nr, list);
  }

  const resolvePatientDiagnosis = (
    nr: string,
    preferStatus: 'Ranap' | 'Ralan',
    fallbackTexts: Array<string | null | undefined> = [],
    pmIcd1?: string | null,
    pmIcd1Name?: string | null
  ): { diagnosaKode: string; diagnosaNama: string; diagnosa: string } => {
    const candidates = nr ? (diagnosaMap.get(nr) ?? []) : [];
    const sorted = [...candidates].sort((a, b) => {
      const aMatch = String(a.status ?? '').trim() === preferStatus ? 0 : 1;
      const bMatch = String(b.status ?? '').trim() === preferStatus ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return (Number(a.prioritas) || 99) - (Number(b.prioritas) || 99);
    });
    const best = sorted[0];
    if (best) {
      const kd = String(best.kd_penyakit ?? '').trim();
      const nm = String(best.nm_penyakit ?? '').trim();
      if (kd && nm) {
        return { diagnosaKode: kd, diagnosaNama: nm, diagnosa: `${kd} - ${nm}` };
      }
      if (kd) {
        return { diagnosaKode: kd, diagnosaNama: '', diagnosa: kd };
      }
    }
    const cleanPmIcd = String(pmIcd1 ?? '').trim();
    if (cleanPmIcd && cleanPmIcd !== '-') {
      const cleanPmNm = String(pmIcd1Name ?? '').trim();
      return {
        diagnosaKode: cleanPmIcd,
        diagnosaNama: cleanPmNm,
        diagnosa: cleanPmNm ? `${cleanPmIcd} - ${cleanPmNm}` : cleanPmIcd,
      };
    }
    for (const raw of fallbackTexts) {
      const txt = String(raw ?? '').trim();
      if (txt && txt !== '-') {
        return { diagnosaKode: '', diagnosaNama: txt, diagnosa: txt };
      }
    }
    return { diagnosaKode: '', diagnosaNama: '', diagnosa: '-' };
  };

  const combinedRows: SimrsDeceasedPatientRow[] = [];

  for (const [nr, ep] of ranapByRawat.entries()) {
    const { first, last, totalLama, hasOpenStay } = ep;
    const rm = String(first.no_rkm_medis ?? '').trim();
    const pm = pasienMatiByRm.get(rm);
    const tglMasuk =
      normalizeSqlDateText(first.ki_tgl_masuk) ||
      normalizeSqlDateText(first.tgl_registrasi);
    const jamMasuk =
      normalizeSqlTimeText(first.ki_jam_masuk) ||
      normalizeSqlTimeText(first.jam_reg);
    const tglKeluar = hasOpenStay ? '' : normalizeSqlDateText(last.ki_tgl_keluar);
    const jamKeluar = hasOpenStay ? '' : normalizeSqlTimeText(last.ki_jam_keluar);

    const pmDate = pm ? normalizeSqlDateText(pm.tanggal) : '';
    const pmTime = pm ? normalizeSqlTimeText(pm.jam) : '';
    const pmMatchesStay =
      Boolean(pmDate) &&
      (!tglMasuk || pmDate >= tglMasuk) &&
      (!tglKeluar || calculateDaysBetween(tglKeluar, pmDate) <= 2);

    const billVal = billingMap.get(nr) ?? 0;
    const piutangVal = Number(first.piutang_total) || 0;
    const bayarVal = bayarInapMap.get(nr) ?? 0;
    const totalBiaya = billVal > 0 ? billVal : piutangVal > 0 ? piutangVal : bayarVal;

    const dpjpList = dpjpMap.get(nr) ?? [];
    const namaDpjp =
      dpjpList.length > 0
        ? dpjpList.join(', ')
        : String(first.reg_dokter_nm ?? '').trim() || '-';
    const diagInfo = resolvePatientDiagnosis(
      nr,
      'Ranap',
      [last.diagnosa_akhir, first.diagnosa_awal],
      pmMatchesStay ? pm?.icd1 : undefined,
      pmMatchesStay ? pm?.nm_penyakit_icd1 : undefined
    );

    // Match live SIMRS Khanza `kamar_inap.lama` directly (same rule as Ranap & Rajal KTP/KK)
    const lamaRawat = totalLama > 0 ? totalLama : hasOpenStay ? null : 1;

    combinedRows.push({
      noRawat: nr,
      noRM: rm,
      namaPasien: String(first.nm_pasien ?? '').trim() || '-',
      alamat: formatPatientFullAddress(
        first.alamat,
        first.nm_kel,
        first.nm_kec,
        first.nm_kab
      ),
      layanan: 'ranap',
      tglMasuk,
      jamMasuk,
      tglKeluar,
      jamKeluar,
      tglMeninggal: (pmMatchesStay && pmDate) || tglKeluar,
      jamMeninggalSimrs: pmMatchesStay && pmTime ? pmTime.slice(0, 5) : '',
      tempatMeninggal:
        pmMatchesStay && pm?.temp_meninggal && pm.temp_meninggal !== '-'
          ? pm.temp_meninggal
          : undefined,
      totalBiaya: Math.round(totalBiaya),
      lamaRawat,
      diagnosaKode: diagInfo.diagnosaKode,
      diagnosaNama: diagInfo.diagnosaNama,
      diagnosa: diagInfo.diagnosa,
      namaDpjp,
      unitNama: String(last.nm_bangsal ?? '').trim() || 'Rawat Inap',
      statusPulang: String(last.stts_pulang ?? '').trim() || 'Meninggal',
    });
  }

  for (const r of uniqueRalanRows) {
    const nr = String(r.no_rawat ?? '').trim();
    const rm = String(r.no_rkm_medis ?? '').trim();
    const pm = pasienMatiByRm.get(rm);
    const tglMasuk = normalizeSqlDateText(r.tgl_registrasi);
    const jamMasuk = normalizeSqlTimeText(r.jam_reg);
    const pmDate = pm ? normalizeSqlDateText(pm.tanggal) : '';
    const pmTime = pm ? normalizeSqlTimeText(pm.jam) : '';
    const pmMatchesVisit =
      Boolean(pmDate) &&
      (!tglMasuk ||
        (pmDate >= tglMasuk && calculateDaysBetween(tglMasuk, pmDate) <= 2));

    let tglKeluar = normalizeSqlDateText(r.nota_tgl);
    let jamKeluar = normalizeSqlTimeText(r.nota_jam);
    if (!tglKeluar && r.mutasi_kembali) {
      const mkDate = normalizeSqlDateText(r.mutasi_kembali);
      if (mkDate) {
        tglKeluar = mkDate;
        jamKeluar = normalizeSqlTimeText(String(r.mutasi_kembali).slice(11, 19));
      }
    }
    if (!tglKeluar && pmMatchesVisit && pmDate) {
      tglKeluar = pmDate;
      jamKeluar = pmTime;
    }

    const billVal = billingMap.get(nr) ?? 0;
    const piutangVal = Number(r.piutang_total) || 0;
    const bayarVal = bayarJalanMap.get(nr) ?? 0;
    const totalBiaya = billVal > 0 ? billVal : piutangVal > 0 ? piutangVal : bayarVal;
    const diagInfo = resolvePatientDiagnosis(
      nr,
      'Ralan',
      [],
      pmMatchesVisit ? pm?.icd1 : undefined,
      pmMatchesVisit ? pm?.nm_penyakit_icd1 : undefined
    );

    combinedRows.push({
      noRawat: nr,
      noRM: rm,
      namaPasien: String(r.nm_pasien ?? '').trim() || '-',
      alamat: formatPatientFullAddress(r.alamat, r.nm_kel, r.nm_kec, r.nm_kab),
      layanan: 'rajal',
      isIgd: isIgdPoli(r.kd_poli, r.nm_poli),
      tglMasuk,
      jamMasuk,
      tglKeluar,
      jamKeluar,
      tglMeninggal: (pmMatchesVisit && pmDate) || tglKeluar || tglMasuk,
      jamMeninggalSimrs: pmMatchesVisit && pmTime ? pmTime.slice(0, 5) : '',
      tempatMeninggal:
        pmMatchesVisit && pm?.temp_meninggal && pm.temp_meninggal !== '-'
          ? pm.temp_meninggal
          : undefined,
      totalBiaya: Math.round(totalBiaya),
      lamaRawat: null,
      diagnosaKode: diagInfo.diagnosaKode,
      diagnosaNama: diagInfo.diagnosaNama,
      diagnosa: diagInfo.diagnosa,
      namaDpjp: String(r.nm_dokter ?? '').trim() || '-',
      unitNama: String(r.nm_poli ?? '').trim() || 'Rawat Jalan',
      statusPulang: 'Meninggal',
    });
  }

  for (const pm of standalonePmRows) {
    const rm = String(pm.no_rkm_medis ?? '').trim();
    const pmDate = normalizeSqlDateText(pm.tanggal);
    const pmTime = normalizeSqlTimeText(pm.jam);
    const nr = String(pm.matched_no_rawat ?? '').trim() || `PM-${rm}-${pmDate}`;
    const layanan: 'ranap' | 'rajal' =
      String(pm.matched_status_lanjut ?? '').trim() === 'Ranap'
        ? 'ranap'
        : 'rajal';
    const tglMasuk = normalizeSqlDateText(pm.matched_tgl_reg) || pmDate;
    const jamMasuk = normalizeSqlTimeText(pm.matched_jam_reg) || pmTime;
    const billVal = pm.matched_no_rawat ? (billingMap.get(nr) ?? 0) : 0;
    const bayarVal = pm.matched_no_rawat
      ? ((layanan === 'ranap' ? bayarInapMap.get(nr) : bayarJalanMap.get(nr)) ?? 0)
      : 0;
    const totalBiaya = billVal > 0 ? billVal : bayarVal;
    const diagInfo = resolvePatientDiagnosis(
      pm.matched_no_rawat ? nr : '',
      layanan === 'ranap' ? 'Ranap' : 'Ralan',
      [],
      pm.icd1,
      pm.nm_penyakit_icd1
    );

    combinedRows.push({
      noRawat: nr,
      noRM: rm,
      namaPasien: String(pm.nm_pasien ?? '').trim() || '-',
      alamat: formatPatientFullAddress(
        pm.alamat,
        pm.nm_kel,
        pm.nm_kec,
        pm.nm_kab
      ),
      layanan,
      isIgd:
        layanan === 'rajal' && isIgdPoli(pm.matched_kd_poli, pm.matched_nm_poli),
      tglMasuk,
      jamMasuk,
      tglKeluar: pmDate,
      jamKeluar: pmTime,
      tglMeninggal: pmDate,
      jamMeninggalSimrs: pmTime ? pmTime.slice(0, 5) : '',
      tempatMeninggal:
        pm.temp_meninggal && pm.temp_meninggal !== '-'
          ? pm.temp_meninggal
          : undefined,
      totalBiaya: Math.round(totalBiaya),
      lamaRawat:
        layanan === 'ranap' && tglMasuk && pmDate
          ? Math.max(1, calculateDaysBetween(tglMasuk, pmDate))
          : null,
      diagnosaKode: diagInfo.diagnosaKode,
      diagnosaNama: diagInfo.diagnosaNama,
      diagnosa: diagInfo.diagnosa,
      namaDpjp:
        String(pm.matched_reg_dokter ?? '').trim() ||
        String(pm.nm_dokter ?? '').trim() ||
        '-',
      unitNama:
        String(pm.matched_nm_poli ?? '').trim() ||
        (layanan === 'ranap' ? 'Rawat Inap' : 'Rawat Jalan'),
      statusPulang: 'Meninggal',
    });
  }

  combinedRows.sort((a, b) => {
    const aDate = a.tglKeluar || a.tglMeninggal || a.tglMasuk;
    const bDate = b.tglKeluar || b.tglMeninggal || b.tglMasuk;
    const cmpDate = bDate.localeCompare(aDate);
    if (cmpDate !== 0) return cmpDate;
    const aTime = a.jamKeluar || a.jamMeninggalSimrs || a.jamMasuk;
    const bTime = b.jamKeluar || b.jamMeninggalSimrs || b.jamMasuk;
    const cmpTime = bTime.localeCompare(aTime);
    if (cmpTime !== 0) return cmpTime;
    return b.noRawat.localeCompare(a.noRawat);
  });

  return {
    startDate,
    endDate,
    periodLabel,
    source: 'simrs',
    generatedAt: new Date().toISOString(),
    rows: combinedRows,
  };
}

export interface SimrsRl31StayInput {
  no_rawat: string;
  kd_kamar: string;
  kd_bangsal: string;
  nm_bangsal: string | null;
  tgl_masuk: string | null;
  jam_masuk: string | null;
  tgl_keluar: string | null;
  jam_keluar: string | null;
  lama: number | null;
  stts_pulang: string | null;
  first_masuk_dt: string | null;
  is_pindahan: number;
  has_rujuk: number;
  has_mati: number;
}

export interface SimrsRl31BedInput {
  kd_bangsal: string;
  nm_bangsal: string | null;
  total_tt: number;
}

/**
 * Pure builder for SIRS Rev. 6 RL 3.1 service indicators (Option B: split directly by SIMRS bangsal codes).
 */
export function buildRl31ReportFromSimrsRows(
  stays: ReadonlyArray<SimrsRl31StayInput>,
  bedRows: ReadonlyArray<SimrsRl31BedInput>,
  selection: CensusReportPeriodSelection,
  effectiveEndOverride?: string
): Rl31ReportPayload {
  const meta = getCensusReportPeriodMeta(selection);
  const todayIso = getLocalTodayIso();
  const effectiveEnd =
    effectiveEndOverride ??
    (meta.endDate > todayIso && meta.startDate <= todayIso
      ? todayIso
      : meta.endDate);

  const bedCountByCat = new Map<Rl31ServiceCategory, number>();
  const roomsByCat = new Map<Rl31ServiceCategory, string[]>();
  const fallbackKamarsByCat = new Map<Rl31ServiceCategory, Set<string>>();
  const statsByCat = new Map<Rl31ServiceCategory, Rl31CategoryRawStats>();

  for (const def of RL31_SERVICE_CATEGORY_DEFS) {
    bedCountByCat.set(def.category, 0);
    roomsByCat.set(def.category, []);
    fallbackKamarsByCat.set(def.category, new Set<string>());
    statsByCat.set(def.category, {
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

  const PERINATOLOGI_BANGSAL_CODES = new Set([
    'B0012',
    'B0120',
    'B0020',
    'B0071',
    'B0073',
    'B0075',
    'B0077',
  ]);
  let perinatologiBedsSeen = 0;

  for (const b of bedRows) {
    const cat = mapSimrsBangsalToRl31Category(b.kd_bangsal, b.nm_bangsal ?? '');
    if (!cat) continue;
    const tt = Math.max(0, Number(b.total_tt) || 0);
    if (tt <= 0) continue;
    const kdUpper = b.kd_bangsal.trim().toUpperCase();
    const nmUpper = (b.nm_bangsal ?? '').trim().toUpperCase();
    const isPerinatologi =
      PERINATOLOGI_BANGSAL_CODES.has(kdUpper) ||
      nmUpper === 'PERINATOLOGI' ||
      nmUpper === 'PERINATALOGI II' ||
      nmUpper === 'INKUBATOR';
    if (cat === 'non_intensif' && isPerinatologi) {
      perinatologiBedsSeen += tt;
      continue;
    }
    bedCountByCat.set(cat, (bedCountByCat.get(cat) ?? 0) + tt);
    const label = `${(b.nm_bangsal ?? b.kd_bangsal).trim()} (${tt} TT)`;
    roomsByCat.get(cat)?.push(label);
  }
  if (perinatologiBedsSeen > 0) {
    // Official RSUD Al-Mulk SK TT for Perinatologi is 1 TT (total RS = 53 TT)
    const perinatologiTT = Math.min(1, perinatologiBedsSeen);
    bedCountByCat.set(
      'non_intensif',
      (bedCountByCat.get('non_intensif') ?? 0) + perinatologiTT
    );
    roomsByCat.get('non_intensif')?.push(`PERINATOLOGI (${perinatologiTT} TT)`);
  }

  interface NormalizedStay {
    cat: Rl31ServiceCategory;
    kdKamar: string;
    masukTgl: string;
    jamMasuk: string;
    keluarTgl: string;
    jamKeluar: string;
    firstMasukTgl: string;
    firstMasukJam: string;
    isPindahan: boolean;
    outcomeSection: 'keluar' | 'dipindahkan' | 'meninggalKurang48' | 'meninggalLebih48' | null;
    los: number;
  }

  const normalizedStays: NormalizedStay[] = [];
  for (const row of stays) {
    const masukTgl = isValidSqlDate(row.tgl_masuk)
      ? String(row.tgl_masuk).slice(0, 10)
      : '';
    if (!masukTgl || masukTgl > effectiveEnd) continue;
    const keluarTgl = isValidSqlDate(row.tgl_keluar)
      ? String(row.tgl_keluar).slice(0, 10)
      : '';
    if (keluarTgl && keluarTgl < meta.startDate) continue;

    const cat = mapSimrsBangsalToRl31Category(
      row.kd_bangsal,
      row.nm_bangsal ?? ''
    );
    if (!cat) continue;

    if (row.kd_kamar) {
      fallbackKamarsByCat.get(cat)?.add(row.kd_kamar.trim());
    }

    const firstParts = (row.first_masuk_dt ?? '').trim().split(/\s+/);
    const firstMasukTgl = isValidSqlDate(firstParts[0])
      ? firstParts[0]
      : masukTgl;
    const firstMasukJam = firstParts[1] ?? row.jam_masuk ?? '00:00:00';

    let outcomeSection: NormalizedStay['outcomeSection'] = null;
    let los = 0;
    if (keluarTgl) {
      const outcome = classifyInpatientOutcome({
        sttsPulang: row.stts_pulang ?? '',
        tglKeluar: keluarTgl,
        jamKeluar: row.jam_keluar,
        firstMasukTgl,
        firstMasukJam,
        hasRujuk: Number(row.has_rujuk) === 1,
        hasPasienMati: Number(row.has_mati) === 1,
      });
      outcomeSection = outcome.section;
      // Juknis SIRS Rev. 6 RL 3.2 no. 14: Lama Dirawat = tanggal keluar - tanggal masuk (tanpa +1 hari billing)
      los =
        outcomeSection !== 'dipindahkan'
          ? calculateDaysBetween(firstMasukTgl, keluarTgl)
          : 0;
    }

    normalizedStays.push({
      cat,
      kdKamar: row.kd_kamar,
      masukTgl,
      jamMasuk: row.jam_masuk ?? '00:00:00',
      keluarTgl,
      jamKeluar: row.jam_keluar ?? '00:00:00',
      firstMasukTgl,
      firstMasukJam,
      isPindahan: Number(row.is_pindahan) === 1,
      outcomeSection,
      los,
    });
  }

  const dates = listDatesInRange(meta.startDate, effectiveEnd);
  const recordedDates = new Set<string>();
  const seenFirstDateForCat = new Set<Rl31ServiceCategory>();

  for (const d of dates) {
    const dayBucket = new Map<
      Rl31ServiceCategory,
      {
        awal: number;
        masuk: number;
        pindahan: number;
        dipindahkan: number;
        keluarHidup: number;
        matiK48: number;
        matiL48: number;
        lamaDirawat: number;
        sameDay: number;
      }
    >();
    for (const def of RL31_SERVICE_CATEGORY_DEFS) {
      dayBucket.set(def.category, {
        awal: 0,
        masuk: 0,
        pindahan: 0,
        dipindahkan: 0,
        keluarHidup: 0,
        matiK48: 0,
        matiL48: 0,
        lamaDirawat: 0,
        sameDay: 0,
      });
    }

    for (const st of normalizedStays) {
      if (st.masukTgl > d) continue;
      if (st.keluarTgl && st.keluarTgl < d) continue;
      const b = dayBucket.get(st.cat)!;

      if (st.masukTgl < d) {
        b.awal += 1;
      }
      if (st.masukTgl === d) {
        if (st.isPindahan) b.pindahan += 1;
        else b.masuk += 1;
      }
      if (st.keluarTgl === d) {
        if (st.outcomeSection === 'dipindahkan') {
          b.dipindahkan += 1;
        } else if (st.outcomeSection === 'meninggalKurang48') {
          b.matiK48 += 1;
          b.lamaDirawat += st.los;
          if (st.masukTgl === d) b.sameDay += 1;
        } else if (st.outcomeSection === 'meninggalLebih48') {
          b.matiL48 += 1;
          b.lamaDirawat += st.los;
          if (st.masukTgl === d) b.sameDay += 1;
        } else if (st.outcomeSection === 'keluar') {
          b.keluarHidup += 1;
          b.lamaDirawat += st.los;
          if (st.masukTgl === d) b.sameDay += 1;
        }
      }
    }

    for (const def of RL31_SERVICE_CATEGORY_DEFS) {
      const b = dayBucket.get(def.category)!;
      const hasDayActivity =
        b.awal > 0 ||
        b.masuk > 0 ||
        b.pindahan > 0 ||
        b.dipindahkan > 0 ||
        b.keluarHidup > 0 ||
        b.matiK48 > 0 ||
        b.matiL48 > 0;
      if (!hasDayActivity) continue;

      recordedDates.add(d);
      const acc = statsByCat.get(def.category)!;
      const dayTotalKeluar = b.keluarHidup + b.matiK48 + b.matiL48;
      const daySisa = Math.max(
        0,
        b.awal + b.masuk + b.pindahan - b.dipindahkan - dayTotalKeluar
      );
      // Standar sensus harian (SHRI / SIRS Rev. 6 RL 3.2): HP harian = pasien sisa jam 24.00 + masuk & keluar hari sama
      const dayHp = daySisa + b.sameDay;

      if (!seenFirstDateForCat.has(def.category)) {
        seenFirstDateForCat.add(def.category);
        acc.pasienAwal = b.awal;
      }
      acc.pasienSisa = daySisa;
      acc.pasienMasuk += b.masuk;
      acc.pasienPindahan += b.pindahan;
      acc.pasienDipindahkan += b.dipindahkan;
      acc.keluarHidup += b.keluarHidup;
      acc.matiKurang48 += b.matiK48;
      acc.matiLebih48 += b.matiL48;
      acc.lamaDirawat += b.lamaDirawat;
      acc.masukKeluarHariSama += b.sameDay;
      acc.hariPerawatan += dayHp;
    }
  }

  const rows = RL31_SERVICE_CATEGORY_DEFS.map((def) => {
    const acc = statsByCat.get(def.category)!;
    const activeTT = bedCountByCat.get(def.category) ?? 0;
    const hasCatActivity =
      acc.hariPerawatan > 0 ||
      acc.keluarHidup + acc.matiKurang48 + acc.matiLebih48 > 0 ||
      acc.pasienAwal > 0 ||
      acc.pasienMasuk > 0 ||
      acc.pasienPindahan > 0;
    const fallbackTT = fallbackKamarsByCat.get(def.category)?.size ?? 0;
    acc.jumlahTT = activeTT > 0 ? activeTT : hasCatActivity ? Math.max(1, fallbackTT) : 0;
    acc.includedRooms = roomsByCat.get(def.category) ?? [];
    return buildRl31RowFromAccumulators(def, acc, meta.periodDays);
  });

  const average = computeRl31AverageRow(rows);
  const totalTT = rows.reduce((sum, r) => sum + r.jumlahTT, 0);

  return {
    startDate: meta.startDate,
    endDate: meta.endDate,
    periodDays: meta.periodDays,
    periodLabel: meta.label,
    bannerLabel: meta.bannerLabel,
    source: 'simrs',
    offline: false,
    fromCache: false,
    generatedAt: new Date().toISOString(),
    recordedDatesCount: recordedDates.size,
    totalTT,
    rows,
    average,
  };
}

export async function pullRl31IndicatorsFromSimrs(
  conn: Connection,
  selection: CensusReportPeriodSelection
): Promise<Rl31ReportPayload> {
  const meta = getCensusReportPeriodMeta(selection);
  const todayIso = getLocalTodayIso();
  const effectiveEnd =
    meta.endDate > todayIso && meta.startDate <= todayIso
      ? todayIso
      : meta.endDate;

  const [[bedRows], stays] = await Promise.all([
    conn.query<RawBedCountRow[]>(
      `SELECT b.kd_bangsal, b.nm_bangsal, COUNT(k.kd_kamar) AS total_tt
       FROM bangsal b
       JOIN kamar k ON k.kd_bangsal = b.kd_bangsal
       WHERE b.status = '1' AND k.statusdata = '1'
       GROUP BY b.kd_bangsal, b.nm_bangsal
       ORDER BY b.nm_bangsal ASC`
    ),
    queryInpatientStaysForWindow(conn, meta.startDate, effectiveEnd),
  ]);

  return buildRl31ReportFromSimrsRows(stays, bedRows, selection, effectiveEnd);
}

export interface SimrsEpisodeDpjpInfo {
  smfId: SmfCategoryId;
  doctorName: string;
}

interface RawSmfDpjpRow extends RowDataPacket {
  no_rawat: string;
  kd_dokter: string | null;
  nm_dokter: string | null;
  kd_sps: string | null;
  nm_sps: string | null;
  is_dpjp_ranap: number;
}

/**
 * Pure builder for Rekap Sensus per SMF (Penyakit Dalam, Bedah, Saraf, Anak, Obgyn, Umum / Belum Ada DPJP)
 * directly from SIMRS `kamar_inap` stays and resolved `dpjp_ranap` primary specialist mapping.
 */
export function buildSmfReportFromSimrsRows(
  stays: ReadonlyArray<SimrsRl31StayInput>,
  dpjpByNoRawat: ReadonlyMap<string, SimrsEpisodeDpjpInfo>,
  selection: CensusReportPeriodSelection,
  effectiveEndOverride?: string
): SmfCensusReportPayload {
  const meta = getCensusReportPeriodMeta(selection);
  const todayIso = getLocalTodayIso();
  const effectiveEnd =
    effectiveEndOverride ??
    (meta.endDate > todayIso && meta.startDate <= todayIso
      ? todayIso
      : meta.endDate);

  const statsBySmf = new Map<SmfCategoryId, SmfCategoryRawStats>();
  const doctorSetBySmf = new Map<SmfCategoryId, Set<string>>();

  for (const def of SMF_CATEGORY_DEFS) {
    doctorSetBySmf.set(def.smfId, new Set<string>());
    statsBySmf.set(def.smfId, {
      doctors: [],
      pasienAwal: 0,
      pasienMasuk: 0,
      keluarHidup: 0,
      matiKurang48: 0,
      matiLebih48: 0,
      hariPerawatan: 0,
      lamaDirawat: 0,
      masukKeluarHariSama: 0,
      pasienSisa: 0,
    });
  }

  interface NormalizedSmfStay {
    noRawat: string;
    smfId: SmfCategoryId;
    masukTgl: string;
    keluarTgl: string;
    isPindahan: boolean;
    outcomeSection:
      | 'keluar'
      | 'dipindahkan'
      | 'meninggalKurang48'
      | 'meninggalLebih48'
      | null;
    los: number;
  }

  const normalizedStays: NormalizedSmfStay[] = [];

  for (const row of stays) {
    // Include only stays in validated tracked inpatient rooms (matches Sheet 1 & Sheet 2 scope)
    const rl31Cat = mapSimrsBangsalToRl31Category(
      row.kd_bangsal,
      row.nm_bangsal ?? ''
    );
    if (!rl31Cat) continue;

    const masukTgl = isValidSqlDate(row.tgl_masuk)
      ? String(row.tgl_masuk).slice(0, 10)
      : '';
    if (!masukTgl || masukTgl > effectiveEnd) continue;
    const keluarTgl = isValidSqlDate(row.tgl_keluar)
      ? String(row.tgl_keluar).slice(0, 10)
      : '';
    if (keluarTgl && keluarTgl < meta.startDate) continue;

    const dpjpInfo = dpjpByNoRawat.get(row.no_rawat);
    const smfId: SmfCategoryId = dpjpInfo?.smfId ?? 'umum_lainnya';
    if (dpjpInfo?.doctorName && dpjpInfo.doctorName !== '-') {
      doctorSetBySmf.get(smfId)?.add(dpjpInfo.doctorName);
    }

    const firstParts = (row.first_masuk_dt ?? '').trim().split(/\s+/);
    const firstMasukTgl = isValidSqlDate(firstParts[0])
      ? firstParts[0]
      : masukTgl;
    const firstMasukJam = firstParts[1] ?? row.jam_masuk ?? '00:00:00';

    let outcomeSection: NormalizedSmfStay['outcomeSection'] = null;
    let los = 0;
    if (keluarTgl) {
      const outcome = classifyInpatientOutcome({
        sttsPulang: row.stts_pulang ?? '',
        tglKeluar: keluarTgl,
        jamKeluar: row.jam_keluar,
        firstMasukTgl,
        firstMasukJam,
        hasRujuk: Number(row.has_rujuk) === 1,
        hasPasienMati: Number(row.has_mati) === 1,
      });
      outcomeSection = outcome.section;
      // Juknis SIRS Rev. 6 RL 3.2 no. 14: Lama Dirawat = tanggal keluar - tanggal masuk (tanpa +1 hari billing)
      los =
        outcomeSection !== 'dipindahkan'
          ? calculateDaysBetween(firstMasukTgl, keluarTgl)
          : 0;
    }

    normalizedStays.push({
      noRawat: row.no_rawat,
      smfId,
      masukTgl,
      keluarTgl,
      isPindahan: Number(row.is_pindahan) === 1,
      outcomeSection,
      los,
    });
  }

  const dates = listDatesInRange(meta.startDate, effectiveEnd);
  const recordedDates = new Set<string>();

  dates.forEach((d, idx) => {
    const dayBucket = new Map<
      SmfCategoryId,
      {
        awal: number;
        masuk: number;
        pindahan: number;
        dipindahkan: number;
        keluarHidup: number;
        matiK48: number;
        matiL48: number;
        lamaDirawat: number;
        sameDay: number;
      }
    >();
    for (const def of SMF_CATEGORY_DEFS) {
      dayBucket.set(def.smfId, {
        awal: 0,
        masuk: 0,
        pindahan: 0,
        dipindahkan: 0,
        keluarHidup: 0,
        matiK48: 0,
        matiL48: 0,
        lamaDirawat: 0,
        sameDay: 0,
      });
    }

    for (const st of normalizedStays) {
      if (st.masukTgl > d) continue;
      if (st.keluarTgl && st.keluarTgl < d) continue;
      const b = dayBucket.get(st.smfId)!;

      if (st.masukTgl < d) {
        b.awal += 1;
      }
      if (st.masukTgl === d) {
        if (st.isPindahan) b.pindahan += 1;
        else b.masuk += 1;
      }
      if (st.keluarTgl === d) {
        if (st.outcomeSection === 'dipindahkan') {
          b.dipindahkan += 1;
        } else if (st.outcomeSection === 'meninggalKurang48') {
          b.matiK48 += 1;
          b.lamaDirawat += st.los;
          if (st.masukTgl === d) b.sameDay += 1;
        } else if (st.outcomeSection === 'meninggalLebih48') {
          b.matiL48 += 1;
          b.lamaDirawat += st.los;
          if (st.masukTgl === d) b.sameDay += 1;
        } else if (st.outcomeSection === 'keluar') {
          b.keluarHidup += 1;
          b.lamaDirawat += st.los;
          if (st.masukTgl === d) b.sameDay += 1;
        }
      }
    }

    for (const def of SMF_CATEGORY_DEFS) {
      const b = dayBucket.get(def.smfId)!;
      const hasDayActivity =
        b.awal > 0 ||
        b.masuk > 0 ||
        b.pindahan > 0 ||
        b.dipindahkan > 0 ||
        b.keluarHidup > 0 ||
        b.matiK48 > 0 ||
        b.matiL48 > 0;
      const acc = statsBySmf.get(def.smfId)!;
      const dayTotalKeluar = b.keluarHidup + b.matiK48 + b.matiL48;
      const daySisa = Math.max(
        0,
        b.awal + b.masuk + b.pindahan - b.dipindahkan - dayTotalKeluar
      );
      // Standar sensus harian (SHRI / SIRS Rev. 6 RL 3.2): HP harian = pasien sisa jam 24.00 + masuk & keluar hari sama
      const dayHp = daySisa + b.sameDay;

      if (idx === 0) {
        acc.pasienAwal = b.awal;
      }
      if (idx === dates.length - 1) {
        acc.pasienSisa = daySisa;
      }
      if (!hasDayActivity) continue;

      recordedDates.add(d);
      acc.pasienMasuk += b.masuk;
      acc.keluarHidup += b.keluarHidup;
      acc.matiKurang48 += b.matiK48;
      acc.matiLebih48 += b.matiL48;
      acc.lamaDirawat += b.lamaDirawat;
      acc.masukKeluarHariSama += b.sameDay;
      acc.hariPerawatan += dayHp;
    }
  });

  const rows = SMF_CATEGORY_DEFS.map((def) => {
    const acc = statsBySmf.get(def.smfId)!;
    acc.doctors = Array.from(doctorSetBySmf.get(def.smfId) ?? []).sort((a, b) =>
      a.localeCompare(b)
    );
    return buildSmfRowFromAccumulators(def, acc);
  });

  const totals = finalizeSmfReportTotals(rows);

  return {
    startDate: meta.startDate,
    endDate: meta.endDate,
    periodDays: meta.periodDays,
    periodLabel: meta.label,
    bannerLabel: meta.bannerLabel,
    source: 'simrs',
    offline: false,
    fromCache: false,
    generatedAt: new Date().toISOString(),
    recordedDatesCount: recordedDates.size,
    rows,
    totals,
  };
}

export async function pullSmfCensusReportFromSimrs(
  conn: Connection,
  selection: CensusReportPeriodSelection
): Promise<SmfCensusReportPayload> {
  const meta = getCensusReportPeriodMeta(selection);
  const todayIso = getLocalTodayIso();
  const effectiveEnd =
    meta.endDate > todayIso && meta.startDate <= todayIso
      ? todayIso
      : meta.endDate;

  const stays = await queryInpatientStaysForWindow(
    conn,
    meta.startDate,
    effectiveEnd
  );

  const uniqueNoRawats = Array.from(
    new Set(stays.map((s) => s.no_rawat).filter(Boolean))
  );
  const dpjpByNoRawat = new Map<string, SimrsEpisodeDpjpInfo>();

  const CHUNK_SIZE = 400;
  for (let i = 0; i < uniqueNoRawats.length; i += CHUNK_SIZE) {
    const chunk = uniqueNoRawats.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');

    const [dpjpRows] = await conn.query<RawSmfDpjpRow[]>(
      `SELECT dr.no_rawat, dr.kd_dokter, d.nm_dokter, d.kd_sps, sp.nm_sps, 1 AS is_dpjp_ranap
       FROM dpjp_ranap dr
       JOIN dokter d ON d.kd_dokter = dr.kd_dokter
       LEFT JOIN spesialis sp ON sp.kd_sps = d.kd_sps
       WHERE dr.no_rawat IN (${placeholders})
       UNION ALL
       SELECT rp.no_rawat, rp.kd_dokter, d.nm_dokter, d.kd_sps, sp.nm_sps, 0 AS is_dpjp_ranap
       FROM reg_periksa rp
       LEFT JOIN dokter d ON d.kd_dokter = rp.kd_dokter
       LEFT JOIN spesialis sp ON sp.kd_sps = d.kd_sps
       WHERE rp.no_rawat IN (${placeholders})`,
      [...chunk, ...chunk]
    );

    const grouped = new Map<string, RawSmfDpjpRow[]>();
    for (const r of dpjpRows) {
      const list = grouped.get(r.no_rawat) ?? [];
      list.push(r);
      grouped.set(r.no_rawat, list);
    }

    for (const [nr, candidates] of grouped.entries()) {
      const dpjpOnly = candidates.filter((c) => Number(c.is_dpjp_ranap) === 1);
      const regOnly = candidates.filter((c) => Number(c.is_dpjp_ranap) === 0);

      // Prefer primary specialist in dpjp_ranap (core clinical SMF first, then any dpjp_ranap, then reg_periksa)
      const pickBest = (list: RawSmfDpjpRow[]): SimrsEpisodeDpjpInfo | null => {
        if (list.length === 0) return null;
        for (const item of list) {
          const smf = mapSimrsSpecialistToSmfId(
            item.kd_sps,
            item.nm_sps,
            item.nm_dokter
          );
          if (smf !== 'umum_lainnya') {
            return {
              smfId: smf,
              doctorName: (item.nm_dokter ?? '').trim(),
            };
          }
        }
        const first = list[0];
        return {
          smfId: mapSimrsSpecialistToSmfId(
            first.kd_sps,
            first.nm_sps,
            first.nm_dokter
          ),
          doctorName: (first.nm_dokter ?? '').trim(),
        };
      };

      const chosen = pickBest(dpjpOnly) ?? pickBest(regOnly);
      if (chosen) {
        dpjpByNoRawat.set(nr, chosen);
      }
    }
  }

  return buildSmfReportFromSimrsRows(
    stays,
    dpjpByNoRawat,
    selection,
    effectiveEnd
  );
}
