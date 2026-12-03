'use client';

import React, { useMemo, useSyncExternalStore } from 'react';
import Image from 'next/image';
import {
  Activity,
  ArrowRight,
  BedDouble,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FilePlus2,
  History,
} from 'lucide-react';
import type {
  ActiveTab,
  ActivityLogItem,
  MedicalRecordFile,
  WardMaster,
} from '@/lib/rm-types';
import {
  SITI_HINDUN_OUTLINE_IMAGE,
  SITI_HINDUN_POPOUT_IMAGE,
} from '@/lib/rm-assets';
import {
  aggregateWardQuality,
  calculateAssemblingKPIs,
  type HospitalIndicators,
} from '@/lib/rm-calculations';

interface OverviewViewProps {
  records: MedicalRecordFile[];
  wards: WardMaster[];
  indicators: HospitalIndicators;
  activityLog: ActivityLogItem[];
  onNavigateTab: (tab: ActiveTab) => void;
  onOpenNewRecord: () => void;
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
  wards,
  indicators,
  activityLog,
  onNavigateTab,
  onOpenNewRecord,
}: OverviewViewProps) {
  const greeting = useSyncExternalStore(
    subscribeGreetingClock,
    getGreetingClientSnapshot,
    getGreetingServerSnapshot
  );
  const kpis = useMemo(() => calculateAssemblingKPIs(records), [records]);
  const wardQuality = useMemo(
    () => aggregateWardQuality(records, wards),
    [records, wards]
  );

  return (
    <div className="space-y-6">
      {/* Page Greeting Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-[30px] font-bold tracking-tight text-[#0F4ABE] text-balance">
            Hai, {greeting} Siti Hindun!
          </h1>
          <p className="mt-1 text-sm italic text-[#5C647D]">
            Pantau mutu assembling KLPCM, sensus harian rawat inap, dan ekspedisi rekam medis RSUD Al-Mulk.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigateTab('sensus')}
            className="neu-pill-3d rounded-full px-4 py-2.5 text-sm font-semibold text-[#0A1638] hover:text-[#0F4ABE] whitespace-nowrap cursor-pointer"
          >
            Input Sensus Harian
          </button>
          <button
            type="button"
            onClick={onOpenNewRecord}
            className="btn-blue-3d inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap cursor-pointer"
          >
            <FilePlus2 className="h-4 w-4 text-white" aria-hidden="true" />
            <span>Input Berkas RM</span>
          </button>
        </div>
      </div>

      {/* Hero Row: Image-2 Solid Cobalt Blue 3D Pop-Out Banner + Yellow Bottom Waves & 2x2 Physical 3D Cards */}
      <section
        aria-label="Profil Kepala Unit Rekam Medis dan indikator utama unit rekam medis"
        className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
      >
        {/* Left: Editorial Poster Style #0F4ABE 3D Pop-Out Hero Card (Image-2 Hand-Cut Paper Silhouette Outline + Clean RM Collage) */}
        <div className="group relative lg:col-span-5 pt-[66px] min-h-[346px] sm:min-h-[354px]">
          <div className="card-blue-3d absolute inset-x-0 bottom-0 top-[66px] overflow-hidden rounded-[28px]">
            {/* Minimal Editorial Top Micro-Header Strip */}
            <div className="pointer-events-none absolute inset-x-4 top-2.5 z-[3] flex items-center justify-between border-b border-white/22 pb-1 text-[8.5px] font-bold tracking-[0.16em] text-white/80 uppercase">
              <span>UNIT REKAM MEDIS</span>
              <span>KLPCM · SHRI · RJ</span>
            </div>

            {/* Bottom Yellow Waves + Clean Chalk Arrows (hand-cut paper outline baked directly onto portrait PNG) */}
            <svg
              viewBox="0 0 520 300"
              preserveAspectRatio="xMidYMid slice"
              className="pointer-events-none absolute inset-0 z-[1] h-full w-full will-change-transform"
              aria-hidden="true"
            >
              {/* Bottom-only curved yellow ribbon & fine parallel contour line */}
              <path
                d="M -28 242 C 62 216, 134 268, 258 248 S 416 218, 540 246"
                fill="none"
                stroke="#FACC15"
                strokeWidth="10"
                strokeLinecap="round"
                strokeOpacity="0.92"
              />
              <path
                d="M -28 226 C 62 200, 134 252, 258 232 S 416 202, 540 230"
                fill="none"
                stroke="#FDE047"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeOpacity="0.82"
              />
              <path
                d="M -24 258 C 64 232, 136 282, 260 262 S 418 234, 540 260"
                fill="none"
                stroke="#FEF08A"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeOpacity="0.58"
              />

              {/* Left Chalk Doodle: Hand-drawn Crown + Curved Arrow pointing to portrait */}
              <g
                transform="translate(20, 40) rotate(-14)"
                fill="none"
                stroke="#FACC15"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M 2 18 L 0 4 L 9 11 L 16 1 L 23 11 L 32 4 L 30 18 Z" />
              </g>
              <path
                d="M 108 56 Q 132 48 148 66"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="2"
                strokeLinecap="round"
                strokeOpacity="0.92"
              />
              <path
                d="M 141 62 L 149 67 L 145 58"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity="0.92"
              />

              {/* Right Chalk Doodle: Curved Arrow pointing to portrait */}
              <path
                d="M 416 50 Q 384 46 366 68"
                fill="none"
                stroke="#FACC15"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d="M 374 65 L 365 69 L 368 60"
                fill="none"
                stroke="#FACC15"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>

            {/* Clean Chalk & Tape Rekam Medis Annotations (removed Images 3, 4, 5 as requested) */}
            {/* Left Side */}
            <div className="pointer-events-none absolute left-3 sm:left-4 top-[62px] z-[4] -rotate-[7deg] select-none">
              <p className="hero-chalk-text font-marker text-[12px] sm:text-[14px] tracking-wide text-white leading-none">
                ASSEMBLING
              </p>
              <p className="font-handwriting text-[14px] sm:text-[16px] font-bold text-[#FEF08A] leading-tight mt-0.5 underline decoration-[#FACC15]/80 decoration-wavy underline-offset-2">
                KLPCM 100%
              </p>
            </div>

            <div className="pointer-events-none absolute left-3 sm:left-4 top-[116px] z-[4] flex flex-col items-start gap-2 select-none">
              <span className="-rotate-[4deg] rounded-[3px] border border-white/60 bg-[#082468]/92 px-2 py-0.5 font-mono text-[9.5px] sm:text-[10px] font-bold tracking-wider text-white shadow-sm">
                ICD-10 READY
              </span>
              <span className="rotate-[2deg] rounded-[3px] border border-[#FACC15]/75 bg-[#071D54]/92 px-2 py-0.5 font-mono text-[9.5px] sm:text-[10px] font-bold tracking-wider text-[#FDE047] shadow-sm">
                ≤ 2×24 JAM
              </span>
            </div>

            {/* Right Side */}
            <div className="pointer-events-none absolute right-3 sm:right-4 top-[56px] z-[4] rotate-[6deg] text-right select-none">
              <p className="hero-chalk-text font-marker text-[12px] sm:text-[14px] tracking-wide text-white leading-[1.05]">
                #REKAM
              </p>
              <p className="hero-chalk-text font-marker text-[13px] sm:text-[15px] tracking-wide text-[#FACC15] leading-[1.05]">
                MEDIS
              </p>
            </div>

            <div className="pointer-events-none absolute right-3 sm:right-4 top-[120px] z-[4] flex flex-col items-end select-none">
              <span className="rotate-[3deg] rounded-[3px] border border-white/60 bg-[#082468]/92 px-2 py-0.5 font-mono text-[9px] sm:text-[9.5px] font-bold tracking-wider text-white shadow-sm">
                BOR · TOI · LOS
              </span>
            </div>

            {/* Layer 1: Hand-Cut Paper Outline Layer STRICTLY CLIPPED inside the Blue Card (stops dead-flush at top blue edge!) */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 -top-[68px] z-[6] flex items-start justify-center pt-0 px-1">
              <div className="relative h-[390px] w-[318px] sm:h-[406px] sm:w-[334px] shrink-0 will-change-transform transition-transform duration-200 ease-out group-hover:-translate-y-1">
                <Image
                  src={SITI_HINDUN_OUTLINE_IMAGE}
                  alt=""
                  aria-hidden="true"
                  fill
                  priority
                  sizes="(max-width: 1024px) 318px, 334px"
                  referrerPolicy="no-referrer"
                  className="object-contain object-top"
                />
              </div>
            </div>
          </div>

          {/* Layer 2: Clean Un-Outlined Portrait Layer popping out above the Blue Card (zero outline around head outside card!) */}
          <div className="pointer-events-none absolute inset-x-[2px] bottom-[2px] top-0 z-10 flex items-start justify-center overflow-hidden rounded-b-[26px] pt-0 px-1">
            <div className="relative h-[390px] w-[318px] sm:h-[406px] sm:w-[334px] shrink-0 will-change-transform transition-transform duration-200 ease-out group-hover:-translate-y-1">
              <Image
                src={SITI_HINDUN_POPOUT_IMAGE}
                alt="Siti Hindun, A.Md.Kes — Kepala Unit Rekam Medis RSUD Al-Mulk"
                fill
                priority
                sizes="(max-width: 1024px) 318px, 334px"
                referrerPolicy="no-referrer"
                className="object-contain object-top"
              />
            </div>
          </div>

          {/* Crisp Floating 3D Identity Pills at Bottom Edge */}
          <div className="absolute inset-x-[2px] bottom-[2px] z-20 flex items-end justify-between gap-2 px-4 pb-3.5">
            <div className="neu-pill-3d min-w-0 rounded-2xl px-3.5 py-2">
              <p className="truncate text-[14px] sm:text-[15px] font-extrabold tracking-tight text-[#0A1638]">
                Siti Hindun, A.Md.Kes
              </p>
              <p className="text-[11px] font-bold text-[#0F4ABE]">
                Kepala Unit Rekam Medis
              </p>
            </div>
            <span className="neu-pill-3d shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold tracking-wide text-[#0F4ABE]">
              RSUD Al-Mulk
            </span>
          </div>
        </div>

        {/* Right: 2x2 Sculpted Physical 3D White Metric Cards (Image 3 style) */}
        <div className="lg:col-span-7 lg:pt-[66px] grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="neu-card flex flex-col justify-between rounded-[24px] p-5 transition-transform duration-200 hover:-translate-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4A5472]">
                Kelengkapan Berkas (KLPCM)
              </span>
              <span className="neu-pill-3d flex h-9 w-9 items-center justify-center rounded-xl text-[#0F4ABE]">
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-3xl font-bold text-[#0A1638] tabular-nums">
                {kpis.completenessRate}%
              </p>
              <p className="mt-1 text-xs text-[#5C647D] tabular-nums">
                {kpis.completeCount} lengkap · {kpis.incompleteCount + kpis.dpjpCount} perlu tindak lanjut
              </p>
            </div>
          </div>

          <div className="neu-card flex flex-col justify-between rounded-[24px] p-5 transition-transform duration-200 hover:-translate-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4A5472]">
                Ketepatan Kembali ≤ 2×24 Jam
              </span>
              <span className="neu-pill-3d flex h-9 w-9 items-center justify-center rounded-xl text-[#B45309]">
                <Clock className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-3xl font-bold text-[#0A1638] tabular-nums">
                {kpis.onTimeRate}%
              </p>
              <p className="mt-1 text-xs text-[#5C647D] tabular-nums">
                Rata-rata {kpis.avgReturnDays} hari setelah pasien pulang
              </p>
            </div>
          </div>

          <div className="neu-card flex flex-col justify-between rounded-[24px] p-5 transition-transform duration-200 hover:-translate-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4A5472]">
                Bed Occupancy Rate (BOR)
              </span>
              <span className="neu-pill-3d flex h-9 w-9 items-center justify-center rounded-xl text-[#15803D]">
                <BedDouble className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-3xl font-bold text-[#0A1638] tabular-nums">
                {indicators.bor}%
              </p>
              <p className="mt-1 text-xs text-[#15803D] font-semibold tabular-nums">
                AvLOS {indicators.avlos} hr · TOI {indicators.toi} hr · {indicators.totalTT} TT
              </p>
            </div>
          </div>

          <div className="neu-card flex flex-col justify-between rounded-[24px] p-5 transition-transform duration-200 hover:-translate-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4A5472]">
                Status Barber-Johnson
              </span>
              <span className="btn-blue-3d flex h-9 w-9 items-center justify-center rounded-xl text-white">
                <Activity className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-2xl font-bold text-[#0A1638]">
                {indicators.isIdealBarberJohnson ? 'Zona Ideal' : 'Perlu Evaluasi'}
              </p>
              <p className="mt-1 text-xs text-[#5C647D] tabular-nums">
                NDR {indicators.ndr}‰ · GDR {indicators.gdr}‰
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-column content: Tactile 3D Ward Quality Matrix + Solid Cobalt Blue Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Ward Quality Breakdown */}
        <section className="neu-card lg:col-span-7 rounded-[26px] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#E4E7EE]">
            <div>
              <h2 className="font-heading text-base font-bold text-[#0A1638]">
                Rekap Mutu Assembling per Ruang Perawatan
              </h2>
              <p className="text-xs text-[#5C647D]">
                Perbandingan kelengkapan dokumen dan ketepatan pengembalian antar bangsal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('assembling')}
              className="no-print btn-blue-3d inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              <span>Buka Assembling</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="no-scrollbar mt-4 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E7EE] text-[11px] font-semibold text-[#5C647D]">
                  <th className="py-2.5 pr-3">Ruang / Bangsal</th>
                  <th className="py-2.5 px-2 text-right">TT</th>
                  <th className="py-2.5 px-2 text-right">Berkas</th>
                  <th className="py-2.5 px-2 text-right">KLPCM</th>
                  <th className="py-2.5 px-2 text-right">Lengkap</th>
                  <th className="py-2.5 pl-2 text-right">≤ 2×24 Jam</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF1F6] text-sm">
                {wardQuality.map((row) => (
                  <tr key={row.ruangId} className="hover:bg-[#F5F7FB] transition-colors">
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-[#0A1638] text-xs sm:text-sm">
                        {row.namaRuang}
                      </p>
                      <p className="text-[11px] text-[#5C647D]">{row.kelas}</p>
                    </td>
                    <td className="py-3 px-2 text-right font-mono text-xs text-[#4A5472] tabular-nums">
                      {row.jumlahTT}
                    </td>
                    <td className="py-3 px-2 text-right font-mono text-xs text-[#0A1638] tabular-nums">
                      {row.totalBerkas}
                    </td>
                    <td className="py-3 px-2 text-right font-mono text-xs tabular-nums">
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
                    <td className="py-3 px-2 text-right font-mono text-xs font-semibold text-[#0A1638] tabular-nums">
                      {row.completenessRate}%
                    </td>
                    <td className="py-3 pl-2 text-right font-mono text-xs tabular-nums">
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
        <section className="card-blue-3d lg:col-span-5 flex flex-col justify-between rounded-[26px] p-5 sm:p-6 text-white">
          <div>
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/18">
              <div className="flex items-center gap-2.5">
                <span className="glass-tile-lite flex h-9 w-9 items-center justify-center rounded-2xl text-white">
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

            <div className="no-scrollbar mt-4 space-y-3 max-h-[300px] overflow-y-auto pr-1">
              {activityLog.slice(0, 8).map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-white/25 bg-white/14 px-4 py-3 flex items-start gap-3 shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_6px_14px_-4px_rgba(4,24,84,0.28)] hover:bg-white/20 transition-colors"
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

          <div className="no-print mt-5 pt-4 border-t border-white/18 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateTab('ekspedisi')}
              className="neu-pill-3d flex-1 rounded-full px-4 py-2.5 text-xs font-bold text-[#0F4ABE] whitespace-nowrap cursor-pointer"
            >
              Ekspedisi Rawat Jalan
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('laporan')}
              className="glass-tile-lite flex-1 rounded-full px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/30 transition-colors whitespace-nowrap cursor-pointer"
            >
              Pusat Laporan &amp; TT
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
