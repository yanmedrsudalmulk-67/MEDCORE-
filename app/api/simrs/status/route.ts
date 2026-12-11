import { NextResponse } from 'next/server';
import {
  decryptSessionPassword,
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

export async function GET() {
  try {
    let session = await readSimrsSession();
    const ping = await pingSimrs(session.mode, session.customXmlPath);

    if (
      ping.connected &&
      session.pendingVerification &&
      session.username &&
      session.encryptedPassword
    ) {
      const plainPass = decryptSessionPassword(session.encryptedPassword);
      if (plainPass) {
        try {
          const { result: auth } = await withSimrsConnection(
            session.mode,
            session.customXmlPath,
            (conn) => authenticateSimrsUser(conn, session.username, plainPass)
          );
          session = await writeSimrsSession((prev) => ({
            ...prev,
            authenticated: true,
            pendingVerification: false,
            officerName:
              (auth.authenticated && auth.officerName) ||
              prev.officerName ||
              'Siti Hindun, A.Md.Kes',
            lastError: undefined,
          }));
        } catch {
          // Keep pendingVerification when verification attempt fails transiently
        }
      }
    }

    const status = await buildSimrsSyncStatus(session, ping);
    return NextResponse.json(
      { ok: true, status },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' } }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal memeriksa status SIMRS.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
