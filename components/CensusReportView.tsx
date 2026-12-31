'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type {
  CensusReportPeriodSelection,
  CensusReportPeriodType,
  DailyCensusEntry,
  DailyCensusSheet,
  WardMaster,
} from '@/lib/rm-types';
import {
  MONTH_NAMES_ID,
  MONTH_SHORT_NAMES_ID,
  aggregateCensusReport,
  formatIdDecimal,
  getLocalCurrentMonthYear,
  getLocalTodayIso,
} from '@/lib/rm-calculations';

interface CensusReportViewProps {
  census: DailyCensusEntry[];
  censusSheets: DailyCensusSheet[];
  wards: WardMaster[];
  onPeriodChange?: (period: CensusReportPeriodSelection) => void;
}

const PERIOD_TYPE_TABS: Array<{ id: CensusReportPeriodType; label: string }> = [
  { id: 'bulanan', label: 'Bulanan' },
  { id: 'triwulan', label: 'Triwulan' },
  { id: 'semester', label: 'Semester' },
  { id: 'tahunan', label: 'Tahunan' },
];

const QUARTER_OPTIONS: Array<{ value: 1 | 2 | 3 | 4; label: string; months: string }> = [
  { value: 1, label: 'Triwulan I', months: 'Jan – Mar' },
  { value: 2, label: 'Triwulan II', months: 'Apr – Jun' },
  { value: 3, label: 'Triwulan III', months: 'Jul – Sep' },
  { value: 4, label: 'Triwulan IV', months: 'Okt – Des' },
];

const SEMESTER_OPTIONS: Array<{ value: 1 | 2; label: string; months: string }> = [
  { value: 1, label: 'Semester I', months: 'Jan – Jun' },
  { value: 2, label: 'Semester II', months: 'Jul – Des' },
];

function getInitialPeriodSelection(
  entries: DailyCensusEntry[],
  sheets: DailyCensusSheet[]
): CensusReportPeriodSelection {
  const dates: string[] = [];
  for (const s of sheets) {
    if (s.tanggal && s.tanggal.length >= 7) dates.push(s.tanggal);
  }
  for (const e of entries) {
    if (e.tanggal && e.tanggal.length >= 7) dates.push(e.tanggal);
  }
  dates.sort((a, b) => b.localeCompare(a));
  const fallbackMonthYear = getLocalCurrentMonthYear();
  const latest = dates[0] ?? getLocalTodayIso();
  const year = Number(latest.slice(0, 4)) || fallbackMonthYear.year;
  const month = Number(latest.slice(5, 7)) || fallbackMonthYear.month;
  const quarter = (Math.floor((month - 1) / 3) + 1) as 1 | 2 | 3 | 4;
  const semester = (month <= 6 ? 1 : 2) as 1 | 2;

  return {
    type: 'bulanan',
    year,
    month,
    quarter,
    semester,
  };
}

