import { promises as fs } from 'node:fs';
import path from 'node:path';
import type {
  KlpcmServiceType,
  Rl31ReportPayload,
  RmeAuditRecapPayload,
  RmeDateBasis,
  RmeMonthlyTrendPoint,
  RmePatientAuditRow,
  SimrsDeceasedReportPayload,
  SimrsKtpKkReportPayload,
  SmfCensusReportPayload,
  TopDiseasesReportPayload,
} from './rm-types';
import { summarizeRmeServiceOption1 } from './rm-calculations';
import { resolveAppRoot } from './rm-file-store';

const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const MAX_RME_SNAPSHOTS = 8;
const MAX_TOP_DISEASE_SNAPSHOTS = 12;

const fileQueues = new Map<string, Promise<void>>();

interface RmeCacheEnvelope {
  latestKey: string;
  updatedAt: string;
  snapshots: Record<string, RmeAuditRecapPayload>;
}

interface RmeTrendCacheEnvelope {
  updatedAt: string;
  points: Record<string, RmeMonthlyTrendPoint>;
}

interface TopDiseasesCacheEnvelope {
  latestKey: string;
  updatedAt: string;
  snapshots: Record<string, TopDiseasesReportPayload>;
}

interface KtpKkCacheEnvelope {
  latestKey: string;
  updatedAt: string;
  snapshots: Record<string, SimrsKtpKkReportPayload>;
}

interface DeceasedCacheEnvelope {
  latestKey: string;
  updatedAt: string;
  snapshots: Record<string, SimrsDeceasedReportPayload>;
}

interface Rl31CacheEnvelope {
  latestKey: string;
  updatedAt: string;
  snapshots: Record<string, Rl31ReportPayload>;
}

interface SmfCacheEnvelope {
  latestKey: string;
  updatedAt: string;
  snapshots: Record<string, SmfCensusReportPayload>;
}

function getDataCachePath(
  filename: string,
  appRoot: string = resolveAppRoot()
): string {
  return path.join(appRoot, 'data', filename);
}

async function readJsonSafe<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function atomicWriteCacheJson(
  filePath: string,
  payload: unknown
): Promise<void> {
  const prev = fileQueues.get(filePath) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const dir = path.dirname(filePath);
      const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      const serialized = `${JSON.stringify(payload)}\n`;
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(tempPath, serialized, 'utf8');

      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          await fs.rename(tempPath, filePath);
          return;
        } catch (err) {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (!code || !RETRYABLE_FS_CODES.has(code)) {
            await fs.unlink(tempPath).catch(() => {});
            throw err;
          }
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
          }
        }
      }
      await fs.writeFile(filePath, serialized, 'utf8');
      await fs.unlink(tempPath).catch(() => {});
    });

  fileQueues.set(filePath, next);
  await next;
}

function pruneOldestByTimestamp<T>(
  entries: Record<string, T>,
  maxKeep: number,
  getTs: (item: T) => string,
  protectedKey?: string
): Record<string, T> {
  const keys = Object.keys(entries);
  if (keys.length <= maxKeep) return entries;
  const sorted = [...keys].sort((a, b) =>
    getTs(entries[b]).localeCompare(getTs(entries[a]))
  );
  const keep = new Set<string>(sorted.slice(0, maxKeep));
  if (protectedKey && entries[protectedKey]) {
    keep.add(protectedKey);
  }
  const next: Record<string, T> = {};
  for (const k of keys) {
    if (keep.has(k)) next[k] = entries[k];
  }
  return next;
}

// ---------------------------------------------------------------------------
// 1. SIMRS RME Audit Recap Cache (`data/simrs-rme-cache.json`)
// ---------------------------------------------------------------------------

function makeRmeCacheKey(
  startDate: string,
  endDate: string,
  dateBasis: RmeDateBasis
): string {
  return `${startDate}__${endDate}__${dateBasis}`;
}

