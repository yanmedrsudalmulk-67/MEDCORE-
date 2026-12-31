'use client';

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  BedDouble,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  ListChecks,
  Send,
  Stethoscope,
  WifiOff,
} from 'lucide-react';
import KineticKpiCards from '@/components/KineticKpiCards';
import {
  consolidateWardsForReporting,
  getRecordServiceLabel,
  type ActiveTab,
  type CensusReportPeriodSelection,
  type DailyCensusEntry,
  type DailyCensusSheet,
  type HospitalVisitReportsData,
  type MedicalRecordFile,
  type OutpatientExpeditionRow,
  type RmeAuditRecapPayload,
  type RmeMonthlyTrendPoint,
  type SensusSubTab,
  type SimrsSyncStatus,
  type WardMaster,
} from '@/lib/rm-types';
import {
  SITI_HINDUN_OUTLINE_IMAGE,
  SITI_HINDUN_POPOUT_IMAGE,
} from '@/lib/rm-assets';
import {
  MONTH_NAMES_ID,
  MONTH_SHORT_NAMES_ID,
  aggregateKlpcmByTupoksi,
  aggregateKlpcmByUnit,
  calculateAssemblingKPIs,
  calculateDashboardHospitalIndicators,
  calculateDashboardPeriodServiceSnapshot,
  calculateDashboardPeriodicTrend,
  calculateTodayHospitalSnapshot,
  calculateWardOccupancySnapshot,
  filterRecordsByDateRange,
  formatIndonesianDate,
  formatPeriodKey,
  getAvailablePeriodKeys,
  getCensusReportPeriodMeta,
  getLocalCurrentMonthYear,
  getLocalTodayIso,
  isReturnOnTime,
  type DashboardTrendPeriodType,
  type LiveBedOccupancyPayload,
} from '@/lib/rm-calculations';

interface OverviewViewProps {
  records: MedicalRecordFile[];
  census: DailyCensusEntry[];
  censusSheets: DailyCensusSheet[];
  expeditionRows: OutpatientExpeditionRow[];
  visitReports?: HospitalVisitReportsData;
  wards: WardMaster[];
  simrsStatus?: SimrsSyncStatus;
  rmeRecap?: RmeAuditRecapPayload | null;
  onRmeRecapLoaded?: (recap: RmeAuditRecapPayload) => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onNavigateSensusSubTab?: (subTab: SensusSubTab) => void;
  onTrendPeriodChange?: (period: CensusReportPeriodSelection) => void;
}

function getRealtimeGreeting(hour: number): string {
  if (hour >= 4 && hour < 11) return 'selamat pagi';
  if (hour >= 11 && hour < 15) return 'selamat siang';
  if (hour >= 15 && hour < 18) return 'selamat sore';
  return 'selamat malam';
}

function subscribeGreetingClock(callback: () => void): () => void {
  const id = window.setInterval(callback, 30_000);
  return () => window.clearInterval(id);
}

function getGreetingClientSnapshot(): string {
  return getRealtimeGreeting(new Date().getHours());
}

function getGreetingServerSnapshot(): string {
  return 'selamat bertugas';
}

