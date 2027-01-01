import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  normalizeExpeditionPoliName,
  type CensusMasukPatientRow,
  type DailyCensusEntry,
  type DailyCensusSheet,
  type MedikaStoreState,
  type OptimusRekamMedisBundle,
  type WardMaster,
} from './rm-types';
import {
  calculateLOS,
  syncSheetToDailyCensusEntry,
} from './rm-calculations';
import { INITIAL_MEDIKA_STATE } from './rm-seed';

export interface StoreReadResult {
  state: MedikaStoreState;
  fileExists: boolean;
  filePath: string;
}

const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
let writeQueue: Promise<void> = Promise.resolve();
let manualNotesWriteQueue: Promise<void> = Promise.resolve();

function resolveManualNotesFilePath(storeFilePath: string): string {
  if (path.basename(storeFilePath) === 'medika-store.json') {
    return path.join(path.dirname(storeFilePath), 'medika-manual-notes.json');
  }
  return `${storeFilePath}.manual-notes.json`;
}

type ManualNotesSidecar = {
  deceasedJamMeninggal?: Record<string, string | null>;
  deceasedKeterangan?: Record<string, string | null>;
  ktpKkKeterangan?: Record<string, string | null>;
};

async function readManualNotesSidecar(
  storeFilePath: string
): Promise<ManualNotesSidecar> {
  const sidecarPath = resolveManualNotesFilePath(storeFilePath);
  try {
    const raw = await fs.readFile(sidecarPath, 'utf8');
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as ManualNotesSidecar;
  } catch {
    return {};
  }
}

function mergeManualNotesSidecarIntoState(
  state: MedikaStoreState,
  sidecar: ManualNotesSidecar
): MedikaStoreState {
  const hasAny =
    Boolean(sidecar.deceasedJamMeninggal) ||
    Boolean(sidecar.deceasedKeterangan) ||
    Boolean(sidecar.ktpKkKeterangan);
  if (!hasAny) return state;

  return {
    ...state,
    deceasedJamMeninggal: applyManualNoteMapPatch(
      state.deceasedJamMeninggal,
      sidecar.deceasedJamMeninggal,
      true
    ),
    deceasedKeterangan: applyManualNoteMapPatch(
      state.deceasedKeterangan,
      sidecar.deceasedKeterangan,
      true
    ),
    ktpKkKeterangan: applyManualNoteMapPatch(
      state.ktpKkKeterangan,
      sidecar.ktpKkKeterangan,
      true
    ),
  };
}

/**
 * Resolves the application root directory even when launched from `.next/standalone`.
 */
export function resolveAppRoot(cwd: string = process.cwd()): string {
  if (
    path.basename(cwd) === 'standalone' &&
    path.basename(path.dirname(cwd)) === '.next'
  ) {
    return path.dirname(path.dirname(cwd));
  }
  return cwd;
}

/**
 * Returns the absolute path of the JSON persistence file inside the app directory.
 */
export function resolveStoreFilePath(): string {
  const custom = process.env.MEDIKA_STORE_FILE?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  return path.join(resolveAppRoot(), 'data', 'medika-store.json');
}

function normalizeLegacyText(rawJson: string): string {
  return rawJson
    .replace(/Siti Nuraini/g, 'Siti Hindun')
    .replace(/Siti Hindun, A\.Md\.PK/g, 'Siti Hindun, S.Tr')
    .replace(/Siti Hindun, A\.Md\.Kes/g, 'Siti Hindun, S.Tr')
    .replace(/"Koordinator RM"/g, '"Ka. Unit RM"')
    .replace(/"Ranap Khadijah Dewasa"/g, '"Ranap Khadijah"')
    .replace(/"Ranap Khadijah Bayi"/g, '"Ruang Perinatologi"');
}

const LEGACY_WARD_REMAP: Record<string, string> = {
  'ward-flamboyan': 'ranap-aisyah',
  'ward-melati': 'ranap-fatimah',
  'ward-mawar': 'ranap-usman',
  'ward-anggrek': 'ranap-khadijah-dewasa',
  'ward-peri': 'ranap-khadijah-bayi',
  'ward-icu': 'ranap-icu',
};

const AISYAH_SHEET_IDS = new Set([
  'ranap-aisyah',
  'ranap-aisyah-anak',
  'ranap-aisyah-dewasa',
]);

function dedupeMergedCensusRows<T extends CensusMasukPatientRow>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    const key = row.simrsNoRawat
      ? `rawat:${row.simrsNoRawat}|kamar:${row.simrsKdKamar ?? ''}`
      : row.id
      ? `id:${row.id}`
      : '';
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(row);
  }
  return out;
}