export function normalizeCachedRmePayload(
  payload: RmeAuditRecapPayload
): RmeAuditRecapPayload {
  const patients = Array.isArray(payload.patients) ? payload.patients : [];
  if (patients.length === 0) {
    return payload;
  }
  const overall = summarizeRmeServiceOption1(patients);
  const ranap = summarizeRmeServiceOption1(
    patients.filter((p) => p.layanan === 'ranap')
  );
  const rajal = summarizeRmeServiceOption1(
    patients.filter((p) => p.layanan === 'rajal')
  );
  const igd = summarizeRmeServiceOption1(
    patients.filter((p) => p.layanan === 'igd')
  );

  return {
    ...payload,
    kpis: {
      ...payload.kpis,
      ...overall,
      standarMutuTercapai:
        overall.totalBerkas > 0 && overall.klpcmPct < 5,
      byService: {
        ranap,
        rajal,
        igd,
      },
    },
  };
}

export async function writeSimrsRmeCache(
  recap: RmeAuditRecapPayload,
  appRoot?: string
): Promise<void> {
  const filePath = getDataCachePath('simrs-rme-cache.json', appRoot);
  const existing = (await readJsonSafe<RmeCacheEnvelope>(filePath)) ?? {
    latestKey: '',
    updatedAt: new Date().toISOString(),
    snapshots: {},
  };

  const key = makeRmeCacheKey(recap.startDate, recap.endDate, recap.dateBasis);
  // Only store non-empty recaps over an existing non-empty cache if online live SIMRS returned real rows or no snapshot exists yet
  const prevSnap = existing.snapshots[key];
  if (recap.kpis.totalBerkas === 0 && prevSnap && prevSnap.kpis.totalBerkas > 0) {
    return;
  }

  const normalized = normalizeCachedRmePayload({
    ...recap,
    offline: false,
    fromCache: false,
    cacheFallbackFromPeriod: false,
  });

  const nextSnapshots = pruneOldestByTimestamp(
    {
      ...existing.snapshots,
      [key]: normalized,
    },
    MAX_RME_SNAPSHOTS,
    (item) => item.syncedAt || '',
    key
  );

  const nextLatestKey =
    normalized.kpis.totalBerkas > 0 || !existing.latestKey
      ? key
      : existing.latestKey;

  await atomicWriteCacheJson(filePath, {
    latestKey: nextLatestKey,
    updatedAt: new Date().toISOString(),
    snapshots: nextSnapshots,
  } satisfies RmeCacheEnvelope);
}

export async function readSimrsRmeCache(
  startDate: string,
  endDate: string,
  dateBasis: RmeDateBasis,
  appRoot?: string
): Promise<{ payload: RmeAuditRecapPayload; exactMatch: boolean } | null> {
  const filePath = getDataCachePath('simrs-rme-cache.json', appRoot);
  const existing = await readJsonSafe<RmeCacheEnvelope>(filePath);
  if (!existing || !existing.snapshots) return null;

  const requestedKey = makeRmeCacheKey(startDate, endDate, dateBasis);
  const exact = existing.snapshots[requestedKey];
  if (exact && (exact.kpis.totalBerkas > 0 || exact.patients.length > 0)) {
    const normalized = normalizeCachedRmePayload(exact);
    return {
      exactMatch: true,
      payload: {
        ...normalized,
        offline: true,
        fromCache: true,
        cacheFallbackFromPeriod: false,
      },
    };
  }

  // Fallback to newest non-empty snapshot (prefer same dateBasis if available)
  const candidates = Object.values(existing.snapshots)
    .filter((s) => s && (s.kpis?.totalBerkas > 0 || (s.patients?.length ?? 0) > 0))
    .sort((a, b) => (b.syncedAt || '').localeCompare(a.syncedAt || ''));

  const sameBasis = candidates.find((c) => c.dateBasis === dateBasis);
  const chosen = sameBasis ?? candidates[0] ?? existing.snapshots[existing.latestKey];
  if (!chosen) return null;

  const normalized = normalizeCachedRmePayload(chosen);
  return {
    exactMatch:
      chosen.startDate === startDate &&
      chosen.endDate === endDate &&
      chosen.dateBasis === dateBasis,
    payload: {
      ...normalized,
      offline: true,
      fromCache: true,
      cacheFallbackFromPeriod:
        chosen.startDate !== startDate ||
        chosen.endDate !== endDate ||
        chosen.dateBasis !== dateBasis,
    },
  };
}

