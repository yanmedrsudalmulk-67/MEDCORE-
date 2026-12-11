'use client';

import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import Image from 'next/image';
import { motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Check,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  FileSpreadsheet,
  HeartPulse,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type {
  ActiveTab,
  KlpcmSubTab,
  LaporanSubTab,
  SensusSubTab,
  StaffMember,
} from '@/lib/rm-types';
import { AVATAR_IMAGES } from '@/lib/rm-assets';

interface TopNavHeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  klpcmSubTab: KlpcmSubTab;
  onSelectKlpcmSubTab: (subTab: KlpcmSubTab) => void;
  sensusSubTab: SensusSubTab;
  onSelectSensusSubTab: (subTab: SensusSubTab) => void;
  laporanSubTab: LaporanSubTab;
  onSelectLaporanSubTab: (subTab: LaporanSubTab) => void;
  staff: StaffMember[];
  activeStaff: StaffMember;
  onSelectStaff: (staffId: string) => void;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'ringkasan', label: 'Dashboard' },
  { id: 'assembling', label: 'KLPCM' },
  { id: 'sensus', label: 'Sensus' },
  { id: 'ekspedisi', label: 'Ekspedisi' },
  { id: 'laporan', label: 'Laporan' },
  { id: 'pengaturan', label: 'Pengaturan' },
];

type DropdownTabKey = 'assembling' | 'sensus' | 'laporan';