/**
 * Merges legacy split `ranap-aisyah-anak` and `ranap-aisyah-dewasa` census sheets,
 * census entries, and ward master rows into a single `ranap-aisyah` ("Ranap Aisyah")
 * entry without modifying `records` (preserving Mutu OPTIMUS room classification).
 */
export function consolidateAisyahCensusData(
  state: MedikaStoreState
): MedikaStoreState {
  const hasSplitWards = state.wards.some(
    (w) => w.id === 'ranap-aisyah-anak' || w.id === 'ranap-aisyah-dewasa'
  );
  const hasSplitSheets = state.censusSheets.some(
    (s) => s.ruangId === 'ranap-aisyah-anak' || s.ruangId === 'ranap-aisyah-dewasa'
  );
  const hasSplitCensus = state.census.some(
    (c) => c.ruangId === 'ranap-aisyah-anak' || c.ruangId === 'ranap-aisyah-dewasa'
  );

  if (!hasSplitWards && !hasSplitSheets && !hasSplitCensus) {
    return state;
  }

  let nextWards: WardMaster[] = state.wards;
  let mergedAisyahTT = 14;
  if (hasSplitWards) {
    let aisyahTT = 0;
    let inserted = false;
    nextWards = [];
    for (const w of state.wards) {
      if (AISYAH_SHEET_IDS.has(w.id)) {
        aisyahTT += Math.max(0, Number(w.jumlahTT) || 0);
        if (!inserted) {
          inserted = true;
          nextWards.push({
            id: 'ranap-aisyah',
            nama: 'Ranap Aisyah',
            kelas: 'Kelas I–III · Anak & Dewasa',
            jumlahTT: 0,
          });
        }
      } else {
        nextWards.push(w);
      }
    }
    mergedAisyahTT = aisyahTT > 0 ? aisyahTT : 14;
    nextWards = nextWards.map((w) =>
      w.id === 'ranap-aisyah' ? { ...w, jumlahTT: mergedAisyahTT } : w
    );
  } else {
    const existing = state.wards.find((w) => w.id === 'ranap-aisyah');
    if (existing && existing.jumlahTT > 0) mergedAisyahTT = existing.jumlahTT;
  }

  const orderRank = (ruangId: string) =>
    ruangId === 'ranap-aisyah' ? 0 : ruangId === 'ranap-aisyah-anak' ? 1 : 2;

  const nonAisyahSheets: DailyCensusSheet[] = [];
  const aisyahSheetsByDate = new Map<string, DailyCensusSheet[]>();
  for (const s of state.censusSheets) {
    if (AISYAH_SHEET_IDS.has(s.ruangId)) {
      const list = aisyahSheetsByDate.get(s.tanggal) ?? [];
      list.push(s);
      aisyahSheetsByDate.set(s.tanggal, list);
    } else {
      nonAisyahSheets.push(s);
    }
  }

  const mergedAisyahSheetByDate = new Map<string, DailyCensusSheet>();
  for (const [tanggal, list] of aisyahSheetsByDate.entries()) {
    if (list.length === 1 && list[0].ruangId === 'ranap-aisyah') {
      mergedAisyahSheetByDate.set(tanggal, list[0]);
      continue;
    }
    const ordered = [...list].sort(
      (a, b) => orderRank(a.ruangId) - orderRank(b.ruangId)
    );
    const latestSync = ordered
      .map((s) => s.simrsSyncedAt)
      .filter((v): v is string => Boolean(v))
      .sort()
      .at(-1);
    const sumTT = ordered.reduce(
      (acc, s) => acc + Math.max(0, Number(s.tempatTidurTersedia) || 0),
      0
    );
    const hasBothSplit =
      ordered.some((s) => s.ruangId === 'ranap-aisyah-anak') &&
      ordered.some((s) => s.ruangId === 'ranap-aisyah-dewasa');
    mergedAisyahSheetByDate.set(tanggal, {
      id: `sheet-ranap-aisyah-${tanggal}`,
      tanggal,
      ruangId: 'ranap-aisyah',
      pasienSebelumnyaL: ordered.reduce(
        (acc, s) => acc + (Number(s.pasienSebelumnyaL) || 0),
        0
      ),
      pasienSebelumnyaP: ordered.reduce(
        (acc, s) => acc + (Number(s.pasienSebelumnyaP) || 0),
        0
      ),
      tempatTidurTersedia: hasBothSplit && sumTT > 0 ? sumTT : mergedAisyahTT,
      ...(latestSync ? { simrsSyncedAt: latestSync } : {}),
      masuk: dedupeMergedCensusRows(ordered.flatMap((s) => s.masuk)),
      keluar: dedupeMergedCensusRows(ordered.flatMap((s) => s.keluar)),
      pindahan: dedupeMergedCensusRows(ordered.flatMap((s) => s.pindahan)),
      dipindahkan: dedupeMergedCensusRows(ordered.flatMap((s) => s.dipindahkan)),
      meninggalKurang48: dedupeMergedCensusRows(
        ordered.flatMap((s) => s.meninggalKurang48)
      ),
      meninggalLebih48: dedupeMergedCensusRows(
        ordered.flatMap((s) => s.meninggalLebih48)
      ),
    });
  }

  const nextCensusSheets = [
    ...nonAisyahSheets,
    ...mergedAisyahSheetByDate.values(),
  ];

  const nonAisyahCensus: DailyCensusEntry[] = [];
  const aisyahCensusByDate = new Map<string, DailyCensusEntry[]>();
  for (const c of state.census) {
    if (AISYAH_SHEET_IDS.has(c.ruangId)) {
      const list = aisyahCensusByDate.get(c.tanggal) ?? [];
      list.push(c);
      aisyahCensusByDate.set(c.tanggal, list);
    } else {
      nonAisyahCensus.push(c);
    }
  }

  const allAisyahDates = new Set([
    ...aisyahCensusByDate.keys(),
    ...mergedAisyahSheetByDate.keys(),
  ]);
  const mergedAisyahCensus: DailyCensusEntry[] = [];
  for (const tanggal of allAisyahDates) {
    const existingList = aisyahCensusByDate.get(tanggal) ?? [];
    const mergedSheet = mergedAisyahSheetByDate.get(tanggal);
    const actor = existingList.at(-1)?.petugasInput || 'SIMRS Khanza';
    if (mergedSheet) {
      mergedAisyahCensus.push(syncSheetToDailyCensusEntry(mergedSheet, actor));
    } else if (existingList.length === 1 && existingList[0].ruangId === 'ranap-aisyah') {
      mergedAisyahCensus.push(existingList[0]);
    } else if (existingList.length > 0) {
      mergedAisyahCensus.push({
        id: `shri-sheet-ranap-aisyah-${tanggal}`,
        tanggal,
        ruangId: 'ranap-aisyah',
        pasienAwal: existingList.reduce((acc, c) => acc + (Number(c.pasienAwal) || 0), 0),
        pasienMasuk: existingList.reduce((acc, c) => acc + (Number(c.pasienMasuk) || 0), 0),
        pasienPindahan: existingList.reduce((acc, c) => acc + (Number(c.pasienPindahan) || 0), 0),
        pasienDipindahkan: existingList.reduce((acc, c) => acc + (Number(c.pasienDipindahkan) || 0), 0),
        keluarHidup: existingList.reduce((acc, c) => acc + (Number(c.keluarHidup) || 0), 0),
        meninggalKurang48: existingList.reduce((acc, c) => acc + (Number(c.meninggalKurang48) || 0), 0),
        meninggalLebih48: existingList.reduce((acc, c) => acc + (Number(c.meninggalLebih48) || 0), 0),
        lamaDirawat: existingList.reduce((acc, c) => acc + (Number(c.lamaDirawat) || 0), 0),
        petugasInput: actor,
      });
    }
  }

  return {
    ...state,
    wards: nextWards,
    censusSheets: nextCensusSheets,
    census: [...nonAisyahCensus, ...mergedAisyahCensus],
  };
}

