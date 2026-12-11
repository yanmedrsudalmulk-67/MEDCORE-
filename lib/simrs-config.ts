import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { SimrsConnectionMode, SimrsPendingMutation } from './rm-types';
import { resolveAppRoot } from './rm-file-store';
import { decryptKhanzaAes } from './simrs-mapping';

const DEFAULT_KHANZA_XML_PATH = 'C:\\nextcloud\\khanzawindows\\setting\\database.xml';
const DEFAULT_PEGAWAI_CACHE_PATH = 'C:\\nextcloud\\khanzawindows\\cache\\pegawai.iyem';
const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

export interface StoredSimrsSession {
  mode: SimrsConnectionMode;
  username: string;
  officerName: string;
  encryptedPassword: string;
  authenticated: boolean;
  pendingVerification: boolean;
  lastSyncAt?: string;
  lastError?: string;
  customXmlPath?: string;
}

export interface ResolvedSimrsDbConfig {
  mode: SimrsConnectionMode;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  displayLabel: string;
  configError?: string;
}

let sessionQueue: Promise<void> = Promise.resolve();
let outboxQueue: Promise<void> = Promise.resolve();

function getSessionSecretKey(): Buffer {
  const secretSeed =
    process.env.SIMRS_SESSION_SECRET?.trim() ||
    'medcore-rsud-al-mulk-local-session-key-v1';
  return crypto.scryptSync(secretSeed, 'medcore-simrs-salt', 32);
}

export function encryptSessionPassword(plainPassword: string): string {
  if (!plainPassword) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSessionSecretKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(Buffer.from(plainPassword, 'utf8')),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSessionPassword(payload: string): string {
  if (!payload) return '';
  try {
    const parts = payload.split(':');
    if (parts.length !== 3) return '';
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getSessionSecretKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function resolveSimrsSessionPath(): string {
  return path.join(resolveAppRoot(), 'data', 'simrs-session.json');
}

export function resolveSimrsOutboxPath(): string {
  return path.join(resolveAppRoot(), 'data', 'simrs-outbox.json');
}

async function atomicWriteJson(filePath: string, payload: unknown): Promise<void> {
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  const dir = path.dirname(filePath);
  const tempPath = `${filePath}.${process.pid}.tmp`;
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(tempPath, serialized, 'utf8');

  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await fs.rename(tempPath, filePath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (!code || !RETRYABLE_FS_CODES.has(code)) throw err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
      }
    }
  }
  await fs.writeFile(filePath, serialized, 'utf8');
  await fs.unlink(tempPath).catch(() => {});
}

async function buildDefaultAutoSession(): Promise<StoredSimrsSession> {
  const defaultUser = process.env.SIMRS_DEFAULT_USER?.trim() || 'D00320';
  const defaultPass = process.env.SIMRS_DEFAULT_PASSWORD?.trim() || '';
  const officerName =
    (await lookupCachedOfficerName(defaultUser)) ?? 'Siti Hindun, S.Tr';
  return {
    mode: 'rs_lan',
    username: defaultUser,
    officerName,
    encryptedPassword: defaultPass ? encryptSessionPassword(defaultPass) : '',
    authenticated: true,
    pendingVerification: Boolean(defaultPass),
  };
}

export async function readSimrsSession(): Promise<StoredSimrsSession> {
  try {
    const raw = await fs.readFile(resolveSimrsSessionPath(), 'utf8');
    if (!raw.trim()) {
      const autoSession = await buildDefaultAutoSession();
      await atomicWriteJson(resolveSimrsSessionPath(), autoSession);
      return autoSession;
    }
    const parsed = JSON.parse(raw) as Partial<StoredSimrsSession>;
    const username =
      typeof parsed.username === 'string' ? parsed.username.trim() : '';
    if (!username) {
      const autoSession = await buildDefaultAutoSession();
      await atomicWriteJson(resolveSimrsSessionPath(), autoSession);
      return autoSession;
    }
    return {
      mode: parsed.mode === 'local_xampp' ? 'local_xampp' : 'rs_lan',
      username,
      officerName:
        typeof parsed.officerName === 'string' && parsed.officerName.trim()
          ? parsed.officerName
          : (await lookupCachedOfficerName(username)) ?? 'Siti Hindun, S.Tr',
      encryptedPassword:
        typeof parsed.encryptedPassword === 'string'
          ? parsed.encryptedPassword
          : '',
      authenticated: true,
      pendingVerification: Boolean(parsed.pendingVerification),
      lastSyncAt:
        typeof parsed.lastSyncAt === 'string' ? parsed.lastSyncAt : undefined,
      lastError:
        typeof parsed.lastError === 'string' ? parsed.lastError : undefined,
      customXmlPath:
        typeof parsed.customXmlPath === 'string'
          ? parsed.customXmlPath
          : undefined,
    };
  } catch {
    const autoSession = await buildDefaultAutoSession();
    await atomicWriteJson(resolveSimrsSessionPath(), autoSession).catch(() => {});
    return autoSession;
  }
}

export async function writeSimrsSession(
  updater:
    | StoredSimrsSession
    | ((prev: StoredSimrsSession) => StoredSimrsSession)
): Promise<StoredSimrsSession> {
  let result: StoredSimrsSession | null = null;
  const task = sessionQueue
    .catch(() => {})
    .then(async () => {
      const prev = await readSimrsSession();
      const next = typeof updater === 'function' ? updater(prev) : updater;
      result = next;
      await atomicWriteJson(resolveSimrsSessionPath(), next);
    });
  sessionQueue = task;
  await task;
  return result ?? buildDefaultAutoSession();
}

export async function readSimrsOutbox(): Promise<SimrsPendingMutation[]> {
  try {
    const raw = await fs.readFile(resolveSimrsOutboxPath(), 'utf8');
    if (!raw.trim()) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SimrsPendingMutation[]) : [];
  } catch {
    return [];
  }
}

