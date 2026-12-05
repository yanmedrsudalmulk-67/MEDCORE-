'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { KPI_3D_ICONS } from '@/lib/rm-assets';
import type { AssemblingKPIs, HospitalIndicators } from '@/lib/rm-calculations';

interface KineticKpiCardsProps {
  kpis: AssemblingKPIs;
  indicators: HospitalIndicators;
}

type JellyPhase = 'a' | 'b';

const WIDTH_CLASSES = [
  'w-[8%]',
  'w-[15%]',
  'w-[25%]',
  'w-[35%]',
  'w-[45%]',
  'w-[55%]',
  'w-[65%]',
  'w-[75%]',
  'w-[85%]',
  'w-[92%]',
  'w-full',
] as const;

function getProgressWidthClass(pct: number): string {
  if (pct <= 0) return 'w-0';
  const idx = Math.max(0, Math.min(10, Math.round(pct / 10)));
  return WIDTH_CLASSES[idx];
}

export default function KineticKpiCards({
  kpis,
  indicators,
}: KineticKpiCardsProps) {
  const [jellyPhases, setJellyPhases] = useState<Record<string, JellyPhase>>({});
  const hasRecords = kpis.totalRecords > 0;
  const hasCensus = indicators.totalHP > 0 || indicators.totalKeluar > 0;
  const borFillPct = hasCensus
    ? Math.max(8, Math.min(100, Math.round(indicators.bor)))
    : 0;

  const triggerJelly = (cardId: string) => {
    setJellyPhases((prev) => ({
      ...prev,
      [cardId]: prev[cardId] === 'a' ? 'b' : 'a',
    }));
  };

  const kpiCards = [
    {
      id: 'klpcm',
      label: 'Kelengkapan Berkas (KLPCM)',
      value: `${kpis.completenessRate}%`,
      valueSizeClass: 'text-[22px] sm:text-[30px]',
      subtitle: hasRecords
        ? `${kpis.completeCount} lengkap · ${kpis.incompleteCount + kpis.dpjpCount} perlu tindak lanjut`
        : 'Belum ada berkas RM pada periode ini',
      subtitleClass: 'text-[#5C647D]',
      progressPct: hasRecords ? Math.max(10, Math.min(100, kpis.completenessRate)) : 0,
      iconSrc: KPI_3D_ICONS.klpcm,
      iconAlt: 'Ikon 3D perisai kelengkapan berkas KLPCM',
      iconDropClass: 'drop-shadow-[0_12px_14px_rgba(15,74,190,0.28)]',
      iconShadowClass: 'bg-[#0F4ABE]',
      floatDelayClass: 'kpi-float-delay-0',
      trackBgClass: 'bg-[#E3ECFF]',
      trackFillClass: 'bg-[#0F4ABE]',
    },
    {
      id: 'timeliness',
      label: 'Ketepatan Kembali ≤ 2×24 Jam',
      value: `${kpis.onTimeRate}%`,
      valueSizeClass: 'text-[22px] sm:text-[30px]',
      subtitle: hasRecords
        ? `Rata-rata ${kpis.avgReturnDays} hari setelah pasien pulang`
        : 'Belum ada data pengembalian periode ini',
      subtitleClass: 'text-[#5C647D]',
      progressPct: hasRecords ? Math.max(10, Math.min(100, kpis.onTimeRate)) : 0,
      iconSrc: KPI_3D_ICONS.timeliness,
      iconAlt: 'Ikon 3D stopwatch ketepatan waktu pengembalian',
      iconDropClass: 'drop-shadow-[0_12px_14px_rgba(217,119,6,0.28)]',
      iconShadowClass: 'bg-[#D97706]',
      floatDelayClass: 'kpi-float-delay-1',
      trackBgClass: 'bg-[#FEF3C7]',
      trackFillClass: 'bg-[#F59E0B]',
    },
    {
      id: 'bor',
      label: 'Bed Occupancy Rate (BOR)',
      value: `${indicators.bor}%`,
      valueSizeClass: 'text-[22px] sm:text-[30px]',
      subtitle: hasCensus
        ? `AvLOS : ${indicators.avlos} hr · TOI : ${indicators.toi} hr · ${indicators.totalTT} TT`
        : `Belum ada data sensus · ${indicators.totalTT} TT`,
      subtitleClass: hasCensus ? 'text-[#15803D] font-semibold' : 'text-[#5C647D]',
      progressPct: borFillPct,
      iconSrc: KPI_3D_ICONS.bor,
      iconAlt: 'Ikon 3D perisai tempat tidur Bed Occupancy Rate',
      iconDropClass: 'drop-shadow-[0_12px_14px_rgba(5,150,105,0.28)]',
      iconShadowClass: 'bg-[#059669]',
      floatDelayClass: 'kpi-float-delay-2',
      trackBgClass: 'bg-[#DCFCE7]',
      trackFillClass: 'bg-[#10B981]',
    },
    {
      id: 'barber',
      label: 'Mutu Pelayanan Rawat Inap',
      value: !hasCensus
        ? 'Belum Ada Data'
        : indicators.isIdealBarberJohnson
          ? 'Zona Ideal'
          : 'Perlu Evaluasi',
      valueSizeClass: 'text-[18px] sm:text-[24px] leading-tight',
      subtitle: hasCensus
        ? `NDR : ${indicators.ndr}‰ · GDR : ${indicators.gdr}‰`
        : 'Menunggu sensus rawat inap periode ini',
      subtitleClass: hasCensus ? 'text-[#991B1B] font-medium' : 'text-[#5C647D]',
      progressPct: !hasCensus ? 0 : indicators.isIdealBarberJohnson ? 88 : 54,
      iconSrc: KPI_3D_ICONS.barber,
      iconAlt: 'Ikon 3D perisai detak jantung Mutu Pelayanan Rawat Inap',
      iconDropClass: 'drop-shadow-[0_12px_14px_rgba(153,27,27,0.3)]',
      iconShadowClass: 'bg-[#991B1B]',
      floatDelayClass: 'kpi-float-delay-3',
      trackBgClass: 'bg-[#FEE2E2]',
      trackFillClass: 'bg-[#B91C1C]',
    },
  ];

  return (
    <div className="lg:col-span-7 pt-6 sm:pt-7 lg:pt-[68px] grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-4 sm:gap-y-8">
      {kpiCards.map((card) => (
        <div
          key={card.id}
          data-kpi-card={card.id}
          data-jelly-phase={jellyPhases[card.id]}
          onPointerEnter={(event) => {
            if (event.pointerType !== 'touch') {
              triggerJelly(card.id);
            }
          }}
          onPointerDown={() => triggerJelly(card.id)}
          className="neu-card kpi-card-jelly relative flex flex-col justify-between rounded-[20px] sm:rounded-[24px] p-3.5 sm:p-5 cursor-pointer select-none"
        >
          {/* Boxless 3D Glossy Pop-Up Banner Icon protruding cleanly over top-right corner */}
          <div
            className="pointer-events-none absolute -top-6 right-1.5 sm:-top-7 sm:right-2 z-10 flex flex-col items-center"
            aria-hidden="true"
          >
            <div
              className={`kpi-icon-pop3d ${card.floatDelayClass} relative h-[70px] w-[70px] sm:h-[84px] sm:w-[84px]`}
            >
              <Image
                src={card.iconSrc}
                alt={card.iconAlt}
                fill
                priority
                sizes="(max-width: 640px) 70px, 84px"
                referrerPolicy="no-referrer"
                className={`object-contain ${card.iconDropClass}`}
              />
            </div>
            <span
              className={`kpi-icon-shadow ${card.floatDelayClass} -mt-1.5 h-1.5 w-9 sm:w-11 rounded-full blur-[2px] ${card.iconShadowClass}`}
            />
          </div>

          {/* Top Row: Label with right clearance for protruding 3D icon */}
          <div className="pr-16 sm:pr-20">
            <span className="block text-[11px] sm:text-xs font-semibold text-[#4A5472] leading-snug">
              {card.label}
            </span>
          </div>

          {/* Bottom Row: Crisp Value, Static Progress Indicator & Subtitle */}
          <div className="mt-3 sm:mt-4">
            <p className={`${card.valueSizeClass} font-bold text-[#0A1638] tabular-nums`}>
              {card.value}
            </p>

            <div
              className={`mt-2 h-1.5 w-full overflow-hidden rounded-full ${card.trackBgClass}`}
              aria-hidden="true"
            >
              <div
                className={`h-full rounded-full ${card.trackFillClass} ${getProgressWidthClass(
                  card.progressPct
                )}`}
              />
            </div>

            <p
              className={`mt-1.5 text-[10.5px] sm:text-xs tabular-nums leading-snug ${card.subtitleClass}`}
            >
              {card.subtitle}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
