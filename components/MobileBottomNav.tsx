'use client';

import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  BedDouble,
  Check,
  ClipboardCheck,
  ClipboardList,
  FileSpreadsheet,
  HeartPulse,
  LayoutDashboard,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import type {
  ActiveTab,
  KlpcmSubTab,
  LaporanSubTab,
  SensusSubTab,
} from '@/lib/rm-types';

interface MobileBottomNavProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  klpcmSubTab: KlpcmSubTab;
  onSelectKlpcmSubTab: (subTab: KlpcmSubTab) => void;
  sensusSubTab: SensusSubTab;
  onSelectSensusSubTab: (subTab: SensusSubTab) => void;
  laporanSubTab: LaporanSubTab;
  onSelectLaporanSubTab: (subTab: LaporanSubTab) => void;
}

const MOBILE_NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  fullLabel: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
  {
    id: 'ringkasan',
    label: 'Dashboard',
    fullLabel: 'Dashboard',
    icon: LayoutDashboard,
  },
  {
    id: 'assembling',
    label: 'KLPCM',
    fullLabel: 'KLPCM',
    icon: ClipboardCheck,
  },
  {
    id: 'sensus',
    label: 'Sensus',
    fullLabel: 'Sensus',
    icon: BedDouble,
  },
  {
    id: 'ekspedisi',
    label: 'Ekspedisi',
    fullLabel: 'Ekspedisi',
    icon: FileSpreadsheet,
  },
  {
    id: 'laporan',
    label: 'Laporan',
    fullLabel: 'Laporan',
    icon: BarChart3,
  },
  {
    id: 'pengaturan',
    label: 'Pengaturan',
    fullLabel: 'Pengaturan',
    icon: Settings,
  },
];

type MobileSubMenuKey = 'assembling' | 'sensus' | 'laporan';

const MOBILE_SUBMENU_GROUPS: Record<
  MobileSubMenuKey,
  {
    title: string;
    items: Array<{
      id: string;
      label: string;
      description: string;
      icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
    }>;
  }
> = {
  assembling: {
    title: 'Pilih Menu KLPCM',
    items: [
      {
        id: 'monitoring',
        label: 'Monitoring & Rekap KLPCM',
        description: 'Rekap otomatis kelengkapan RME & Status Data RME SIMRS',
        icon: ClipboardCheck,
      },
      {
        id: 'optimus',
        label: 'Mutu RM (OPTIMUS)',
        description: 'Review Pulang, Review RM, 24 Jam & kirim ke OPTIMUS',
        icon: ShieldCheck,
      },
    ],
  },
  sensus: {
    title: 'Pilih Menu Sensus',
    items: [
      {
        id: 'harian',
        label: 'Sensus Harian Rawat Inap',
        description: 'Input harian tiap ruang rawat inap',
        icon: ClipboardList,
      },
      {
        id: 'laporan',
        label: 'Laporan Sensus Rawat Inap',
        description: 'Rekap 21 kolom & BOR, LOS, TOI, BTO, NDR, GDR',
        icon: FileSpreadsheet,
      },
    ],
  },
  laporan: {
    title: 'Pilih Menu Laporan',
    items: [
      {
        id: 'kunjungan',
        label: 'Laporan Kunjungan & Wilayah',
        description: 'Kunjungan Rajal/Ranap & pasien Kota vs Luar Kota',
        icon: BarChart3,
      },
      {
        id: 'penyakit',
        label: '10 Besar Penyakit & Kematian',
        description: 'Top 10 ICD-10 Ranap, Rajal, IGD & Kematian SIMRS',
        icon: HeartPulse,
      },
    ],
  },
};

type JellyPhase = 'a' | 'b';