interface SubmenuItemConfig {
  id: string;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

const DROPDOWN_SUBMENU_ITEMS: Record<DropdownTabKey, SubmenuItemConfig[]> = {
  assembling: [
    {
      id: 'monitoring',
      label: 'Monitoring & Rekap KLPCM',
      description: 'Rekap otomatis kelengkapan RME & Status Data RME SIMRS',
      icon: ClipboardCheck,
    },
    {
      id: 'optimus',
      label: 'Mutu RM (OPTIMUS)',
      description: 'Audit 24 jam, Review Pulang/RM & kirim ke OPTIMUS RSUD',
      icon: ShieldCheck,
    },
  ],
  sensus: [
    {
      id: 'harian',
      label: 'Sensus Harian Rawat Inap',
      description: 'Input mutasi pasien & rekap harian tiap ruangan',
      icon: ClipboardList,
    },
    {
      id: 'laporan',
      label: 'Laporan Sensus Rawat Inap',
      description: 'Rekap 21 kolom & indikator BOR, LOS, TOI, BTO, NDR, GDR',
      icon: FileSpreadsheet,
    },
  ],
  laporan: [
    {
      id: 'kunjungan',
      label: 'Laporan Kunjungan & Wilayah',
      description: 'Kunjungan Rajal & Ranap serta pasien Kota vs Luar Kota',
      icon: BarChart3,
    },
    {
      id: 'penyakit',
      label: '10 Besar Penyakit & Kematian',
      description: 'Top 10 ICD-10 Ranap (RL 4a), Rajal (RL 4b), IGD & Kematian',
      icon: HeartPulse,
    },
  ],
};

type JellyPhase = 'a' | 'b';

function getOffsetLeftWithin(el: HTMLElement, ancestor: HTMLElement | null): number {
  let offset = 0;
  let current: HTMLElement | null = el;
  while (current && current !== ancestor) {
    offset += current.offsetLeft;
    current = current.offsetParent as HTMLElement | null;
  }
  return offset;
}

export default function TopNavHeader({
  activeTab,
  onSelectTab,
  klpcmSubTab,
  onSelectKlpcmSubTab,
  sensusSubTab,
  onSelectSensusSubTab,
  laporanSubTab,
  onSelectLaporanSubTab,
  staff,
  activeStaff,
  onSelectStaff,
}: TopNavHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<DropdownTabKey | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [sliderRect, setSliderRect] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });
  const [jellyPhase, setJellyPhase] = useState<JellyPhase | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const submenuRefs = useRef<Partial<Record<DropdownTabKey, HTMLDivElement | null>>>({});
  const hoverOpenedAtRef = useRef<number>(0);
  const navTrackRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Partial<Record<ActiveTab, HTMLButtonElement | null>>>({});
  const activeTabRef = useRef<ActiveTab>(activeTab);
  const prevTabRef = useRef<ActiveTab>(activeTab);

  useEffect(() => {
    const updateScroll = () => {
      setIsScrolled(window.scrollY > 12);
    };
    updateScroll();
    window.addEventListener('scroll', updateScroll, { passive: true });
    return () => window.removeEventListener('scroll', updateScroll);
  }, []);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setMenuOpen(false);
      }
      const clickedInsideAnySubmenu = Object.values(submenuRefs.current).some(
        (el) => el && el.contains(target)
      );
      if (!clickedInsideAnySubmenu) {
        setOpenDropdown(null);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setOpenDropdown(null);
      }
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
    const track = navTrackRef.current;
    if (btn && track) {
      setSliderRect({
        left: getOffsetLeftWithin(btn, track),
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
    const track = navTrackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const btn = buttonRefs.current[activeTabRef.current];
      if (btn) {
        setSliderRect({
          left: getOffsetLeftWithin(btn, track),
          width: btn.offsetWidth,
          ready: true,
        });
      }
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, []);

  return (
    <header
      className={`no-print sticky top-2 z-40 -mx-2 sm:-mx-3 px-2.5 sm:px-3.5 py-2 lg:py-2.5 flex items-center justify-between gap-3 lg:grid lg:grid-cols-[auto_1fr_auto] xl:grid-cols-[1fr_auto_1fr] lg:items-center transition-[background-color,box-shadow,border-color,border-radius] duration-200 ${
        isScrolled
          ? 'rounded-[22px] border border-white/85 bg-[#EAEAEA]/92 backdrop-blur-md shadow-[0_14px_28px_-12px_rgba(10,22,56,0.22),inset_0_1px_1px_rgba(255,255,255,0.92)]'
          : 'rounded-none border border-transparent border-b-[#D9D9D9] bg-transparent shadow-none'
      }`}
    >
      {/* Zone 1: Brand wordmark + italic subtitle (Top-Left) */}
      <button
        type="button"
        onClick={() => {
          setOpenDropdown(null);
          onSelectTab('ringkasan');
        }}
        className="lg:justify-self-start flex items-center gap-2.5 sm:gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02499C] rounded-xl pr-1 sm:pr-2 min-w-0 group cursor-pointer"
      >
        <span className="btn-blue-3d relative flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-2xl text-white shrink-0 transition-transform duration-200 group-hover:scale-105">
          <Activity className="h-4 w-4 sm:h-5 sm:w-5 text-[#FDB0DC]" aria-hidden="true" />
        </span>
        <span className="flex flex-col leading-tight min-w-0">
          <span className="font-heading text-[17px] sm:text-[19px] font-bold tracking-tight text-black truncate">
            MED<span className="text-[#02499C]">CORE</span>
          </span>
          <span className="text-[10px] sm:text-[11px] italic font-medium text-[#5C647D] truncate">
            Medical Clinical &amp; Record System
          </span>
        </span>
      </button>

      {/* Zone 2: Deep Cobalt Blue (#02499C) pill nav bar with Pastel Rose (#FDB0DC) active pill */}
      <nav
        aria-label="Navigasi utama unit rekam medis"
        className="hidden lg:flex lg:justify-self-center justify-center py-4 px-5 -my-4 -mx-5"
      >
        <div
          ref={navTrackRef}
          className="relative inline-flex min-w-max items-center gap-1 rounded-full bg-[#02499C] p-1.5 shadow-[0_12px_24px_-8px_rgba(2,73,156,0.45)]"
        >
          {/* Persistent slider pill that glides first, then wobbles like jelly on arrival */}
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
              className="pointer-events-none absolute top-1.5 bottom-1.5 left-0 z-0"
            >
              <div
                data-nav-jelly-pill="desktop"
                data-jelly-phase={jellyPhase ?? undefined}
                className="nav-active-pink-pill nav-pill-jelly h-full w-full rounded-full"
              />
            </motion.div>
          )}

          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;

            if (
              item.id === 'assembling' ||
              item.id === 'sensus' ||
              item.id === 'laporan'
            ) {
              const dropdownKey: DropdownTabKey = item.id;
              const isOpen = openDropdown === dropdownKey;
              const subItems = DROPDOWN_SUBMENU_ITEMS[dropdownKey];
              const activeSubId =
                dropdownKey === 'assembling'
                  ? klpcmSubTab
                  : dropdownKey === 'sensus'
                  ? sensusSubTab
                  : laporanSubTab;

              return (
                <div
                  key={item.id}
                  ref={(el) => {
                    submenuRefs.current[dropdownKey] = el;
                  }}
                  className="relative z-20 shrink-0"
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse') {
                      if (openDropdown !== dropdownKey) {
                        hoverOpenedAtRef.current = Date.now();
                      }
                      setOpenDropdown(dropdownKey);
                    }
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === 'mouse') {
                      setOpenDropdown((prev) =>
                        prev === dropdownKey ? null : prev
                      );
                    }
                  }}
                >
                  <button
                    ref={(el) => {
                      buttonRefs.current[item.id] = el;
                    }}
                    type="button"
                    onClick={() => {
                      if (isOpen && Date.now() - hoverOpenedAtRef.current < 350) {
                        return;
                      }
                      setOpenDropdown((prev) =>
                        prev === dropdownKey ? null : dropdownKey
                      );
                    }}
                    aria-expanded={isOpen}
                    aria-haspopup="menu"
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative z-10 flex items-center gap-1 rounded-full px-3.5 xl:px-4 py-2 text-[13px] xl:text-sm transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FDB0DC] ${
                      isActive
                        ? `text-black font-extrabold ${
                            !sliderRect.ready ? 'nav-active-pink-pill' : ''
                          }`
                        : 'font-semibold text-white/85 hover:text-white hover:bg-white/12'
                    }`}
                  >
                    <span>{item.label}</span>
                  </button>

                  {isOpen && (
                    <div className="absolute left-1/2 top-full -translate-x-1/2 pt-2.5 z-50">
                      <div
                        role="menu"
                        aria-label={`Submenu ${item.label}`}
                        className="neu-card w-[300px] rounded-[20px] p-2 space-y-1"
                      >
                        {subItems.map((sub) => {
                          const SubIcon = sub.icon;
                          const isSubActive =
                            activeTab === dropdownKey && activeSubId === sub.id;
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                if (dropdownKey === 'assembling') {
                                  onSelectKlpcmSubTab(sub.id as KlpcmSubTab);
                                } else if (dropdownKey === 'sensus') {
                                  onSelectSensusSubTab(sub.id as SensusSubTab);
                                } else {
                                  onSelectLaporanSubTab(sub.id as LaporanSubTab);
                                }
                                setOpenDropdown(null);
                              }}
                              className={`flex w-full items-start gap-2.5 rounded-2xl px-3 py-2.5 text-left transition-all cursor-pointer ${
                                isSubActive
                                  ? 'bg-[#EAF0F7] text-[#02499C] shadow-2xs'
                                  : 'text-black hover:bg-[#F5F7FA] hover:text-[#02499C]'
                              }`}
                            >
                              <span
                                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                                  isSubActive
                                    ? 'bg-[#02499C] text-white'
                                    : 'bg-[#FDEBF5] text-black'
                                }`}
                              >
                                <SubIcon className="h-4 w-4" aria-hidden={true} />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-xs font-bold leading-snug">
                                  {sub.label}
                                </span>
                                <span className="mt-0.5 block text-[10.5px] leading-snug text-[#5C647D]">
                                  {sub.description}
                                </span>
                              </span>
                              {isSubActive && (
                                <Check
                                  className="mt-1 h-4 w-4 text-[#02499C] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            }

            return (
              <button
                key={item.id}
                ref={(el) => {
                  buttonRefs.current[item.id] = el;
                }}
                type="button"
                onClick={() => {
                  setOpenDropdown(null);
                  onSelectTab(item.id);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`relative z-10 flex items-center gap-1.5 rounded-full px-3.5 xl:px-4 py-2 text-[13px] xl:text-sm transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FDB0DC] ${
                  isActive
                    ? `text-black font-extrabold ${
                        !sliderRect.ready ? 'nav-active-pink-pill' : ''
                      }`
                    : 'font-semibold text-white/85 hover:text-white hover:bg-white/12'
                }`}
              >
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Zone 3: RM staff operator switcher (Top-Right Corner) */}
      <div className="lg:justify-self-end flex items-center justify-end shrink-0">
        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label={`Ganti petugas aktif: ${activeStaff.nama}`}
            className="neu-pill-3d flex items-center gap-1.5 sm:gap-2 rounded-full py-1 pl-1.5 pr-2.5 sm:pr-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02499C] cursor-pointer"
          >
            <div className="relative h-8 w-8 overflow-hidden rounded-full ring-2 ring-[#7093BD]/40 shrink-0 bg-[#EAEAEA]">
              <Image
                src={AVATAR_IMAGES[activeStaff.avatarKey]}
                alt={activeStaff.nama}
                fill
                sizes="32px"
                referrerPolicy="no-referrer"
                className={
                  activeStaff.avatarKey === 'staff_rina'
                    ? 'object-cover object-top scale-[1.22] translate-y-[2px]'
                    : 'object-cover'
                }
              />
            </div>
            <div className="hidden sm:block text-left leading-tight">
              <p className="text-xs font-semibold text-black max-w-[130px] truncate">
                {activeStaff.nama.split(',')[0]}
              </p>
              <p className="text-[11px] text-[#5C647D]">{activeStaff.role}</p>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-[#5C647D]" aria-hidden="true" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Pilih petugas ruang rekam medis"
              className="neu-card absolute right-0 mt-2.5 w-[min(18rem,calc(100vw-2rem))] rounded-[22px] p-2.5 z-50"
            >
              <div className="px-3 py-2 border-b border-[#E6E8EE]">
                <p className="text-xs font-semibold text-black">
                  Petugas Aktif Ruang RM
                </p>
                <p className="text-[11px] text-[#5C647D]">
                  Setiap input &amp; audit tercatat atas nama petugas ini.
                </p>
              </div>
              <div className="mt-1.5 space-y-1">
                {staff.map((member) => {
                  const selected = member.id === activeStaff.id;
                  return (
                    <button
                      key={member.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSelectStaff(member.id);
                        setMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-all cursor-pointer ${
                        selected
                          ? 'neu-subcard-3d text-[#02499C]'
                          : 'hover:bg-[#F3F5F9] text-black'
                      }`}
                    >
                      <div className="relative h-8 w-8 overflow-hidden rounded-full shrink-0 bg-[#EAEAEA] ring-1 ring-[#7093BD]/35">
                        <Image
                          src={AVATAR_IMAGES[member.avatarKey]}
                          alt={member.nama}
                          fill
                          sizes="32px"
                          referrerPolicy="no-referrer"
                          className={
                            member.avatarKey === 'staff_rina'
                              ? 'object-cover object-top scale-[1.22] translate-y-[2px]'
                              : 'object-cover'
                          }
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold truncate">{member.nama}</p>
                        <p className="text-[11px] text-[#5C647D] truncate">
                          {member.jabatan}
                        </p>
                      </div>
                      {selected && (
                        <UserCheck className="h-4 w-4 text-[#02499C] shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
