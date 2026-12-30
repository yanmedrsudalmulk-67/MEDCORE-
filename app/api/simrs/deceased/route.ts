import { NextResponse } from 'next/server';
import {
  getCensusReportPeriodMeta,
  getLocalCurrentMonthYear,
} from '@/lib/rm-calculations';
import {
  readSimrsDeceasedCache,
  writeSimrsDeceasedCache,
} from '@/lib/simrs-cache';
import { readSimrsSession } from '@/lib/simrs-config';
import { pingSimrs, withSimrsConnection } from '@/lib/simrs-db';
import { pullDeceasedPatientsFromSimrs } from '@/lib/simrs-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function parseMonthYearParams(url: URL): { year: number; month: number } {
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

  return { year, month };
}

export async function GET(request: Request) {
  try {
    const { year, month } = parseMonthYearParams(new URL(request.url));
    const meta = getCensusReportPeriodMeta({
      type: 'bulanan',
      year,
      month,
      quarter: 1,
      semester: 1,
    });
    const session = await readSimrsSession();
    const ping = await pingSimrs(session.mode, session.customXmlPath);

    if (ping.connected) {
      try {
        const { result } = await withSimrsConnection(
          session.mode,
          session.customXmlPath,
          (conn) =>
            pullDeceasedPatientsFromSimrs(
              conn,
              meta.startDate,
              meta.endDate,
              meta.label
            )
        );
        await writeSimrsDeceasedCache(result).catch(() => {});
        return NextResponse.json({
          ok: true,
          offline: false,
          data: result,
        });
      } catch {
        // Fallback to cached snapshot below if live query fails
      }
    }

    const cached = await readSimrsDeceasedCache(meta.startDate, meta.endDate);
    if (cached) {
      return NextResponse.json({
        ok: true,
        offline: true,
        fromCache: true,
        data: cached.payload,
      });
    }

    return NextResponse.json({
      ok: true,
      offline: !ping.connected,
      fromCache: false,
      data: {
        startDate: meta.startDate,
        endDate: meta.endDate,
        periodLabel: meta.label,
        source: 'cache',
        offline: true,
        fromCache: false,
        generatedAt: new Date().toISOString(),
        rows: [],
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Gagal memuat laporan Data Pasien Meninggal dari SIMRS.',
      },
      { status: 500 }
    );
  }
}