export async function writeSimrsOutbox(
  items: SimrsPendingMutation[]
): Promise<void> {
  const task = outboxQueue
    .catch(() => {})
    .then(async () => {
      await atomicWriteJson(resolveSimrsOutboxPath(), items);
    });
  outboxQueue = task;
  await task;
}

export async function enqueueSimrsMutation(
  mutation: SimrsPendingMutation
): Promise<SimrsPendingMutation[]> {
  let updatedList: SimrsPendingMutation[] = [];
  const task = outboxQueue
    .catch(() => {})
    .then(async () => {
      const current = await readSimrsOutbox();
      // Deduplicate pending changes for the exact same noRawat & mutation type
      const filtered = current.filter(
        (m) => !(m.noRawat === mutation.noRawat && m.type === mutation.type)
      );
      updatedList = [...filtered, mutation];
      await atomicWriteJson(resolveSimrsOutboxPath(), updatedList);
    });
  outboxQueue = task;
  await task;
  return updatedList;
}

function extractXmlEntry(xmlContent: string, key: string): string {
  const regex = new RegExp(`<entry\\s+key="${key}">([\\s\\S]*?)</entry>`, 'i');
  const match = xmlContent.match(regex);
  return match ? match[1].trim() : '';
}

export async function resolveSimrsDbConfig(
  mode: SimrsConnectionMode,
  customXmlPath?: string
): Promise<ResolvedSimrsDbConfig> {
  if (mode === 'local_xampp') {
    const portNum = Number(process.env.SIMRS_LOCAL_PORT || '3306') || 3306;
    const dbName = process.env.SIMRS_LOCAL_DATABASE?.trim() || 'sik';
    return {
      mode,
      host: process.env.SIMRS_LOCAL_HOST?.trim() || '127.0.0.1',
      port: portNum,
      database: dbName,
      user: process.env.SIMRS_LOCAL_USER?.trim() || 'root',
      password: process.env.SIMRS_LOCAL_PASSWORD ?? '',
      displayLabel: `XAMPP Lokal (${dbName})`,
    };
  }

  const envHost = process.env.SIMRS_HOST?.trim();
  if (envHost) {
    const dbName = process.env.SIMRS_DATABASE?.trim() || 'sik';
    return {
      mode,
      host: envHost,
      port: Number(process.env.SIMRS_PORT || '3306') || 3306,
      database: dbName,
      user: process.env.SIMRS_USER?.trim() || 'root',
      password: process.env.SIMRS_PASSWORD ?? '',
      displayLabel: `SIMRS RSUD Al-Mulk (${dbName})`,
    };
  }

  const xmlPath =
    customXmlPath?.trim() ||
    process.env.SIMRS_DATABASE_XML_PATH?.trim() ||
    DEFAULT_KHANZA_XML_PATH;

  try {
    const xml = await fs.readFile(xmlPath, 'utf8');
    const host = decryptKhanzaAes(extractXmlEntry(xml, 'HOST'));
    const database = decryptKhanzaAes(extractXmlEntry(xml, 'DATABASE'));
    const portStr = decryptKhanzaAes(extractXmlEntry(xml, 'PORT'));
    const user = decryptKhanzaAes(extractXmlEntry(xml, 'USER'));
    const password = decryptKhanzaAes(extractXmlEntry(xml, 'PAS'));
    const port = Number(portStr) || 3306;

    if (!host || !database || !user) {
      return {
        mode,
        host: '',
        port,
        database: database || 'sik',
        user: '',
        password: '',
        displayLabel: 'SIMRS RSUD Al-Mulk (database.xml tidak valid)',
        configError:
          'Konfigurasi HOST/DATABASE/USER pada setting/database.xml tidak berhasil didekripsi.',
      };
    }

    return {
      mode,
      host,
      port,
      database,
      user,
      password,
      displayLabel: `SIMRS RSUD Al-Mulk (${database})`,
    };
  } catch {
    return {
      mode,
      host: '',
      port: 3306,
      database: 'sik',
      user: '',
      password: '',
      displayLabel: 'SIMRS RSUD Al-Mulk (database.xml belum ditemukan)',
      configError: `File database.xml tidak ditemukan di ${xmlPath}`,
    };
  }
}

export async function lookupCachedOfficerName(
  nip: string
): Promise<string | null> {
  const target = nip.trim().toUpperCase();
  if (!target) return null;
  try {
    const raw = await fs.readFile(DEFAULT_PEGAWAI_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as {
      pegawai?: Array<{ NIP?: string; Nama?: string }>;
    };
    const found = parsed.pegawai?.find(
      (p) => (p.NIP ?? '').trim().toUpperCase() === target
    );
    return found?.Nama?.trim() || null;
  } catch {
    return null;
  }
}
