import { NextResponse } from 'next/server';
import {
  calculateTopDiseasesFromLocalRecords,
  getCensusReportPeriodMeta,
  getLocalCurrentMonthYear,
} from '@/lib/rm-calculations';
import { readStoreFromFile } from '@/lib/rm-file-store';
import type { CensusReportPeriodSelection, CensusReportPeriodType } from '@/lib/rm-types';
import { readSimrsSession } from '@/lib/simrs-config';
import {
  readSimrsTopDiseasesCache,
  writeSimrsTopDiseasesCache,
} from '@/lib/simrs-cache';
import { pingSimrs, withSimrsConnection } from '@/lib/simrs-db';
import { pullTopDiseasesFromSimrs } from '@/lib/simrs-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function parsePeriodSelection(url: URL): CensusReportPeriodSelection {
  const { year: curYear, month: curMonth } = getLocalCurrentMonthYear();
  const rawType = url.searchParams.get('type');
  const type: CensusReportPeriodType =
    rawType === 'triwulan' ||
    rawType === 'semester' ||
    rawType === 'tahunan'
      ? rawType
      : 'bulanan';

  const parsedYear = Number(url.searchParams.get('year'));
  const year =
    Number.isFinite(parsedYear) && parsedYear > 1990 && parsedYear < 2100
      ? Math.floor(parsedYear)
      : curYear;

  const parsedMonth = Number(url.searchParams.get('month'));
  const month =
    Number.isFinite(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? Math.floor(parsedMonth)
      : curMonth;

  const parsedQuarter = Number(url.searchParams.get('quarter'));
  const quarter = (
    parsedQuarter === 1 ||
    parsedQuarter === 2 ||
    parsedQuarter === 3 ||
    parsedQuarter === 4
      ? parsedQuarter
      : Math.ceil(curMonth / 3)
  ) as 1 | 2 | 3 | 4;

  const parsedSemester = Number(url.searchParams.get('semester'));
  const semester = (
    parsedSemester === 1 || parsedSemester === 2
      ? parsedSemester
      : curMonth <= 6
      ? 1
      : 2
  ) as 1 | 2;

  return { type, year, month, quarter, semester };
}

export async function GET(request: Request) {
  try {
    const selection = parsePeriodSelection(new URL(request.url));
    const meta = getCensusReportPeriodMeta(selection);
    const session = await readSimrsSession();
    const ping = await pingSimrs(session.mode, session.customXmlPath);

    if (ping.connected) {
      try {
        const { result } = await withSimrsConnection(
          session.mode,
          session.customXmlPath,
          (conn) =>
            pullTopDiseasesFromSimrs(
              conn,
              meta.startDate,
              meta.endDate,
              meta.label
            )
        );
        await writeSimrsTopDiseasesCache(result).catch(() => {});
        return NextResponse.json({
          ok: true,
          offline: false,
          data: result,
        });
      } catch {
        // Fallback smoothly to SIMRS snapshot cache / local records below if SIMRS query fails
      }
    }

    const cachedSimrs = await readSimrsTopDiseasesCache(
      meta.startDate,
      meta.endDate
    );
    if (cachedSimrs) {
      return NextResponse.json({
        ok: true,
        offline: true,
        fromCache: true,
        data: cachedSimrs.payload,
      });
    }

    const storeResult = await readStoreFromFile();
    const fallbackData = calculateTopDiseasesFromLocalRecords(
      storeResult.state.records,
      storeResult.state.censusSheets,
      meta.startDate,
      meta.endDate,
      meta.label
    );

    return NextResponse.json({
      ok: true,
      offline: true,
      fromCache: false,
      data: {
        ...fallbackData,
        offline: true,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal memuat laporan 10 besar penyakit.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
