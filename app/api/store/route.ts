import { NextResponse } from 'next/server';
import {
  normalizeStoreState,
  readStoreFromFile,
  writeStoreToFile,
} from '@/lib/rm-file-store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    const result = await readStoreFromFile();
    return NextResponse.json(
      {
        ok: true,
        fileExists: result.fileExists,
        filePath: result.filePath,
        state: result.state,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal membaca file data aplikasi.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

async function handleSave(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const candidate =
      body &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      'state' in body
        ? (body as { state: unknown }).state
        : body;

    const normalized = normalizeStoreState(candidate);
    if (!normalized) {
      return NextResponse.json(
        { ok: false, error: 'Format data store tidak valid.' },
        { status: 400 }
      );
    }

    const filePath = await writeStoreToFile(normalized);
    return NextResponse.json({
      ok: true,
      filePath,
      savedAt: new Date().toISOString(),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal menyimpan data ke file lokal.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  return handleSave(request);
}

export async function POST(request: Request) {
  return handleSave(request);
}
