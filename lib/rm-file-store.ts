import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  normalizeExpeditionPoliName,
  type MedikaStoreState,
  type OptimusRekamMedisBundle,
} from './rm-types';
import { INITIAL_MEDIKA_STATE } from './rm-seed';

export interface StoreReadResult {
  state: MedikaStoreState;
  fileExists: boolean;
  filePath: string;
}

const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
let writeQueue: Promise<void> = Promise.resolve();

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
  'ward-flamboyan': 'ranap-aisyah-dewasa',
  'ward-melati': 'ranap-fatimah',
  'ward-mawar': 'ranap-usman',
  'ward-anggrek': 'ranap-khadijah-dewasa',
  'ward-peri': 'ranap-khadijah-bayi',
  'ward-icu': 'ranap-icu',
};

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

function migrateLegacyMasters(state: MedikaStoreState): MedikaStoreState {
  const hasLegacyWards = state.wards.some((w) => w.id in LEGACY_WARD_REMAP);
  const hasLegacyDoctors = state.doctors.some((d) => d.id in LEGACY_DOCTOR_REMAP);

  if (!hasLegacyWards && !hasLegacyDoctors) {
    return ensureUsmanIsolasiWard(state);
  }

  return ensureUsmanIsolasiWard({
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
  });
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
        ? obj.visitReports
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
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    if (!raw.trim()) {
      return {
        state: INITIAL_MEDIKA_STATE,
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
      state: normalized,
      fileExists: true,
      filePath,
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      return {
        state: INITIAL_MEDIKA_STATE,
        fileExists: false,
        filePath,
      };
    }
    throw err;
  }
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

  const serialized = `${JSON.stringify(normalized, null, 2)}\n`;
  const targetDir = path.dirname(filePath);
  const tempPath = `${filePath}.${process.pid}.tmp`;

  const task = writeQueue
    .catch(() => {})
    .then(async () => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(tempPath, serialized, 'utf8');
      await renameWithWindowsRetry(tempPath, filePath, serialized);
    });

  writeQueue = task;
  await task;
  return filePath;
}