const LEGACY_DOCTOR_REMAP: Record<string, string> = {
  'doc-budi': 'doc-hijrah',
  'doc-sarah': 'doc-dhyniek',
  'doc-aris': 'doc-ferry',
  'doc-hendra': 'doc-haris',
};

function ensureUsmanIsolasiWard(state: MedikaStoreState): MedikaStoreState {
  const hasUsman = state.wards.some((w) => w.id === 'ranap-usman');
  const hasUsmanIsolasi = state.wards.some((w) => w.id === 'ranap-usman-isolasi');
  if (!hasUsman || hasUsmanIsolasi) {
    return state;
  }
  const isolasiWard = {
    id: 'ranap-usman-isolasi',
    nama: 'Ranap Usman Isolasi',
    kelas: 'Isolasi · Non Kelas',
    jumlahTT: 6,
  };
  const nextWards = [...state.wards];
  const usmanIdx = nextWards.findIndex((w) => w.id === 'ranap-usman');
  nextWards.splice(usmanIdx + 1, 0, isolasiWard);
  return {
    ...state,
    wards: nextWards,
  };
}

/**
 * Recomputes derived `los` on SIMRS-synced discharged/deceased rows using the official
 * Juknis SIRS Rev. 6 RL 3.2 no. 14 formula (`tgl_keluar - first_tgl_masuk`, without +1 billing day).
 * Purely manual rows (`!simrsSynced`) are never modified.
 */
