import { NextResponse } from 'next/server';
import type { SimrsMutationType, SimrsPendingMutation } from '@/lib/rm-types';
import {
  enqueueSimrsMutation,
  readSimrsOutbox,
  readSimrsSession,
} from '@/lib/simrs-config';
import { pingSimrs, withSimrsConnection } from '@/lib/simrs-db';
import { applySimrsMutation } from '@/lib/simrs-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface WritebackBody {
  type: SimrsMutationType;
  noRawat: string;
  noRM?: string;
  label: string;
  payload: SimrsPendingMutation['payload'];
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as WritebackBody;
    if (!body?.type || !body?.noRawat?.trim()) {
      return NextResponse.json(
        { ok: false, error: 'Payload sinkronisasi SIMRS tidak lengkap.' },
        { status: 400 }
      );
    }

    const mutation: SimrsPendingMutation = {
      id: `mut-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: body.type,
      noRawat: body.noRawat.trim(),
      noRM: body.noRM,
      createdAt: new Date().toISOString(),
      attempts: 0,
      label: body.label || body.type,
      payload: body.payload ?? {},
    };

    const session = await readSimrsSession();
    const ping = await pingSimrs(session.mode, session.customXmlPath);

    if (ping.connected && session.authenticated) {
      try {
        await withSimrsConnection(session.mode, session.customXmlPath, (conn) =>
          applySimrsMutation(conn, mutation)
        );
        const outbox = await readSimrsOutbox();
        return NextResponse.json({
          ok: true,
          queued: false,
          pendingOutboxCount: outbox.length,
        });
      } catch (err) {
        mutation.attempts = 1;
        mutation.lastError =
          err instanceof Error ? err.message : 'Gagal tulis balik ke SIMRS.';
      }
    }

    const updatedOutbox = await enqueueSimrsMutation(mutation);
    return NextResponse.json({
      ok: true,
      queued: true,
      pendingOutboxCount: updatedOutbox.length,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal memproses tulis balik SIMRS.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
