import { NextResponse } from 'next/server';
import type { KlpcmServiceType } from '@/lib/rm-types';
import { readSimrsSession } from '@/lib/simrs-config';
import { pingSimrs, withSimrsConnection } from '@/lib/simrs-db';
import { fetchRmeDocumentPreviewFromSimrs } from '@/lib/simrs-rme';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const noRawat = (url.searchParams.get('noRawat') || '').trim();
    const key = (url.searchParams.get('key') || '').trim();
    if (!noRawat || !key) {
      return NextResponse.json(
        { ok: false, error: 'Parameter noRawat dan key dokumen wajib diisi.' },
        { status: 400 }
      );
    }

    const rawLayanan = url.searchParams.get('layanan');
    const layanan: KlpcmServiceType =
      rawLayanan === 'rajal' || rawLayanan === 'igd' ? rawLayanan : 'ranap';

    const session = await readSimrsSession();
    const ping = await pingSimrs(session.mode, session.customXmlPath);
    if (!ping.connected) {
      return NextResponse.json(
        {
          ok: false,
          offline: true,
          error: 'Koneksi SIMRS sedang offline — preview dokumen tidak tersedia.',
        },
        { status: 503 }
      );
    }

    const { result } = await withSimrsConnection(
      session.mode,
      session.customXmlPath,
      (conn) => fetchRmeDocumentPreviewFromSimrs(conn, noRawat, key, layanan)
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
        : 'Gagal memuat preview dokumen RME dari SIMRS.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