export function reconcileSimrsJuknisLos(
  state: MedikaStoreState
): MedikaStoreState {
  if (state.censusSheets.length === 0) return state;

  const firstMasukByRawat = new Map<string, string>();
  let needsCheck = false;

  for (const s of state.censusSheets) {
    for (const arr of [
      s.masuk,
      s.keluar,
      s.pindahan,
      s.dipindahkan,
      s.meninggalKurang48,
      s.meninggalLebih48,
    ]) {
      for (const r of arr) {
        if (!r.simrsSynced) continue;
        const candidate = r.simrsFirstMasukTgl || r.simrsTglMasuk;
        if (r.simrsNoRawat && candidate) {
          const cur = firstMasukByRawat.get(r.simrsNoRawat);
          if (!cur || candidate < cur) {
            firstMasukByRawat.set(r.simrsNoRawat, candidate);
          }
        }
      }
    }
    for (const k of s.keluar) {
      if (k.simrsSynced && (k.simrsFirstMasukTgl || k.simrsTglMasuk)) {
        needsCheck = true;
      }
    }
    for (const m of [...s.meninggalKurang48, ...s.meninggalLebih48]) {
      if (m.simrsSynced && (m.simrsFirstMasukTgl || m.simrsTglMasuk)) {
        needsCheck = true;
      }
    }
  }

  if (!needsCheck) return state;

  const changedSheetKeys = new Map<string, DailyCensusSheet>();
  let anyChanged = false;

  const nextSheets = state.censusSheets.map((s) => {
    let sheetChanged = false;

    const nextKeluar = s.keluar.map((k) => {
      if (!k.simrsSynced) return k;
      const baseMasuk = k.simrsFirstMasukTgl || k.simrsTglMasuk;
      if (!baseMasuk) return k;
      const firstMasuk =
        k.simrsFirstMasukTgl ||
        (k.simrsNoRawat ? firstMasukByRawat.get(k.simrsNoRawat) : undefined) ||
        baseMasuk;
      const expectedLos = calculateLOS(firstMasuk, s.tanggal);
      if (k.los === expectedLos && k.simrsFirstMasukTgl === firstMasuk) {
        return k;
      }
      sheetChanged = true;
      return { ...k, simrsFirstMasukTgl: firstMasuk, los: expectedLos };
    });

    const mapMeninggal = (rows: typeof s.meninggalKurang48) =>
      rows.map((m) => {
        if (!m.simrsSynced) return m;
        const baseMasuk = m.simrsFirstMasukTgl || m.simrsTglMasuk;
        if (!baseMasuk) return m;
        const firstMasuk =
          m.simrsFirstMasukTgl ||
          (m.simrsNoRawat ? firstMasukByRawat.get(m.simrsNoRawat) : undefined) ||
          baseMasuk;
        const expectedLos = calculateLOS(firstMasuk, s.tanggal);
        if (m.los === expectedLos && m.simrsFirstMasukTgl === firstMasuk) {
          return m;
        }
        sheetChanged = true;
        return { ...m, simrsFirstMasukTgl: firstMasuk, los: expectedLos };
      });

    const nextMK48 = mapMeninggal(s.meninggalKurang48);
    const nextML48 = mapMeninggal(s.meninggalLebih48);

    if (!sheetChanged) return s;
    anyChanged = true;
    const updated: DailyCensusSheet = {
      ...s,
      keluar: nextKeluar,
      meninggalKurang48: nextMK48,
      meninggalLebih48: nextML48,
    };
    changedSheetKeys.set(`${s.ruangId}::${s.tanggal}`, updated);
    return updated;
  });

  if (!anyChanged) return state;

  const nextCensus = state.census.map((c) => {
    const updatedSheet = changedSheetKeys.get(`${c.ruangId}::${c.tanggal}`);
    if (!updatedSheet) return c;
    return {
      ...syncSheetToDailyCensusEntry(updatedSheet, c.petugasInput),
      id: c.id,
    };
  });

  return {
    ...state,
    censusSheets: nextSheets,
    census: nextCensus,
  };
}

const INTENSIVE_SHEET_IDS = new Set(['ranap-icu', 'ranap-hcu', 'ranap-picu']);