export default function MobileBottomNav({
  activeTab,
  onSelectTab,
  klpcmSubTab,
  onSelectKlpcmSubTab,
  sensusSubTab,
  onSelectSensusSubTab,
  laporanSubTab,
  onSelectLaporanSubTab,
}: MobileBottomNavProps) {
  const [openSubMenu, setOpenSubMenu] = useState<MobileSubMenuKey | null>(null);
  const [sliderRect, setSliderRect] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });
  const [jellyPhase, setJellyPhase] = useState<JellyPhase | null>(null);

  const navContainerRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Partial<Record<ActiveTab, HTMLButtonElement | null>>>({});
  const activeTabRef = useRef<ActiveTab>(activeTab);
  const prevTabRef = useRef<ActiveTab>(activeTab);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (
        navContainerRef.current &&
        !navContainerRef.current.contains(event.target as Node)
      ) {
        setOpenSubMenu(null);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpenSubMenu(null);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  useLayoutEffect(() => {
    activeTabRef.current = activeTab;
    const btn = buttonRefs.current[activeTab];
    if (btn) {
      setSliderRect({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        ready: true,
      });
    }
    if (prevTabRef.current !== activeTab) {
      prevTabRef.current = activeTab;
      setJellyPhase((prev) => (prev === 'a' ? 'b' : 'a'));
    }
  }, [activeTab]);

  useEffect(() => {
    const track = gridRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const btn = buttonRefs.current[activeTabRef.current];
      if (btn) {
        setSliderRect({
          left: btn.offsetLeft,
          width: btn.offsetWidth,
          ready: true,
        });
      }
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, []);

  return (
    <nav
      aria-label="Navigasi bawah unit rekam medis"
      className="no-print lg:hidden fixed inset-x-0 bottom-0 z-40 pointer-events-none px-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1"
    >
      <div
        ref={navContainerRef}
        className="pointer-events-auto relative mx-auto max-w-[560px]"
      >
        {openSubMenu && (
          <div
            role="menu"
            aria-label={MOBILE_SUBMENU_GROUPS[openSubMenu].title}
            className="neu-card absolute bottom-[calc(100%+10px)] left-1/2 -translate-x-1/2 w-[min(320px,calc(100vw-1.5rem))] rounded-[22px] p-2 space-y-1 z-50"
          >
            <p className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#5C647D]">
              {MOBILE_SUBMENU_GROUPS[openSubMenu].title}
            </p>
            {MOBILE_SUBMENU_GROUPS[openSubMenu].items.map((sub) => {
              const SubIcon = sub.icon;
              const currentSubId =
                openSubMenu === 'assembling'
                  ? klpcmSubTab
                  : openSubMenu === 'sensus'
                  ? sensusSubTab
                  : laporanSubTab;
              const isSubActive =
                activeTab === openSubMenu && currentSubId === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (openSubMenu === 'assembling') {
                      onSelectKlpcmSubTab(sub.id as KlpcmSubTab);
                    } else if (openSubMenu === 'sensus') {
                      onSelectSensusSubTab(sub.id as SensusSubTab);
                    } else {
                      onSelectLaporanSubTab(sub.id as LaporanSubTab);
                    }
                    setOpenSubMenu(null);
                  }}
                  className={`flex w-full min-h-[48px] items-center gap-2.5 rounded-2xl px-3 py-2 text-left transition-all cursor-pointer ${
                    isSubActive
                      ? 'bg-[#EAF0F7] text-[#02499C]'
                      : 'text-black hover:bg-[#F5F7FA]'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                      isSubActive
                        ? 'bg-[#02499C] text-white'
                        : 'bg-[#FDEBF5] text-black'
                    }`}
                  >
                    <SubIcon className="h-4 w-4" aria-hidden={true} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-bold leading-tight">
                      {sub.label}
                    </span>
                    <span className="mt-0.5 block text-[10px] leading-snug text-[#5C647D]">
                      {sub.description}
                    </span>
                  </span>
                  {isSubActive && (
                    <Check
                      className="h-4 w-4 text-[#02499C] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}

        <div className="rounded-[24px] border border-white/25 bg-[#02499C]/95 p-1.5 shadow-[0_14px_30px_-6px_rgba(2,73,156,0.52),inset_0_1.5px_2px_rgba(255,255,255,0.25)] backdrop-blur-md">
          <div ref={gridRef} className="relative grid grid-cols-6 items-center gap-0.5">
            {sliderRect.ready && (
              <motion.div
                aria-hidden="true"
                initial={false}
                animate={{
                  x: sliderRect.left,
                  width: sliderRect.width,
                }}
                transition={{
                  duration: 0.25,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="pointer-events-none absolute top-0 bottom-0 left-0 z-0"
              >
                <div
                  data-nav-jelly-pill="mobile"
                  data-jelly-phase={jellyPhase ?? undefined}
                  className="nav-active-pink-pill nav-pill-jelly h-full w-full rounded-[18px]"
                />
              </motion.div>
            )}

            {MOBILE_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const hasSubMenu =
                item.id === 'assembling' ||
                item.id === 'sensus' ||
                item.id === 'laporan';
              const subKey = hasSubMenu ? (item.id as MobileSubMenuKey) : null;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    buttonRefs.current[item.id] = el;
                  }}
                  type="button"
                  onClick={() => {
                    if (subKey) {
                      setOpenSubMenu((prev) => (prev === subKey ? null : subKey));
                    } else {
                      setOpenSubMenu(null);
                      onSelectTab(item.id);
                    }
                  }}
                  aria-expanded={subKey ? openSubMenu === subKey : undefined}
                  aria-haspopup={subKey ? 'menu' : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={item.fullLabel}
                  className={`relative z-10 flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-[18px] px-1 py-1.5 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FDB0DC] ${
                    isActive
                      ? `text-black ${
                          !sliderRect.ready ? 'nav-active-pink-pill' : ''
                        }`
                      : 'text-white/75 hover:text-white active:bg-white/10'
                  }`}
                >
                  <span className="flex items-center justify-center">
                    <Icon className="h-[19px] w-[19px]" aria-hidden={true} />
                  </span>
                  <span
                    className={`text-[10px] sm:text-[11px] leading-none tracking-tight whitespace-nowrap ${
                      isActive ? 'font-extrabold text-black' : 'font-medium text-white/80'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </nav>
  );
}

