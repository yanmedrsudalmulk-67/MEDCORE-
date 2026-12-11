import { NextResponse } from 'next/server';
import type {
  CensusReportPeriodSelection,
  DailyCensusEntry,
  DailyCensusSheet,
  SimrsPendingMutation,
} from '@/lib/rm-types';
import {
  clampKlpcmDateRange,
  formatPeriodKey,
  getCensusReportPeriodMeta,
  getLocalTodayIso,
  syncSheetToDailyCensusEntry,
} from '@/lib/rm-calculations';
import { mergeSimrsOptimusBundle } from '@/lib/optimus-rm';
import { readStoreFromFile, writeStoreToFile } from '@/lib/rm-file-store';
import {
  decryptSessionPassword,
  readSimrsOutbox,
  readSimrsSession,
  writeSimrsOutbox,
  writeSimrsSession,
} from '@/lib/simrs-config';
import {
  authenticateSimrsUser,
  buildSimrsSyncStatus,
  pingSimrs,
  withSimrsConnection,
} from '@/lib/simrs-db';
import {
  mergeSimrsAssemblingRecords,
  mergeSimrsCensusSheet,
  mergeSimrsExpeditionRows,
  mergeSimrsVisitReports,
} from '@/lib/simrs-mapping';
import {
  applySimrsMutation,
  pullAssemblingRecordsFromSimrs,
  pullDailyCensusSheetsFromSimrs,
  pullExpeditionRowsFromSimrs,
  pullOptimusRanapQualityFromSimrs,
  pullPeriodCensusFromSimrs,
  pullTopDiseasesFromSimrs,
  pullVisitReportsFromSimrs,
} from '@/lib/simrs-sync';
import { pullRmeAuditRecapFromSimrs } from '@/lib/simrs-rme';
import {
  writeSimrsRmeCache,
  writeSimrsTopDiseasesCache,
} from '@/lib/simrs-cache';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface SyncRequestBody {
  scope?: 'full' | 'visit';
  date?: string;
  reportPeriod?: CensusReportPeriodSelection;
  visitMonth?: number;
  visitYear?: number;
  cityYear?: number;
  klpcmStartDate?: string;
  klpcmEndDate?: string;
  optimusYear?: number;
  optimusMonth?: number;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as SyncRequestBody;
    let session = await readSimrsSession();
    const ping = await pingSimrs(session.mode, session.customXmlPath);

    if (!ping.connected) {
      const storeResult = await readStoreFromFile();
      const status = await buildSimrsSyncStatus(session, ping);
      return NextResponse.json({
        ok: true,
        offline: true,
        flushedOutboxCount: 0,
        status,
        state: storeResult.state,
      });
    }

    if (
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
              'Siti Hindun, S.Tr',
            lastError: undefined,
          }));
        } catch {
          // Proceed with direct LAN connection using configured D00320 session
        }
      }
    }

    const todayIso = getLocalTodayIso();
    const targetDate =
      body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : todayIso;
    const visitYear =
      body.visitYear && body.visitYear > 1990
        ? body.visitYear
        : Number(targetDate.slice(0, 4));
    const visitMonth =
      body.visitMonth && body.visitMonth >= 1 && body.visitMonth <= 12
        ? body.visitMonth
        : Number(targetDate.slice(5, 7));
    const cityYear =
      body.cityYear && body.cityYear > 1990 ? body.cityYear : visitYear;
    const optimusYear =
      body.optimusYear && body.optimusYear > 1990 ? body.optimusYear : visitYear;
    const optimusMonth =
      body.optimusMonth && body.optimusMonth >= 1 && body.optimusMonth <= 12
        ? body.optimusMonth
        : visitMonth;
    const optimusPeriodKey = formatPeriodKey(optimusYear, optimusMonth);

    const assemblingPeriodMeta = getCensusReportPeriodMeta(
      body.reportPeriod ?? {
        type: 'bulanan',
        year: Number(targetDate.slice(0, 4)) || visitYear,
        month: Number(targetDate.slice(5, 7)) || visitMonth,
        quarter: 1,
        semester: 1,
      }
    );
    const clampedKlpcmRange = clampKlpcmDateRange(
      body.klpcmStartDate && /^\d{4}-\d{2}-\d{2}$/.test(body.klpcmStartDate)
        ? body.klpcmStartDate
        : assemblingPeriodMeta.startDate,
      body.klpcmEndDate && /^\d{4}-\d{2}-\d{2}$/.test(body.klpcmEndDate)
        ? body.klpcmEndDate
        : assemblingPeriodMeta.endDate,
      31
    );
    const assemblingStart = clampedKlpcmRange.startDate;
    const assemblingEnd = clampedKlpcmRange.endDate;

    const currentOutbox = await readSimrsOutbox();
    const storeResult = await readStoreFromFile();
    const currentState = storeResult.state;
    const actorName =
      session.officerName ||
      currentState.staff.find((s) => s.id === currentState.activeStaffId)?.nama ||
      'SIMRS Khanza';

    let flushedOutboxCount = 0;
    const remainingOutbox: SimrsPendingMutation[] = [];
    const wardBedMap = new Map<string, number>(
      currentState.wards.map((w) => [w.id, w.jumlahTT])
    );

    const isVisitOnlyScope = body.scope === 'visit';
    const { result: pulled } = await withSimrsConnection(
      session.mode,
      session.customXmlPath,
      async (conn) => {
        // 1. Flush queued two-way write-backs first so SIMRS reflects offline changes before pull
        for (const item of currentOutbox) {
          try {
            await applySimrsMutation(conn, item);
            flushedOutboxCount += 1;
          } catch (err) {
            remainingOutbox.push({
              ...item,
              attempts: item.attempts + 1,
              lastError: err instanceof Error ? err.message : 'Gagal kirim',
            });
          }
        }

        if (isVisitOnlyScope) {
          const visitReports = await pullVisitReportsFromSimrs(
            conn,
            visitMonth,
            visitYear,
            cityYear
          );
          return {
            dailySheets: [] as DailyCensusSheet[],
            periodData: null as {
              sheets: DailyCensusSheet[];
              entries: DailyCensusEntry[];
            } | null,
            expeditionRows: [] as typeof currentState.expeditionRows,
            visitReports,
            assemblingRecords: [] as typeof currentState.records,
            optimusQuality: null,
          };
        }

        const [
          dailySheets,
          periodData,
          expeditionRows,
          visitReports,
          assemblingRecords,
          optimusQuality,
          rmeRecapCache,
          topDiseasesCache,
        ] = await Promise.all([
          pullDailyCensusSheetsFromSimrs(conn, targetDate, wardBedMap),
          body.reportPeriod
            ? pullPeriodCensusFromSimrs(
                conn,
                body.reportPeriod,
                actorName,
                wardBedMap
              )
            : Promise.resolve(null),
          pullExpeditionRowsFromSimrs(conn, targetDate),
          pullVisitReportsFromSimrs(conn, visitMonth, visitYear, cityYear),
          pullAssemblingRecordsFromSimrs(
            conn,
            assemblingStart,
            assemblingEnd,
            currentState.doctors,
            actorName
          ),
          pullOptimusRanapQualityFromSimrs(
            conn,
            optimusYear,
            optimusMonth,
            currentState.doctors
          ),
          pullRmeAuditRecapFromSimrs(
            conn,
            assemblingStart,
            assemblingEnd,
            'tgl_keluar'
          ).catch(() => null),
          pullTopDiseasesFromSimrs(
            conn,
            assemblingPeriodMeta.startDate,
            assemblingPeriodMeta.endDate,
            assemblingPeriodMeta.label
          ).catch(() => null),
        ]);

        return {
          dailySheets,
          periodData,
          expeditionRows,
          visitReports,
          assemblingRecords,
          optimusQuality,
          rmeRecapCache,
          topDiseasesCache,
        };
      }
    );

    await writeSimrsOutbox(remainingOutbox);

    if (isVisitOnlyScope) {
      const nextState = {
        ...currentState,
        visitReports: mergeSimrsVisitReports(
          currentState.visitReports,
          pulled.visitReports,
          {
            manualVisitReportRowKeys: currentState.manualVisitReportRowKeys,
            manualCityVisitKeys: currentState.manualCityVisitKeys,
          }
        ),
      };

      await writeStoreToFile(nextState);
      const updatedSession = await writeSimrsSession((prev) => ({
        ...prev,
        lastSyncAt: new Date().toISOString(),
        lastError: undefined,
      }));
      const status = await buildSimrsSyncStatus(updatedSession, ping);
      return NextResponse.json({
        ok: true,
        offline: false,
        flushedOutboxCount,
        syncedDate: targetDate,
        status,
        state: nextState,
      });
    }

    // Merge incoming sheets (both targetDate & optional period sheets) with local hybrid overrides
    const sheetByKey = new Map<string, DailyCensusSheet>();
    for (const s of currentState.censusSheets) {
      sheetByKey.set(`${s.ruangId}::${s.tanggal}`, s);
    }
    const censusByKey = new Map<string, DailyCensusEntry>();
    for (const c of currentState.census) {
      censusByKey.set(`${c.ruangId}::${c.tanggal}`, c);
    }

    const incomingSheets: DailyCensusSheet[] = [
      ...(pulled.periodData?.sheets ?? []),
      ...pulled.dailySheets,
    ];

    for (const inc of incomingSheets) {
      const key = `${inc.ruangId}::${inc.tanggal}`;
      const merged = mergeSimrsCensusSheet(sheetByKey.get(key), inc);
      sheetByKey.set(key, merged);
      censusByKey.set(key, syncSheetToDailyCensusEntry(merged, actorName));
    }

    const mergedExpeditionRows = mergeSimrsExpeditionRows(
      currentState.expeditionRows,
      targetDate,
      pulled.expeditionRows
    );

    const mergedRecords = mergeSimrsAssemblingRecords(
      currentState.records,
      pulled.assemblingRecords,
      {
        windowStart: assemblingStart,
        windowEnd: assemblingEnd,
        deletedNoRawat: currentState.deletedSimrsNoRawat,
      }
    );

    const nextState = {
      ...currentState,
      records: mergedRecords,
      censusSheets: Array.from(sheetByKey.values()),
      census: Array.from(censusByKey.values()),
      expeditionRows: mergedExpeditionRows,
      visitReports: mergeSimrsVisitReports(
        currentState.visitReports,
        pulled.visitReports,
        {
          manualVisitReportRowKeys: currentState.manualVisitReportRowKeys,
          manualCityVisitKeys: currentState.manualCityVisitKeys,
        }
      ),
      optimusBundles: {
        ...(currentState.optimusBundles ?? {}),
        [optimusPeriodKey]: mergeSimrsOptimusBundle(
          currentState.optimusBundles?.[optimusPeriodKey],
          pulled.optimusQuality!
        ),
      },
    };

    await writeStoreToFile(nextState);
    if (pulled.rmeRecapCache) {
      await writeSimrsRmeCache(pulled.rmeRecapCache).catch(() => {});
    }
    if (pulled.topDiseasesCache) {
      await writeSimrsTopDiseasesCache(pulled.topDiseasesCache).catch(() => {});
    }
    const updatedSession = await writeSimrsSession((prev) => ({
      ...prev,
      lastSyncAt: new Date().toISOString(),
      lastError: undefined,
    }));

    const status = await buildSimrsSyncStatus(updatedSession, ping);
    return NextResponse.json({
      ok: true,
      offline: false,
      flushedOutboxCount,
      syncedDate: targetDate,
      status,
      state: nextState,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal melakukan sinkronisasi SIMRS.';
    const session = await writeSimrsSession((prev) => ({
      ...prev,
      lastError: message,
    }));
    const status = await buildSimrsSyncStatus(session);
    return NextResponse.json(
      { ok: false, offline: !status.connected, error: message, status },
      { status: 500 }
    );
  }
}