function consolidateIntensiveWardsIntoIcu(state: MedikaStoreState): MedikaStoreState {
  const hasSplitWards = state.wards.some(
    (w) => w.id === 'ranap-hcu' || w.id === 'ranap-picu'
  );
  const hasSplitSheets = state.censusSheets.some(
    (s) => s.ruangId === 'ranap-hcu' || s.ruangId === 'ranap-picu'
  );
  const hasSplitCensus = state.census.some(
    (c) => c.ruangId === 'ranap-hcu' || c.ruangId === 'ranap-picu'
  );
  if (!hasSplitWards && !hasSplitSheets && !hasSplitCensus) {
    return state;
  }

  let nextWards = state.wards;
  let mergedIcuTT = 6;
  if (hasSplitWards) {
    let sumTT = 0;
    let inserted = false;
    nextWards = [];
    for (const w of state.wards) {
      if (INTENSIVE_SHEET_IDS.has(w.id)) {
        sumTT += Math.max(0, Number(w.jumlahTT) || 0);
        if (!inserted) {
          inserted = true;
          nextWards.push({
            id: 'ranap-icu',
            nama: 'ICU',
            kelas: 'ICU, PICU & HCU · Non Kelas',
            jumlahTT: 0,
          });
        }
      } else {
        nextWards.push(w);
      }
    }
    mergedIcuTT = sumTT > 0 ? sumTT : 6;
    nextWards = nextWards.map((w) =>
      w.id === 'ranap-icu' ? { ...w, jumlahTT: mergedIcuTT } : w
    );
  }

  let nextSheets = state.censusSheets;
  if (hasSplitSheets) {
    const nonIntensive: DailyCensusSheet[] = [];
    const byDate = new Map<string, DailyCensusSheet[]>();
    for (const s of state.censusSheets) {
      if (INTENSIVE_SHEET_IDS.has(s.ruangId)) {
        const list = byDate.get(s.tanggal) ?? [];
        list.push(s);
        byDate.set(s.tanggal, list);
      } else {
        nonIntensive.push(s);
      }
    }
    const mergedSheets: DailyCensusSheet[] = [];
    for (const [tanggal, list] of byDate.entries()) {
      const latestSync = list
        .map((s) => s.simrsSyncedAt)
        .filter((v): v is string => Boolean(v))
        .sort()
        .at(-1);
      mergedSheets.push({
        id: `sheet-ranap-icu-${tanggal}`,
        tanggal,
        ruangId: 'ranap-icu',
        pasienSebelumnyaL: list.reduce((a, s) => a + (Number(s.pasienSebelumnyaL) || 0), 0),
        pasienSebelumnyaP: list.reduce((a, s) => a + (Number(s.pasienSebelumnyaP) || 0), 0),
        tempatTidurTersedia: mergedIcuTT,
        ...(latestSync ? { simrsSyncedAt: latestSync } : {}),
        masuk: dedupeMergedCensusRows(list.flatMap((s) => s.masuk)),
        keluar: dedupeMergedCensusRows(list.flatMap((s) => s.keluar)),
        pindahan: dedupeMergedCensusRows(list.flatMap((s) => s.pindahan)),
        dipindahkan: dedupeMergedCensusRows(list.flatMap((s) => s.dipindahkan)),
        meninggalKurang48: dedupeMergedCensusRows(list.flatMap((s) => s.meninggalKurang48)),
        meninggalLebih48: dedupeMergedCensusRows(list.flatMap((s) => s.meninggalLebih48)),
      });
    }
    nextSheets = [...nonIntensive, ...mergedSheets];
  }

  let nextCensus = state.census;
  if (hasSplitCensus) {
    const nonIntensiveC: DailyCensusEntry[] = [];
    const byDateC = new Map<string, DailyCensusEntry[]>();
    for (const c of state.census) {
      if (INTENSIVE_SHEET_IDS.has(c.ruangId)) {
        const list = byDateC.get(c.tanggal) ?? [];
        list.push(c);
        byDateC.set(c.tanggal, list);
      } else {
        nonIntensiveC.push(c);
      }
    }
    const mergedC: DailyCensusEntry[] = [];
    for (const [tanggal, list] of byDateC.entries()) {
      mergedC.push({
        id: `census-ranap-icu-${tanggal}`,
        tanggal,
        ruangId: 'ranap-icu',
        pasienAwal: list.reduce((a, c) => a + (Number(c.pasienAwal) || 0), 0),
        pasienMasuk: list.reduce((a, c) => a + (Number(c.pasienMasuk) || 0), 0),
        pasienPindahan: list.reduce((a, c) => a + (Number(c.pasienPindahan) || 0), 0),
        pasienDipindahkan: list.reduce((a, c) => a + (Number(c.pasienDipindahkan) || 0), 0),
        keluarHidup: list.reduce((a, c) => a + (Number(c.keluarHidup) || 0), 0),
        meninggalKurang48: list.reduce((a, c) => a + (Number(c.meninggalKurang48) || 0), 0),
        meninggalLebih48: list.reduce((a, c) => a + (Number(c.meninggalLebih48) || 0), 0),
        lamaDirawat: list.reduce((a, c) => a + (Number(c.lamaDirawat) || 0), 0),
        petugasInput: list[0]?.petugasInput ?? 'SIMRS Sync',
      });
    }
    nextCensus = [...nonIntensiveC, ...mergedC];
  }

  return {
    ...state,
    wards: nextWards,
    censusSheets: nextSheets,
    census: nextCensus,
  };
}

