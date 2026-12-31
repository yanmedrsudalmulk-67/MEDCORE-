'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Calendar,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  TOP_DISEASE_RANAP_ROOMS,
  type CensusReportPeriodSelection,
  type CensusReportPeriodType,
  type DailyCensusSheet,
  type MedicalRecordFile,
  type TopDiseaseCategory,
  type TopDiseaseRoomSummary,
  type TopDiseasesReportPayload,
} from '@/lib/rm-types';
import {
  MONTH_NAMES_ID,
  MONTH_SHORT_NAMES_ID,
  calculateTopDiseasesFromLocalRecords,
  formatIdDecimal,
  getCensusReportPeriodMeta,
  getLocalCurrentMonthYear,
} from '@/lib/rm-calculations';

interface TopDiseasesViewProps {
  records: MedicalRecordFile[];
  censusSheets: DailyCensusSheet[];
  onExportCsv?: (filename: string, csvContent: string, description: string) => void;
}

const CATEGORY_TABS: Array<{
  id: TopDiseaseCategory;
  label: string;
  tableHeading: string;
  countUnitLabel: string;
  shortLabel: string;
}> = [
  {
    id: 'ranap',
    label: 'RL 4.2 10 Besar Penyakit Rawat Inap',
    tableHeading: 'Tabel 10 Besar Penyakit Rawat Inap',
    countUnitLabel: 'kasus',
    shortLabel: 'Rawat Inap',
  },
  {
    id: 'rl52',
    label: 'RL 5.2 10 Besar Kasus Baru Rawat Jalan',
    tableHeading: 'Tabel RL 5.2 10 Besar Kasus Baru Rawat Jalan',
    countUnitLabel: 'kasus baru',
    shortLabel: 'RL 5.2 Kasus Baru',
  },
  {
    id: 'rl53',
    label: 'RL 5.3 10 Besar Kunjungan Rawat Jalan',
    tableHeading: 'Tabel RL 5.3 10 Besar Kunjungan Rawat Jalan',
    countUnitLabel: 'kunjungan',
    shortLabel: 'RL 5.3 Kunjungan',
  },
  {
    id: 'kematian',
    label: 'RL 4.3 10 Besar Kematian Rawat Inap',
    tableHeading: 'Tabel RL 4.3 10 Besar Kematian Rawat Inap',
    countUnitLabel: 'kasus',
    shortLabel: 'RL 4.3 Kematian',
  },
];

const CATEGORY_CARD_PALETTE = [
  {
    cardClass: 'neu-card border-t-4 border-t-[#02499C]',
    titleClass: 'text-[#5C647D]',
    valueClass: 'text-[#02499C]',
    unitClass: 'text-[#5C647D]',
    activeClass: 'outline-2 outline-[#02499C] outline-offset-2 -translate-y-0.5',
    idleClass: 'hover:-translate-y-0.5',
  },
  {
    cardClass: 'border border-[#C8D8EC] bg-[#7093BD]/15 shadow-sm',
    titleClass: 'text-[#395578]',
    valueClass: 'text-black',
    unitClass: 'text-[#395578]',
    activeClass: 'outline-2 outline-[#02499C] outline-offset-2 -translate-y-0.5 shadow-md',
    idleClass: 'hover:-translate-y-0.5 hover:shadow-md',
  },
  {
    cardClass: 'border border-[#F5CBE2] bg-[#FDB0DC]/32 shadow-sm',
    titleClass: 'text-black/75',
    valueClass: 'text-black',
    unitClass: 'text-black/70',
    activeClass: 'outline-2 outline-[#02499C] outline-offset-2 -translate-y-0.5 shadow-md',
    idleClass: 'hover:-translate-y-0.5 hover:shadow-md',
  },
  {
    cardClass: 'bg-[#02499C] text-white shadow-sm',
    titleClass: 'text-white/75',
    valueClass: 'text-[#FDB0DC]',
    unitClass: 'text-white/70',
    activeClass: 'outline-2 outline-[#02499C] outline-offset-2 -translate-y-0.5 shadow-md',
    idleClass: 'hover:-translate-y-0.5 hover:shadow-md',
  },
] as const;