export default function OverviewView({
  records,
  census,
  censusSheets,
  expeditionRows,
  visitReports,
  wards,
  simrsStatus,
  rmeRecap = null,
  onRmeRecapLoaded,
  onNavigateTab,
  onNavigateSensusSubTab,
  onTrendPeriodChange,
}: OverviewViewProps) {
  const currentMonthYear = useMemo(() => getLocalCurrentMonthYear(), []);
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const yearOptions = useMemo(() => {
    const y = currentMonthYear.year;
    return [y - 2, y - 1, y, y + 1, y + 2];
  }, [currentMonthYear.year]);

  const greeting = useSyncExternalStore(
    subscribeGreetingClock,
    getGreetingClientSnapshot,
    getGreetingServerSnapshot
  );

  const [periodType, setPeriodType] =
    useState<CensusReportPeriodSelection['type']>('bulanan');
  const [selectedYear, setSelectedYear] = useState<number>(
    () => getLocalCurrentMonthYear().year
  );
  const [selectedMonth, setSelectedMonth] = useState<number>(
    () => getLocalCurrentMonthYear().month
  );
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(
    () =>
      (Math.ceil(getLocalCurrentMonthYear().month / 3) as 1 | 2 | 3 | 4) || 4
  );
  const [selectedSemester, setSelectedSemester] = useState<1 | 2>(() =>
    getLocalCurrentMonthYear().month <= 6 ? 1 : 2
  );
  const [pickerTab, setPickerTab] =
    useState<CensusReportPeriodSelection['type']>('bulanan');
  const [pickerYear, setPickerYear] = useState<number>(
    () => getLocalCurrentMonthYear().year
  );
  const [periodOpen, setPeriodOpen] = useState<boolean>(false);
  const [periodIconTick, setPeriodIconTick] = useState<number>(0);
  const periodRef = useRef<HTMLDivElement>(null);

  const [trendType, setTrendType] =
    useState<DashboardTrendPeriodType>('semester');
  const [trendYear, setTrendYear] = useState<number>(
    () => getLocalCurrentMonthYear().year
  );
  const [trendQuarter, setTrendQuarter] = useState<1 | 2 | 3 | 4>(
    () =>
      (Math.ceil(getLocalCurrentMonthYear().month / 3) as 1 | 2 | 3 | 4) || 4
  );
  const [trendSemester, setTrendSemester] = useState<1 | 2>(() =>
    getLocalCurrentMonthYear().month <= 6 ? 1 : 2
  );
  const didMountSyncRef = useRef(false);
  const lastSyncedPeriodKeyRef = useRef<string>('');

  const [localRmeRecap, setLocalRmeRecap] = useState<RmeAuditRecapPayload | null>(
    null
  );
  const [simrsRmeTrendMap, setSimrsRmeTrendMap] = useState<
    Record<string, RmeMonthlyTrendPoint>
  >({});
  const [liveOccupancy, setLiveOccupancy] =
    useState<LiveBedOccupancyPayload | null>(null);

  const activePeriodSelection = useMemo<CensusReportPeriodSelection>(
    () => ({
      type: periodType,
      year: selectedYear,
      month: selectedMonth,
      quarter: selectedQuarter,
      semester: selectedSemester,
    }),
    [periodType, selectedYear, selectedMonth, selectedQuarter, selectedSemester]
  );

  const activePeriodMeta = useMemo(
    () => getCensusReportPeriodMeta(activePeriodSelection),
    [activePeriodSelection]
  );

  const isCurrentMonthPeriod =
    periodType === 'bulanan' &&
    selectedYear === currentMonthYear.year &&
    selectedMonth === currentMonthYear.month;

  const periodTriggerLabel = isCurrentMonthPeriod
    ? `${Number(todayIso.slice(8, 10))} ${activePeriodMeta.shortLabel}`
    : activePeriodMeta.shortLabel;

  const activePeriodLabel = activePeriodMeta.label;

  // Automatically fetch live SIMRS RME audit recap whenever the active Dashboard period changes
  useEffect(() => {
    let cancelled = false;
    async function loadDashboardRmeRecap() {
      try {
        const qs = new URLSearchParams({
          startDate: activePeriodMeta.startDate,
          endDate: activePeriodMeta.endDate,
          dateBasis: 'tgl_keluar',
        });
        const res = await fetch(`/api/simrs/rme?${qs.toString()}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          offline?: boolean;
          data?: RmeAuditRecapPayload;
        };
        if (
          cancelled ||
          !json.ok ||
          !json.data ||
          json.data.kpis.totalBerkas === 0 ||
          json.data.cacheFallbackFromPeriod
        ) {
          return;
        }
        setLocalRmeRecap(json.data);
        onRmeRecapLoaded?.(json.data);
      } catch {
        // Keep current cached RME recap silently if offline
      }
    }
    void loadDashboardRmeRecap();
    return () => {
      cancelled = true;
    };
  }, [activePeriodMeta.startDate, activePeriodMeta.endDate, onRmeRecapLoaded]);

  // Automatically fetch live SIMRS monthly RME trend points for the selected Trend Chart window
  const trendPeriodKeysCsv = useMemo(() => {
    const months =
      trendType === 'triwulan'
        ? [(trendQuarter - 1) * 3 + 1, (trendQuarter - 1) * 3 + 2, (trendQuarter - 1) * 3 + 3]
        : trendType === 'semester'
          ? trendSemester === 1
            ? [1, 2, 3, 4, 5, 6]
            : [7, 8, 9, 10, 11, 12]
          : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    return months.map((m) => formatPeriodKey(trendYear, m)).join(',');
  }, [trendType, trendYear, trendQuarter, trendSemester]);

  useEffect(() => {
    let cancelled = false;
    async function loadDashboardRmeTrend() {
      try {
        const qs = new URLSearchParams({
          trendOnly: '1',
          trendKeys: trendPeriodKeysCsv,
        });
        const res = await fetch(`/api/simrs/rme?${qs.toString()}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          offline?: boolean;
          monthlyTrend?: RmeMonthlyTrendPoint[];
        };
        if (
          cancelled ||
          !json.ok ||
          !Array.isArray(json.monthlyTrend) ||
          json.monthlyTrend.length === 0
        ) {
          return;
        }
        const nextMap: Record<string, RmeMonthlyTrendPoint> = {};
        for (const pt of json.monthlyTrend) {
          nextMap[pt.periodKey] = pt;
        }
        setSimrsRmeTrendMap(nextMap);
      } catch {
        // Fallback silently to local trend points
      }
    }
    void loadDashboardRmeTrend();
    return () => {
      cancelled = true;
    };
  }, [trendPeriodKeysCsv]);

  useEffect(() => {
    if (!didMountSyncRef.current) {
      didMountSyncRef.current = true;
      lastSyncedPeriodKeyRef.current = `${periodType}:${selectedYear}:${selectedMonth}:${selectedQuarter}:${selectedSemester}`;
      return;
    }
    const key = `${periodType}:${selectedYear}:${selectedMonth}:${selectedQuarter}:${selectedSemester}`;
    if (lastSyncedPeriodKeyRef.current === key) return;
    lastSyncedPeriodKeyRef.current = key;
    onTrendPeriodChange?.(activePeriodSelection);
  }, [
    periodType,
    selectedYear,
    selectedMonth,
    selectedQuarter,
    selectedSemester,
    activePeriodSelection,
    onTrendPeriodChange,
  ]);

  useEffect(() => {
    if (!didMountSyncRef.current) return;
    const key = `trend:${trendType}:${trendYear}:${trendQuarter}:${trendSemester}`;
    if (lastSyncedPeriodKeyRef.current === key) return;
    lastSyncedPeriodKeyRef.current = key;
    onTrendPeriodChange?.({
      type: trendType,
      year: trendYear,
      month: 1,
      quarter: trendQuarter,
      semester: trendSemester,
    });
  }, [trendType, trendYear, trendQuarter, trendSemester, onTrendPeriodChange]);

  function applyGlobalPeriod(next: {
    type: CensusReportPeriodSelection['type'];
    year: number;
    month?: number;
    quarter?: 1 | 2 | 3 | 4;
    semester?: 1 | 2;
  }) {
    const nextMonth = next.month ?? selectedMonth;
    const nextQuarter =
      next.quarter ??
      ((Math.ceil(nextMonth / 3) as 1 | 2 | 3 | 4) || selectedQuarter);
    const nextSemester =
      next.semester ?? (nextMonth <= 6 ? 1 : 2);

    setPeriodType(next.type);
    setSelectedYear(next.year);
    if (next.month !== undefined) setSelectedMonth(next.month);
    setSelectedQuarter(nextQuarter);
    setSelectedSemester(nextSemester);

    // Sync the trend chart to match the selected global dashboard period
    setTrendYear(next.year);
    if (next.type === 'triwulan') {
      setTrendType('triwulan');
      setTrendQuarter(nextQuarter);
    } else if (next.type === 'semester') {
      setTrendType('semester');
      setTrendSemester(nextSemester);
    } else if (next.type === 'tahunan') {
      setTrendType('tahunan');
    } else {
      setTrendType('semester');
      setTrendSemester(nextMonth <= 6 ? 1 : 2);
    }
    setPeriodOpen(false);
  }

  const triggerPeriodIconMotion = () => {
    setPeriodIconTick((prev) => prev + 1);
  };
  const periodIconPhase: 'a' | 'b' | undefined =
    periodIconTick === 0 ? undefined : periodIconTick % 2 === 1 ? 'a' : 'b';

  useEffect(() => {
    if (!periodOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (periodRef.current && !periodRef.current.contains(event.target as Node)) {
        setPeriodOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setPeriodOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [periodOpen]);

  const availablePeriodSet = useMemo(
    () => new Set(getAvailablePeriodKeys(records, census)),
    [records, census]
  );

  const periodRecords = useMemo(
    () =>
      filterRecordsByDateRange(
        records,
        activePeriodMeta.startDate,
        activePeriodMeta.endDate
      ),
    [records, activePeriodMeta.startDate, activePeriodMeta.endDate]
  );

  const kpis = useMemo(
    () => calculateAssemblingKPIs(periodRecords),
    [periodRecords]
  );

  const indicators = useMemo(
    () =>
      calculateDashboardHospitalIndicators(
        census,
        censusSheets,
        wards,
        activePeriodSelection,
        todayIso
      ),
    [census, censusSheets, wards, activePeriodSelection, todayIso]
  );

  const todaySnapshot = useMemo(
    () =>
      calculateTodayHospitalSnapshot({
        todayIso,
        censusSheets,
        wards,
        expeditionRows,
        records,
      }),
    [todayIso, censusSheets, wards, expeditionRows, records]
  );

  const periodServiceSnapshot = useMemo(
    () =>
      calculateDashboardPeriodServiceSnapshot({
        selection: activePeriodSelection,
        census,
        censusSheets,
        wards,
        expeditionRows,
        records,
        visitReports,
      }),
    [
      activePeriodSelection,
      census,
      censusSheets,
      wards,
      expeditionRows,
      records,
      visitReports,
    ]
  );

  const periodicTrend = useMemo(
    () =>
      calculateDashboardPeriodicTrend(
        records,
        census,
        wards,
        {
          type: trendType,
          year: trendYear,
          quarter: trendQuarter,
          semester: trendSemester,
        },
        censusSheets,
        todayIso
      ),
    [
      records,
      census,
      wards,
      trendType,
      trendYear,
      trendQuarter,
      trendSemester,
      censusSheets,
      todayIso,
    ]
  );
  const monthlyTrend = useMemo(
    () =>
      periodicTrend.points.map((pt) => {
        const simrsPt = simrsRmeTrendMap[pt.periodKey];
        const rate = simrsPt?.docsFilledPct ?? simrsPt?.avgCompletenessPct ?? null;
        if (rate !== null) {
          return {
            ...pt,
            completenessRate: rate,
          };
        }
        return pt;
      }),
    [periodicTrend.points, simrsRmeTrendMap]
  );

  const consolidatedWards = useMemo(
    () => consolidateWardsForReporting(wards),
    [wards]
  );

  const wardOccupancy = useMemo(
    () =>
      calculateWardOccupancySnapshot(
        censusSheets,
        wards,
        todayIso,
        formatPeriodKey(selectedYear, selectedMonth),
        {
          startDate: activePeriodMeta.startDate,
          endDate: activePeriodMeta.endDate,
          preferRange: !isCurrentMonthPeriod,
        }
      ),
    [
      censusSheets,
      wards,
      todayIso,
      selectedYear,
      selectedMonth,
      activePeriodMeta.startDate,
      activePeriodMeta.endDate,
      isCurrentMonthPeriod,
    ]
  );

  // Poll realtime inpatient bed occupancy directly from SIMRS Khanza kamar_inap
  useEffect(() => {
    if (!isCurrentMonthPeriod) {
      return;
    }
    let cancelled = false;
    async function loadLiveOccupancy() {
      try {
        const res = await fetch('/api/simrs/occupancy', {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          offline?: boolean;
          data?: LiveBedOccupancyPayload | null;
        };
        if (cancelled) return;
        if (json.ok && !json.offline && json.data) {
          setLiveOccupancy(json.data);
        } else {
          setLiveOccupancy(null);
        }
      } catch {
        if (!cancelled) setLiveOccupancy(null);
      }
    }
    void loadLiveOccupancy();
    const intervalId = window.setInterval(() => {
      void loadLiveOccupancy();
    }, 15_000);
    const handleRefreshEvent = () => {
      void loadLiveOccupancy();
    };
    window.addEventListener('focus', handleRefreshEvent);
    window.addEventListener('online', handleRefreshEvent);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleRefreshEvent);
      window.removeEventListener('online', handleRefreshEvent);
    };
  }, [isCurrentMonthPeriod, simrsStatus?.connected]);

  const activeWardOccupancy =
    isCurrentMonthPeriod && liveOccupancy ? liveOccupancy.rows : wardOccupancy;
  const activeOccupancyTotalTT =
    isCurrentMonthPeriod && liveOccupancy
      ? liveOccupancy.totalTT
      : todaySnapshot.totalTT;
  const activeOccupancyTerisi =
    isCurrentMonthPeriod && liveOccupancy
      ? liveOccupancy.totalTerisi
      : activeWardOccupancy.reduce((s, r) => s + r.terisi, 0);
  const activeOccupancyKosong = Math.max(
    0,
    activeOccupancyTotalTT - activeOccupancyTerisi
  );
  const liveOccupancyTimeLabel = useMemo(() => {
    if (!liveOccupancy?.syncedAt) return '';
    const d = new Date(liveOccupancy.syncedAt);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }, [liveOccupancy]);

  const tupoksiSummary = useMemo(
    () => aggregateKlpcmByTupoksi(periodRecords),
    [periodRecords]
  );

  const unitKlpcmRecap = useMemo(
    () => aggregateKlpcmByUnit(periodRecords, wards),
    [periodRecords, wards]
  );

  const mergedRmeRecap = localRmeRecap ?? rmeRecap;
  const activeRmeRecap =
    mergedRmeRecap && mergedRmeRecap.kpis.totalBerkas > 0
      ? mergedRmeRecap
      : null;

  const hasSimrsRmeRecap = Boolean(
    activeRmeRecap && activeRmeRecap.kpis.totalBerkas > 0
  );

  // Build sorted priority unit rows (synced live from SIMRS RME recap, fallback to local)
  const priorityUnitRows = useMemo(() => {
    if (activeRmeRecap && activeRmeRecap.byUnit.length > 0) {
      return activeRmeRecap.byUnit.slice(0, 6).map((u) => ({
        layanan: u.layanan,
        ruangId: u.unitId,
        unitNama: u.unitNama,
        totalBerkas: u.totalBerkas,
        klpcmCount: u.klpcmCount,
        persenLengkap: u.avgCompletenessPct,
        lengkap100Count: u.lengkapCount,
        lengkap100Pct: u.lengkapPct,
        onTimeRate: u.onTimeRate,
      }));
    }
    if (unitKlpcmRecap.rows.length > 0) {
      return [...unitKlpcmRecap.rows]
        .sort(
          (a, b) =>
            b.klpcmCount - a.klpcmCount ||
            a.persenLengkap - b.persenLengkap ||
            b.totalBerkas - a.totalBerkas
        )
        .slice(0, 6)
        .map((u) => ({
          layanan: u.layanan,
          ruangId: u.ruangId,
          unitNama: u.unitNama,
          totalBerkas: u.totalBerkas,
          klpcmCount: u.klpcmCount,
          persenLengkap: u.persenLengkap,
          lengkap100Count: u.lengkapCount,
          lengkap100Pct: u.persenLengkap,
          onTimeRate: u.onTimeRate as number | null,
        }));
    }
    return null;
  }, [activeRmeRecap, unitKlpcmRecap.rows]);

  // Build actionable "Perlu Tindakan" queue across SIMRS RME KLPCM, Ekspedisi, Sensus, SIMRS
  const actionItems = useMemo(() => {
    const expUnreturnedToday = expeditionRows.filter(
      (r) => r.tanggal === todayIso && !r.pengembalian && r.noRM.trim() !== ''
    ).length;
    const missingCensusWards = Math.max(
      0,
      todaySnapshot.totalWards - todaySnapshot.wardsRecordedToday
    );
    const pendingSyncCount = simrsStatus?.pendingOutboxCount ?? 0;

    const list: Array<{
      id: string;
      title: string;
      detail: string;
      count: number;
      urgent: boolean;
      icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
      onClick: () => void;
    }> = [];

    if (activeRmeRecap && activeRmeRecap.kpis.totalBerkas > 0) {
      const { ranap, rajal, igd } = activeRmeRecap.kpis.byService;
      if (ranap.klpcmCount > 0) {
        list.push({
          id: 'rme-klpcm-ranap',
          title: 'Berkas KLPCM Rawat Inap Belum Lengkap',
          detail: `Rata-rata kelengkapan RME ${ranap.avgCompletenessPct}% (${ranap.lengkapCount}/${ranap.totalBerkas} lengkap 100%)`,
          count: ranap.klpcmCount,
          urgent: true,
          icon: AlertCircle,
          onClick: () => onNavigateTab('assembling'),
        });
      }
      if (rajal.klpcmCount > 0) {
        list.push({
          id: 'rme-klpcm-rajal',
          title: 'Berkas KLPCM Rawat Jalan Belum Lengkap',
          detail: `Rata-rata kelengkapan RME ${rajal.avgCompletenessPct}% (${rajal.lengkapCount}/${rajal.totalBerkas} lengkap 100%)`,
          count: rajal.klpcmCount,
          urgent: false,
          icon: ClipboardCheck,
          onClick: () => onNavigateTab('assembling'),
        });
      }
      if (igd.klpcmCount > 0) {
        list.push({
          id: 'rme-klpcm-igd',
          title: 'Berkas KLPCM IGD Belum Lengkap',
          detail: `Rata-rata kelengkapan RME ${igd.avgCompletenessPct}% (${igd.lengkapCount}/${igd.totalBerkas} lengkap 100%)`,
          count: igd.klpcmCount,
          urgent: igd.klpcmCount > 0,
          icon: Send,
          onClick: () => onNavigateTab('assembling'),
        });
      }
    } else {
      const overdueCount = records.filter(
        (r) =>
          (r.status === 'belum_lengkap' || r.status === 'ke_dpjp') &&
          !isReturnOnTime(r.tglPulang, r.tglKembaliRM)
      ).length;
      const incompleteTotal = records.filter(
        (r) => r.status === 'belum_lengkap'
      ).length;
      if (incompleteTotal > 0 || overdueCount > 0) {
        list.push({
          id: 'klpcm-incomplete',
          title: 'Berkas KLPCM Belum Lengkap',
          detail: 'Menunggu sinkronisasi data audit RME dari SIMRS Khanza',
          count: incompleteTotal,
          urgent: overdueCount > 0,
          icon: AlertCircle,
          onClick: () => onNavigateTab('assembling'),
        });
      }
    }

    if (expUnreturnedToday > 0) {
      list.push({
        id: 'expedition-unreturned',
        title: 'Berkas Rawat Jalan Belum Kembali',
        detail: 'Cek pengembalian berkas ekspedisi poli hari ini',
        count: expUnreturnedToday,
        urgent: false,
        icon: FileSpreadsheet,
        onClick: () => onNavigateTab('ekspedisi'),
      });
    }

    if (missingCensusWards > 0) {
      list.push({
        id: 'census-pending',
        title: 'Sensus Harian Rawat Inap Hari Ini',
        detail:
          todaySnapshot.wardsRecordedToday === 0
            ? 'Belum ada ruang yang dicatat hari ini'
            : `${todaySnapshot.wardsRecordedToday} dari ${todaySnapshot.totalWards} ruang sudah terisi`,
        count: missingCensusWards,
        urgent: false,
        icon: BedDouble,
        onClick: () => {
          if (onNavigateSensusSubTab) {
            onNavigateSensusSubTab('harian');
          } else {
            onNavigateTab('sensus');
          }
        },
      });
    }

    if (pendingSyncCount > 0) {
      list.push({
        id: 'simrs-outbox',
        title: 'Antrean Kirim ke SIMRS Khanza',
        detail: 'Akan terkirim otomatis saat terhubung LAN RS',
        count: pendingSyncCount,
        urgent: false,
        icon: WifiOff,
        onClick: () => onNavigateTab('pengaturan'),
      });
    }

    return list;
  }, [
    activeRmeRecap,
    records,
    expeditionRows,
    todayIso,
    todaySnapshot.totalWards,
    todaySnapshot.wardsRecordedToday,
    simrsStatus?.pendingOutboxCount,
    onNavigateTab,
    onNavigateSensusSubTab,
  ]);

  // Compute SVG chart coordinates for periodic trend (Triwulan / Semester / Tahun)
  const trendGeometry = useMemo(() => {
    const isYearly = monthlyTrend.length > 6;
    const width = isYearly ? 500 : 440;
    const height = 164;
    const padLeft = monthlyTrend.length <= 3 ? 52 : 34;
    const padRight = monthlyTrend.length <= 3 ? 36 : 18;
    const padTop = 16;
    const padBottom = 26;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    const mapY = (pct: number) => {
      const clamped = Math.max(0, Math.min(100, pct));
      return padTop + innerH - (clamped / 100) * innerH;
    };

    const pts = monthlyTrend.map((m, idx) => {
      const x =
        monthlyTrend.length <= 1
          ? padLeft + innerW / 2
          : padLeft + (idx / (monthlyTrend.length - 1)) * innerW;
      return {
        ...m,
        x,
        klpcmY: m.completenessRate !== null ? mapY(m.completenessRate) : null,
        borY: m.bor !== null ? mapY(m.bor) : null,
      };
    });

    const buildLine = (coords: Array<{ x: number; y: number | null }>) => {
      const valid = coords.filter(
        (c): c is { x: number; y: number } => c.y !== null
      );
      if (valid.length === 0) return '';
      return valid
        .map(
          (p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
        )
        .join(' ');
    };

    return {
      width,
      height,
      padLeft,
      padRight,
      idealTopY: mapY(85),
      idealBottomY: mapY(60),
      y100: mapY(100),
      y50: mapY(50),
      y0: mapY(0),
      pts,
      klpcmPath: buildLine(pts.map((p) => ({ x: p.x, y: p.klpcmY }))),
      borPath: buildLine(pts.map((p) => ({ x: p.x, y: p.borY }))),
      isYearly,
    };
  }, [monthlyTrend]);

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {/* Row 1: Greeting + Period Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div>
          <h1 className="font-heading text-[21px] sm:text-[26px] lg:text-[28px] font-bold tracking-tight text-black leading-tight text-balance">
            Hai, {greeting} <span className="text-[#02499C]">Siti Hindun!</span>
          </h1>
          <p className="mt-0.5 text-xs sm:text-[13px] italic text-[#5C647D] leading-snug">
            Siap memantau kelengkapan berkas, indikator rawat inap, dan laporan layanan RSUD Al-Mulk hari ini.
          </p>
        </div>

        {/* Period Picker Trigger & Bulanan / Triwulan / Semester / Tahunan Dropdown */}
        <div className="no-print relative self-start sm:self-auto shrink-0" ref={periodRef}>
          <button
            type="button"
            onPointerEnter={(event) => {
              if (event.pointerType !== 'touch') {
                triggerPeriodIconMotion();
              }
            }}
            onPointerDown={triggerPeriodIconMotion}
            onClick={() => {
              setPickerTab(periodType);
              setPickerYear(selectedYear);
              setPeriodOpen((prev) => !prev);
            }}
            aria-expanded={periodOpen}
            aria-haspopup="dialog"
            aria-label={`Pilih periode dashboard, saat ini ${activePeriodLabel}`}
            className="btn-blue-3d group inline-flex min-h-[42px] items-center gap-2.5 rounded-full px-4 py-2 text-xs sm:text-sm font-bold text-white whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02499C] focus-visible:ring-offset-2"
          >
            <motion.span
              key={periodIconTick}
              aria-hidden="true"
              className="relative inline-flex h-5 w-5 items-center justify-center shrink-0"
              initial={{ rotate: 0, y: 0, scale: 1 }}
              animate={
                periodIconTick > 0
                  ? {
                      rotate: [0, -16, 14, -10, 6, 0],
                      y: [0, -3.5, 0.5, -1.5, 0],
                      scale: [1, 1.2, 0.94, 1.08, 1],
                    }
                  : { rotate: 0, y: 0, scale: 1 }
              }
              transition={{
                duration: 0.62,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              <Calendar
                data-icon-phase={periodIconPhase}
                className="period-cal-svg h-[18px] w-[18px] text-white stroke-[2.25]"
                aria-hidden="true"
              />
            </motion.span>
            <span className="tracking-tight">{periodTriggerLabel}</span>
            <ChevronDown
              className={`h-4 w-4 text-white/95 shrink-0 transition-transform duration-200 ${
                periodOpen ? 'rotate-180' : 'group-hover:translate-y-0.5'
              }`}
              aria-hidden="true"
            />
          </button>

          {periodOpen && (
            <div
              role="dialog"
              aria-label="Pilih periode laporan dashboard"
              className="neu-card absolute left-0 sm:left-auto sm:right-0 mt-2.5 w-[306px] sm:w-[336px] rounded-[22px] p-3.5 z-50"
            >
              {/* Mode tabs: Bulanan / Triwulan / Semester / Tahunan */}
              <div
                role="tablist"
                aria-label="Jenis periode dashboard"
                className="neu-inset-3d grid grid-cols-4 gap-0.5 rounded-full p-0.5 mb-3"
              >
                {(
                  [
                    { id: 'bulanan', label: 'Bulanan' },
                    { id: 'triwulan', label: 'Triwulan' },
                    { id: 'semester', label: 'Semester' },
                    { id: 'tahunan', label: 'Tahunan' },
                  ] as const
                ).map((mode) => {
                  const active = pickerTab === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setPickerTab(mode.id)}
                      className={`rounded-full py-1.5 text-[10.5px] transition-all cursor-pointer ${
                        active
                          ? 'btn-blue-3d text-white font-bold'
                          : 'font-semibold text-[#4A5472] hover:text-[#02499C]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>

              {/* Year switcher */}
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E6E8EE]">
                <button
                  type="button"
                  onClick={() => setPickerYear((y) => Math.max(2020, y - 1))}
                  aria-label="Tahun sebelumnya"
                  className="neu-pill-3d flex h-8 w-8 items-center justify-center rounded-full text-black hover:text-[#02499C] cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>

                <label className="sr-only" htmlFor="dashboard-period-year">
                  Pilih Tahun
                </label>
                <select
                  id="dashboard-period-year"
                  aria-label="Pilih tahun periode"
                  value={pickerYear}
                  onChange={(e) => setPickerYear(Number(e.target.value))}
                  className="neu-inset-3d rounded-full px-4 py-1.5 text-sm font-bold text-black tabular-nums cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#02499C]"
                >
                  {Array.from(
                    new Set([...yearOptions, pickerYear, selectedYear])
                  )
                    .sort((a, b) => a - b)
                    .map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                </select>

                <button
                  type="button"
                  onClick={() => setPickerYear((y) => Math.min(2035, y + 1))}
                  aria-label="Tahun berikutnya"
                  className="neu-pill-3d flex h-8 w-8 items-center justify-center rounded-full text-black hover:text-[#02499C] cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Contextual sub-period grid */}
              {pickerTab === 'bulanan' && (
                <div className="mt-3 grid grid-cols-3 gap-1.5">
                  {MONTH_SHORT_NAMES_ID.map((shortLabel, idx) => {
                    const monthNum = idx + 1;
                    const key = formatPeriodKey(pickerYear, monthNum);
                    const isSelected =
                      periodType === 'bulanan' &&
                      selectedYear === pickerYear &&
                      selectedMonth === monthNum;
                    const hasData = availablePeriodSet.has(key);

                    return (
                      <button
                        key={key}
                        type="button"
                        aria-label={`${MONTH_NAMES_ID[idx]} ${pickerYear}`}
                        aria-pressed={isSelected}
                        onClick={() =>
                          applyGlobalPeriod({
                            type: 'bulanan',
                            year: pickerYear,
                            month: monthNum,
                          })
                        }
                        className={`relative flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02499C] ${
                          isSelected
                            ? 'btn-blue-3d text-white font-bold'
                            : 'text-black hover:bg-[#EAF0F7] hover:text-[#02499C]'
                        }`}
                      >
                        <span>{shortLabel}</span>
                        {hasData && (
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${
                              isSelected ? 'bg-[#FDB0DC]' : 'bg-[#02499C]'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {pickerTab === 'triwulan' && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {(
                    [
                      { q: 1 as const, label: 'Triwulan I', range: 'Jan – Mar' },
                      { q: 2 as const, label: 'Triwulan II', range: 'Apr – Jun' },
                      { q: 3 as const, label: 'Triwulan III', range: 'Jul – Sep' },
                      { q: 4 as const, label: 'Triwulan IV', range: 'Okt – Des' },
                    ]
                  ).map((item) => {
                    const startM = (item.q - 1) * 3 + 1;
                    const hasData = [startM, startM + 1, startM + 2].some((m) =>
                      availablePeriodSet.has(formatPeriodKey(pickerYear, m))
                    );
                    const isSelected =
                      periodType === 'triwulan' &&
                      selectedYear === pickerYear &&
                      selectedQuarter === item.q;
                    return (
                      <button
                        key={item.q}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          applyGlobalPeriod({
                            type: 'triwulan',
                            year: pickerYear,
                            quarter: item.q,
                          })
                        }
                        className={`flex flex-col items-center justify-center rounded-xl px-2.5 py-2.5 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02499C] ${
                          isSelected
                            ? 'btn-blue-3d text-white'
                            : 'neu-subcard-3d text-black hover:text-[#02499C]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                          {item.label}
                          {hasData && (
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full ${
                                isSelected ? 'bg-[#FDB0DC]' : 'bg-[#02499C]'
                              }`}
                            />
                          )}
                        </span>
                        <span
                          className={`mt-0.5 text-[10.5px] ${
                            isSelected ? 'text-white/85' : 'text-[#5C647D]'
                          }`}
                        >
                          {item.range}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {pickerTab === 'semester' && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {(
                    [
                      { sem: 1 as const, label: 'Semester I', range: 'Jan – Jun' },
                      { sem: 2 as const, label: 'Semester II', range: 'Jul – Des' },
                    ]
                  ).map((item) => {
                    const months =
                      item.sem === 1 ? [1, 2, 3, 4, 5, 6] : [7, 8, 9, 10, 11, 12];
                    const hasData = months.some((m) =>
                      availablePeriodSet.has(formatPeriodKey(pickerYear, m))
                    );
                    const isSelected =
                      periodType === 'semester' &&
                      selectedYear === pickerYear &&
                      selectedSemester === item.sem;
                    return (
                      <button
                        key={item.sem}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          applyGlobalPeriod({
                            type: 'semester',
                            year: pickerYear,
                            semester: item.sem,
                          })
                        }
                        className={`flex flex-col items-center justify-center rounded-xl px-3 py-3 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02499C] ${
                          isSelected
                            ? 'btn-blue-3d text-white'
                            : 'neu-subcard-3d text-black hover:text-[#02499C]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                          {item.label}
                          {hasData && (
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full ${
                                isSelected ? 'bg-[#FDB0DC]' : 'bg-[#02499C]'
                              }`}
                            />
                          )}
                        </span>
                        <span
                          className={`mt-0.5 text-[10.5px] ${
                            isSelected ? 'text-white/85' : 'text-[#5C647D]'
                          }`}
                        >
                          {item.range} {pickerYear}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {pickerTab === 'tahunan' && (
                <div className="mt-3">
                  {(() => {
                    const hasData = Array.from({ length: 12 }, (_, i) => i + 1).some(
                      (m) =>
                        availablePeriodSet.has(formatPeriodKey(pickerYear, m))
                    );
                    const isSelected =
                      periodType === 'tahunan' && selectedYear === pickerYear;
                    return (
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          applyGlobalPeriod({
                            type: 'tahunan',
                            year: pickerYear,
                          })
                        }
                        className={`w-full flex items-center justify-between rounded-xl px-4 py-3 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02499C] ${
                          isSelected
                            ? 'btn-blue-3d text-white'
                            : 'neu-subcard-3d text-black hover:text-[#02499C]'
                        }`}
                      >
                        <div>
                          <p className="inline-flex items-center gap-1.5 text-xs font-bold">
                            Rekap Tahunan {pickerYear}
                            {hasData && (
                              <span
                                aria-hidden="true"
                                className={`h-1.5 w-1.5 rounded-full ${
                                  isSelected ? 'bg-[#FDB0DC]' : 'bg-[#02499C]'
                                }`}
                              />
                            )}
                          </p>
                          <p
                            className={`mt-0.5 text-[10.5px] ${
                              isSelected ? 'text-white/85' : 'text-[#5C647D]'
                            }`}
                          >
                            1 Januari – 31 Desember {pickerYear} (12 bulan)
                          </p>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                            isSelected
                              ? 'bg-[#FDB0DC] text-black'
                              : 'bg-[#EAF0F7] text-[#02499C]'
                          }`}
                        >
                          {isSelected ? 'Aktif' : 'Pilih'}
                        </span>
                      </button>
                    );
                  })()}
                </div>
              )}

              {/* Footer: Current Date + Quick Reset to Today/Current Month */}
              <div className="mt-3 pt-2.5 border-t border-[#E6E8EE] flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#5C647D] tabular-nums">
                  Hari ini: <strong className="text-black">{formatIndonesianDate(todayIso)}</strong>
                </span>
                {!isCurrentMonthPeriod && (
                  <button
                    type="button"
                    onClick={() =>
                      applyGlobalPeriod({
                        type: 'bulanan',
                        year: currentMonthYear.year,
                        month: currentMonthYear.month,
                      })
                    }
                    className="rounded-full bg-[#FDB0DC]/45 px-2.5 py-1 text-[10.5px] font-bold text-black hover:bg-[#FDB0DC]/75 cursor-pointer"
                  >
                    Bulan Ini
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Hero Row: Spacious Profile Card + 4 Jelly KPI Cards */}
      <section
        aria-label="Profil Kepala Unit Rekam Medis dan indikator utama unit rekam medis"
        className="-mt-3 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch"
      >
        {/* Left: Editorial Poster Style #02499C 3D Pop-Out Hero Card */}
        <div className="group relative lg:col-span-5 mx-auto w-full max-w-[540px] lg:max-w-none pt-[64px] sm:pt-[62px] lg:pt-[66px] min-h-[326px] sm:min-h-[346px] lg:min-h-[354px]">
            <div className="card-blue-3d absolute inset-x-0 bottom-0 top-[64px] sm:top-[62px] lg:top-[66px] overflow-hidden rounded-[24px] sm:rounded-[28px]">
            <div className="pointer-events-none absolute inset-x-3 sm:inset-x-4 top-2 sm:top-2.5 z-[3] flex items-center justify-between border-b border-white/22 pb-1 text-[7.5px] sm:text-[8.5px] font-bold tracking-[0.14em] sm:tracking-[0.16em] text-white/80 uppercase">
              <span>UNIT REKAM MEDIS</span>
              <span>KLPCM · SHRI · RJ</span>
            </div>

            <svg
              viewBox="0 0 520 300"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 z-[1] h-full w-full"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="heroStandardWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#FDE0F0" />
                  <stop offset="50%" stopColor="#FDB0DC" />
                  <stop offset="100%" stopColor="#F48EC9" />
                </linearGradient>
              </defs>
              <path
                d="M -14 186 C 115 200, 230 216, 350 194 S 468 180, 534 194"
                fill="none"
                stroke="#FDB0DC"
                strokeWidth="3.2"
                strokeOpacity="0.95"
                strokeLinecap="round"
              />
              <path
                d="M -14 204 C 115 218, 230 234, 350 212 S 468 198, 534 212"
                fill="none"
                stroke="url(#heroStandardWaveGrad)"
                strokeWidth="22"
                strokeLinecap="round"
              />
            </svg>

            <div className="pointer-events-none absolute left-3.5 sm:left-4 top-[52px] sm:top-[60px] z-[4] -rotate-[7deg] select-none">
              <svg
                viewBox="0 0 38 24"
                className="absolute -top-[20px] sm:-top-[24px] left-[1px] sm:left-[2px] h-[18px] w-[28px] sm:h-[22px] sm:w-[34px] -rotate-[5deg] overflow-visible"
                aria-hidden="true"
              >
                <path
                  d="M 4 19 L 2 6 L 12 13 L 19 3 L 26 13 L 36 6 L 33 19 Z"
                  fill="rgba(253, 176, 220, 0.2)"
                  stroke="#FDB0DC"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="2" cy="4.5" r="1.5" fill="#FDE0F0" />
                <circle cx="19" cy="1.8" r="1.7" fill="#FDE0F0" />
                <circle cx="36" cy="4.5" r="1.5" fill="#FDE0F0" />
              </svg>

              <svg
                viewBox="0 0 64 28"
                className="absolute -top-[17px] sm:-top-[20px] left-[66px] sm:left-[84px] h-[21px] w-[48px] sm:h-[25px] sm:w-[58px] rotate-[7deg] overflow-visible"
                aria-hidden="true"
              >
                <path
                  d="M 2 14 C 18 1, 42 2, 56 21"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <path
                  d="M 47 19 L 57 22 L 54 12"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              <p className="hero-chalk-text font-marker text-[11px] sm:text-[14px] tracking-wide text-white leading-none">
                AUDIT MUTU
              </p>
              <p className="font-handwriting text-[13px] sm:text-[16px] font-bold text-[#FDB0DC] leading-tight mt-1">
                KLPCM 100%
              </p>

              <svg
                viewBox="0 0 112 14"
                className="mt-1.5 h-[11px] w-[86px] sm:h-[13px] sm:w-[104px] overflow-visible"
                aria-hidden="true"
              >
                <path
                  d="M 2 9 C 11 2, 20 13, 30 7 C 40 1, 49 13, 59 7 C 69 1, 78 13, 88 7 C 96 2, 103 11, 110 5"
                  fill="none"
                  stroke="#FDB0DC"
                  strokeWidth="3.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <div className="pointer-events-none hidden sm:flex absolute left-4 top-[128px] z-[4] flex-col items-start gap-2 select-none">
              <span className="-rotate-[4deg] rounded-[3px] border border-white/65 bg-[#01326B]/90 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-white shadow-sm">
                ICD-10 READY
              </span>
              <span className="rotate-[2deg] rounded-[3px] border border-[#FDB0DC]/80 bg-[#01326B]/90 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#FDB0DC] shadow-sm">
                ≤ 2×24 JAM
              </span>
            </div>

            <div className="pointer-events-none absolute right-3 sm:right-4 top-[42px] sm:top-[52px] z-[4] rotate-[6deg] text-right select-none">
              <svg
                viewBox="0 0 64 32"
                className="absolute -left-[56px] sm:-left-[68px] -top-[4px] sm:-top-[5px] h-[23px] w-[46px] sm:h-[27px] sm:w-[54px] -rotate-[6deg] overflow-visible"
                aria-hidden="true"
              >
                <path
                  d="M 58 8 C 38 3, 20 8, 6 25"
                  fill="none"
                  stroke="#FDB0DC"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <path
                  d="M 16 22 L 5 26 L 8 15"
                  fill="none"
                  stroke="#FDB0DC"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              <p className="hero-chalk-text font-marker text-[11px] sm:text-[14px] tracking-wide text-white leading-[1.05]">
                #REKAM
              </p>
              <p className="hero-chalk-text font-marker text-[12px] sm:text-[15px] tracking-wide text-[#FDB0DC] leading-[1.05]">
                MEDIS
              </p>
            </div>

            <div className="pointer-events-none hidden sm:flex absolute right-4 top-[116px] z-[4] flex-col items-end select-none">
              <span className="rotate-[3deg] rounded-[3px] border border-white/65 bg-[#01326B]/90 px-2 py-0.5 font-mono text-[9.5px] font-bold tracking-wider text-white shadow-sm">
                BOR · TOI · LOS
              </span>
            </div>

            <div className="pointer-events-none absolute inset-x-0 bottom-0 -top-[64px] sm:-top-[62px] lg:-top-[66px] z-[6] flex items-end justify-center px-1">
              <div className="relative h-[314px] w-[258px] sm:h-[346px] sm:w-[284px] lg:h-[98%] lg:max-h-[404px] lg:w-auto lg:aspect-[334/406] shrink-0 origin-bottom will-change-transform transition-transform duration-200 ease-out group-hover:scale-[1.015]">
                <Image
                  src={SITI_HINDUN_OUTLINE_IMAGE}
                  alt=""
                  aria-hidden="true"
                  fill
                  priority
                  sizes="(max-width: 640px) 258px, (max-width: 1024px) 284px, 334px"
                  referrerPolicy="no-referrer"
                  className="object-contain object-bottom"
                />
              </div>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-[2px] bottom-[2px] top-0 z-10 flex items-end justify-center overflow-hidden rounded-b-[22px] sm:rounded-b-[26px] px-1">
            <div className="relative h-[314px] w-[258px] sm:h-[346px] sm:w-[284px] lg:h-[98%] lg:max-h-[404px] lg:w-auto lg:aspect-[334/406] shrink-0 origin-bottom will-change-transform transition-transform duration-200 ease-out group-hover:scale-[1.015]">
              <Image
                src={SITI_HINDUN_POPOUT_IMAGE}
                alt="Siti Hindun, S.Tr — Kepala Unit Rekam Medis RSUD Al-Mulk"
                fill
                priority
                sizes="(max-width: 640px) 258px, (max-width: 1024px) 284px, 334px"
                referrerPolicy="no-referrer"
                className="object-contain object-bottom"
              />
            </div>
          </div>

          <div className="absolute inset-x-[2px] bottom-[2px] z-20 flex items-end justify-between gap-2 px-3 sm:px-4 pb-3 sm:pb-3.5">
            <div className="neu-pill-3d min-w-0 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5 py-1.5 sm:py-2">
              <p className="truncate text-[12.5px] sm:text-[15px] font-extrabold tracking-tight text-black">
                Siti Hindun, S.Tr
              </p>
              <p className="text-[10px] sm:text-[11px] font-bold text-[#02499C] truncate">
                Kepala Unit Rekam Medis
              </p>
            </div>
            <span className="rounded-full bg-[#01326B] border border-white/30 px-2.5 sm:px-3.5 py-1 sm:py-1.5 text-[10.5px] sm:text-xs font-bold tracking-wide text-[#FDB0DC] shadow-md shrink-0">
              RSUD Al-Mulk
            </span>
          </div>
        </div>

        {/* Right: 2x2 Kinetic UI Animation Cards */}
        <KineticKpiCards
          kpis={kpis}
          indicators={indicators}
          rmeRecap={activeRmeRecap}
        />
      </section>

      {/* Row 2: Deep Cobalt Blue (#02499C) Strip "Rekap Pelayanan Hari Ini / Periode Dipilih" */}
      <section
        aria-label={
          isCurrentMonthPeriod
            ? 'Rekap pelayanan rumah sakit hari ini'
            : `Rekap pelayanan rumah sakit periode ${activePeriodMeta.shortLabel}`
        }
        className="card-blue-3d rounded-[22px] sm:rounded-[26px] p-3.5 sm:px-5 sm:py-3.5 text-white"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/25">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl border border-black/10 bg-[#FDB0DC] text-black shadow-sm">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="font-heading text-xs sm:text-sm font-bold text-white">
              {isCurrentMonthPeriod
                ? 'Rekap Pelayanan Hari Ini'
                : `Rekap Pelayanan ${activePeriodMeta.shortLabel}`}
            </h2>
          </div>
          <span className="text-[11px] font-medium text-white/90 tabular-nums">
            {isCurrentMonthPeriod
              ? liveOccupancy
                ? `Live SIMRS${liveOccupancyTimeLabel ? ` (${liveOccupancyTimeLabel})` : ''} · Kunjungan: ${formatIndonesianDate(todayIso)}`
                : todaySnapshot.isFallbackDate
                  ? `Posisi terakhir sensus: ${formatIndonesianDate(todaySnapshot.referenceDate)} · Kunjungan: ${formatIndonesianDate(todayIso)}`
                  : `Tanggal ${formatIndonesianDate(todayIso)}`
              : `${formatIndonesianDate(activePeriodMeta.startDate)} – ${formatIndonesianDate(activePeriodMeta.endDate)}`}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
          {(isCurrentMonthPeriod
            ? [
                {
                  label: 'Pasien Dirawat',
                  value: `${isCurrentMonthPeriod && liveOccupancy ? activeOccupancyTerisi : todaySnapshot.pasienDirawat}`,
                  sub: `dari ${activeOccupancyTotalTT} TT`,
                },
                {
                  label: 'Tempat Tidur Kosong',
                  value: `${isCurrentMonthPeriod && liveOccupancy ? activeOccupancyKosong : todaySnapshot.ttKosong}`,
                  sub: 'siap diisi',
                },
                {
                  label: 'Masuk Hari Ini',
                  value: `${todaySnapshot.masukHariIni}`,
                  sub: 'pasien baru ranap',
                },
                {
                  label: 'Keluar / Pulang',
                  value: `${todaySnapshot.keluarHariIni}`,
                  sub: 'hidup & meninggal',
                },
                {
                  label: 'Kunjungan Rajal',
                  value: `${todaySnapshot.rajalHariIni}`,
                  sub: 'poliklinik hari ini',
                },
                {
                  label: 'Kunjungan IGD',
                  value: `${todaySnapshot.igdHariIni}`,
                  sub: 'gawat darurat',
                },
              ]
            : [
                {
                  label: 'Pasien Dirawat',
                  value: `${periodServiceSnapshot.pasienDirawat}`,
                  sub: `dari ${periodServiceSnapshot.totalTT} TT`,
                },
                {
                  label: 'Tempat Tidur Kosong',
                  value: `${periodServiceSnapshot.ttKosong}`,
                  sub: 'siap diisi',
                },
                {
                  label: 'Masuk Periode Ini',
                  value: `${periodServiceSnapshot.masukPeriode}`,
                  sub: 'pasien baru ranap',
                },
                {
                  label: 'Keluar / Pulang',
                  value: `${periodServiceSnapshot.keluarPeriode}`,
                  sub: 'hidup & meninggal',
                },
                {
                  label: 'Kunjungan Rajal',
                  value: `${periodServiceSnapshot.rajalPeriode}`,
                  sub: 'poliklinik periode ini',
                },
                {
                  label: 'Kunjungan IGD',
                  value: `${periodServiceSnapshot.igdPeriode}`,
                  sub: 'gawat darurat',
                },
              ]
          ).map((stat) => (
            <div
              key={stat.label}
              className="pink-card-on-blue rounded-2xl px-3.5 py-2.5 flex flex-col items-center justify-between text-center text-black"
            >
              <p className="text-[10.5px] font-bold text-black leading-snug">
                {stat.label}
              </p>
              <div className="mt-1 flex items-baseline justify-center gap-1.5 w-full">
                <span className="font-heading text-lg sm:text-xl font-extrabold tabular-nums text-black">
                  {stat.value}
                </span>
                <span className="text-[10px] font-medium text-black truncate">
                  {stat.sub}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Row 3: Two Analytical Charts Side-by-Side (Rekap Tren & Keterisian TT per Ruangan) */}
      <section
        aria-label="Grafik tren mutu dan keterisian tempat tidur"
        className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch"
      >
        {/* Left Chart: Periodic KLPCM vs BOR Trend */}
        <article className="neu-card lg:col-span-6 rounded-[22px] sm:rounded-[26px] p-4 sm:p-6 flex flex-col justify-between">
          <div className="flex flex-col gap-3 pb-3 border-b border-[#E4E7EE]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-heading text-sm sm:text-base font-bold text-black">
                  Rekap Tren: Kelengkapan KLPCM &amp; BOR
                </h2>
                <p className="text-[11px] sm:text-xs text-[#5C647D]">
                  Capaian kelengkapan berkas &amp; tingkat hunian TT ·{' '}
                  <span className="font-semibold text-[#02499C]">
                    {periodicTrend.periodLabel}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-3 text-[10.5px] font-semibold shrink-0">
                <span className="inline-flex items-center gap-1.5 text-[#02499C]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#02499C]" />
                  KLPCM Lengkap
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#C2478E]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#FDB0DC] ring-1 ring-[#C2478E]/50" />
                  BOR Ranap
                </span>
              </div>
            </div>

            {/* Period selector controls: Triwulan / Semester / Tahun */}
            <div className="no-print flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Pilih tipe periode grafik tren"
                className="neu-inset-3d inline-flex items-center rounded-full p-0.5 gap-0.5"
              >
                {(
                  [
                    { id: 'triwulan', label: 'Triwulan' },
                    { id: 'semester', label: 'Semester' },
                    { id: 'tahunan', label: 'Tahun' },
                  ] as const
                ).map((item) => {
                  const active = trendType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTrendType(item.id)}
                      className={`rounded-full px-3 py-1 text-[11px] transition-all cursor-pointer ${
                        active
                          ? 'bg-[#02499C] text-white font-bold shadow-xs'
                          : 'font-semibold text-[#4A5472] hover:text-[#02499C]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="inline-flex flex-wrap items-center gap-1.5">
                {trendType === 'triwulan' && (
                  <div className="neu-pill-3d inline-flex h-7 items-center rounded-full px-2.5">
                    <select
                      aria-label="Pilih triwulan tren"
                      value={trendQuarter}
                      onChange={(e) =>
                        setTrendQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)
                      }
                      className="bg-transparent text-[11px] font-bold text-black cursor-pointer focus:outline-none"
                    >
                      <option value={1}>TW I (Jan–Mar)</option>
                      <option value={2}>TW II (Apr–Jun)</option>
                      <option value={3}>TW III (Jul–Sep)</option>
                      <option value={4}>TW IV (Okt–Des)</option>
                    </select>
                  </div>
                )}

                {trendType === 'semester' && (
                  <div className="neu-pill-3d inline-flex h-7 items-center rounded-full px-2.5">
                    <select
                      aria-label="Pilih semester tren"
                      value={trendSemester}
                      onChange={(e) =>
                        setTrendSemester(Number(e.target.value) as 1 | 2)
                      }
                      className="bg-transparent text-[11px] font-bold text-black cursor-pointer focus:outline-none"
                    >
                      <option value={1}>Sem I (Jan–Jun)</option>
                      <option value={2}>Sem II (Jul–Des)</option>
                    </select>
                  </div>
                )}

                <div className="neu-pill-3d inline-flex h-7 items-center rounded-full px-2.5">
                  <select
                    aria-label="Pilih tahun tren"
                    value={trendYear}
                    onChange={(e) => setTrendYear(Number(e.target.value))}
                    className="bg-transparent text-[11px] font-bold text-[#02499C] tabular-nums cursor-pointer focus:outline-none"
                  >
                    {Array.from(
                      new Set([...yearOptions, trendYear, selectedYear])
                    )
                      .sort((a, b) => a - b)
                      .map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4">
            <svg
              viewBox={`0 0 ${trendGeometry.width} ${trendGeometry.height}`}
              className="w-full h-44 sm:h-48 overflow-visible"
              role="img"
              aria-label={`Grafik garis rekap tren ${periodicTrend.periodLabel} kelengkapan KLPCM dan BOR rawat inap`}
            >
              {/* Depkes Ideal BOR Band (60% - 85%) */}
              <rect
                x={trendGeometry.padLeft}
                y={trendGeometry.idealTopY}
                width={
                  trendGeometry.width -
                  trendGeometry.padLeft -
                  trendGeometry.padRight
                }
                height={Math.max(
                  0,
                  trendGeometry.idealBottomY - trendGeometry.idealTopY
                )}
                fill="#7093BD"
                fillOpacity="0.12"
                rx="4"
              />
              <text
                x={trendGeometry.width - trendGeometry.padRight - 4}
                y={trendGeometry.idealTopY + 11}
                textAnchor="end"
                className="fill-[#4F709A] text-[8.5px] font-semibold"
              >
                BOR Ideal 60–85%
              </text>

              {/* Horizontal Grid Lines (100%, 50%, 0%) */}
              {[
                { y: trendGeometry.y100, label: '100%' },
                { y: trendGeometry.y50, label: '50%' },
                { y: trendGeometry.y0, label: '0%' },
              ].map((grid) => (
                <g key={grid.label}>
                  <line
                    x1={trendGeometry.padLeft}
                    y1={grid.y}
                    x2={trendGeometry.width - trendGeometry.padRight}
                    y2={grid.y}
                    stroke="#E4E7EE"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                  <text
                    x={trendGeometry.padLeft - 6}
                    y={grid.y + 3}
                    textAnchor="end"
                    className="fill-[#64748B] text-[9px] font-mono"
                  >
                    {grid.label}
                  </text>
                </g>
              ))}

              {/* BOR Line */}
              {trendGeometry.borPath && (
                <path
                  d={trendGeometry.borPath}
                  fill="none"
                  stroke="#E47AB6"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* KLPCM Completeness Line */}
              {trendGeometry.klpcmPath && (
                <path
                  d={trendGeometry.klpcmPath}
                  fill="none"
                  stroke="#02499C"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Month Labels & Data Points */}
              {trendGeometry.pts.map((pt) => (
                <g key={pt.periodKey}>
                  <text
                    x={pt.x}
                    y={trendGeometry.height - 6}
                    textAnchor="middle"
                    className={`fill-black font-semibold ${
                      trendGeometry.isYearly ? 'text-[8.5px]' : 'text-[10px]'
                    }`}
                  >
                    {pt.label}
                  </text>

                  {pt.borY !== null && (
                    <g>
                      <circle
                        cx={pt.x}
                        cy={pt.borY}
                        r={trendGeometry.isYearly ? 3.5 : 4}
                        fill="#FFFFFF"
                        stroke="#E47AB6"
                        strokeWidth="2.2"
                      />
                      <text
                        x={pt.x}
                        y={pt.borY + 13}
                        textAnchor="middle"
                        className={`fill-[#B83B84] font-mono font-bold ${
                          trendGeometry.isYearly ? 'text-[7.5px]' : 'text-[8.5px]'
                        }`}
                      >
                        {pt.bor}%
                      </text>
                    </g>
                  )}

                  {pt.klpcmY !== null && (
                    <g>
                      <circle
                        cx={pt.x}
                        cy={pt.klpcmY}
                        r={trendGeometry.isYearly ? 4 : 4.5}
                        fill="#02499C"
                        stroke="#FFFFFF"
                        strokeWidth="2"
                      />
                      <text
                        x={pt.x}
                        y={pt.klpcmY - 8}
                        textAnchor="middle"
                        className={`fill-[#02499C] font-mono font-bold ${
                          trendGeometry.isYearly ? 'text-[7.5px]' : 'text-[9px]'
                        }`}
                      >
                        {pt.completenessRate}%
                      </text>
                    </g>
                  )}
                </g>
              ))}
            </svg>

            {monthlyTrend.every(
              (m) => m.completenessRate === null && m.bor === null
            ) && (
              <p className="mt-1 text-center text-[11px] text-[#5C647D]">
                Garis tren akan tergambar otomatis setelah ada data audit KLPCM dan sensus rawat inap.
              </p>
            )}
          </div>
        </article>

        {/* Right Chart: Bed Occupancy per Inpatient Room (53 TT) */}
        <article className="neu-card lg:col-span-6 rounded-[22px] sm:rounded-[26px] p-4 sm:p-6 flex flex-col justify-between">
          <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2 pb-3 border-b border-[#E4E7EE]">
            <div className="min-w-0">
              <h2 className="font-heading text-sm sm:text-base font-bold text-black">
                Keterisian Tempat Tidur per Ruangan
              </h2>
              <p className="text-[11px] sm:text-xs text-[#5C647D]">
                {activeWardOccupancy.length} ruang rawat inap ·{' '}
                {isCurrentMonthPeriod
                  ? liveOccupancy
                    ? `Live SIMRS${liveOccupancyTimeLabel ? ` (${liveOccupancyTimeLabel})` : ''}`
                    : 'data sensus hari ini'
                  : activePeriodMeta.shortLabel}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {isCurrentMonthPeriod && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    liveOccupancy
                      ? 'bg-[#DCFCE7] text-[#166534]'
                      : 'bg-[#F1F5F9] text-[#475569]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      liveOccupancy ? 'bg-[#16A34A]' : 'bg-[#94A3B8]'
                    }`}
                  />
                  {liveOccupancy ? 'Live' : 'Sensus'}
                </span>
              )}
              <span className="rounded-full bg-[#FDB0DC] px-3 py-1 font-mono text-[11px] font-bold text-black shadow-xs tabular-nums">
                {activeOccupancyTerisi}/{activeOccupancyTotalTT} TT Terisi
              </span>
            </div>
          </div>

          <div className="mt-3.5 space-y-2.5">
            {activeWardOccupancy.map((row, wIdx) => {
              const roomPaletteBars = [
                'bg-[#02499C]',
                'bg-[#E47AB6]',
                'bg-[#7093BD]',
                'bg-[#1D63B8]',
              ];
              const barColor =
                row.occupancyPct >= 85
                  ? 'bg-[#02499C]'
                  : roomPaletteBars[wIdx % roomPaletteBars.length];
              return (
                <div key={row.wardId} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-black truncate">
                      <span className="truncate">{row.nama}</span>
                      {(row.overcapacity ?? 0) > 0 && (
                        <span
                          title={`Pasien aktif aktual ${row.terisiAktual ?? row.terisi} pada kapasitas ${row.kapasitasTT} TT (dibatasi ${row.terisi}/${row.kapasitasTT} TT sesuai SIRS RL 1.3)`}
                          className="shrink-0 rounded-full bg-[#FEE2E2] px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-[#B91C1C]"
                        >
                          Overcapacity +{row.overcapacity}
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-[11px] text-[#4A5472] tabular-nums shrink-0">
                      <strong className="text-black">{row.terisi}</strong>/
                      {row.kapasitasTT} TT · {row.occupancyPct}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#E8ECF2]">
                    <div
                      style={{ width: `${row.occupancyPct}%` }}
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </article>
      </section>

      {/* Row 4: Priority Unit KLPCM Table + Pastel Rose "Perlu Tindakan" Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Left: Priority Mutu KLPCM per Unit & 3 Tupoksi */}
        <section className="neu-card lg:col-span-7 rounded-[22px] sm:rounded-[26px] p-4 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3.5 sm:pb-4 border-b border-[#E4E7EE]">
              <div>
                <h2 className="font-heading text-sm sm:text-base font-bold text-black">
                  Prioritas Mutu KLPCM per Unit &amp; Layanan ({activeRmeRecap?.offline ? 'Cache SIMRS Terakhir' : 'Live SIMRS RME'})
                </h2>
                <p className="text-[11px] sm:text-xs text-[#5C647D]">
                  Rekap otomatis dari <code className="font-mono text-[10.5px]">rme_setting_kelengkapan</code> Rawat Inap, Rawat Jalan, dan IGD periode {activePeriodLabel}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('assembling')}
                className="no-print btn-blue-3d self-start sm:self-auto inline-flex items-center gap-1 rounded-full px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                <span>Buka KLPCM</span>
                <ArrowRight className="h-3.5 w-3.5 text-[#FDB0DC]" aria-hidden="true" />
              </button>
            </div>

            {/* 3 Service Summary Pills synced live from SIMRS RME */}
            <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {hasSimrsRmeRecap && activeRmeRecap
                ? (
                    [
                      {
                        key: 'ranap',
                        label: 'Rawat Inap (Ranap)',
                        summary: activeRmeRecap.kpis.byService.ranap,
                        card: 'border border-[#D5E1F0] bg-[#F4F8FC]',
                        val: 'text-[#02499C]',
                      },
                      {
                        key: 'rajal',
                        label: 'Rawat Jalan (Poli)',
                        summary: activeRmeRecap.kpis.byService.rajal,
                        card: 'border border-[#F6CDE5] bg-[#FFF5FB]',
                        val: 'text-black',
                      },
                      {
                        key: 'igd',
                        label: 'Gawat Darurat (IGD)',
                        summary: activeRmeRecap.kpis.byService.igd,
                        card: 'border border-[#D6DDE7] bg-[#F5F7FA]',
                        val: 'text-[#4C6D96]',
                      },
                    ] as const
                  ).map((svc) => (
                    <div
                      key={svc.key}
                      className={`${svc.card} rounded-2xl px-3.5 py-2.5 shadow-2xs`}
                    >
                      <p className="text-[10.5px] font-semibold text-[#5C647D]">
                        {svc.label}
                      </p>
                      <div className="mt-1 flex items-baseline justify-between gap-2">
                        <span
                          className={`font-mono text-base font-bold tabular-nums ${svc.val}`}
                        >
                          {svc.summary.totalBerkas > 0
                            ? `${svc.summary.docsFilledPct ?? svc.summary.avgCompletenessPct}%`
                            : '—'}
                        </span>
                        <span className="text-[10px] text-[#5C647D] tabular-nums">
                          {svc.summary.totalBerkas > 0
                            ? `${svc.summary.klpcmCount} KLPCM / ${svc.summary.totalBerkas}`
                            : 'Belum ada data'}
                        </span>
                      </div>
                    </div>
                  ))
                : tupoksiSummary.map((tp, tpIdx) => {
                    const tpStyles = [
                      { card: 'border border-[#D5E1F0] bg-[#F4F8FC]', val: 'text-[#02499C]' },
                      { card: 'border border-[#F6CDE5] bg-[#FFF5FB]', val: 'text-black' },
                      { card: 'border border-[#D6DDE7] bg-[#F5F7FA]', val: 'text-[#4C6D96]' },
                    ][tpIdx % 3];
                    return (
                      <div
                        key={tp.tupoksi}
                        className={`${tpStyles.card} rounded-2xl px-3.5 py-2.5 shadow-2xs`}
                      >
                        <p className="text-[10.5px] font-semibold text-[#5C647D]">
                          {tp.penanggungJawab}
                        </p>
                        <div className="mt-1 flex items-baseline justify-between gap-2">
                          <span className={`font-mono text-base font-bold tabular-nums ${tpStyles.val}`}>
                            {kpis.totalRecords > 0 ? `${tp.percentage}%` : '—'}
                          </span>
                          <span className="text-[10px] text-[#5C647D] tabular-nums">
                            {kpis.totalRecords > 0
                              ? `${tp.completeRecords}/${tp.totalRecords} lengkap`
                              : 'Menunggu SIMRS'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
            </div>

            {/* Unit KLPCM Table */}
            <div className="no-scrollbar mt-4 overflow-x-auto -mx-1 px-1">
              <table className="w-full min-w-[460px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E7EE] text-[11px] font-semibold text-[#5C647D]">
                    <th className="py-2 pr-3">Unit Layanan</th>
                    <th className="py-2 px-2 text-center">Berkas</th>
                    <th className="py-2 px-2 text-center">KLPCM</th>
                    <th className="py-2 px-2 text-center whitespace-nowrap">
                      Rata-rata RME
                    </th>
                    <th className="py-2 pl-2 text-center whitespace-nowrap">
                      Lengkap 100%
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF1F6] text-sm">
                  {priorityUnitRows ? (
                    priorityUnitRows.map((row) => (
                      <tr
                        key={`${row.layanan}-${row.ruangId}`}
                        onClick={() => onNavigateTab('assembling')}
                        className="hover:bg-[#F5F7FB] transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-[#EAF0F7] px-2 py-0.5 text-[10px] font-bold text-[#02499C]">
                              {getRecordServiceLabel(row.layanan)}
                            </span>
                            <span className="font-semibold text-black text-xs sm:text-sm">
                              {row.unitNama}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-xs text-black tabular-nums">
                          {row.totalBerkas}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-xs tabular-nums">
                          <span
                            className={
                              row.klpcmCount > 0
                                ? 'font-bold text-[#D9383A]'
                                : 'text-[#5C647D]'
                            }
                          >
                            {row.klpcmCount}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-xs font-semibold text-[#02499C] tabular-nums">
                          {row.persenLengkap}%
                        </td>
                        <td className="py-2.5 pl-2 text-center font-mono text-xs tabular-nums">
                          <span
                            className={
                              row.lengkap100Pct >= 95
                                ? 'font-semibold text-[#166534]'
                                : 'font-semibold text-black'
                            }
                          >
                            {row.lengkap100Count} ({row.lengkap100Pct}%)
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    consolidatedWards.map((ward) => (
                      <tr
                        key={ward.id}
                        className="hover:bg-[#F5F7FB] transition-colors"
                      >
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-black text-xs sm:text-sm">
                            {ward.nama}
                          </p>
                          <p className="text-[11px] text-[#5C647D]">
                            {ward.kelas} · {ward.jumlahTT} TT
                          </p>
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-xs text-[#5C647D]">
                          0
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-xs text-[#5C647D]">
                          —
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-xs text-[#5C647D]">
                          —
                        </td>
                        <td className="py-2.5 pl-2 text-center font-mono text-xs text-[#5C647D]">
                          —
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Right: Pastel Rose (#FDB0DC) "Perlu Tindakan" Panel with Crisp Black (#000000) & White Contrast */}
        <section className="card-pink-3d lg:col-span-5 flex flex-col justify-between rounded-[22px] sm:rounded-[26px] p-4 sm:p-6 text-black">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3.5 sm:pb-4 border-b border-black/15">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#02499C] text-white shadow-sm shrink-0">
                  <ListChecks className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-heading text-sm font-bold text-black">
                    Perlu Tindakan
                  </h2>
                  <p className="text-[11px] text-black/75">
                    Daftar tindak lanjut prioritas Unit Rekam Medis
                  </p>
                </div>
              </div>
              {actionItems.length > 0 && (
                <span className="rounded-full bg-[#02499C] px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-white tabular-nums">
                  {actionItems.length}
                </span>
              )}
            </div>

            <div className="no-scrollbar mt-3.5 sm:mt-4 space-y-2.5 max-h-[340px] overflow-y-auto pr-0.5">
              {actionItems.length === 0 ? (
                <div className="rounded-2xl border border-white/80 bg-white/80 px-4 py-6 text-center shadow-sm">
                  <CheckCircle2
                    className="mx-auto h-7 w-7 text-[#02499C]"
                    aria-hidden="true"
                  />
                  <p className="mt-2 text-xs font-bold text-black">
                    Semua tugas prioritas hari ini sudah tertangani
                  </p>
                  <p className="mt-1 text-[11px] text-[#4C5570]">
                    Tidak ada berkas tertunda atau antrean audit KLPCM yang menumpuk.
                  </p>
                </div>
              ) : (
                actionItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={item.onClick}
                      className="w-full text-left rounded-2xl border border-white/90 bg-white/85 px-3.5 py-3 flex items-center justify-between gap-3 shadow-[0_6px_14px_-4px_rgba(0,0,0,0.12)] hover:bg-white transition-colors cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${
                            item.urgent
                              ? 'bg-[#02499C] text-[#FDB0DC]'
                              : 'bg-[#E9F0F8] text-[#02499C]'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" aria-hidden={true} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-black leading-snug">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#4C5570] leading-snug">
                            {item.detail}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="rounded-full bg-[#02499C] text-white px-2.5 py-0.5 font-mono text-xs font-extrabold tabular-nums">
                          {item.count}
                        </span>
                        <ArrowRight
                          className="h-3.5 w-3.5 text-black/60"
                          aria-hidden="true"
                        />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="no-print mt-4 sm:mt-5 pt-3.5 sm:pt-4 border-t border-black/15 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateTab('ekspedisi')}
              className="btn-blue-3d inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full px-3 sm:px-4 py-2 text-[11px] sm:text-xs font-extrabold text-white whitespace-nowrap cursor-pointer"
            >
              <Stethoscope className="h-3.5 w-3.5 text-[#FDB0DC] shrink-0" aria-hidden="true" />
              <span>Ekspedisi Rajal</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (onNavigateSensusSubTab) {
                  onNavigateSensusSubTab('laporan');
                } else {
                  onNavigateTab('sensus');
                }
              }}
              className="btn-blue-3d inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full px-3 sm:px-4 py-2 text-[11px] sm:text-xs font-extrabold text-white whitespace-nowrap cursor-pointer"
            >
              <Clock className="h-3.5 w-3.5 text-[#FDB0DC] shrink-0" aria-hidden="true" />
              <span>Laporan Sensus</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