function migrateLegacyMasters(state: MedikaStoreState): MedikaStoreState {
  const hasLegacyWards = state.wards.some((w) => w.id in LEGACY_WARD_REMAP);
  const hasLegacyDoctors = state.doctors.some((d) => d.id in LEGACY_DOCTOR_REMAP);

  if (!hasLegacyWards && !hasLegacyDoctors) {
    return reconcileSimrsJuknisLos(
      consolidateIntensiveWardsIntoIcu(
        consolidateAisyahCensusData(ensureUsmanIsolasiWard(state))
      )
    );
  }

  return reconcileSimrsJuknisLos(
    consolidateIntensiveWardsIntoIcu(
      consolidateAisyahCensusData(
        ensureUsmanIsolasiWard({
          ...state,
          wards: hasLegacyWards ? INITIAL_MEDIKA_STATE.wards : state.wards,
          doctors: hasLegacyDoctors ? INITIAL_MEDIKA_STATE.doctors : state.doctors,
          records: state.records.map((rec) => ({
            ...rec,
            ruangId: LEGACY_WARD_REMAP[rec.ruangId] ?? rec.ruangId,
            dpjpId: LEGACY_DOCTOR_REMAP[rec.dpjpId] ?? rec.dpjpId,
          })),
          census: hasLegacyWards
            ? INITIAL_MEDIKA_STATE.census
            : state.census.map((c) => ({
                ...c,
                ruangId: LEGACY_WARD_REMAP[c.ruangId] ?? c.ruangId,
              })),
        })
      )
    )
  );
}

function ensureVisitReportTemplateRows(
  visitReports: MedikaStoreState['visitReports']
): MedikaStoreState['visitReports'] {
  if (visitReports.kunjunganRows.some((r) => r.id === 'vj-16')) {
    return visitReports;
  }
  const tplRow = INITIAL_MEDIKA_STATE.visitReports.kunjunganRows.find(
    (r) => r.id === 'vj-16'
  );
  if (!tplRow) return visitReports;
  const rows = [...visitReports.kunjunganRows];
  const insertAt = rows.findIndex((r) => r.group === 'ranap');
  if (insertAt >= 0) {
    rows.splice(insertAt, 0, { ...tplRow });
  } else {
    rows.push({ ...tplRow });
  }
  return {
    ...visitReports,
    kunjunganRows: rows,
  };
}

/**
 * Validates and normalizes any candidate payload into a complete MedikaStoreState.
 * Returns null if required top-level arrays are missing.
 */
