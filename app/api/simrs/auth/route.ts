import { NextResponse } from 'next/server';
import type { SimrsConnectionMode } from '@/lib/rm-types';
import {
  encryptSessionPassword,
  lookupCachedOfficerName,
  readSimrsSession,
  writeSimrsSession,
} from '@/lib/simrs-config';
import {
  authenticateSimrsUser,
  buildSimrsSyncStatus,
  pingSimrs,
  withSimrsConnection,
} from '@/lib/simrs-db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface AuthRequestBody {
  action?: 'login' | 'logout' | 'set_mode';
  username?: string;
  password?: string;
  mode?: SimrsConnectionMode;
  customXmlPath?: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as AuthRequestBody;
    const action = body.action ?? 'login';

    if (action === 'logout') {
      const nextSession = await writeSimrsSession((prev) => ({
        ...prev,
        username: '',
        officerName: '',
        encryptedPassword: '',
        authenticated: false,
        pendingVerification: false,
        lastError: undefined,
      }));
      const status = await buildSimrsSyncStatus(nextSession);
      return NextResponse.json({ ok: true, status });
    }

    if (action === 'set_mode') {
      const targetMode: SimrsConnectionMode =
        body.mode === 'local_xampp' ? 'local_xampp' : 'rs_lan';
      const nextSession = await writeSimrsSession((prev) => ({
        ...prev,
        mode: targetMode,
        customXmlPath:
          body.customXmlPath !== undefined
            ? body.customXmlPath.trim() || undefined
            : prev.customXmlPath,
        pendingVerification: Boolean(prev.username && prev.encryptedPassword),
        lastError: undefined,
      }));
      const status = await buildSimrsSyncStatus(nextSession);
      return NextResponse.json({ ok: true, status });
    }

    const username = (body.username ?? '').trim();
    const password = (body.password ?? '').trim();
    if (!username || !password) {
      return NextResponse.json(
        { ok: false, error: 'Username dan password SIMRS wajib diisi.' },
        { status: 400 }
      );
    }

    const currentSession = await readSimrsSession();
    const targetMode: SimrsConnectionMode =
      body.mode === 'local_xampp'
        ? 'local_xampp'
        : body.mode === 'rs_lan'
        ? 'rs_lan'
        : currentSession.mode;
    const customXmlPath =
      body.customXmlPath !== undefined
        ? body.customXmlPath.trim() || undefined
        : currentSession.customXmlPath;

    const ping = await pingSimrs(targetMode, customXmlPath);
    if (!ping.connected) {
      // Save encrypted credentials offline & verify automatically once RS LAN reconnects
      const cachedOfficer = (await lookupCachedOfficerName(username)) ?? username;
      const savedSession = await writeSimrsSession((prev) => ({
        ...prev,
        mode: targetMode,
        customXmlPath,
        username,
        officerName: cachedOfficer,
        encryptedPassword: encryptSessionPassword(password),
        authenticated: true,
        pendingVerification: true,
        lastError: undefined,
      }));
      const status = await buildSimrsSyncStatus(savedSession, ping);
      return NextResponse.json({
        ok: true,
        offlineSaved: true,
        message:
          'Akun SIMRS disimpan secara lokal dan akan diverifikasi otomatis saat terhubung ke LAN RSUD Al-Mulk.',
        status,
      });
    }

    const { result: auth } = await withSimrsConnection(
      targetMode,
      customXmlPath,
      (conn) => authenticateSimrsUser(conn, username, password)
    );

    if (!auth.authenticated) {
      const status = await buildSimrsSyncStatus(currentSession, ping);
      return NextResponse.json(
        {
          ok: false,
          error: auth.error || 'Login SIMRS Khanza ditolak.',
          status,
        },
        { status: 401 }
      );
    }

    const savedSession = await writeSimrsSession((prev) => ({
      ...prev,
      mode: targetMode,
      customXmlPath,
      username: auth.username,
      officerName: auth.officerName,
      encryptedPassword: encryptSessionPassword(password),
      authenticated: true,
      pendingVerification: false,
      lastError: undefined,
    }));
    const status = await buildSimrsSyncStatus(savedSession, ping);
    return NextResponse.json({ ok: true, offlineSaved: false, status });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal memproses autentikasi SIMRS.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
