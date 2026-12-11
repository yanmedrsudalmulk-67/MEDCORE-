import { NextResponse } from 'next/server';
import {
  OPTIMUS_BASE_URL,
  OPTIMUS_UNIT_ID,
  buildOptimusIndicatorInputPayload,
  computeOptimusAchievement,
  normalizeOptimusBundle,
} from '@/lib/optimus-rm';
import { getLocalCurrentMonthYear } from '@/lib/rm-calculations';
import type { OptimusRekamMedisBundle } from '@/lib/rm-types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface OptimusAuthContext {
  cookieHeader: string;
  token: string | null;
}

interface RemoteIndicatorInputRow {
  id?: string;
  unit_id?: string;
  indicator_id?: string;
  input_date?: string;
  numerator_value?: number;
  denominator_value?: number;
  achievement_percentage?: number;
  notes?: string | Record<string, unknown> | null;
  created_at?: string;
}

function parsePeriodQuery(url: URL): { year: number; month: number; periodKey: string } {
  const cur = getLocalCurrentMonthYear();
  const parsedYear = Number(url.searchParams.get('year'));
  const year =
    Number.isFinite(parsedYear) && parsedYear > 1990 && parsedYear < 2100
      ? Math.floor(parsedYear)
      : cur.year;
  const parsedMonth = Number(url.searchParams.get('month'));
  const month =
    Number.isFinite(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? Math.floor(parsedMonth)
      : cur.month;
  const periodKey = `${year}-${String(month).padStart(2, '0')}`;
  return { year, month, periodKey };
}

function buildCookieHeader(headers: Headers): string {
  const hdrWithGetSetCookie = headers as Headers & {
    getSetCookie?: () => string[];
  };
  const setCookies =
    typeof hdrWithGetSetCookie.getSetCookie === 'function'
      ? hdrWithGetSetCookie.getSetCookie()
      : headers.get('set-cookie')
      ? [headers.get('set-cookie') as string]
      : [];

  return setCookies
    .map((c) => c.split(';')[0]?.trim())
    .filter(Boolean)
    .join('; ');
}

async function loginOptimus(): Promise<OptimusAuthContext> {
  const res = await fetch(`${OPTIMUS_BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'PIC_DATA_MUTU' }),
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    throw new Error(`Login OPTIMUS gagal (HTTP ${res.status}).`);
  }

  const cookieHeader = buildCookieHeader(res.headers);
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    token?: string | null;
    error?: string;
  };

  if (json.ok === false) {
    throw new Error(json.error || 'Otentikasi PIC_DATA_MUTU ke OPTIMUS ditolak.');
  }

  return {
    cookieHeader,
    token: typeof json.token === 'string' && json.token ? json.token : null,
  };
}

async function callOptimusDb<T = unknown>(
  auth: OptimusAuthContext,
  payload: Record<string, unknown>
): Promise<{ data?: T; count?: number; error?: string | null }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (auth.cookieHeader) {
    headers.Cookie = auth.cookieHeader;
  }
  if (auth.token) {
    headers.Authorization = `Bearer ${auth.token}`;
  }

  const res = await fetch(`${OPTIMUS_BASE_URL}/api/db`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });

  const json = (await res.json().catch(() => ({}))) as {
    data?: T;
    count?: number;
    error?: string | null;
  };

  if (!res.ok) {
    throw new Error(
      json.error || `Request OPTIMUS /api/db gagal (HTTP ${res.status}).`
    );
  }

  return json;
}

async function fetchOptimusUnitRows(
  auth: OptimusAuthContext
): Promise<RemoteIndicatorInputRow[]> {
  const filtered = await callOptimusDb<RemoteIndicatorInputRow[]>(auth, {
    action: 'select',
    table: 'indicator_inputs',
    filters: [{ column: 'unit_id', operator: 'eq', value: OPTIMUS_UNIT_ID }],
    order: { column: 'created_at', ascending: true },
  });

  if (!filtered.error && Array.isArray(filtered.data)) {
    return filtered.data;
  }

  const allRes = await callOptimusDb<RemoteIndicatorInputRow[]>(auth, {
    action: 'select',
    table: 'indicator_inputs',
    order: { column: 'created_at', ascending: true },
  });

  if (allRes.error) {
    throw new Error(allRes.error);
  }

  const rows = Array.isArray(allRes.data) ? allRes.data : [];
  return rows.filter(
    (r) => String(r.unit_id ?? '').trim().toLowerCase() === OPTIMUS_UNIT_ID.toLowerCase()
  );
}

function findMatchingMonthRow(
  rows: RemoteIndicatorInputRow[],
  periodKey: string
): RemoteIndicatorInputRow | null {
  const matching = rows.filter((row) => {
    const inputDate = String(row.input_date ?? '').slice(0, 7);
    const createdAt = String(row.created_at ?? '').slice(0, 7);
    return inputDate === periodKey || (!inputDate && createdAt === periodKey);
  });
  if (matching.length === 0) return null;
  return matching[matching.length - 1] ?? null;
}

function parseNotesToBundle(
  row: RemoteIndicatorInputRow,
  periodKey: string
): OptimusRekamMedisBundle {
  let parsedNotes: Record<string, unknown> = {};
  if (typeof row.notes === 'string' && row.notes.trim()) {
    try {
      const candidate = JSON.parse(row.notes) as unknown;
      if (candidate && typeof candidate === 'object') {
        parsedNotes = candidate as Record<string, unknown>;
      }
    } catch {
      parsedNotes = { keterangan: row.notes };
    }
  } else if (row.notes && typeof row.notes === 'object') {
    parsedNotes = row.notes;
  }

  const details =
    parsedNotes.rekam_medis_details &&
    typeof parsedNotes.rekam_medis_details === 'object'
      ? (parsedNotes.rekam_medis_details as Record<string, unknown>)
      : {};

  return normalizeOptimusBundle(periodKey, {
    ...details,
    keterangan:
      typeof parsedNotes.keterangan === 'string' ? parsedNotes.keterangan : '',
    remoteRecordId: typeof row.id === 'string' ? row.id : undefined,
    lastPulledAt: new Date().toISOString(),
  });
}

export async function GET(request: Request) {
  try {
    const { year, month, periodKey } = parsePeriodQuery(new URL(request.url));
    const auth = await loginOptimus();
    const rows = await fetchOptimusUnitRows(auth);
    const matched = findMatchingMonthRow(rows, periodKey);

    if (!matched) {
      return NextResponse.json({
        ok: true,
        found: false,
        periodKey,
        year,
        month,
        recordId: null,
        bundle: null,
      });
    }

    const bundle = parseNotesToBundle(matched, periodKey);
    const computed = computeOptimusAchievement(bundle);

    return NextResponse.json({
      ok: true,
      found: true,
      periodKey,
      year,
      month,
      recordId: matched.id ?? null,
      inputDate: matched.input_date ?? null,
      numerator: Number(matched.numerator_value ?? computed.numerator),
      denominator: Number(matched.denominator_value ?? computed.denominator),
      percentage: Number(matched.achievement_percentage ?? computed.percentage),
      bundle,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal menarik data mutu Rekam Medis dari server OPTIMUS.';
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      year?: number;
      month?: number;
      bundle?: unknown;
    };

    const cur = getLocalCurrentMonthYear();
    const year =
      typeof body.year === 'number' && body.year > 1990 && body.year < 2100
        ? Math.floor(body.year)
        : cur.year;
    const month =
      typeof body.month === 'number' && body.month >= 1 && body.month <= 12
        ? Math.floor(body.month)
        : cur.month;
    const periodKey = `${year}-${String(month).padStart(2, '0')}`;

    const bundle = normalizeOptimusBundle(periodKey, body.bundle);
    const auth = await loginOptimus();
    const existingRows = await fetchOptimusUnitRows(auth);
    const existingMonthRow = findMatchingMonthRow(existingRows, periodKey);

    const targetExistingId =
      existingMonthRow?.id ||
      (bundle.remoteRecordId &&
      existingRows.some((r) => r.id === bundle.remoteRecordId)
        ? bundle.remoteRecordId
        : undefined);

    const payload = buildOptimusIndicatorInputPayload({
      year,
      month,
      bundle,
      existingId: targetExistingId,
    });

    let action: 'update' | 'insert' = 'insert';
    let savedId = payload.id;

    if (targetExistingId) {
      const updateRes = await callOptimusDb<RemoteIndicatorInputRow[]>(auth, {
        action: 'update',
        table: 'indicator_inputs',
        records: payload,
        data: payload,
        filters: [{ column: 'id', operator: 'eq', value: targetExistingId }],
      });

      if (!updateRes.error) {
        action = 'update';
        savedId = targetExistingId;
      } else {
        const insertRes = await callOptimusDb<RemoteIndicatorInputRow[]>(auth, {
          action: 'insert',
          table: 'indicator_inputs',
          records: payload,
          data: payload,
        });
        if (insertRes.error) {
          throw new Error(insertRes.error);
        }
        action = 'insert';
        if (Array.isArray(insertRes.data) && insertRes.data[0]?.id) {
          savedId = String(insertRes.data[0].id);
        }
      }
    } else {
      const insertRes = await callOptimusDb<RemoteIndicatorInputRow[]>(auth, {
        action: 'insert',
        table: 'indicator_inputs',
        records: payload,
        data: payload,
      });
      if (insertRes.error) {
        throw new Error(insertRes.error);
      }
      action = 'insert';
      if (Array.isArray(insertRes.data) && insertRes.data[0]?.id) {
        savedId = String(insertRes.data[0].id);
      }
    }

    return NextResponse.json({
      ok: true,
      action,
      recordId: savedId,
      periodKey,
      inputDate: payload.input_date,
      numerator: payload.numerator_value,
      denominator: payload.denominator_value,
      percentage: payload.achievement_percentage,
      pushedAt: new Date().toISOString(),
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal mengirim data mutu Rekam Medis ke server OPTIMUS.';
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