export function normalizeStoreState(raw: unknown): MedikaStoreState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Partial<MedikaStoreState>;
  if (
    !Array.isArray(obj.records) ||
    !Array.isArray(obj.census) ||
    !Array.isArray(obj.wards)
  ) {
    return null;
  }

  return migrateLegacyMasters({
    records: obj.records,
    deletedSimrsNoRawat: Array.isArray(obj.deletedSimrsNoRawat)
      ? obj.deletedSimrsNoRawat.filter((v): v is string => typeof v === 'string' && v.trim() !== '')
      : undefined,
    census: obj.census,
    censusSheets: Array.isArray(obj.censusSheets)
      ? obj.censusSheets
      : INITIAL_MEDIKA_STATE.censusSheets,
    expeditionRows: Array.isArray(obj.expeditionRows)
      ? obj.expeditionRows.map((row) => ({
          ...row,
          namaPoli:
            normalizeExpeditionPoliName(row.namaPoli) ||
            (row.namaPoli ?? ''),
        }))
      : INITIAL_MEDIKA_STATE.expeditionRows,
    visitReports:
      obj.visitReports &&
      typeof obj.visitReports === 'object' &&
      Array.isArray(obj.visitReports.kunjunganRows) &&
      Array.isArray(obj.visitReports.kotaLuarKotaRows)
        ? ensureVisitReportTemplateRows(obj.visitReports)
        : INITIAL_MEDIKA_STATE.visitReports,
    ...(Array.isArray(obj.manualVisitReportRowKeys) &&
    obj.manualVisitReportRowKeys.some(
      (v) => typeof v === 'string' && v.trim() !== ''
    )
      ? {
          manualVisitReportRowKeys: obj.manualVisitReportRowKeys.filter(
            (v): v is string => typeof v === 'string' && v.trim() !== ''
          ),
        }
      : {}),
    ...(Array.isArray(obj.manualCityVisitKeys) &&
    obj.manualCityVisitKeys.some(
      (v) => typeof v === 'string' && v.trim() !== ''
    )
      ? {
          manualCityVisitKeys: obj.manualCityVisitKeys.filter(
            (v): v is string => typeof v === 'string' && v.trim() !== ''
          ),
        }
      : {}),
    ...(obj.ktpKkKeterangan &&
    typeof obj.ktpKkKeterangan === 'object' &&
    !Array.isArray(obj.ktpKkKeterangan)
      ? (() => {
          const entries = Object.entries(obj.ktpKkKeterangan).filter(
            ([k, v]) =>
              typeof k === 'string' &&
              k.trim() !== '' &&
              typeof v === 'string' &&
              v.trim() !== ''
          );
          return entries.length > 0
            ? { ktpKkKeterangan: Object.fromEntries(entries) }
            : {};
        })()
      : {}),
    ...(obj.deceasedJamMeninggal &&
    typeof obj.deceasedJamMeninggal === 'object' &&
    !Array.isArray(obj.deceasedJamMeninggal)
      ? (() => {
          const entries = Object.entries(obj.deceasedJamMeninggal).filter(
            ([k, v]) =>
              typeof k === 'string' &&
              k.trim() !== '' &&
              typeof v === 'string'
          );
          return entries.length > 0
            ? { deceasedJamMeninggal: Object.fromEntries(entries) }
            : {};
        })()
      : {}),
    ...(obj.deceasedKeterangan &&
    typeof obj.deceasedKeterangan === 'object' &&
    !Array.isArray(obj.deceasedKeterangan)
      ? (() => {
          const entries = Object.entries(obj.deceasedKeterangan).filter(
            ([k, v]) =>
              typeof k === 'string' &&
              k.trim() !== '' &&
              typeof v === 'string' &&
              v.trim() !== ''
          );
          return entries.length > 0
            ? { deceasedKeterangan: Object.fromEntries(entries) }
            : {};
        })()
      : {}),
    ...(obj.optimusBundles &&
    typeof obj.optimusBundles === 'object' &&
    !Array.isArray(obj.optimusBundles) &&
    Object.keys(obj.optimusBundles).length > 0
      ? {
          optimusBundles: obj.optimusBundles as Record<
            string,
            OptimusRekamMedisBundle
          >,
        }
      : {}),
    wards: obj.wards,
    doctors: Array.isArray(obj.doctors)
      ? obj.doctors
      : INITIAL_MEDIKA_STATE.doctors,
    staff: Array.isArray(obj.staff)
      ? obj.staff
          .filter((s) => s.id !== 'staff-dedi' && s.id !== 'staff-rina')
          .map((s) =>
            s.id === 'staff-siti'
              ? { ...s, nama: 'Siti Hindun, S.Tr', role: 'Ka. Unit RM' as const }
              : s
          )
      : INITIAL_MEDIKA_STATE.staff,
    activeStaffId:
      typeof obj.activeStaffId === 'string' &&
      obj.activeStaffId.trim() &&
      obj.activeStaffId !== 'staff-dedi' &&
      obj.activeStaffId !== 'staff-rina'
        ? obj.activeStaffId
        : INITIAL_MEDIKA_STATE.activeStaffId,
    activityLog: Array.isArray(obj.activityLog)
      ? obj.activityLog
      : INITIAL_MEDIKA_STATE.activityLog,
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function renameWithWindowsRetry(
  tempPath: string,
  targetPath: string,
  serialized: string
): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await fs.rename(tempPath, targetPath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (!code || !RETRYABLE_FS_CODES.has(code)) {
        throw err;
      }
      if (attempt < 3) {
        await delay(40 * (attempt + 1));
      }
    }
  }
  // Fallback when Windows/OneDrive briefly locks rename on target file
  await fs.writeFile(targetPath, serialized, 'utf8');
  await fs.unlink(tempPath).catch(() => {});
}

/**
 * Reads the persisted application store from `<app>/data/medika-store.json`.
 */
