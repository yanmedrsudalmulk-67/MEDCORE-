import { NextResponse } from 'next/server';
import { readStoreFromFile } from '@/lib/rm-file-store';
import { readSimrsSession } from '@/lib/simrs-config';
import { pingSimrs, withSimrsConnection } from '@/lib/simrs-db';
import { pullLiveBedOccupancyFromSimrs } from '@/lib/simrs-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    const session = await readSimrsSession();
    const ping = await pingSimrs(session.mode, session.customXmlPath);

    if (!ping.connected) {
      return NextResponse.json({
        ok: true,
        offline: true,
        data: null,
      });
    }

    const storeResult = await readStoreFromFile();
    const { result } = await withSimrsConnection(
      session.mode,
      session.customXmlPath,
      (conn) => pullLiveBedOccupancyFromSimrs(conn, storeResult.state.wards)
    );

    return NextResponse.json({
      ok: true,
      offline: false,
      data: result,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal membaca keterisian tempat tidur SIMRS.';
    return NextResponse.json({
      ok: true,
      offline: true,
      error: message,
      data: null,
    });
  }
}
