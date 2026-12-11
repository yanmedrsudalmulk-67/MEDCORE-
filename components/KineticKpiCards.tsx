'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { KPI_3D_ICONS } from '@/lib/rm-assets';
import type { AssemblingKPIs, HospitalIndicators } from '@/lib/rm-calculations';
import type { RmeAuditRecapPayload } from '@/lib/rm-types';

interface KineticKpiCardsProps {
  kpis: AssemblingKPIs;
  indicators: HospitalIndicators;
  rmeRecap?: RmeAuditRecapPayload | null;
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
  rmeRecap = null,
}: KineticKpiCardsProps) {
  const [jellyPhases, setJellyPhases] = useState<Record<string, JellyPhase>>({});
  const hasSimrsRme = Boolean(rmeRecap && rmeRecap.kpis.totalBerkas > 0);
  const hasRecords = hasSimrsRme || kpis.totalRecords > 0;
  const displayCompleteness = hasSimrsRme
    ? (rmeRecap!.kpis.docsFilledPct ?? rmeRecap!.kpis.avgCompletenessPct)
    : kpis.completenessRate;
  const hasSimrsTimeliness = Boolean(
    hasSimrsRme &&
      rmeRecap!.kpis.onTimeRate !== null &&
      rmeRecap!.kpis.onTimeRate !== undefined
  );
  const hasTimeliness = hasSimrsTimeliness || kpis.totalRecords > 0;
  const displayOnTimeRate = hasSimrsTimeliness
    ? rmeRecap!.kpis.onTimeRate!
    : kpis.onTimeRate;
  const displayAvgReturnDays = hasSimrsTimeliness
    ? (rmeRecap!.kpis.avgReturnDays ?? 0)
    : kpis.avgReturnDays;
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
      label: 'Kelengkapan RME (KLPCM)',
      value: hasRecords ? `${displayCompleteness}%` : '—',
      valueSizeClass: 'text-[22px] sm:text-[28px]',
      valueColorClass: 'text-[#02499C]',
      cardSurfaceClass: 'neu-card border-t-4 border-t-[#02499C]',
      subtitle: hasSimrsRme
        ? rmeRecap!.kpis.mandatoryDocsTotal > 0
          ? `${rmeRecap!.kpis.filledDocsTotal.toLocaleString('id-ID')}/${rmeRecap!.kpis.mandatoryDocsTotal.toLocaleString('id-ID')} dok · ${rmeRecap!.kpis.lengkapCount} berkas 100%${rmeRecap!.offline ? ' (cache)' : ''}`
          : `${rmeRecap!.kpis.lengkapCount} lengkap 100% · ${rmeRecap!.kpis.klpcmCount} KLPCM (${rmeRecap!.kpis.totalBerkas} berkas)`
        : hasRecords
          ? `${kpis.completeCount} lengkap · ${kpis.incompleteCount + kpis.dpjpCount} perlu tindak lanjut`
          : 'Menunggu data audit RME SIMRS periode ini',
      subtitleClass: 'text-[#5C647D]',
      progressPct: hasRecords ? Math.max(10, Math.min(100, displayCompleteness)) : 0,
      iconSrc: KPI_3D_ICONS.klpcm,
      iconAlt: 'Ikon 3D perisai kelengkapan berkas KLPCM',
      iconDropClass: 'drop-shadow-[0_12px_14px_rgba(2,73,156,0.28)]',
      iconShadowClass: 'bg-[#02499C]',
      floatDelayClass: 'kpi-float-delay-0',
      trackBgClass: 'bg-[#DCE8F6]',
      trackFillClass: 'bg-[#02499C]',
    },
    {
      id: 'timeliness',
      label: 'Ketepatan Kembali ≤ 2×24 Jam',
      value: hasTimeliness ? `${displayOnTimeRate}%` : '—',
      valueSizeClass: 'text-[22px] sm:text-[28px]',
      valueColorClass: 'text-black',
      cardSurfaceClass: 'bg-[#F4F7FB] border-2 border-[#C8D8EC] border-t-4 border-t-[#7093BD] shadow-[0_12px_24px_-12px_rgba(112,147,189,0.42)]',
      subtitle: hasSimrsTimeliness
        ? `Rata-rata ${displayAvgReturnDays} hari · mutasi berkas SIMRS`
        : hasRecords && kpis.totalRecords > 0
          ? `Rata-rata ${kpis.avgReturnDays} hari setelah pasien pulang`
          : 'Belum ada data mutasi kembali periode ini',
      subtitleClass: 'text-[#3F597A]',
      progressPct: hasTimeliness ? Math.max(10, Math.min(100, displayOnTimeRate)) : 0,
      iconSrc: KPI_3D_ICONS.timeliness,
      iconAlt: 'Ikon 3D stopwatch ketepatan waktu pengembalian',
      iconDropClass: 'drop-shadow-[0_12px_14px_rgba(112,147,189,0.34)]',
      iconShadowClass: 'bg-[#7093BD]',
      floatDelayClass: 'kpi-float-delay-1',
      trackBgClass: 'bg-[#DDE7F3]',
      trackFillClass: 'bg-[#7093BD]',
    },
    {
      id: 'bor',
      label: 'Bed Occupancy Rate (BOR)',
      value: hasCensus ? `${indicators.bor}%` : '—',
      valueSizeClass: 'text-[22px] sm:text-[28px]',
      valueColorClass: 'text-black',
      cardSurfaceClass: 'bg-[#FFF5FB] border-2 border-[#F8CEE6] border-t-4 border-t-[#FDB0DC] shadow-[0_12px_24px_-12px_rgba(253,176,220,0.52)]',
      subtitle: hasCensus
        ? `AvLOS : ${indicators.avlos} hr · TOI : ${indicators.toi} hr · ${indicators.totalTT} TT`
        : `Belum ada data sensus · ${indicators.totalTT} TT`,
      subtitleClass: hasCensus ? 'text-[#02499C] font-semibold' : 'text-[#5C647D]',
      progressPct: borFillPct,
      iconSrc: KPI_3D_ICONS.bor,
      iconAlt: 'Ikon 3D perisai tempat tidur Bed Occupancy Rate',
      iconDropClass: 'drop-shadow-[0_12px_14px_rgba(232,120,185,0.34)]',
      iconShadowClass: 'bg-[#E58EC0]',
      floatDelayClass: 'kpi-float-delay-2',
      trackBgClass: 'bg-[#FCE3F2]',
      trackFillClass: 'bg-[#E58EC0]',
    },
    {
      id: 'barber',
      label: 'Mutu Pelayanan Rawat Inap',
      value: !hasCensus
        ? 'Belum Ada Data'
        : indicators.isIdealBarberJohnson
          ? 'Zona Ideal'
          : 'Perlu Evaluasi',
      valueSizeClass: 'text-[18px] sm:text-[22px] leading-tight',
      valueColorClass: 'text-black',
      cardSurfaceClass: 'neu-card border-2 border-[#C8D8EC] border-t-4 border-t-[#02499C]',
      subtitle: hasCensus
        ? `NDR : ${indicators.ndr}‰ · GDR : ${indicators.gdr}‰`
        : 'Menunggu sensus rawat inap periode ini',
      subtitleClass: hasCensus ? 'text-[#02499C] font-semibold' : 'text-[#5C647D]',
      progressPct: !hasCensus ? 0 : indicators.isIdealBarberJohnson ? 88 : 54,
      iconSrc: KPI_3D_ICONS.barber,
      iconAlt: 'Ikon 3D perisai detak jantung Mutu Pelayanan Rawat Inap',
      iconDropClass: 'drop-shadow-[0_12px_14px_rgba(2,73,156,0.28)]',
      iconShadowClass: 'bg-[#02499C]',
      floatDelayClass: 'kpi-float-delay-3',
      trackBgClass: 'bg-[#DCE8F6]',
      trackFillClass: 'bg-[#02499C]',
    },
  ];

  return (
    <div className="lg:col-span-7 pt-5 sm:pt-6 lg:pt-[66px] grid grid-cols-1 sm:grid-cols-2 gap-x-3.5 gap-y-5 sm:gap-x-4 sm:gap-y-6">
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
          className={`${card.cardSurfaceClass} kpi-card-jelly relative flex flex-col justify-between rounded-[20px] sm:rounded-[24px] p-3.5 sm:px-5 sm:py-4 cursor-pointer select-none`}
        >
          {/* Boxless 3D Glossy Pop-Up Banner Icon protruding cleanly over top-right corner */}
          <div
            className="pointer-events-none absolute -top-5 right-1.5 sm:-top-6 sm:right-2 z-10 flex flex-col items-center"
            aria-hidden="true"
          >
            <div
              className={`kpi-icon-pop3d ${card.floatDelayClass} relative h-[66px] w-[66px] sm:h-[78px] sm:w-[78px]`}
            >
              <Image
                src={card.iconSrc}
                alt={card.iconAlt}
                fill
                priority
                sizes="(max-width: 640px) 66px, 78px"
                referrerPolicy="no-referrer"
                className={`object-contain ${card.iconDropClass}`}
              />
            </div>
            <span
              className={`kpi-icon-shadow ${card.floatDelayClass} -mt-1.5 h-1.5 w-9 sm:w-11 rounded-full blur-[2px] ${card.iconShadowClass}`}
            />
          </div>

          {/* Top Row: Label with right clearance for protruding 3D icon */}
          <div className="pr-15 sm:pr-19">
            <span className="block text-[11px] sm:text-xs font-semibold text-[#4A5472] leading-snug">
              {card.label}
            </span>
          </div>

          {/* Bottom Row: Crisp Value, Static Progress Indicator & Subtitle */}
          <div className="mt-2.5 sm:mt-3">
            <p className={`${card.valueSizeClass} font-bold ${card.valueColorClass} tabular-nums`}>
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