export async function readStoreFromFile(
  filePath: string = resolveStoreFilePath()
): Promise<StoreReadResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const [raw, sidecar] = await Promise.all([
        fs.readFile(filePath, 'utf8'),
        readManualNotesSidecar(filePath),
      ]);
      if (!raw.trim()) {
        return {
          state: mergeManualNotesSidecarIntoState(INITIAL_MEDIKA_STATE, sidecar),
          fileExists: false,
          filePath,
        };
      }
      const parsed = JSON.parse(normalizeLegacyText(raw)) as unknown;
      const normalized = normalizeStoreState(parsed);
      if (!normalized) {
        throw new Error('Struktur file penyimpanan data medika-store.json tidak valid.');
      }
      return {
        state: mergeManualNotesSidecarIntoState(normalized, sidecar),
        fileExists: true,
        filePath,
      };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        const sidecar = await readManualNotesSidecar(filePath);
        return {
          state: mergeManualNotesSidecarIntoState(INITIAL_MEDIKA_STATE, sidecar),
          fileExists: false,
          filePath,
        };
      }
      lastErr = err;
      const isRetryable =
        (code && RETRYABLE_FS_CODES.has(code)) || err instanceof SyntaxError;
      if (isRetryable && attempt < 2) {
        await delay(50 * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

/**
 * Serializes and atomically writes the full store state to `<app>/data/medika-store.json`.
 */
export async function writeStoreToFile(
  state: MedikaStoreState,
  filePath: string = resolveStoreFilePath()
): Promise<string> {
  const normalized = normalizeStoreState(state);
  if (!normalized) {
    throw new Error('Payload store tidak valid untuk disimpan ke file.');
  }

  const targetDir = path.dirname(filePath);
  const tempPath = `${filePath}.${process.pid}.tmp`;

  const task = writeQueue
    .catch(() => {})
    .then(async () => {
      const sidecar = await readManualNotesSidecar(filePath);
      const merged = mergeManualNotesSidecarIntoState(normalized, sidecar);
      const serialized = JSON.stringify(merged);
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(tempPath, serialized, 'utf8');
      await renameWithWindowsRetry(tempPath, filePath, serialized);
    });

  writeQueue = task;
  await task;
  return filePath;
}

export interface StoreManualNotesPatch {
  deceasedJamMeninggal?: Record<string, string | null>;
  deceasedKeterangan?: Record<string, string | null>;
  ktpKkKeterangan?: Record<string, string | null>;
}

function applyManualNoteMapPatch(
  existing: Record<string, string> | undefined,
  patch: Record<string, string | null> | undefined,
  trimEmptyAsDelete: boolean
): Record<string, string> | undefined {
  if (!patch) return existing;
  const next: Record<string, string> = { ...(existing ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    const key = k.trim();
    if (!key) continue;
    if (v === null || (trimEmptyAsDelete && v.trim() === '') || v === '') {
      delete next[key];
    } else {
      next[key] = v;
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function mergeSidecarBucket(
  existing: Record<string, string | null> | undefined,
  patch: Record<string, string | null> | undefined
): Record<string, string | null> | undefined {
  if (!patch) return existing;
  const next: Record<string, string | null> = { ...(existing ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    const key = k.trim();
    if (!key) continue;
    next[key] = v === null || v.trim() === '' ? null : v;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Instant, serialized partial update for manual report note maps
 * (`deceasedJamMeninggal`, `deceasedKeterangan`, `ktpKkKeterangan`) stored in a
 * tiny sidecar JSON file (`data/medika-manual-notes.json`), avoiding rewriting
 * the 30+ MB `medika-store.json` on every edit and eliminating sync races.
 */
export async function patchStoreManualNotes(
  patch: StoreManualNotesPatch,
  filePath: string = resolveStoreFilePath()
): Promise<string> {
  const sidecarPath = resolveManualNotesFilePath(filePath);
  const task = manualNotesWriteQueue
    .catch(() => {})
    .then(async () => {
      const current = await readManualNotesSidecar(filePath);
      const nextSidecar: ManualNotesSidecar = {
        ...(mergeSidecarBucket(
          current.deceasedJamMeninggal,
          patch.deceasedJamMeninggal
        )
          ? {
              deceasedJamMeninggal: mergeSidecarBucket(
                current.deceasedJamMeninggal,
                patch.deceasedJamMeninggal
              ),
            }
          : {}),
        ...(mergeSidecarBucket(
          current.deceasedKeterangan,
          patch.deceasedKeterangan
        )
          ? {
              deceasedKeterangan: mergeSidecarBucket(
                current.deceasedKeterangan,
                patch.deceasedKeterangan
              ),
            }
          : {}),
        ...(mergeSidecarBucket(current.ktpKkKeterangan, patch.ktpKkKeterangan)
          ? {
              ktpKkKeterangan: mergeSidecarBucket(
                current.ktpKkKeterangan,
                patch.ktpKkKeterangan
              ),
            }
          : {}),
      };
      const serialized = JSON.stringify(nextSidecar);
      const targetDir = path.dirname(sidecarPath);
      const tempPath = `${sidecarPath}.${process.pid}.tmp`;
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(tempPath, serialized, 'utf8');
      await renameWithWindowsRetry(tempPath, sidecarPath, serialized);
    });

  manualNotesWriteQueue = task;
  await task;
  return sidecarPath;
}
