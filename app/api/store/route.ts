import { NextResponse } from 'next/server';
import {
  normalizeStoreState,
  patchStoreManualNotes,
  readStoreFromFile,
  writeStoreToFile,
  type StoreManualNotesPatch,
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

function sanitizeManualNotePatchMap(
  raw: unknown
): Record<string, string | null> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const out: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    if (!key) continue;
    if (v === null) {
      out[key] = null;
    } else if (typeof v === 'string') {
      out[key] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { ok: false, error: 'Format patch tidak valid.' },
        { status: 400 }
      );
    }

    const patch: StoreManualNotesPatch = {
      deceasedJamMeninggal: sanitizeManualNotePatchMap(body.deceasedJamMeninggal),
      deceasedKeterangan: sanitizeManualNotePatchMap(body.deceasedKeterangan),
      ktpKkKeterangan: sanitizeManualNotePatchMap(body.ktpKkKeterangan),
    };

    if (
      !patch.deceasedJamMeninggal &&
      !patch.deceasedKeterangan &&
      !patch.ktpKkKeterangan
    ) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        savedAt: new Date().toISOString(),
      });
    }

    const filePath = await patchStoreManualNotes(patch);
    return NextResponse.json({
      ok: true,
      filePath,
      savedAt: new Date().toISOString(),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal menyimpan catatan manual.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