const PERIOD_TYPES: Array<{ id: CensusReportPeriodType; label: string }> = [
  { id: 'bulanan', label: 'Bulanan' },
  { id: 'triwulan', label: 'Triwulan' },
  { id: 'semester', label: 'Semester' },
  { id: 'tahunan', label: 'Tahunan' },
];

export default function TopDiseasesView({
  records,
  censusSheets,
}: TopDiseasesViewProps) {
  const initialMonthYear = useMemo(() => getLocalCurrentMonthYear(), []);
  const yearOptions = useMemo(() => {
    const y = initialMonthYear.year;
    return [y - 2, y - 1, y, y + 1];
  }, [initialMonthYear.year]);

  const [periodType, setPeriodType] =
    useState<CensusReportPeriodType>('bulanan');
  const [selectedYear, setSelectedYear] = useState<number>(initialMonthYear.year);
  const [selectedMonth, setSelectedMonth] = useState<number>(
    initialMonthYear.month
  );
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(
    () => (Math.ceil(initialMonthYear.month / 3) as 1 | 2 | 3 | 4) || 1
  );
  const [selectedSemester, setSelectedSemester] = useState<1 | 2>(() =>
    initialMonthYear.month <= 6 ? 1 : 2
  );
  const [activeCategory, setActiveCategory] =
    useState<TopDiseaseCategory>('ranap');
  const [selectedRanapRoomId, setSelectedRanapRoomId] = useState<string>('all');

  const [remoteData, setRemoteData] = useState<TopDiseasesReportPayload | null>(
    null
  );
  const [fetchError, setFetchError] = useState<string | null>(null);

  const selection = useMemo<CensusReportPeriodSelection>(
    () => ({
      type: periodType,
      year: selectedYear,
      month: selectedMonth,
      quarter: selectedQuarter,
      semester: selectedSemester,
    }),
    [periodType, selectedYear, selectedMonth, selectedQuarter, selectedSemester]
  );

  const periodMeta = useMemo(
    () => getCensusReportPeriodMeta(selection),
    [selection]
  );

  const localFallbackData = useMemo(
    () =>
      calculateTopDiseasesFromLocalRecords(
        records,
        censusSheets,
        periodMeta.startDate,
        periodMeta.endDate,
        periodMeta.label
      ),
    [records, censusSheets, periodMeta.startDate, periodMeta.endDate, periodMeta.label]
  );

  const fetchTopDiseasesForSelection = useCallback(
    async (
      sel: CensusReportPeriodSelection,
      signal?: AbortSignal
    ): Promise<{ data?: TopDiseasesReportPayload; error?: string }> => {
      try {
        const qs = new URLSearchParams({
          type: sel.type,
          year: String(sel.year),
          month: String(sel.month),
          quarter: String(sel.quarter),
          semester: String(sel.semester),
        });
        const res = await fetch(`/api/simrs/top-diseases?${qs.toString()}`, {
          cache: 'no-store',
          signal,
        });
        const json = (await res.json()) as {
          ok?: boolean;
          data?: TopDiseasesReportPayload;
          error?: string;
        };
        if (json.ok && json.data) {
          return { data: json.data };
        }
        return {
          error: json.error || 'Gagal memuat data SIMRS, memakai cache lokal.',
        };
      } catch {
        return {
          error: 'Tidak dapat terhubung ke server API, memakai cache lokal.',
        };
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchTopDiseasesForSelection(selection, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.data) {
        setRemoteData(res.data);
        setFetchError(null);
      } else if (res.error) {
        setFetchError(res.error);
      }
    });
    return () => {
      controller.abort();
    };
  }, [selection, fetchTopDiseasesForSelection]);

  const activeData =
    remoteData &&
    remoteData.startDate === periodMeta.startDate &&
    remoteData.endDate === periodMeta.endDate
      ? remoteData
      : localFallbackData;

  const activeCategoryMeta =
    CATEGORY_TABS.find((t) => t.id === activeCategory) ?? CATEGORY_TABS[0];
  const categorySummary = activeData.categories?.[activeCategory] ?? {
    category: activeCategory,
    rows: [],
    totalCasesInCategory: 0,
  };
  const isRl5View = activeCategory === 'rl52' || activeCategory === 'rl53';

  const ranapRoomsList = useMemo<TopDiseaseRoomSummary[]>(() => {
    const map = new Map((activeData.ranapRooms ?? []).map((rm) => [rm.roomId, rm]));
    return TOP_DISEASE_RANAP_ROOMS.map((def) => {
      return (
        map.get(def.id) ?? {
          roomId: def.id,
          roomName: def.nama,
          totalCases: 0,
          rows: [],
        }
      );
    });
  }, [activeData.ranapRooms]);

  const activeRanapRoom = useMemo(
    () =>
      activeCategory === 'ranap' && selectedRanapRoomId !== 'all'
        ? ranapRoomsList.find((r) => r.roomId === selectedRanapRoomId) ?? null
        : null,
    [activeCategory, selectedRanapRoomId, ranapRoomsList]
  );

  const rows = activeRanapRoom ? activeRanapRoom.rows : categorySummary.rows;
  const activeTotalCases = activeRanapRoom
    ? activeRanapRoom.totalCases
    : categorySummary.totalCasesInCategory;
  const activeScopeShortLabel = activeRanapRoom
    ? activeRanapRoom.roomName
    : activeCategoryMeta.shortLabel;
  const activeTableHeading = activeRanapRoom
    ? `Tabel 10 Besar Penyakit ${activeRanapRoom.roomName}`
    : activeCategoryMeta.tableHeading;
  const maxCases =
    rows.length > 0
      ? Math.max(
          ...rows.map((r) =>
            activeCategory === 'rl52' ? r.kasusBaru : r.totalKasus
          ),
          1
        )
      : 1;

  const totals = useMemo(() => {
    let baruLakiLaki = 0;
    let baruPerempuan = 0;
    let lakiLaki = 0;
    let perempuan = 0;
    let kasusBaru = 0;
    let kasusLama = 0;
    let matiLakiLaki = 0;
    let matiPerempuan = 0;
    let matiTotal = 0;
    let topTenCases = 0;
    for (const r of rows) {
      baruLakiLaki += r.baruLakiLaki ?? 0;
      baruPerempuan += r.baruPerempuan ?? 0;
      lakiLaki += r.lakiLaki;
      perempuan += r.perempuan;
      kasusBaru += r.kasusBaru;
      kasusLama += r.kasusLama;
      matiLakiLaki += r.matiLakiLaki ?? 0;
      matiPerempuan += r.matiPerempuan ?? 0;
      matiTotal += r.matiTotal ?? 0;
      topTenCases += r.totalKasus;
    }
    const primaryTopTenTotal =
      activeCategory === 'rl52' ? kasusBaru : topTenCases;
    return {
      baruLakiLaki,
      baruPerempuan,
      lakiLaki,
      perempuan,
      kasusBaru,
      kasusLama,
      matiLakiLaki,
      matiPerempuan,
      matiTotal,
      topTenCases,
      primaryTopTenTotal,
      allCategoryCases: activeTotalCases,
    };
  }, [rows, activeTotalCases, activeCategory]);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header & Period Filter Card */}
      <section className="neu-card rounded-[26px] p-4 sm:p-5 lg:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-lg sm:text-2xl font-bold tracking-tight text-black">
              10 Besar Penyakit &amp; <span className="text-[#02499C]">Penyebab Kematian</span>
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                activeData.source === 'simrs' && !activeData.offline
                  ? 'bg-[#E9F1FA] text-[#02499C] border border-[#7093BD]/50'
                  : activeData.source === 'simrs' && activeData.offline
                    ? 'bg-[#EAF2FB] text-[#1E3A5F] border border-[#7093BD]/60'
                    : 'bg-[#FDEBF5] text-black border border-[#FDB0DC]'
              }`}
            >
              {activeData.source === 'simrs' && !activeData.offline ? (
                <>
                  <Wifi className="h-3 w-3" aria-hidden="true" />
                  <span>Live SIMRS · SIRS RL</span>
                </>
              ) : activeData.source === 'simrs' && activeData.offline ? (
                <>
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  <span>Cache SIMRS Terakhir (Offline)</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  <span>Cache Lokal Offline</span>
                </>
              )}
            </span>
          </div>
        </div>

        {/* Period Controls Row */}
        <div className="no-print flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-[#E6E9F2]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C647D] mr-1">
              <Calendar className="h-3.5 w-3.5 text-[#02499C]" aria-hidden="true" />
              <span>Periode:</span>
            </span>
            {PERIOD_TYPES.map((pt) => {
              const active = periodType === pt.id;
              return (
                <button
                  key={pt.id}
                  type="button"
                  onClick={() => setPeriodType(pt.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#02499C] text-white shadow-xs'
                      : 'bg-[#EEF2F7] text-[#4C5570] hover:bg-[#E1E8F2] hover:text-[#02499C]'
                  }`}
                >
                  {pt.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Pilih tahun laporan penyakit"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="rounded-xl border border-[#C9D6E6] bg-white px-3 py-1.5 text-xs font-semibold text-black focus:outline-none focus:ring-2 focus:ring-[#02499C]"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  Tahun {yr}
                </option>
              ))}
            </select>

            {periodType === 'bulanan' && (
              <select
                aria-label="Pilih bulan laporan penyakit"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="rounded-xl border border-[#C9D6E6] bg-white px-3 py-1.5 text-xs font-semibold text-black focus:outline-none focus:ring-2 focus:ring-[#02499C]"
              >
                {MONTH_NAMES_ID.map((name, idx) => (
                  <option key={name} value={idx + 1}>
                    {name} ({MONTH_SHORT_NAMES_ID[idx]})
                  </option>
                ))}
              </select>
            )}

            {periodType === 'triwulan' && (
              <select
                aria-label="Pilih triwulan laporan penyakit"
                value={selectedQuarter}
                onChange={(e) =>
                  setSelectedQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)
                }
                className="rounded-xl border border-[#C9D6E6] bg-white px-3 py-1.5 text-xs font-semibold text-black focus:outline-none focus:ring-2 focus:ring-[#02499C]"
              >
                <option value={1}>Triwulan I (Jan–Mar)</option>
                <option value={2}>Triwulan II (Apr–Jun)</option>
                <option value={3}>Triwulan III (Jul–Sep)</option>
                <option value={4}>Triwulan IV (Okt–Des)</option>
              </select>
            )}

            {periodType === 'semester' && (
              <select
                aria-label="Pilih semester laporan penyakit"
                value={selectedSemester}
                onChange={(e) =>
                  setSelectedSemester(Number(e.target.value) as 1 | 2)
                }
                className="rounded-xl border border-[#C9D6E6] bg-white px-3 py-1.5 text-xs font-semibold text-black focus:outline-none focus:ring-2 focus:ring-[#02499C]"
              >
                <option value={1}>Semester I (Jan–Jun)</option>
                <option value={2}>Semester II (Jul–Des)</option>
              </select>
            )}
          </div>
        </div>

        {fetchError && (
          <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
            {fetchError}
          </p>
        )}

        {/* Category Tabs: disamakan dengan 4 warna card ringkasan Ekspedisi */}
        <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1 items-stretch">
          {CATEGORY_TABS.map((tab, idx) => {
            const active = activeCategory === tab.id;
            const count =
              activeData.categories?.[tab.id]?.totalCasesInCategory ?? 0;
            const palette = CATEGORY_CARD_PALETTE[idx % CATEGORY_CARD_PALETTE.length];
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setActiveCategory(tab.id);
                  if (tab.id !== 'ranap') {
                    setSelectedRanapRoomId('all');
                  }
                }}
                className={`flex flex-col justify-between gap-1 rounded-2xl px-4 py-3 text-left transition-all duration-200 cursor-pointer ${
                  palette.cardClass
                } ${active ? palette.activeClass : palette.idleClass}`}
              >
                <p className={`text-[11px] sm:text-xs font-semibold leading-snug ${palette.titleClass}`}>
                  {tab.label}
                </p>
                <p className={`mt-0.5 text-lg sm:text-xl font-bold tabular-nums ${palette.valueClass}`}>
                  {count.toLocaleString('id-ID')}{' '}
                  <span className={`text-xs font-medium ${palette.unitClass}`}>
                    {tab.countUnitLabel}
                  </span>
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Top 10 Table with Connected Sensus-Style Room Sheets (for Ranap) */}
      <div className={activeCategory === 'ranap' ? 'pt-2 sm:pt-3' : ''}>
        {activeCategory === 'ranap' && (
          <div
            role="tablist"
            aria-label="Sheet Ruangan Rawat Inap"
            className="no-scrollbar no-print relative z-10 flex items-end gap-1 pl-5 overflow-x-auto pb-[2px] -mb-[2px] md:overflow-visible md:pb-0 md:mb-0"
          >
            {[
              { id: 'all', label: 'Semua Ruangan' },
              ...ranapRoomsList.map((room) => ({
                id: room.roomId,
                label: room.roomName,
              })),
            ].map((sheet) => {
              const isActive = selectedRanapRoomId === sheet.id;
              return (
                <button
                  key={sheet.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setSelectedRanapRoomId(sheet.id)}
                  className={`inline-flex shrink-0 items-center rounded-t-lg px-4 text-xs font-bold whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'relative z-10 md:-mb-[2px] border-2 border-b-0 border-black bg-white pt-2 pb-2.5 text-[#02499C]'
                      : 'border border-b-0 border-black/30 bg-[#EEF2F6] py-1.5 text-[#475569] hover:bg-[#E2E8F0] hover:text-[#02499C]'
                  }`}
                >
                  <span>{sheet.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <section
          className={
            activeCategory === 'ranap'
              ? 'relative z-0 rounded-[18px] border-2 border-black bg-white p-4 sm:p-5 lg:p-6 shadow-sm'
              : 'neu-card rounded-[26px] p-4 sm:p-5 lg:p-6'
          }
        >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="font-heading text-base font-bold text-black flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#02499C]" aria-hidden="true" />
            <span>{activeTableHeading}</span>
          </h3>
        </div>

        {rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#7093BD]/50 bg-[#F6F8FC] px-5 py-10 text-center">
            <p className="text-sm font-bold text-black">
              Belum ada data diagnosa {activeScopeShortLabel} pada periode{' '}
              {periodMeta.label}
            </p>
            <p className="mt-1 text-xs text-[#5C647D]">
              Pastikan kode diagnosa ICD-10 utama sudah terisi pada SIMRS Khanza (
              <code>diagnosa_pasien</code> prioritas 1) atau coba pilih periode bulan/tahun lain.
            </p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto rounded-xl border border-[#CBD5E1]">
            <table
              className={`w-full table-fixed border-collapse text-xs sm:text-[13px] ${
                isRl5View || activeCategory === 'ranap'
                  ? 'min-w-[980px]'
                  : 'min-w-[780px]'
              }`}
            >
              <colgroup>
                <col className="w-[50px]" />
                <col className="w-[90px]" />
                <col />
                {isRl5View ? (
                  <>
                    <col className="w-[68px]" />
                    <col className="w-[68px]" />
                    <col className="w-[88px]" />
                    <col className="w-[96px]" />
                    <col className="w-[96px]" />
                    <col className="w-[118px]" />
                  </>
                ) : activeCategory === 'ranap' ? (
                  <>
                    <col className="w-[68px]" />
                    <col className="w-[68px]" />
                    <col className="w-[88px]" />
                    <col className="w-[68px]" />
                    <col className="w-[68px]" />
                    <col className="w-[88px]" />
                  </>
                ) : (
                  <>
                    <col className="w-[90px]" />
                    <col className="w-[90px]" />
                    <col className="w-[112px]" />
                  </>
                )}
                <col className="w-[152px]" />
              </colgroup>
              <thead>
                <tr className="bg-[#02499C] text-white">
                  <th className="border-r border-white/25 px-2.5 py-3 text-center font-bold">
                    No
                  </th>
                  <th className="border-r border-white/25 px-2.5 py-3 text-center font-bold">
                    ICD-10
                  </th>
                  <th className="border-r border-white/25 px-2.5 py-3 text-center font-bold">
                    Nama Penyakit / Diagnosa
                  </th>
                  {isRl5View ? (
                    <>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Baru L
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Baru P
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Total Baru
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Kunjungan L
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Kunjungan P
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Total Kunjungan
                      </th>
                    </>
                  ) : activeCategory === 'ranap' ? (
                    <>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Hidup &amp; Mati L
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Hidup &amp; Mati P
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Total Hidup &amp; Mati
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Keluar Mati L
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Keluar Mati P
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Total Keluar Mati
                      </th>
                    </>
                  ) : (
                    <>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Keluar Mati L
                      </th>
                      <th className="border-r border-white/25 px-2 py-3 text-center font-bold">
                        Keluar Mati P
                      </th>
                      <th className="border-r border-white/25 px-2.5 py-3 text-center font-bold">
                        Total Keluar Mati
                      </th>
                    </>
                  )}
                  <th className="px-3 py-3 text-left font-bold">
                    Proporsi (%)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#CBD5E1]">
                {rows.map((row) => {
                  const rowPrimaryVal =
                    activeCategory === 'rl52' ? row.kasusBaru : row.totalKasus;
                  const barWidth = Math.max(
                    6,
                    Math.round((rowPrimaryVal / maxCases) * 100)
                  );
                  return (
                    <tr
                      key={`${row.rank}-${row.kodeIcd10}`}
                      className="hover:bg-[#F5F8FC] transition-colors"
                    >
                      <td className="border-r border-[#CBD5E1] px-2.5 py-3 text-center">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold ${
                            row.rank === 1
                              ? 'bg-[#FDB0DC] text-black ring-1 ring-black/15'
                              : row.rank <= 3
                              ? 'bg-[#7093BD] text-white'
                              : 'bg-[#F1F3F7] text-black'
                          }`}
                        >
                          {row.rank}
                        </span>
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2.5 py-3 text-center font-mono font-bold text-[#02499C] truncate">
                        {row.kodeIcd10}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2.5 py-3 text-left font-medium text-black break-words">
                        {row.namaPenyakit}
                      </td>
                      {isRl5View ? (
                        <>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-black">
                            {(row.baruLakiLaki ?? 0).toLocaleString('id-ID')}
                          </td>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-black">
                            {(row.baruPerempuan ?? 0).toLocaleString('id-ID')}
                          </td>
                          <td
                            className={`border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums ${
                              activeCategory === 'rl52'
                                ? 'font-extrabold text-[#02499C]'
                                : 'font-semibold text-[#02499C]'
                            }`}
                          >
                            {row.kasusBaru.toLocaleString('id-ID')}
                          </td>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-black">
                            {row.lakiLaki.toLocaleString('id-ID')}
                          </td>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-black">
                            {row.perempuan.toLocaleString('id-ID')}
                          </td>
                          <td
                            className={`border-r border-[#CBD5E1] px-2.5 py-3 text-center tabular-nums ${
                              activeCategory === 'rl53'
                                ? 'font-extrabold text-black'
                                : 'font-bold text-black'
                            }`}
                          >
                            {row.totalKasus.toLocaleString('id-ID')}
                          </td>
                        </>
                      ) : activeCategory === 'ranap' ? (
                        <>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-black">
                            {row.lakiLaki.toLocaleString('id-ID')}
                          </td>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-black">
                            {row.perempuan.toLocaleString('id-ID')}
                          </td>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums font-extrabold text-[#02499C]">
                            {row.totalKasus.toLocaleString('id-ID')}
                          </td>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-black">
                            {(row.matiLakiLaki ?? 0).toLocaleString('id-ID')}
                          </td>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-black">
                            {(row.matiPerempuan ?? 0).toLocaleString('id-ID')}
                          </td>
                          <td className="border-r border-[#CBD5E1] px-2.5 py-3 text-center tabular-nums font-bold text-[#DC2626]">
                            {(row.matiTotal ?? 0).toLocaleString('id-ID')}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-black">
                            {row.lakiLaki.toLocaleString('id-ID')}
                          </td>
                          <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-black">
                            {row.perempuan.toLocaleString('id-ID')}
                          </td>
                          <td className="border-r border-[#CBD5E1] px-2.5 py-3 text-center tabular-nums font-extrabold text-[#DC2626]">
                            {row.totalKasus.toLocaleString('id-ID')}
                          </td>
                        </>
                      )}
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#E6EDF5]">
                            <div
                              className={`h-full rounded-full ${
                                row.rank === 1
                                  ? 'bg-[#FDB0DC]'
                                  : row.rank <= 3
                                    ? 'bg-[#02499C]'
                                    : 'bg-[#7093BD]'
                              }`}
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                          <span className="w-11 text-right text-[11px] font-bold tabular-nums text-[#02499C]">
                            {formatIdDecimal(row.persentase, 1)}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-[#EEF3F9] font-bold text-black border-t-2 border-[#7093BD]/50">
                  <td className="border-r border-[#CBD5E1] px-2.5 py-3 text-center" colSpan={3}>
                    TOTAL 10 BESAR DIAGNOSA ({activeScopeShortLabel.toUpperCase()})
                  </td>
                  {isRl5View ? (
                    <>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums">
                        {totals.baruLakiLaki.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums">
                        {totals.baruPerempuan.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-[#02499C]">
                        {totals.kasusBaru.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums">
                        {totals.lakiLaki.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums">
                        {totals.perempuan.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2.5 py-3 text-center tabular-nums text-black">
                        {totals.topTenCases.toLocaleString('id-ID')}
                      </td>
                    </>
                  ) : activeCategory === 'ranap' ? (
                    <>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums">
                        {totals.lakiLaki.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums">
                        {totals.perempuan.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums text-[#02499C]">
                        {totals.topTenCases.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums">
                        {totals.matiLakiLaki.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums">
                        {totals.matiPerempuan.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2.5 py-3 text-center tabular-nums text-[#DC2626]">
                        {totals.matiTotal.toLocaleString('id-ID')}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums">
                        {totals.lakiLaki.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2 py-3 text-center tabular-nums">
                        {totals.perempuan.toLocaleString('id-ID')}
                      </td>
                      <td className="border-r border-[#CBD5E1] px-2.5 py-3 text-center tabular-nums text-[#DC2626]">
                        {totals.topTenCases.toLocaleString('id-ID')}
                      </td>
                    </>
                  )}
                  <td className="px-3 py-3 text-right tabular-nums text-[#02499C]">
                    {totals.allCategoryCases > 0
                      ? `${formatIdDecimal(
                          (totals.primaryTopTenTotal / totals.allCategoryCases) * 100,
                          1
                        )}%`
                      : '0,0%'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        </section>
      </div>
    </div>
  );
}