export async function findPatientInSimrsRmeCache(
  noRawat: string,
  layanan?: KlpcmServiceType,
  appRoot?: string
): Promise<{
  row: RmePatientAuditRow;
  syncedAt: string;
} | null> {
  const filePath = getDataCachePath('simrs-rme-cache.json', appRoot);
  const existing = await readJsonSafe<RmeCacheEnvelope>(filePath);
  if (!existing || !existing.snapshots) return null;

  const targetNr = noRawat.trim();
  const sortedSnapshots = Object.values(existing.snapshots).sort((a, b) =>
    (b.syncedAt || '').localeCompare(a.syncedAt || '')
  );

  for (const snap of sortedSnapshots) {
    if (!Array.isArray(snap.patients)) continue;
    const found = snap.patients.find(
      (p) =>
        p.noRawat === targetNr && (layanan === undefined || p.layanan === layanan)
    );
    if (found) {
      return {
        row: found,
        syncedAt: snap.syncedAt,
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 2. SIMRS RME Monthly Trend Cache (`data/simrs-rme-trend-cache.json`)
// ---------------------------------------------------------------------------

export async function writeSimrsRmeTrendCache(
  points: RmeMonthlyTrendPoint[],
  appRoot?: string
): Promise<void> {
  if (!Array.isArray(points) || points.length === 0) return;
  const filePath = getDataCachePath('simrs-rme-trend-cache.json', appRoot);
  const existing = (await readJsonSafe<RmeTrendCacheEnvelope>(filePath)) ?? {
    updatedAt: new Date().toISOString(),
    points: {},
  };

  const nextPoints = { ...existing.points };
  for (const pt of points) {
    if (!pt || !pt.periodKey) continue;
    if (pt.totalBerkas > 0 || !nextPoints[pt.periodKey]) {
      nextPoints[pt.periodKey] = pt;
    }
  }

  await atomicWriteCacheJson(filePath, {
    updatedAt: new Date().toISOString(),
    points: nextPoints,
  } satisfies RmeTrendCacheEnvelope);
}

export async function readSimrsRmeTrendCache(
  periodKeys: string[],
  appRoot?: string
): Promise<RmeMonthlyTrendPoint[]> {
  if (periodKeys.length === 0) return [];
  const filePath = getDataCachePath('simrs-rme-trend-cache.json', appRoot);
  const existing = await readJsonSafe<RmeTrendCacheEnvelope>(filePath);
  if (!existing || !existing.points) return [];

  const result: RmeMonthlyTrendPoint[] = [];
  for (const pk of periodKeys) {
    const cached = existing.points[pk];
    if (cached) {
      result.push(cached);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// 3. SIMRS Top Diseases Cache (`data/simrs-top-diseases-cache.json`)
// ---------------------------------------------------------------------------

function makeTopDiseasesKey(startDate: string, endDate: string): string {
  return `${startDate}__${endDate}`;
}

export async function writeSimrsTopDiseasesCache(
  payload: TopDiseasesReportPayload,
  appRoot?: string
): Promise<void> {
  const filePath = getDataCachePath('simrs-top-diseases-cache.json', appRoot);
  const existing = (await readJsonSafe<TopDiseasesCacheEnvelope>(filePath)) ?? {
    latestKey: '',
    updatedAt: new Date().toISOString(),
    snapshots: {},
  };

  const key = makeTopDiseasesKey(payload.startDate, payload.endDate);
  const countPayloadTotal = (p: TopDiseasesReportPayload | undefined): number =>
    p
      ? (p.categories?.ranap?.totalCasesInCategory ?? 0) +
        (p.categories?.rl52?.totalCasesInCategory ?? 0) +
        (p.categories?.rl53?.totalCasesInCategory ?? 0)
      : 0;
  const totalCases = countPayloadTotal(payload);
  const prevCases = countPayloadTotal(existing.snapshots[key]);
  if (totalCases === 0 && prevCases > 0) {
    return;
  }

  const storedPayload: TopDiseasesReportPayload = {
    ...payload,
    source: 'simrs',
    offline: false,
    fromCache: false,
    cacheFallbackFromPeriod: false,
  };

  const nextSnapshots = pruneOldestByTimestamp<TopDiseasesReportPayload>(
    {
      ...existing.snapshots,
      [key]: storedPayload,
    },
    MAX_TOP_DISEASE_SNAPSHOTS,
    (item) => item.generatedAt || '',
    key
  );

  await atomicWriteCacheJson(filePath, {
    latestKey: totalCases > 0 || !existing.latestKey ? key : existing.latestKey,
    updatedAt: new Date().toISOString(),
    snapshots: nextSnapshots,
  } satisfies TopDiseasesCacheEnvelope);
}

export async function readSimrsTopDiseasesCache(
  startDate: string,
  endDate: string,
  appRoot?: string
): Promise<{ payload: TopDiseasesReportPayload; exactMatch: boolean } | null> {
  const filePath = getDataCachePath('simrs-top-diseases-cache.json', appRoot);
  const existing = await readJsonSafe<TopDiseasesCacheEnvelope>(filePath);
  if (!existing || !existing.snapshots) return null;

  const key = makeTopDiseasesKey(startDate, endDate);
  const exact = existing.snapshots[key];
  if (exact && exact.categories?.rl52 && exact.categories?.rl53) {
    return {
      exactMatch: true,
      payload: {
        ...exact,
        source: 'simrs',
        offline: true,
        fromCache: true,
        cacheFallbackFromPeriod: false,
      },
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// 4. SIMRS KTP/KK Ranap & Rajal Cache (`data/simrs-ktp-kk-cache.json`)
// ---------------------------------------------------------------------------

export async function writeSimrsKtpKkCache(
  payload: SimrsKtpKkReportPayload,
  appRoot?: string
): Promise<void> {
  const filePath = getDataCachePath('simrs-ktp-kk-cache.json', appRoot);
  const existing = (await readJsonSafe<KtpKkCacheEnvelope>(filePath)) ?? {
    latestKey: '',
    updatedAt: new Date().toISOString(),
    snapshots: {},
  };

  const key = makeTopDiseasesKey(payload.startDate, payload.endDate);
  const prevSnap = existing.snapshots[key];
  if (payload.rows.length === 0 && prevSnap && prevSnap.rows.length > 0) {
    return;
  }

  const storedPayload: SimrsKtpKkReportPayload = {
    ...payload,
    source: 'simrs',
    offline: false,
    fromCache: false,
  };

  const nextSnapshots = pruneOldestByTimestamp<SimrsKtpKkReportPayload>(
    {
      ...existing.snapshots,
      [key]: storedPayload,
    },
    MAX_TOP_DISEASE_SNAPSHOTS,
    (item) => item.generatedAt || '',
    key
  );

  await atomicWriteCacheJson(filePath, {
    latestKey: payload.rows.length > 0 || !existing.latestKey ? key : existing.latestKey,
    updatedAt: new Date().toISOString(),
    snapshots: nextSnapshots,
  } satisfies KtpKkCacheEnvelope);
}

export async function readSimrsKtpKkCache(
  startDate: string,
  endDate: string,
  appRoot?: string
): Promise<{ payload: SimrsKtpKkReportPayload; exactMatch: boolean } | null> {
  const filePath = getDataCachePath('simrs-ktp-kk-cache.json', appRoot);
  const existing = await readJsonSafe<KtpKkCacheEnvelope>(filePath);
  if (!existing || !existing.snapshots) return null;

  const key = makeTopDiseasesKey(startDate, endDate);
  const exact = existing.snapshots[key];
  if (
    exact &&
    Array.isArray(exact.rows) &&
    (exact.rows.length === 0 || 'diagnosa' in exact.rows[0])
  ) {
    return {
      exactMatch: true,
      payload: {
        ...exact,
        source: 'cache',
        offline: true,
        fromCache: true,
      },
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// 5. SIMRS RL 3.1 Service Indicators Cache (`data/simrs-rl31-cache.json`)
// ---------------------------------------------------------------------------

export async function writeSimrsRl31Cache(
  payload: Rl31ReportPayload,
  appRoot?: string
): Promise<void> {
  const filePath = getDataCachePath('simrs-rl31-cache.json', appRoot);
  const existing = (await readJsonSafe<Rl31CacheEnvelope>(filePath)) ?? {
    latestKey: '',
    updatedAt: new Date().toISOString(),
    snapshots: {},
  };

  const key = makeTopDiseasesKey(payload.startDate, payload.endDate);
  const hasActivity = payload.rows.some(
    (r) => r.hariPerawatan > 0 || r.keluarHidupDanMati > 0
  );
  const prevSnap = existing.snapshots[key];
  const prevHasActivity = Boolean(
    prevSnap?.rows?.some((r) => r.hariPerawatan > 0 || r.keluarHidupDanMati > 0)
  );
  if (!hasActivity && prevHasActivity) {
    return;
  }

  const storedPayload: Rl31ReportPayload = {
    ...payload,
    source: 'simrs',
    offline: false,
    fromCache: false,
  };

  const nextSnapshots = pruneOldestByTimestamp<Rl31ReportPayload>(
    {
      ...existing.snapshots,
      [key]: storedPayload,
    },
    MAX_TOP_DISEASE_SNAPSHOTS,
    (item) => item.generatedAt || '',
    key
  );

  await atomicWriteCacheJson(filePath, {
    latestKey: hasActivity || !existing.latestKey ? key : existing.latestKey,
    updatedAt: new Date().toISOString(),
    snapshots: nextSnapshots,
  } satisfies Rl31CacheEnvelope);
}

export async function readSimrsRl31Cache(
  startDate: string,
  endDate: string,
  appRoot?: string
): Promise<{ payload: Rl31ReportPayload; exactMatch: boolean } | null> {
  const filePath = getDataCachePath('simrs-rl31-cache.json', appRoot);
  const existing = await readJsonSafe<Rl31CacheEnvelope>(filePath);
  if (!existing || !existing.snapshots) return null;

  const key = makeTopDiseasesKey(startDate, endDate);
  const exact = existing.snapshots[key];
  if (exact && Array.isArray(exact.rows) && exact.rows.length === 5 && exact.average) {
    return {
      exactMatch: true,
      payload: {
        ...exact,
        source: 'cache',
        offline: true,
        fromCache: true,
      },
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// 6. SIMRS SMF Census Recap Cache (`data/simrs-smf-cache.json`)
// ---------------------------------------------------------------------------

export async function writeSimrsSmfCache(
  payload: SmfCensusReportPayload,
  appRoot?: string
): Promise<void> {
  const filePath = getDataCachePath('simrs-smf-cache.json', appRoot);
  const existing = (await readJsonSafe<SmfCacheEnvelope>(filePath)) ?? {
    latestKey: '',
    updatedAt: new Date().toISOString(),
    snapshots: {},
  };

  const key = makeTopDiseasesKey(payload.startDate, payload.endDate);
  const hasActivity = payload.rows.some(
    (r) => r.hariPerawatan > 0 || r.keluarHidupDanMati > 0 || r.pasienMasuk > 0
  );
  const prevSnap = existing.snapshots[key];
  const prevHasActivity = Boolean(
    prevSnap?.rows?.some(
      (r) => r.hariPerawatan > 0 || r.keluarHidupDanMati > 0 || r.pasienMasuk > 0
    )
  );
  if (!hasActivity && prevHasActivity) {
    return;
  }

  const storedPayload: SmfCensusReportPayload = {
    ...payload,
    source: 'simrs',
    offline: false,
    fromCache: false,
  };

  const nextSnapshots = pruneOldestByTimestamp<SmfCensusReportPayload>(
    {
      ...existing.snapshots,
      [key]: storedPayload,
    },
    MAX_TOP_DISEASE_SNAPSHOTS,
    (item) => item.generatedAt || '',
    key
  );

  await atomicWriteCacheJson(filePath, {
    latestKey: hasActivity || !existing.latestKey ? key : existing.latestKey,
    updatedAt: new Date().toISOString(),
    snapshots: nextSnapshots,
  } satisfies SmfCacheEnvelope);
}

export async function readSimrsSmfCache(
  startDate: string,
  endDate: string,
  appRoot?: string
): Promise<{ payload: SmfCensusReportPayload; exactMatch: boolean } | null> {
  const filePath = getDataCachePath('simrs-smf-cache.json', appRoot);
  const existing = await readJsonSafe<SmfCacheEnvelope>(filePath);
  if (!existing || !existing.snapshots) return null;

  const key = makeTopDiseasesKey(startDate, endDate);
  const exact = existing.snapshots[key];
  if (exact && Array.isArray(exact.rows) && exact.rows.length > 0 && exact.totals) {
    return {
      exactMatch: true,
      payload: {
        ...exact,
        source: 'cache',
        offline: true,
        fromCache: true,
      },
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// 7. SIMRS Deceased Patients Cache (`data/simrs-deceased-cache.json`)
// ---------------------------------------------------------------------------

export async function writeSimrsDeceasedCache(
  payload: SimrsDeceasedReportPayload,
  appRoot?: string
): Promise<void> {
  const filePath = getDataCachePath('simrs-deceased-cache.json', appRoot);
  const existing = (await readJsonSafe<DeceasedCacheEnvelope>(filePath)) ?? {
    latestKey: '',
    updatedAt: new Date().toISOString(),
    snapshots: {},
  };

  const key = makeTopDiseasesKey(payload.startDate, payload.endDate);
  const prevSnap = existing.snapshots[key];
  if (payload.rows.length === 0 && prevSnap && prevSnap.rows.length > 0) {
    return;
  }

  const storedPayload: SimrsDeceasedReportPayload = {
    ...payload,
    source: 'simrs',
    offline: false,
    fromCache: false,
  };

  const nextSnapshots = pruneOldestByTimestamp<SimrsDeceasedReportPayload>(
    {
      ...existing.snapshots,
      [key]: storedPayload,
    },
    MAX_TOP_DISEASE_SNAPSHOTS,
    (item) => item.generatedAt || '',
    key
  );

  await atomicWriteCacheJson(filePath, {
    latestKey: payload.rows.length > 0 || !existing.latestKey ? key : existing.latestKey,
    updatedAt: new Date().toISOString(),
    snapshots: nextSnapshots,
  } satisfies DeceasedCacheEnvelope);
}

export async function readSimrsDeceasedCache(
  startDate: string,
  endDate: string,
  appRoot?: string
): Promise<{ payload: SimrsDeceasedReportPayload; exactMatch: boolean } | null> {
  const filePath = getDataCachePath('simrs-deceased-cache.json', appRoot);
  const existing = await readJsonSafe<DeceasedCacheEnvelope>(filePath);
  if (!existing || !existing.snapshots) return null;

  const key = makeTopDiseasesKey(startDate, endDate);
  const exact = existing.snapshots[key];
  if (exact && Array.isArray(exact.rows)) {
    return {
      exactMatch: true,
      payload: {
        ...exact,
        source: 'cache',
        offline: true,
        fromCache: true,
      },
    };
  }

  return null;
}
