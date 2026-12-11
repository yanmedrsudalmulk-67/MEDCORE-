import mysql, { type Connection } from 'mysql2/promise';
import type {
  SimrsConnectionMode,
  SimrsSyncStatus,
} from './rm-types';
import {
  lookupCachedOfficerName,
  readSimrsOutbox,
  readSimrsSession,
  resolveSimrsDbConfig,
  type StoredSimrsSession,
} from './simrs-config';

export interface SimrsAuthResult {
  authenticated: boolean;
  username: string;
  officerName: string;
  error?: string;
}

export interface SimrsPingResult {
  connected: boolean;
  latencyMs?: number;
  sourceLabel: string;
  error?: string;
}

export async function withSimrsConnection<T>(
  mode: SimrsConnectionMode,
  customXmlPath: string | undefined,
  fn: (conn: Connection) => Promise<T>
): Promise<{ result: T; sourceLabel: string }> {
  const cfg = await resolveSimrsDbConfig(mode, customXmlPath);
  if (cfg.configError || !cfg.host) {
    throw new Error(
      cfg.configError || 'Konfigurasi host SIMRS belum tersedia.'
    );
  }

  const conn = await mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    connectTimeout: 2500,
    dateStrings: true,
  });

  try {
    const result = await fn(conn);
    return { result, sourceLabel: cfg.displayLabel };
  } finally {
    await conn.end().catch(() => {});
  }
}

export async function pingSimrs(
  mode: SimrsConnectionMode,
  customXmlPath?: string
): Promise<SimrsPingResult> {
  const cfg = await resolveSimrsDbConfig(mode, customXmlPath);
  if (cfg.configError || !cfg.host) {
    return {
      connected: false,
      sourceLabel: cfg.displayLabel,
      error: cfg.configError || 'Host database SIMRS belum dikonfigurasi.',
    };
  }

  const startedAt = Date.now();
  try {
    const conn = await mysql.createConnection({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      connectTimeout: 2200,
      dateStrings: true,
    });
    try {
      await conn.query('SELECT 1 AS ok');
      return {
        connected: true,
        latencyMs: Date.now() - startedAt,
        sourceLabel: cfg.displayLabel,
      };
    } finally {
      await conn.end().catch(() => {});
    }
  } catch (err) {
    const raw =
      err instanceof Error ? err.message : 'Tidak terhubung ke server SIMRS.';
    const isNetworkError =
      /ETIMEDOUT|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|connect|timeout/i.test(
        raw
      );
    const cleanError = isNetworkError
      ? 'Server SIMRS tidak terjangkau dari jaringan saat ini (mode cache lokal aktif).'
      : raw.replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '[host]');
    return {
      connected: false,
      sourceLabel: cfg.displayLabel,
      error: cleanError,
    };
  }
}

export async function authenticateSimrsUser(
  conn: Connection,
  username: string,
  password: string
): Promise<SimrsAuthResult> {
  const cleanUser = username.trim();
  const cleanPass = password.trim();
  if (!cleanUser || !cleanPass) {
    return {
      authenticated: false,
      username: cleanUser,
      officerName: '',
      error: 'Username dan password SIMRS wajib diisi.',
    };
  }

  const [rows] = await conn.query(
    `SELECT AES_DECRYPT(id_user, 'nur') AS id_user
     FROM user
     WHERE id_user = AES_ENCRYPT(?, 'nur')
       AND password = AES_ENCRYPT(?, 'windi')
     LIMIT 1`,
    [cleanUser, cleanPass]
  );

  const list = rows as Array<{ id_user?: string | Buffer | null }>;
  if (!list || list.length === 0) {
    return {
      authenticated: false,
      username: cleanUser,
      officerName: '',
      error: 'Username atau password SIMRS Khanza tidak cocok.',
    };
  }

  let officerName = '';
  try {
    const [pegRows] = await conn.query(
      'SELECT nama FROM pegawai WHERE nik = ? LIMIT 1',
      [cleanUser]
    );
    const firstPeg = (pegRows as Array<{ nama?: string }>)[0];
    if (firstPeg?.nama) officerName = firstPeg.nama.trim();
  } catch {
    // Ignore optional pegawai lookup failure
  }

  if (!officerName) {
    try {
      const [petRows] = await conn.query(
        'SELECT nama FROM petugas WHERE nip = ? LIMIT 1',
        [cleanUser]
      );
      const firstPet = (petRows as Array<{ nama?: string }>)[0];
      if (firstPet?.nama) officerName = firstPet.nama.trim();
    } catch {
      // Ignore optional petugas lookup failure
    }
  }

  if (!officerName) {
    officerName = (await lookupCachedOfficerName(cleanUser)) ?? cleanUser;
  }

  try {
    await conn.query(
      'INSERT IGNORE INTO tracker (nip, tgl_login, jam_login) VALUES (?, CURDATE(), CURTIME())',
      [cleanUser]
    );
  } catch {
    // Tracker logging is best-effort only
  }

  return {
    authenticated: true,
    username: cleanUser,
    officerName,
  };
}

export async function buildSimrsSyncStatus(
  session?: StoredSimrsSession,
  ping?: SimrsPingResult
): Promise<SimrsSyncStatus> {
  const activeSession = session ?? (await readSimrsSession());
  const pingResult =
    ping ?? (await pingSimrs(activeSession.mode, activeSession.customXmlPath));
  const outbox = await readSimrsOutbox();

  return {
    mode: activeSession.mode,
    connected: pingResult.connected,
    authenticated: activeSession.authenticated,
    pendingVerification: activeSession.pendingVerification,
    username: activeSession.username || undefined,
    officerName: activeSession.officerName || undefined,
    sourceLabel: pingResult.sourceLabel,
    lastSyncAt: activeSession.lastSyncAt,
    lastError: pingResult.error || activeSession.lastError,
    latencyMs: pingResult.latencyMs,
    pendingOutboxCount: outbox.length,
  };
}
