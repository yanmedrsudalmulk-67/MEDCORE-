'use client';

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  History,
} from 'lucide-react';
import KineticKpiCards from '@/components/KineticKpiCards';
import type {
  ActiveTab,
  ActivityLogItem,
  DailyCensusEntry,
  MedicalRecordFile,
  WardMaster,
} from '@/lib/rm-types';
import {
  SITI_HINDUN_OUTLINE_IMAGE,
  SITI_HINDUN_POPOUT_IMAGE,
} from '@/lib/rm-assets';
import {
  MONTH_NAMES_ID,
  MONTH_SHORT_NAMES_ID,
  aggregateWardQuality,
  calculateAssemblingKPIs,
  calculateHospitalIndicators,
  filterCensusByPeriod,
  filterRecordsByPeriod,
  formatPeriodKey,
  formatPeriodLabel,
  getAvailablePeriodKeys,
} from '@/lib/rm-calculations';

interface OverviewViewProps {
  records: MedicalRecordFile[];
  census: DailyCensusEntry[];
  wards: WardMaster[];
  activityLog: ActivityLogItem[];
  onNavigateTab: (tab: ActiveTab) => void;
}

const YEAR_OPTIONS = [2024, 2025, 2026, 2027, 2028] as const;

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
  wards,
  activityLog,
  onNavigateTab,
}: OverviewViewProps) {
  const greeting = useSyncExternalStore(
    subscribeGreetingClock,
    getGreetingClientSnapshot,
    getGreetingServerSnapshot
  );

  // Default period: Desember 2026 (matches current active hospital month & census data)
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [selectedMonth, setSelectedMonth] = useState<number>(12);
  const [pickerYear, setPickerYear] = useState<number>(2026);
  const [periodOpen, setPeriodOpen] = useState<boolean>(false);
  const [periodIconTick, setPeriodIconTick] = useState<number>(0);
  const periodRef = useRef<HTMLDivElement>(null);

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

  const activePeriodKey = formatPeriodKey(selectedYear, selectedMonth);
  const activePeriodLabel = formatPeriodLabel(selectedYear, selectedMonth);

  const availablePeriodSet = useMemo(
    () => new Set(getAvailablePeriodKeys(records, census)),
    [records, census]
  );

  const periodRecords = useMemo(
    () => filterRecordsByPeriod(records, activePeriodKey),
    [records, activePeriodKey]
  );

  const periodCensus = useMemo(
    () => filterCensusByPeriod(census, activePeriodKey),
    [census, activePeriodKey]
  );

  const kpis = useMemo(
    () => calculateAssemblingKPIs(periodRecords),
    [periodRecords]
  );

  const indicators = useMemo(
    () => calculateHospitalIndicators(periodCensus, wards),
    [periodCensus, wards]
  );

  const wardQuality = useMemo(
    () => aggregateWardQuality(periodRecords, wards),
    [periodRecords, wards]
  );

  return (
    <div className="flex flex-col">
      {/* Page Greeting Header + Top-Right Month/Year Period Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-heading text-[22px] sm:text-[28px] lg:text-[30px] font-bold tracking-tight text-[#0F4ABE] leading-tight text-balance">
            Hai, {greeting} Siti Hindun!
          </h1>
          <p className="mt-1 text-xs sm:text-sm italic text-[#5C647D] leading-relaxed">
            Siap memantau kelengkapan berkas, indikator rawat inap, dan laporan layanan RSUD Al-Mulk hari ini.
          </p>
        </div>

        {/* Period Picker Trigger & Month/Year Dropdown */}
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
              setPickerYear(selectedYear);
              setPeriodOpen((prev) => !prev);
            }}
            aria-expanded={periodOpen}
            aria-haspopup="dialog"
            aria-label={`Pilih periode bulan dan tahun, saat ini ${activePeriodLabel}`}
            className="btn-blue-3d group inline-flex min-h-[42px] items-center gap-2.5 rounded-full px-4 py-2 text-xs sm:text-sm font-bold text-white whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4ABE] focus-visible:ring-offset-2"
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
            <span className="tracking-tight">{activePeriodLabel}</span>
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
              aria-label="Pilih periode bulan dan tahun"
              className="neu-card absolute left-0 sm:left-auto sm:right-0 mt-2.5 w-[280px] sm:w-[304px] rounded-[22px] p-3.5 z-50"
            >
              {/* Year Selector Row */}
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E6E8EE]">
                <button
                  type="button"
                  onClick={() => setPickerYear((y) => Math.max(2020, y - 1))}
                  aria-label="Tahun sebelumnya"
                  className="neu-pill-3d flex h-8 w-8 items-center justify-center rounded-full text-[#0A1638] hover:text-[#0F4ABE] cursor-pointer"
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
                  className="neu-inset-3d rounded-full px-4 py-1.5 text-sm font-bold text-[#0A1638] tabular-nums cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#0F4ABE]"
                >
                  {Array.from(
                    new Set([...YEAR_OPTIONS, pickerYear, selectedYear])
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
                  className="neu-pill-3d flex h-8 w-8 items-center justify-center rounded-full text-[#0A1638] hover:text-[#0F4ABE] cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* 12-Month Grid */}
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                {MONTH_SHORT_NAMES_ID.map((shortLabel, idx) => {
                  const monthNum = idx + 1;
                  const key = formatPeriodKey(pickerYear, monthNum);
                  const isSelected =
                    selectedYear === pickerYear && selectedMonth === monthNum;
                  const hasData = availablePeriodSet.has(key);

                  return (
                    <button
                      key={key}
                      type="button"
                      aria-label={`${MONTH_NAMES_ID[idx]} ${pickerYear}`}
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelectedYear(pickerYear);
                        setSelectedMonth(monthNum);
                        setPeriodOpen(false);
                      }}
                      className={`relative flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4ABE] ${
                        isSelected
                          ? 'btn-blue-3d text-white font-bold'
                          : 'text-[#0A1638] hover:bg-[#EEF2FF] hover:text-[#0F4ABE]'
                      }`}
                    >
                      <span>{shortLabel}</span>
                      {hasData && (
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${
                            isSelected ? 'bg-[#FACC15]' : 'bg-[#0F4ABE]'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Hero Row: Image-2 Solid Cobalt Blue 3D Pop-Out Banner + Yellow Bottom Waves & 2x2 Physical 3D Cards */}
      <section
        aria-label="Profil Kepala Unit Rekam Medis dan indikator utama unit rekam medis"
        className="mt-0.5 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch"
      >
        {/* Left: Editorial Poster Style #0F4ABE 3D Pop-Out Hero Card */}
        <div className="group relative lg:col-span-5 mx-auto w-full max-w-[540px] lg:max-w-none pt-[68px] sm:pt-[62px] lg:pt-[66px] min-h-[332px] sm:min-h-[346px] lg:min-h-[354px]">
          <div className="card-blue-3d absolute inset-x-0 bottom-0 top-[68px] sm:top-[62px] lg:top-[66px] overflow-hidden rounded-[24px] sm:rounded-[28px]">
            {/* Minimal Editorial Top Micro-Header Strip */}
            <div className="pointer-events-none absolute inset-x-3 sm:inset-x-4 top-2 sm:top-2.5 z-[3] flex items-center justify-between border-b border-white/22 pb-1 text-[7.5px] sm:text-[8.5px] font-bold tracking-[0.14em] sm:tracking-[0.16em] text-white/80 uppercase">
              <span>UNIT REKAM MEDIS</span>
              <span>KLPCM · SHRI · RJ</span>
            </div>

            {/* Clean Wide Wave Line at 3/4 Bottom Area in App Standard Golden Yellow-Orange (Uniform Blue Background) */}
            <svg
              viewBox="0 0 520 300"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 z-[1] h-full w-full"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="heroStandardWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#FDE047" />
                  <stop offset="50%" stopColor="#FACC15" />
                  <stop offset="100%" stopColor="#EAB308" />
                </linearGradient>
              </defs>

              {/* Companion wave line closely above the main wide wave */}
              <path
                d="M -14 186 C 115 200, 230 216, 350 194 S 468 180, 534 194"
                fill="none"
                stroke="#FACC15"
                strokeWidth="3.2"
                strokeOpacity="0.92"
                strokeLinecap="round"
              />

              {/* Main wider/thicker smooth wave line positioned slightly higher in the 3/4 area */}
              <path
                d="M -14 204 C 115 218, 230 234, 350 212 S 468 198, 534 212"
                fill="none"
                stroke="url(#heroStandardWaveGrad)"
                strokeWidth="22"
                strokeLinecap="round"
              />
            </svg>

            {/* Clean Chalk & Tape Rekam Medis Annotations */}
            {/* Left Side: Crown above "ASS", Arrow above "ASSEMBLING", & Bold Rising Wavy Curve under "KLPCM 100%" */}
            <div className="pointer-events-none absolute left-3.5 sm:left-4 top-[54px] sm:top-[66px] z-[4] -rotate-[7deg] select-none">
              {/* Hand-drawn Crown directly above "ASS" of ASSEMBLING */}
              <svg
                viewBox="0 0 38 24"
                className="absolute -top-[20px] sm:-top-[24px] left-[1px] sm:left-[2px] h-[18px] w-[28px] sm:h-[22px] sm:w-[34px] -rotate-[5deg] overflow-visible"
                aria-hidden="true"
              >
                <path
                  d="M 4 19 L 2 6 L 12 13 L 19 3 L 26 13 L 36 6 L 33 19 Z"
                  fill="rgba(250, 204, 21, 0.16)"
                  stroke="#FACC15"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="2" cy="4.5" r="1.5" fill="#FEF08A" />
                <circle cx="19" cy="1.8" r="1.7" fill="#FEF08A" />
                <circle cx="36" cy="4.5" r="1.5" fill="#FEF08A" />
              </svg>

              {/* White Curved Arrow cleanly above the right end of ASSEMBLING without touching text */}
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
                ASSEMBLING
              </p>
              <p className="font-handwriting text-[13px] sm:text-[16px] font-bold text-[#FEF08A] leading-tight mt-1">
                KLPCM 100%
              </p>

              {/* Single Bold Wavy Line directly below KLPCM 100% with a clean small gap */}
              <svg
                viewBox="0 0 112 14"
                className="mt-1.5 h-[11px] w-[86px] sm:h-[13px] sm:w-[104px] overflow-visible"
                aria-hidden="true"
              >
                <path
                  d="M 2 9 C 11 2, 20 13, 30 7 C 40 1, 49 13, 59 7 C 69 1, 78 13, 88 7 C 96 2, 103 11, 110 5"
                  fill="none"
                  stroke="#FACC15"
                  strokeWidth="3.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <div className="pointer-events-none hidden sm:flex absolute left-4 top-[134px] z-[4] flex-col items-start gap-2 select-none">
              <span className="-rotate-[4deg] rounded-[3px] border border-white/60 bg-[#082468]/92 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-white shadow-sm">
                ICD-10 READY
              </span>
              <span className="rotate-[2deg] rounded-[3px] border border-[#FACC15]/75 bg-[#071D54]/92 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#FDE047] shadow-sm">
                ≤ 2×24 JAM
              </span>
            </div>

            {/* Right Side: #REKAM MEDIS + Yellow Curved Arrow shifted left with clean gap */}
            <div className="pointer-events-none absolute right-3 sm:right-4 top-[42px] sm:top-[56px] z-[4] rotate-[6deg] text-right select-none">
              {/* Yellow Curved Arrow shifted cleanly to the left of #REKAM MEDIS */}
              <svg
                viewBox="0 0 64 32"
                className="absolute -left-[56px] sm:-left-[68px] -top-[4px] sm:-top-[5px] h-[23px] w-[46px] sm:h-[27px] sm:w-[54px] -rotate-[6deg] overflow-visible"
                aria-hidden="true"
              >
                <path
                  d="M 58 8 C 38 3, 20 8, 6 25"
                  fill="none"
                  stroke="#FACC15"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <path
                  d="M 16 22 L 5 26 L 8 15"
                  fill="none"
                  stroke="#FACC15"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              <p className="hero-chalk-text font-marker text-[11px] sm:text-[14px] tracking-wide text-white leading-[1.05]">
                #REKAM
              </p>
              <p className="hero-chalk-text font-marker text-[12px] sm:text-[15px] tracking-wide text-[#FACC15] leading-[1.05]">
                MEDIS
              </p>
            </div>

            <div className="pointer-events-none hidden sm:flex absolute right-4 top-[120px] z-[4] flex-col items-end select-none">
              <span className="rotate-[3deg] rounded-[3px] border border-white/60 bg-[#082468]/92 px-2 py-0.5 font-mono text-[9.5px] font-bold tracking-wider text-white shadow-sm">
                BOR · TOI · LOS
              </span>
            </div>

            {/* Layer 1: Hand-Cut Paper Outline Layer STRICTLY CLIPPED inside the Blue Card and flush with bottom border */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 -top-[68px] sm:-top-[62px] lg:-top-[66px] z-[6] flex items-end justify-center px-1">
              <div className="relative h-[320px] w-[262px] sm:h-[388px] sm:w-[318px] lg:h-[406px] lg:w-[334px] shrink-0 origin-bottom will-change-transform transition-transform duration-200 ease-out group-hover:scale-[1.015]">
                <Image
                  src={SITI_HINDUN_OUTLINE_IMAGE}
                  alt=""
                  aria-hidden="true"
                  fill
                  priority
                  sizes="(max-width: 640px) 262px, (max-width: 1024px) 318px, 334px"
                  referrerPolicy="no-referrer"
                  className="object-contain object-bottom"
                />
              </div>
            </div>
          </div>

          {/* Layer 2: Clean Un-Outlined Portrait Layer popping out above the Blue Card and flush with bottom border */}
          <div className="pointer-events-none absolute inset-x-[2px] bottom-[2px] top-0 z-10 flex items-end justify-center overflow-hidden rounded-b-[22px] sm:rounded-b-[26px] px-1">
            <div className="relative h-[320px] w-[262px] sm:h-[388px] sm:w-[318px] lg:h-[406px] lg:w-[334px] shrink-0 origin-bottom will-change-transform transition-transform duration-200 ease-out group-hover:scale-[1.015]">
              <Image
                src={SITI_HINDUN_POPOUT_IMAGE}
                alt="Siti Hindun, A.Md.Kes — Kepala Unit Rekam Medis RSUD Al-Mulk"
                fill
                priority
                sizes="(max-width: 640px) 262px, (max-width: 1024px) 318px, 334px"
                referrerPolicy="no-referrer"
                className="object-contain object-bottom"
              />
            </div>
          </div>

          {/* Crisp Floating 3D Identity Pills at Bottom Edge */}
          <div className="absolute inset-x-[2px] bottom-[2px] z-20 flex items-end justify-between gap-2 px-3 sm:px-4 pb-3 sm:pb-3.5">
            <div className="neu-pill-3d min-w-0 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5 py-1.5 sm:py-2">
              <p className="truncate text-[12.5px] sm:text-[15px] font-extrabold tracking-tight text-[#0A1638]">
                Siti Hindun, A.Md.Kes
              </p>
              <p className="text-[10px] sm:text-[11px] font-bold text-[#0F4ABE] truncate">
                Kepala Unit Rekam Medis
              </p>
            </div>
            <span className="neu-pill-3d shrink-0 rounded-full px-2.5 sm:px-3.5 py-1 sm:py-1.5 text-[10.5px] sm:text-xs font-bold tracking-wide text-[#0F4ABE]">
              RSUD Al-Mulk
            </span>
          </div>
        </div>

        {/* Right: 2x2 Kinetic UI Animation Cards (Pinterest pin/993184524087955458 style) */}
        <KineticKpiCards kpis={kpis} indicators={indicators} />
      </section>

      {/* Main 2-column content: Tactile 3D Ward Quality Matrix + Solid Cobalt Blue Activity Feed */}
      <div className="mt-5 sm:mt-6 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Left: Ward Quality Breakdown */}
        <section className="neu-card lg:col-span-7 rounded-[22px] sm:rounded-[26px] p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3.5 sm:pb-4 border-b border-[#E4E7EE]">
            <div>
              <h2 className="font-heading text-sm sm:text-base font-bold text-[#0A1638]">
                Rekap Mutu Assembling per Ruang Perawatan
              </h2>
              <p className="text-[11px] sm:text-xs text-[#5C647D]">
                Perbandingan kelengkapan dokumen dan ketepatan pengembalian antar bangsal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('assembling')}
              className="no-print btn-blue-3d self-start sm:self-auto inline-flex items-center gap-1 rounded-full px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              <span>Buka Assembling</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="no-scrollbar mt-3.5 sm:mt-4 overflow-x-auto -mx-1 px-1">
            <table className="w-full min-w-[460px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E7EE] text-[11px] font-semibold text-[#5C647D]">
                  <th className="py-2.5 pr-3">Ruang / Bangsal</th>
                  <th className="py-2.5 px-2 text-center">TT</th>
                  <th className="py-2.5 px-2 text-center">Berkas</th>
                  <th className="py-2.5 px-2 text-center">KLPCM</th>
                  <th className="py-2.5 px-2 text-center">Lengkap</th>
                  <th className="py-2.5 pl-2 text-center whitespace-nowrap">≤ 2×24 Jam</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF1F6] text-sm">
                {wardQuality.map((row) => (
                  <tr key={row.ruangId} className="hover:bg-[#F5F7FB] transition-colors">
                    <td className="py-2.5 sm:py-3 pr-3">
                      <p className="font-semibold text-[#0A1638] text-xs sm:text-sm">
                        {row.namaRuang}
                      </p>
                      <p className="text-[11px] text-[#5C647D]">{row.kelas}</p>
                    </td>
                    <td className="py-2.5 sm:py-3 px-2 text-center font-mono text-xs text-[#4A5472] tabular-nums">
                      {row.jumlahTT}
                    </td>
                    <td className="py-2.5 sm:py-3 px-2 text-center font-mono text-xs text-[#0A1638] tabular-nums">
                      {row.totalBerkas}
                    </td>
                    <td className="py-2.5 sm:py-3 px-2 text-center font-mono text-xs tabular-nums">
                      <span
                        className={
                          row.klpcmCount > 0
                            ? 'font-semibold text-[#D9383A]'
                            : 'text-[#5C647D]'
                        }
                      >
                        {row.klpcmCount}
                      </span>
                    </td>
                    <td className="py-2.5 sm:py-3 px-2 text-center font-mono text-xs font-semibold text-[#0A1638] tabular-nums">
                      {row.completenessRate}%
                    </td>
                    <td className="py-2.5 sm:py-3 pl-2 text-center font-mono text-xs tabular-nums">
                      <span
                        className={
                          row.onTimeRate >= 80
                            ? 'font-semibold text-[#15803D]'
                            : 'font-semibold text-[#B45309]'
                        }
                      >
                        {row.onTimeRate}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right: Solid Image-2 Cobalt Royal Blue 3D Audit Trail Panel */}
        <section className="card-blue-3d lg:col-span-5 flex flex-col justify-between rounded-[22px] sm:rounded-[26px] p-4 sm:p-6 text-white">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3.5 sm:pb-4 border-b border-white/18">
              <div className="flex items-center gap-2.5">
                <span className="glass-tile-lite flex h-9 w-9 items-center justify-center rounded-2xl text-white shrink-0">
                  <History className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-heading text-sm font-bold text-white">
                    Log Aktivitas Staf RM
                  </h2>
                  <p className="text-[11px] text-white/80">
                    Riwayat audit assembling &amp; input sensus
                  </p>
                </div>
              </div>
            </div>

            <div className="no-scrollbar mt-3.5 sm:mt-4 space-y-2.5 sm:space-y-3 max-h-[300px] overflow-y-auto pr-0.5">
              {activityLog.slice(0, 8).map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-white/25 bg-white/14 px-3.5 sm:px-4 py-2.5 sm:py-3 flex items-start gap-2.5 sm:gap-3 shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_6px_14px_-4px_rgba(4,24,84,0.28)] hover:bg-white/20 transition-colors"
                >
                  <CheckCircle2
                    className="h-4 w-4 text-[#FACC15] mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white leading-snug">
                      {item.action}
                    </p>
                    <p className="mt-0.5 text-[11px] text-white/85">
                      {item.target} · {item.actor.split(',')[0]}
                    </p>
                    <p className="mt-1 font-mono text-[10px] text-white/70 tabular-nums">
                      {item.timestamp}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="no-print mt-4 sm:mt-5 pt-3.5 sm:pt-4 border-t border-white/18 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateTab('ekspedisi')}
              className="btn-orange-on-blue inline-flex min-h-[40px] items-center justify-center rounded-full px-3 sm:px-4 py-2 text-[11px] sm:text-xs font-extrabold text-[#0A1638] whitespace-nowrap cursor-pointer"
            >
              Ekspedisi Rawat Jalan
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('laporan')}
              className="btn-orange-on-blue inline-flex min-h-[40px] items-center justify-center rounded-full px-3 sm:px-4 py-2 text-[11px] sm:text-xs font-extrabold text-[#0A1638] whitespace-nowrap cursor-pointer"
            >
              Pusat Laporan &amp; TT
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