export default function CensusReportView({
  census,
  censusSheets,
  wards,
  onPeriodChange,
}: CensusReportViewProps) {
  const [period, setPeriod] = useState<CensusReportPeriodSelection>(() =>
    getInitialPeriodSelection(census, censusSheets)
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState<number>(period.year);
  const [calMotionPhase, setCalMotionPhase] = useState<'a' | 'b' | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onPeriodChange?.(period);
  }, [period, onPeriodChange]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setPickerOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setPickerOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const report = useMemo(
    () => aggregateCensusReport(census, censusSheets, wards, period),
    [census, censusSheets, wards, period]
  );

  // Months (YYYY-MM) that currently have census entries or sheets for subtle data dot hints
  const activeMonthKeys = useMemo(() => {
    const set = new Set<string>();
    for (const s of censusSheets) {
      if (s.tanggal.length >= 7) set.add(s.tanggal.slice(0, 7));
    }
    for (const e of census) {
      if (e.tanggal.length >= 7) set.add(e.tanggal.slice(0, 7));
    }
    return set;
  }, [census, censusSheets]);

  const activeYears = useMemo(() => {
    const set = new Set<number>();
    for (const key of activeMonthKeys) {
      const y = Number(key.slice(0, 4));
      if (!Number.isNaN(y)) set.add(y);
    }
    return set;
  }, [activeMonthKeys]);

  function triggerCalMotion() {
    setCalMotionPhase((prev) => (prev === 'a' ? 'b' : 'a'));
  }

  function handleSwitchPeriodType(nextType: CensusReportPeriodType) {
    setPeriod((prev) => ({
      ...prev,
      type: nextType,
      year: pickerYear,
    }));
  }

  function handleSelectMonth(monthIndex: number) {
    const quarter = (Math.floor((monthIndex - 1) / 3) + 1) as 1 | 2 | 3 | 4;
    const semester = (monthIndex <= 6 ? 1 : 2) as 1 | 2;
    setPeriod({
      type: 'bulanan',
      year: pickerYear,
      month: monthIndex,
      quarter,
      semester,
    });
    setPickerOpen(false);
  }

  function handleSelectQuarter(q: 1 | 2 | 3 | 4) {
    setPeriod((prev) => ({
      ...prev,
      type: 'triwulan',
      year: pickerYear,
      quarter: q,
      semester: q <= 2 ? 1 : 2,
    }));
    setPickerOpen(false);
  }

  function handleSelectSemester(sem: 1 | 2) {
    setPeriod((prev) => ({
      ...prev,
      type: 'semester',
      year: pickerYear,
      semester: sem,
    }));
    setPickerOpen(false);
  }

  function handleSelectYear(y: number) {
    setPickerYear(y);
    setPeriod((prev) => ({
      ...prev,
      type: 'tahunan',
      year: y,
    }));
    setPickerOpen(false);
  }

  const thBlueBase =
    'border border-white/35 bg-[#02499C] text-white font-bold select-none align-middle text-center';
  const thBlueVertical =
    'border border-white/35 bg-[#02499C] text-white font-bold select-none align-middle text-center px-1 py-2.5';
  const thIndexBlue =
    'border border-white/35 bg-[#01397A] text-white font-bold font-mono text-[10px] py-1 text-center tabular-nums select-none';
  const tdData =
    'border border-black px-1.5 py-1.5 text-center font-mono text-[11px] xl:text-xs text-[#000000] tabular-nums';
  const tdTotal =
    'border border-black bg-[#E5EDF5] px-1.5 py-2 text-center font-mono text-[11px] xl:text-xs font-bold text-[#000000] tabular-nums';

  const yearGrid = [pickerYear - 2, pickerYear - 1, pickerYear, pickerYear + 1];

  return (
    <div className="space-y-4">
      {/* Page Title & Top-Right Period Picker + Actions */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3.5 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl sm:text-[28px] font-bold tracking-tight text-black leading-tight text-balance">
            LAPORAN SENSUS <span className="text-[#02499C]">RAWAT INAP</span>
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#5C647D]">
            Rekapitulasi otomatis dari Sensus Harian Rawat Inap &amp; perhitungan BOR, LOS, TOI, BTO, NDR, dan GDR.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          {/* Top-Right Multi-Granularity Period Picker (Bulanan, Triwulan, Semester, Tahunan) */}
          <div className="relative" ref={pickerRef}>
            <button
              type="button"
              onClick={() => {
                triggerCalMotion();
                setPickerYear(period.year);
                setPickerOpen((prev) => !prev);
              }}
              onMouseEnter={triggerCalMotion}
              onTouchStart={triggerCalMotion}
              aria-expanded={pickerOpen}
              aria-haspopup="dialog"
              aria-label={`Pilih periode laporan sensus rawat inap, saat ini ${report.periodMeta.label}`}
              className="period-cal-trigger btn-blue-3d inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02499C] focus-visible:ring-offset-2"
            >
              <Calendar
                data-cal-motion={calMotionPhase ?? undefined}
                className="period-cal-icon h-4 w-4 text-white shrink-0"
                aria-hidden="true"
              />
              <span className="whitespace-nowrap">{report.periodMeta.shortLabel}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-white/90 transition-transform duration-150 ${
                  pickerOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {pickerOpen && (
              <div
                role="dialog"
                aria-label="Pilih periode laporan sensus rawat inap"
                className="neu-card absolute right-0 mt-2.5 w-[min(22rem,calc(100vw-2rem))] rounded-[22px] p-3.5 z-50"
              >
                {/* 4 Period Type Tabs: Bulanan | Triwulan | Semester | Tahunan */}
                <div
                  role="tablist"
                  aria-label="Jenis periode laporan"
                  className="grid grid-cols-4 gap-1 rounded-2xl bg-[#EEF2FA] p-1"
                >
                  {PERIOD_TYPE_TABS.map((tab) => {
                    const active = period.type === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => handleSwitchPeriodType(tab.id)}
                        className={`rounded-xl px-2 py-1.5 text-[11px] font-bold transition-all cursor-pointer ${
                          active
                            ? 'bg-[#02499C] text-white shadow-xs'
                            : 'text-[#475569] hover:text-[#02499C]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* Year Switcher */}
                <div className="mt-3 flex items-center justify-between px-1">
                  <button
                    type="button"
                    onClick={() => setPickerYear((y) => Math.max(2020, y - 1))}
                    aria-label="Tahun sebelumnya"
                    className="neu-pill-3d flex h-7 w-7 items-center justify-center rounded-full text-[#000000] hover:text-[#02499C] cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="font-heading text-sm font-bold text-[#000000] tabular-nums">
                    Tahun {pickerYear}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickerYear((y) => Math.min(2035, y + 1))}
                    aria-label="Tahun berikutnya"
                    className="neu-pill-3d flex h-7 w-7 items-center justify-center rounded-full text-[#000000] hover:text-[#02499C] cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Dynamic Option Grid */}
                {period.type === 'bulanan' && (
                  <div className="mt-3 grid grid-cols-3 gap-1.5">
                    {MONTH_SHORT_NAMES_ID.map((shortMonth, idx) => {
                      const monthNum = idx + 1;
                      const isSelected =
                        period.type === 'bulanan' &&
                        period.year === pickerYear &&
                        period.month === monthNum;
                      const monthKey = `${pickerYear}-${String(monthNum).padStart(2, '0')}`;
                      const hasData = activeMonthKeys.has(monthKey);
                      return (
                        <button
                          key={shortMonth}
                          type="button"
                          onClick={() => handleSelectMonth(monthNum)}
                          aria-label={`${MONTH_NAMES_ID[idx]} ${pickerYear}`}
                          className={`relative flex items-center justify-center rounded-xl py-2 text-xs font-semibold transition-all cursor-pointer ${
                            isSelected
                              ? 'btn-blue-3d text-white font-bold'
                              : 'bg-[#F4F6FB] text-[#000000] hover:bg-[#E5EEFF] hover:text-[#02499C]'
                          }`}
                        >
                          <span>{shortMonth}</span>
                          {hasData && (
                            <span
                              aria-hidden="true"
                              className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                                isSelected ? 'bg-[#FDB0DC]' : 'bg-[#02499C]'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {period.type === 'triwulan' && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {QUARTER_OPTIONS.map((q) => {
                      const isSelected =
                        period.type === 'triwulan' &&
                        period.year === pickerYear &&
                        period.quarter === q.value;
                      return (
                        <button
                          key={q.value}
                          type="button"
                          onClick={() => handleSelectQuarter(q.value)}
                          className={`flex flex-col items-start rounded-xl px-3 py-2.5 text-left transition-all cursor-pointer ${
                            isSelected
                              ? 'btn-blue-3d text-white'
                              : 'bg-[#F4F6FB] text-[#000000] hover:bg-[#E5EEFF] hover:text-[#02499C]'
                          }`}
                        >
                          <span className="text-xs font-bold">{q.label}</span>
                          <span
                            className={`text-[10px] ${
                              isSelected ? 'text-white/85' : 'text-[#5C647D]'
                            }`}
                          >
                            {q.months} {pickerYear}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {period.type === 'semester' && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {SEMESTER_OPTIONS.map((s) => {
                      const isSelected =
                        period.type === 'semester' &&
                        period.year === pickerYear &&
                        period.semester === s.value;
                      return (
                        <button
                          key={s.value}
                          type="button"
                          onClick={() => handleSelectSemester(s.value)}
                          className={`flex flex-col items-start rounded-xl px-3 py-3 text-left transition-all cursor-pointer ${
                            isSelected
                              ? 'btn-blue-3d text-white'
                              : 'bg-[#F4F6FB] text-[#000000] hover:bg-[#E5EEFF] hover:text-[#02499C]'
                          }`}
                        >
                          <span className="text-xs font-bold">{s.label}</span>
                          <span
                            className={`text-[10px] ${
                              isSelected ? 'text-white/85' : 'text-[#5C647D]'
                            }`}
                          >
                            {s.months} {pickerYear}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {period.type === 'tahunan' && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {yearGrid.map((y) => {
                      const isSelected =
                        period.type === 'tahunan' && period.year === y;
                      const hasData = activeYears.has(y);
                      return (
                        <button
                          key={y}
                          type="button"
                          onClick={() => handleSelectYear(y)}
                          className={`relative flex items-center justify-between rounded-xl px-3 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                            isSelected
                              ? 'btn-blue-3d text-white'
                              : 'bg-[#F4F6FB] text-[#000000] hover:bg-[#E5EEFF] hover:text-[#02499C]'
                          }`}
                        >
                          <span>Tahun {y}</span>
                          {hasData && (
                            <span
                              aria-hidden="true"
                              className={`h-2 w-2 rounded-full ${
                                isSelected ? 'bg-[#FDB0DC]' : 'bg-[#02499C]'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="mt-3 flex items-center justify-between border-t border-[#E6E8EE] pt-2.5 text-[10px] text-[#5C647D]">
                  <span>Durasi Periode (t):</span>
                  <span className="font-mono font-bold text-[#02499C] tabular-nums">
                    {report.periodMeta.periodDays} hari kalender
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Excel-Style Official Recap Worksheet Card (Rekap Sensus 21 Kolom) */}
      <div className="rounded-[18px] border-2 border-black bg-white p-2.5 sm:p-4 shadow-sm">
        {/* Top Period Banner matching reference sheet */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#02499C] pb-2">
          <p className="font-heading text-xs sm:text-sm font-extrabold tracking-wide text-[#DC2626] uppercase">
            {report.periodMeta.bannerLabel}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-[#475569]">
            <span className="rounded-md bg-[#EEF4FF] px-2 py-0.5 font-semibold text-[#02499C]">
              {report.recordedDatesCount > 0
                ? `${report.recordedDatesCount} hari sensus tercatat`
                : 'Belum ada input sensus pada periode ini'}
            </span>
            <span className="font-mono tabular-nums text-[#000000]">
              t = {report.periodMeta.periodDays} hr · TT = {report.totalTT}
            </span>
          </div>
        </div>

        {/* 21-Column Official Monthly/Periodic Census Recap Table */}
        <div className="no-scrollbar overflow-x-auto">
          <table
            aria-label="Tabel Laporan Sensus Rawat Inap 21 Kolom"
            className="w-full min-w-[1140px] border-collapse border-2 border-black text-black"
          >
            <thead>
              {/* Header Row 1 */}
              <tr>
                <th
                  rowSpan={3}
                  className={`${thBlueBase} w-[195px] px-2.5 py-2 text-[11px] tracking-wide uppercase whitespace-nowrap`}
                >
                  RUANG PERAWATAN
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[44px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    PASIEN AWAL
                  </span>
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[44px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    PASIEN MASUK
                  </span>
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[44px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    PASIEN PINDAHAN
                  </span>
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[46px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    PASIEN
                    <br />
                    DIPINDAHKAN
                  </span>
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[46px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    PASIEN
                    <br />
                    KELUAR HIDUP
                  </span>
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[48px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    PASIEN MATI
                    <br />
                    (8+9+10+11)
                  </span>
                </th>
                <th
                  colSpan={2}
                  className={`${thBlueBase} px-1 py-1 text-[10px] tracking-wide uppercase`}
                >
                  PERINCI
                </th>
                <th
                  colSpan={2}
                  className={`${thBlueBase} px-1 py-1 text-[10px] tracking-wide uppercase`}
                >
                  PERINCI
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[50px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    PASIEN KELUAR
                    <br />
                    HIDUP DAN MATI
                  </span>
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[44px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    LAMA DIRAWAT
                  </span>
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[54px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[9.5px] leading-tight tracking-wide uppercase">
                    PASIEN MASUK &amp; KELUAR
                    <br />
                    PADA HARI YANG SAMA
                  </span>
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[46px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    HARI PERAWATAN
                  </span>
                </th>
                <th
                  colSpan={4}
                  className={`${thBlueBase} px-1 py-1 text-[10px] tracking-wide uppercase`}
                >
                  PERINCI JUMLAH
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[44px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    NON KELAS
                  </span>
                </th>
                <th rowSpan={3} className={`${thBlueVertical} min-w-[50px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[9.5px] leading-tight tracking-wide uppercase">
                    PASIEN SISA (YANG
                    <br />
                    MASIH DIRAWAT)
                  </span>
                </th>
              </tr>

              {/* Header Row 2 */}
              <tr>
                <th colSpan={2} className={`${thBlueVertical} py-2`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    KURANG 48 JAM
                  </span>
                </th>
                <th colSpan={2} className={`${thBlueVertical} py-2`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    48 JAM &amp; LEBIH
                  </span>
                </th>
                <th rowSpan={2} className={`${thBlueVertical} min-w-[46px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    KELAS UTAMA
                    <br />
                    (VIP)
                  </span>
                </th>
                <th rowSpan={2} className={`${thBlueVertical} min-w-[42px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    KELAS 1
                  </span>
                </th>
                <th rowSpan={2} className={`${thBlueVertical} min-w-[42px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    KELAS 2
                  </span>
                </th>
                <th rowSpan={2} className={`${thBlueVertical} min-w-[42px]`}>
                  <span className="inline-block [writing-mode:vertical-rl] rotate-180 text-[10px] leading-tight tracking-wide uppercase">
                    KELAS 3
                  </span>
                </th>
              </tr>

              {/* Header Row 3 (Gender L/P subheaders) */}
              <tr>
                <th className={`${thBlueBase} min-w-[34px] py-1 text-[10px]`}>L</th>
                <th className={`${thBlueBase} min-w-[34px] py-1 text-[10px]`}>P</th>
                <th className={`${thBlueBase} min-w-[34px] py-1 text-[10px]`}>L</th>
                <th className={`${thBlueBase} min-w-[34px] py-1 text-[10px]`}>P</th>
              </tr>

              {/* Header Row 4 (Column Numbers 1..21) */}
              <tr>
                {Array.from({ length: 21 }, (_, idx) => (
                  <th key={idx + 1} className={thIndexBlue}>
                    {idx + 1}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {report.rows.map((row) => (
                <tr
                  key={row.wardId}
                  className="bg-white even:bg-[#F9FBFF] hover:bg-[#EAF0F7] transition-colors"
                >
                  <td className="border border-black px-2.5 py-1.5 text-left text-[11px] xl:text-xs font-bold text-[#000000] uppercase whitespace-nowrap">
                    {row.wardName}
                  </td>
                  <td className={tdData}>{row.pasienAwal}</td>
                  <td className={tdData}>{row.pasienMasuk}</td>
                  <td className={tdData}>{row.pasienPindahan}</td>
                  <td className={tdData}>{row.pasienDipindahkan}</td>
                  <td className={tdData}>{row.pasienKeluarHidup}</td>
                  <td className={tdData}>{row.pasienMati}</td>
                  <td className={tdData}>{row.matiKurang48L}</td>
                  <td className={tdData}>{row.matiKurang48P}</td>
                  <td className={tdData}>{row.matiLebih48L}</td>
                  <td className={tdData}>{row.matiLebih48P}</td>
                  <td className={`${tdData} font-semibold`}>{row.keluarHidupDanMati}</td>
                  <td className={tdData}>{row.lamaDirawat}</td>
                  <td className={tdData}>{row.masukKeluarHariSama}</td>
                  <td className={`${tdData} font-semibold`}>{row.hariPerawatan}</td>
                  <td className={tdData}>{row.kelasVip}</td>
                  <td className={tdData}>{row.kelas1}</td>
                  <td className={tdData}>{row.kelas2}</td>
                  <td className={tdData}>{row.kelas3}</td>
                  <td className={tdData}>{row.nonKelas}</td>
                  <td className={tdData}>{row.pasienSisa}</td>
                </tr>
              ))}
            </tbody>

            <tfoot>
              <tr>
                <td className="border border-black bg-[#E5EDF5] px-2.5 py-2 text-center text-xs font-extrabold tracking-wide text-[#000000] uppercase">
                  JUMLAH
                </td>
                <td className={tdTotal}>{report.totals.pasienAwal}</td>
                <td className={tdTotal}>{report.totals.pasienMasuk}</td>
                <td
                  className={tdTotal}
                  title="Mutasi pindahan antar ruang dihitung 0 pada total rumah sakit"
                >
                  {report.totals.pasienPindahan}
                </td>
                <td
                  className={tdTotal}
                  title="Mutasi dipindahkan antar ruang dihitung 0 pada total rumah sakit"
                >
                  {report.totals.pasienDipindahkan}
                </td>
                <td className={tdTotal}>{report.totals.pasienKeluarHidup}</td>
                <td className={tdTotal}>{report.totals.pasienMati}</td>
                <td className={tdTotal}>{report.totals.matiKurang48L}</td>
                <td className={tdTotal}>{report.totals.matiKurang48P}</td>
                <td className={tdTotal}>{report.totals.matiLebih48L}</td>
                <td className={tdTotal}>{report.totals.matiLebih48P}</td>
                <td className={tdTotal}>{report.totals.keluarHidupDanMati}</td>
                <td className={tdTotal}>{report.totals.lamaDirawat}</td>
                <td className={tdTotal}>{report.totals.masukKeluarHariSama}</td>
                <td
                  className={tdTotal}
                  title={
                    report.totals.hariPerawatan < report.totals.lamaDirawat
                      ? `HP SHRI (${report.totals.hariPerawatan}) < LD (${report.totals.lamaDirawat}) karena pasien akhir (${report.totals.pasienSisa}) lebih rendah dari pasien awal (${report.totals.pasienAwal}) akibat limpahan LD lintas bulan.`
                      : 'Hari Perawatan (+1 anti-hitung ganda per bed, maks. kapasitas TT/hari)'
                  }
                >
                  {report.totals.hariPerawatan}
                </td>
                <td className={tdTotal}>{report.totals.kelasVip}</td>
                <td className={tdTotal}>{report.totals.kelas1}</td>
                <td className={tdTotal}>{report.totals.kelas2}</td>
                <td className={tdTotal}>{report.totals.kelas3}</td>
                <td className={tdTotal}>{report.totals.nonKelas}</td>
                <td className={tdTotal}>{report.totals.pasienSisa}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Lower Summary Section: Exact Image 2 KET / TT / JML TT / BOR-GDR Table + Formula Reference */}
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-[minmax(475px,530px)_1fr] gap-4 items-start">
          {/* Left: Exact Excel KET + Bed Capacity Breakdown + Hospital Indicators */}
          <div className="no-scrollbar overflow-x-auto">
            <table
              aria-label="Keterangan Kapasitas Tempat Tidur dan Indikator BOR LOS TOI BTO NDR GDR"
              className="w-full min-w-[460px] border-collapse border border-black text-xs"
            >
              <tbody>
                <tr className="bg-[#EEF4FF]">
                  <td className="border border-black px-2.5 py-1.5 font-bold text-[#000000] uppercase whitespace-nowrap">
                    KET :
                  </td>
                  <td className="border border-black px-2.5 py-1.5 text-center font-bold text-[#000000] w-[225px]">
                    TT
                  </td>
                  <td className="border border-black px-2.5 py-1.5 text-center font-mono text-sm font-extrabold text-[#DC2626] tabular-nums w-[76px]">
                    {report.totalTT}
                  </td>
                </tr>

                {/* Spacer row matching reference layout */}
                <tr>
                  <td className="border border-black h-3 bg-white" />
                  <td className="border border-black h-3 bg-white" />
                  <td className="border border-black h-3 bg-white" />
                </tr>

                {/* Per-Ward Bed Capacity Rows synced automatically from Master Ruang Perawatan */}
                {report.rows.map((row) => (
                  <tr key={`tt-${row.wardId}`} className="bg-white hover:bg-[#F8FAFF]">
                    <td className="border border-black px-2.5 py-1 font-bold text-[#000000] uppercase text-[11px] whitespace-nowrap">
                      JML TT {row.wardName}
                    </td>
                    <td className="border border-black px-2.5 py-1 text-center text-[10px] leading-snug text-[#64748B]">
                      {row.wardKelas}
                    </td>
                    <td className="border border-black px-2.5 py-1 text-center font-mono text-sm font-bold text-[#DC2626] tabular-nums">
                      {row.jumlahTT}
                    </td>
                  </tr>
                ))}

                {/* 6 Official Hospital Service Indicators (BOR, LOS, TOI, BTO, NDR, GDR) */}
                {[
                  {
                    code: 'BOR',
                    value: formatIdDecimal(report.indicators.bor, 1),
                    unit: '%',
                  },
                  {
                    code: 'LOS',
                    value: formatIdDecimal(report.indicators.los, 2),
                    unit: 'hari',
                  },
                  {
                    code: 'TOI',
                    value: formatIdDecimal(report.indicators.toi, 2),
                    unit: 'hari',
                  },
                  {
                    code: 'BTO',
                    value: formatIdDecimal(report.indicators.bto, 1),
                    unit: 'kali',
                  },
                  {
                    code: 'NDR',
                    value: formatIdDecimal(report.indicators.ndr, 2),
                    unit: '‰',
                  },
                  {
                    code: 'GDR',
                    value: formatIdDecimal(report.indicators.gdr, 2),
                    unit: '‰',
                  },
                ].map((metric) => (
                  <tr key={metric.code} className="bg-[#FFF9F9]">
                    <td className="border border-black px-2.5 py-1.5 font-extrabold text-sm text-[#DC2626] tracking-wide">
                      {metric.code}
                    </td>
                    <td className="border border-black px-2.5 py-1.5 text-center font-mono text-sm font-extrabold text-[#DC2626] tabular-nums">
                      {metric.value}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-center text-[11px] font-medium text-[#64748B]">
                      {metric.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Right: Compact Live Formula & Period Reference Box */}
          <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
              <h2 className="font-heading text-xs sm:text-sm font-bold text-[#02499C] uppercase tracking-wide">
                Ringkasan Rumus &amp; Parameter Otomatis
              </h2>
              <span className="rounded-full bg-[#02499C] px-2.5 py-0.5 text-[10px] font-bold text-white">
                {report.periodMeta.label}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[10px] font-semibold text-[#64748B] uppercase">
                  Hari Periode (t)
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-[#000000] tabular-nums">
                  {report.periodMeta.periodDays} hari
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[10px] font-semibold text-[#64748B] uppercase">
                  Hari Perawatan (HP)
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-[#000000] tabular-nums">
                  {report.totals.hariPerawatan}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                <p className="text-[10px] font-semibold text-[#64748B] uppercase">
                  Keluar H+M (D)
                </p>
                <p className="mt-0.5 font-mono text-sm font-bold text-[#000000] tabular-nums">
                  {report.totals.keluarHidupDanMati}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] text-[#334155]">
              <p>
                <span className="font-bold text-[#02499C]">BOR</span> = (HP ÷ (TT × t)) × 100%{' '}
                <span className="text-[#64748B]">(Ideal: 60–85%)</span>
              </p>
              <p>
                <span className="font-bold text-[#02499C]">LOS</span> = Lama Dirawat ÷ Keluar (H+M){' '}
                <span className="text-[#64748B]">(Ideal: 6–9 hr)</span>
              </p>
              <p>
                <span className="font-bold text-[#02499C]">TOI</span> = ((TT × t) − HP) ÷ Keluar (H+M){' '}
                <span className="text-[#64748B]">(Ideal: 1–3 hr)</span>
              </p>
              <p>
                <span className="font-bold text-[#02499C]">BTO</span> = Keluar (H+M) ÷ Jumlah TT{' '}
                <span className="text-[#64748B]">(Ideal: 2–4/bln · 40–50/thn)</span>
              </p>
              <p>
                <span className="font-bold text-[#02499C]">NDR</span> = (Mati ≥48j ÷ Keluar H+M) × 1000‰{' '}
                <span className="text-[#64748B]">(Ideal: &lt; 25‰)</span>
              </p>
              <p>
                <span className="font-bold text-[#02499C]">GDR</span> = (Total Mati ÷ Keluar H+M) × 1000‰{' '}
                <span className="text-[#64748B]">(Ideal: ≤ 45‰)</span>
              </p>
              <div className="sm:col-span-2 border-t border-[#E2E8F0] pt-1.5 text-[10.5px] leading-relaxed text-[#475569] space-y-0.5">
                <p>
                  <span className="font-bold text-black">Hari Perawatan (HP)</span> = Pasien Sisa (jam 24.00) + Masuk &amp; Keluar hari sama + Pulang (+1 bila bed tidak langsung dipakai pasien baru, maks. kapasitas TT/hari)
                </p>
                <p>
                  <span className="font-bold text-black">Lama Dirawat (LD)</span> = Tanggal Keluar − Tanggal Masuk (min. 1 hari bila masuk &amp; keluar hari sama).
                </p>
              </div>
              {report.totals.hariPerawatan < report.totals.lamaDirawat && (
                <div className="sm:col-span-2 mt-1 rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] px-3 py-2 text-[10.5px] leading-relaxed text-[#92400E]">
                  <span className="font-bold">Catatan Validasi SIRS Online v3.0.0:</span> Pada periode ini{' '}
                  <span className="font-mono font-bold">HP SHRI ({report.totals.hariPerawatan}) &lt; LD ({report.totals.lamaDirawat})</span>{' '}
                  karena jumlah pasien akhir ({report.totals.pasienSisa}) lebih rendah dari pasien awal ({report.totals.pasienAwal}) akibat limpahan Lama Dirawat pasien lintas bulan. Metode SHRI tetap akurat untuk BOR riil tanpa inflasi &gt;100%; perhatikan validasi Poin 15 (HP &ge; LD) bila menginput manual ke portal SIRS Online.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
