import { NextResponse } from 'next/server';
import type { RmeDateBasis } from '@/lib/rm-types';
import { getLocalCurrentMonthYear, getLocalTodayIso } from '@/lib/rm-calculations';
import { readSimrsSession } from '@/lib/simrs-config';
import {
  readSimrsRmeCache,
  readSimrsRmeTrendCache,
  writeSimrsRmeCache,
  writeSimrsRmeTrendCache,
} from '@/lib/simrs-cache';
import { pingSimrs, withSimrsConnection } from '@/lib/simrs-db';
import {
  pullRmeAuditRecapFromSimrs,
  pullRmeMonthlyTrendFromSimrs,
} from '@/lib/simrs-rme';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_KEY_RE = /^\d{4}-\d{2}$/;

function getDefaultMonthRange(): { startDate: string; endDate: string } {
  const { year, month } = getLocalCurrentMonthYear();
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const lastDay = new Date(year, month, 0).getDate();
  return {
    startDate: `${ym}-01`,
    endDate: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

function buildEmptyServiceSummary() {
  return {
    totalBerkas: 0,
    lengkapCount: 0,
    klpcmCount: 0,
    lengkapPct: 0,
    klpcmPct: 0,
    avgCompletenessPct: 0,
    filledDocsTotal: 0,
    mandatoryDocsTotal: 0,
    missingDocsTotal: 0,
    docsFilledPct: 0,
    docsMissingPct: 0,
  };
}

function buildEmptyOfflinePayload(
  startDate: string,
  endDate: string,
  dateBasis: RmeDateBasis
) {
  return {
    startDate,
    endDate,
    dateBasis,
    syncedAt: getLocalTodayIso(),
    offline: true,
    fromCache: false,
    kpis: {
      ...buildEmptyServiceSummary(),
      standarMutuTercapai: false,
      onTimeRate: null,
      avgReturnDays: null,
      byService: {
        ranap: buildEmptyServiceSummary(),
        rajal: buildEmptyServiceSummary(),
        igd: buildEmptyServiceSummary(),
      },
    },
    patients: [],
    byUnit: [],
    byDoctor: [],
    byDocument: [],
    byPenjamin: [],
    monthlyTrend: [],
  };
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const defaults = getDefaultMonthRange();
    const rawStart = url.searchParams.get('startDate') || defaults.startDate;
    const rawEnd = url.searchParams.get('endDate') || defaults.endDate;
    const startDate = ISO_DATE_RE.test(rawStart) ? rawStart : defaults.startDate;
    const endDate = ISO_DATE_RE.test(rawEnd) ? rawEnd : defaults.endDate;
    const orderedStart = startDate <= endDate ? startDate : endDate;
    const orderedEnd = startDate <= endDate ? endDate : startDate;

    const rawBasis = url.searchParams.get('dateBasis');
    const dateBasis: RmeDateBasis =
      rawBasis === 'tgl_masuk' ? 'tgl_masuk' : 'tgl_keluar';

    const rawTrendKeys = (url.searchParams.get('trendKeys') || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => PERIOD_KEY_RE.test(s))
      .slice(0, 12);
    const trendOnly = url.searchParams.get('trendOnly') === '1';

    const serveOfflineFromCache = async () => {
      if (trendOnly) {
        const cachedTrend = await readSimrsRmeTrendCache(rawTrendKeys);
        return NextResponse.json({
          ok: true,
          offline: true,
          fromCache: cachedTrend.length > 0,
          data: null,
          monthlyTrend: cachedTrend,
        });
      }

      const [cachedRecap, cachedTrend] = await Promise.all([
        readSimrsRmeCache(orderedStart, orderedEnd, dateBasis),
        rawTrendKeys.length > 0
          ? readSimrsRmeTrendCache(rawTrendKeys)
          : Promise.resolve([]),
      ]);

      if (cachedRecap) {
        return NextResponse.json({
          ok: true,
          offline: true,
          fromCache: true,
          data: {
            ...cachedRecap.payload,
            ...(cachedTrend.length > 0 ? { monthlyTrend: cachedTrend } : {}),
          },
          monthlyTrend: cachedTrend,
        });
      }

      return NextResponse.json({
        ok: true,
        offline: true,
        fromCache: false,
        data: buildEmptyOfflinePayload(orderedStart, orderedEnd, dateBasis),
        monthlyTrend: cachedTrend,
      });
    };

    const session = await readSimrsSession();
    const ping = await pingSimrs(session.mode, session.customXmlPath);

    if (!ping.connected) {
      return await serveOfflineFromCache();
    }

    try {
      const { result } = await withSimrsConnection(
        session.mode,
        session.customXmlPath,
        async (conn) => {
          if (trendOnly) {
            const monthlyTrend = await pullRmeMonthlyTrendFromSimrs(
              conn,
              rawTrendKeys
            );
            return { data: null, monthlyTrend };
          }
          const [recap, monthlyTrend] = await Promise.all([
            pullRmeAuditRecapFromSimrs(conn, orderedStart, orderedEnd, dateBasis),
            rawTrendKeys.length > 0
              ? pullRmeMonthlyTrendFromSimrs(conn, rawTrendKeys)
              : Promise.resolve(undefined),
          ]);
          return {
            data: {
              ...recap,
              ...(monthlyTrend ? { monthlyTrend } : {}),
            },
            monthlyTrend: monthlyTrend ?? [],
          };
        }
      );

      if (result.data) {
        await writeSimrsRmeCache(result.data).catch(() => {});
      }
      if (result.monthlyTrend && result.monthlyTrend.length > 0) {
        await writeSimrsRmeTrendCache(result.monthlyTrend).catch(() => {});
      }

      return NextResponse.json({
        ok: true,
        offline: false,
        fromCache: false,
        data: result.data,
        monthlyTrend: result.monthlyTrend,
      });
    } catch {
      // Fallback smoothly to cached snapshot if live SIMRS query fails transiently
      return await serveOfflineFromCache();
    }
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Gagal mengambil rekap kelengkapan RME dari SIMRS.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
