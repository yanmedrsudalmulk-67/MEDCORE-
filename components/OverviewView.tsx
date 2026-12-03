'use client';

import React, { useMemo } from 'react';
import Image from 'next/image';
import {
  Activity,
  ArrowRight,
  BarChart3,
  BedDouble,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FilePlus2,
  FileText,
  History,
  TrendingUp,
} from 'lucide-react';
import type {
  ActiveTab,
  ActivityLogItem,
  MedicalRecordFile,
  WardMaster,
} from '@/lib/rm-types';
import { SITI_HINDUN_POPOUT_IMAGE } from '@/lib/rm-assets';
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

export default function OverviewView({
  records,
  wards,
  indicators,
  activityLog,
  onNavigateTab,
  onOpenNewRecord,
}: OverviewViewProps) {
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
          <h1 className="text-2xl sm:text-[30px] font-extrabold tracking-tight text-[#0A2246] text-balance">
            Hai, selamat bertugas Siti Hindun!
          </h1>
          <p className="mt-1 text-sm italic text-[#5B6680]">
            Pantau mutu assembling KLPCM, sensus harian rawat inap, dan ekspedisi rekam medis RSUD Al-Mulk.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigateTab('sensus')}
            className="rounded-full border border-[#E6E8F2] bg-white px-4 py-2.5 text-sm font-semibold text-[#171928] hover:border-[#5B50F0]/40 transition-colors whitespace-nowrap"
          >
            Input Sensus Harian
          </button>
          <button
            type="button"
            onClick={onOpenNewRecord}
            className="inline-flex items-center gap-2 rounded-full bg-[#5B50F0] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#4B40DC] shadow-md shadow-[#5B50F0]/25 transition-colors whitespace-nowrap"
          >
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            <span>Input Berkas RM</span>
          </button>
        </div>
      </div>

      {/* Hero Row: 3D Pop-Out Hero Banner + 2x2 Summary KPI Cards */}
      <section
        aria-label="Profil Koordinator RM dan indikator utama instalasi rekam medis"
        className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
      >
        {/* Left: 3D Pop-Out Hero Banner Card */}
        <div className="group relative lg:col-span-5 pt-[66px] min-h-[346px] sm:min-h-[354px]">
          {/* Clipped Glassmorphic Background Card */}
          <div className="absolute inset-x-0 bottom-0 top-[66px] overflow-hidden rounded-[28px] border-2 border-white bg-gradient-to-b from-[#DFD5C5] via-[#6F8299] to-[#0A2246] shadow-[0_20px_42px_-16px_rgba(10,34,70,0.45)]">
            {/* Soft studio highlight behind head */}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-[radial-gradient(circle_at_50%_12%,rgba(255,250,240,0.82),transparent_58%)]"
            />
            {/* Subtle decorative contour line */}
            <div
              aria-hidden="true"
              className="absolute right-8 top-6 h-12 w-12 rounded-full bg-[#C7B393]/35"
            />

            {/* Floating Frosted Glass Card Left: GRAFIK */}
            <div
              aria-hidden="true"
              className="absolute left-3.5 top-4 w-[112px] sm:w-[122px] -rotate-[2.5deg] rounded-2xl border border-white/55 bg-white/38 p-2.5 backdrop-blur-md shadow-lg shadow-[#0A2246]/15"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#0B2347] text-[#F4D08A]">
                  <BarChart3 className="h-3.5 w-3.5" />
                </span>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-[#0F766E] tabular-nums shadow-2xs">
                  <TrendingUp className="h-2.5 w-2.5 text-[#16A34A]" />
                  {Math.round(kpis.onTimeRate)}%
                </span>
              </div>
              <div className="mt-3 flex h-12 items-end justify-between gap-1.5 px-1">
                <span className="h-8 w-2.5 rounded-full bg-[#0B2347]" />
                <span className="h-6 w-2.5 rounded-full bg-[#C8A677]" />
                <span className="h-5 w-2.5 rounded-full bg-[#0B2347]/80" />
                <span className="h-11 w-2.5 rounded-full bg-[#0B2347]" />
              </div>
              <p className="mt-2 text-center text-[9px] font-extrabold tracking-widest text-white/95 uppercase drop-shadow-2xs">
                GRAFIK
              </p>
            </div>

            {/* Floating Frosted Glass Card Right: REKAP / LAPORAN */}
            <div
              aria-hidden="true"
              className="absolute right-3.5 top-7 w-[114px] sm:w-[124px] rotate-[2deg] rounded-2xl border border-white/55 bg-white/38 p-2.5 backdrop-blur-md shadow-lg shadow-[#0A2246]/15"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="rounded-full bg-[#0B2347] px-2.5 py-0.5 text-[10px] font-bold text-white">
                  Rekap
                </span>
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/90 text-[#0B2347] shadow-2xs">
                  <FileText className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2.5 space-y-1.5">
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/45">
                  <div className="h-full w-3/5 rounded-full bg-[#0B2347]" />
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/45">
                  <div className="h-full w-4/5 rounded-full bg-[#D8B480]" />
                </div>
              </div>
              <div className="mt-2.5 flex justify-end">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#16A34A] px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                  Valid
                </span>
              </div>
              <p className="mt-1.5 text-center text-[9px] font-extrabold tracking-widest text-white/95 uppercase drop-shadow-2xs">
                LAPORAN
              </p>
            </div>
          </div>

          {/* 3D Pop-Out Transparent Portrait Layer (head pops cleanly above top card border, lower blazer clipped at bottom) */}
          <div className="pointer-events-none absolute inset-x-[2px] bottom-[2px] top-0 z-10 flex items-start justify-center overflow-hidden rounded-b-[26px] pt-2.5">
            <div className="relative h-[376px] w-[262px] sm:h-[390px] sm:w-[272px] shrink-0 transition-transform duration-300 ease-out group-hover:-translate-y-1 group-hover:scale-[1.015]">
              <Image
                src={SITI_HINDUN_POPOUT_IMAGE}
                alt="Siti Hindun, A.Md.Kes — Koordinator Rekam Medis RSUD Al-Mulk"
                fill
                priority
                sizes="(max-width: 1024px) 262px, 272px"
                referrerPolicy="no-referrer"
                className="object-contain object-top drop-shadow-[0_14px_22px_rgba(7,22,48,0.48)]"
              />
            </div>
          </div>

          {/* Bottom Scrim & Identity Bar inside the Hero Card */}
          <div className="absolute inset-x-[2px] bottom-[2px] z-20 flex items-end justify-between gap-2 rounded-b-[26px] bg-gradient-to-t from-[#081C3A] via-[#0B2347]/80 to-transparent px-5 pb-4 pt-12">
            <div className="min-w-0">
              <p className="truncate text-[17px] sm:text-[19px] font-extrabold tracking-tight text-white drop-shadow-xs">
                Siti Hindun, A.Md.Kes
              </p>
              <p className="mt-0.5 text-xs font-semibold text-[#E6C38A]">
                Koordinator RM · RSAM
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-[#E6C38A]/75 bg-[#0A2246]/75 px-3.5 py-1.5 text-xs font-bold tracking-wide text-[#F2D5A3] backdrop-blur-xs">
              RSUD Al-Mulk
            </span>
          </div>
        </div>

        {/* Right: 2x2 Summary Metric Cards aligned flush with Hero Banner card top */}
        <div className="lg:col-span-7 lg:pt-[66px] grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF6] bg-[#FAFBFD] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4B506B]">
                Kelengkapan Berkas (KLPCM)
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F0EFFF] text-[#5B50F0]">
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-3xl font-bold text-[#171928] tabular-nums">
                {kpis.completenessRate}%
              </p>
              <p className="mt-1 text-xs text-[#6E738E] tabular-nums">
                {kpis.completeCount} lengkap · {kpis.incompleteCount + kpis.dpjpCount} perlu tindak lanjut
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF6] bg-[#FAFBFD] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4B506B]">
                Ketepatan Kembali ≤ 2×24 Jam
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E8F8F9] text-[#0E9AA7]">
                <Clock className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-3xl font-bold text-[#171928] tabular-nums">
                {kpis.onTimeRate}%
              </p>
              <p className="mt-1 text-xs text-[#6E738E] tabular-nums">
                Rata-rata {kpis.avgReturnDays} hari setelah pasien pulang
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF6] bg-[#FAFBFD] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4B506B]">
                Bed Occupancy Rate (BOR)
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EAF8EF] text-[#16A34A]">
                <BedDouble className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-3xl font-bold text-[#171928] tabular-nums">
                {indicators.bor}%
              </p>
              <p className="mt-1 text-xs text-[#16A34A] font-medium tabular-nums">
                AvLOS {indicators.avlos} hr · TOI {indicators.toi} hr · {indicators.totalTT} TT
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF6] bg-[#FAFBFD] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4B506B]">
                Status Barber-Johnson
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F0EFFF] text-[#5B50F0]">
                <Activity className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3">
              <p className="text-2xl font-bold text-[#171928]">
                {indicators.isIdealBarberJohnson ? 'Zona Ideal' : 'Perlu Evaluasi'}
              </p>
              <p className="mt-1 text-xs text-[#6E738E] tabular-nums">
                NDR {indicators.ndr}‰ · GDR {indicators.gdr}‰
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-column content: Ward Quality Matrix + Dark Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Ward Quality Breakdown */}
        <section className="lg:col-span-7 rounded-[26px] border border-[#ECEEF6] bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#F0F1F7]">
            <div>
              <h2 className="text-base font-bold text-[#171928]">
                Rekap Mutu Assembling per Ruang Perawatan
              </h2>
              <p className="text-xs text-[#6E738E]">
                Perbandingan kelengkapan dokumen dan ketepatan pengembalian antar bangsal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('assembling')}
              className="no-print inline-flex items-center gap-1 text-xs font-semibold text-[#5B50F0] hover:underline whitespace-nowrap"
            >
              <span>Buka Assembling</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#ECEEF6] text-[11px] font-semibold text-[#6E738E]">
                  <th className="py-2.5 pr-3">Ruang / Bangsal</th>
                  <th className="py-2.5 px-2 text-right">TT</th>
                  <th className="py-2.5 px-2 text-right">Berkas</th>
                  <th className="py-2.5 px-2 text-right">KLPCM</th>
                  <th className="py-2.5 px-2 text-right">Lengkap</th>
                  <th className="py-2.5 pl-2 text-right">≤ 2×24 Jam</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F3F9] text-sm">
                {wardQuality.map((row) => (
                  <tr key={row.ruangId} className="hover:bg-[#F9FAFD] transition-colors">
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-[#171928] text-xs sm:text-sm">
                        {row.namaRuang}
                      </p>
                      <p className="text-[11px] text-[#6E738E]">{row.kelas}</p>
                    </td>
                    <td className="py-3 px-2 text-right font-mono text-xs text-[#4B506B] tabular-nums">
                      {row.jumlahTT}
                    </td>
                    <td className="py-3 px-2 text-right font-mono text-xs text-[#171928] tabular-nums">
                      {row.totalBerkas}
                    </td>
                    <td className="py-3 px-2 text-right font-mono text-xs tabular-nums">
                      <span
                        className={
                          row.klpcmCount > 0
                            ? 'font-semibold text-[#D9383A]'
                            : 'text-[#6E738E]'
                        }
                      >
                        {row.klpcmCount}
                      </span>
                    </td>
                    <td className="py-3 px-2 text-right font-mono text-xs font-semibold text-[#171928] tabular-nums">
                      {row.completenessRate}%
                    </td>
                    <td className="py-3 pl-2 text-right font-mono text-xs tabular-nums">
                      <span
                        className={
                          row.onTimeRate >= 80
                            ? 'font-semibold text-[#16A34A]'
                            : 'font-semibold text-[#D97706]'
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

        {/* Right: Dark Midnight Audit Trail Panel */}
        <section className="lg:col-span-5 flex flex-col justify-between rounded-[26px] bg-[#181B2C] p-5 sm:p-6 text-white">
          <div>
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#5B50F0]/25 text-[#A59EFF]">
                  <History className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Log Aktivitas Staf RM
                  </h2>
                  <p className="text-[11px] text-[#9BA0BC]">
                    Riwayat audit assembling &amp; input sensus
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3 max-h-[300px] overflow-y-auto pr-1">
              {activityLog.slice(0, 8).map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl bg-[#22263C] px-4 py-3 flex items-start gap-3"
                >
                  <CheckCircle2
                    className="h-4 w-4 text-[#8E86FF] mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white leading-snug">
                      {item.action}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#A4A9C4]">
                      {item.target} · {item.actor.split(',')[0]}
                    </p>
                    <p className="mt-1 font-mono text-[10px] text-[#7D829E] tabular-nums">
                      {item.timestamp}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="no-print mt-5 pt-4 border-t border-white/10 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('ekspedisi')}
              className="flex-1 rounded-full bg-[#5B50F0] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#4B40DC] transition-colors whitespace-nowrap"
            >
              Ekspedisi Rawat Jalan
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('laporan')}
              className="flex-1 rounded-full bg-white/10 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap"
            >
              Pusat Laporan &amp; TT
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
