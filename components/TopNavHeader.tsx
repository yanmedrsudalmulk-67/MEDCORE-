'use client';

import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import Image from 'next/image';
import { motion } from 'motion/react';
import {
  Activity,
  Check,
  ChevronDown,
  ClipboardList,
  FileSpreadsheet,
  UserCheck,
} from 'lucide-react';
import type { ActiveTab, SensusSubTab, StaffMember } from '@/lib/rm-types';
import { AVATAR_IMAGES } from '@/lib/rm-assets';

interface TopNavHeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  sensusSubTab: SensusSubTab;
  onSelectSensusSubTab: (subTab: SensusSubTab) => void;
  staff: StaffMember[];
  activeStaff: StaffMember;
  onSelectStaff: (staffId: string) => void;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'ringkasan', label: 'Dashboard' },
  { id: 'assembling', label: 'Assembling' },
  { id: 'sensus', label: 'Sensus' },
  { id: 'ekspedisi', label: 'Ekspedisi' },
  { id: 'laporan', label: 'Laporan' },
  { id: 'pengaturan', label: 'Pengaturan' },
];

const SENSUS_SUBMENU_ITEMS: Array<{
  id: SensusSubTab;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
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
];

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
  sensusSubTab,
  onSelectSensusSubTab,
  staff,
  activeStaff,
  onSelectStaff,
}: TopNavHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sensusDropdownOpen, setSensusDropdownOpen] = useState(false);
  const [sliderRect, setSliderRect] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });
  const [jellyPhase, setJellyPhase] = useState<JellyPhase | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const sensusDropdownRef = useRef<HTMLDivElement>(null);
  const sensusHoverOpenedAtRef = useRef<number>(0);
  const navTrackRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Partial<Record<ActiveTab, HTMLButtonElement | null>>>({});
  const activeTabRef = useRef<ActiveTab>(activeTab);
  const prevTabRef = useRef<ActiveTab>(activeTab);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (sensusDropdownRef.current && !sensusDropdownRef.current.contains(target)) {
        setSensusDropdownOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setSensusDropdownOpen(false);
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
    <header className="no-print flex items-center justify-between gap-3 lg:grid lg:grid-cols-[auto_1fr_auto] xl:grid-cols-[1fr_auto_1fr] lg:items-center pb-4 lg:pb-6 border-b border-[#D9D9D9]">
      {/* Zone 1: Brand wordmark + italic subtitle (Top-Left) */}
      <button
        type="button"
        onClick={() => {
          setSensusDropdownOpen(false);
          onSelectTab('ringkasan');
        }}
        className="lg:justify-self-start flex items-center gap-2.5 sm:gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4ABE] rounded-xl pr-1 sm:pr-2 min-w-0 group cursor-pointer"
      >
        <span className="btn-blue-3d relative flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-2xl text-white shrink-0 transition-transform duration-200 group-hover:scale-105">
          <Activity className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
        </span>
        <span className="flex flex-col leading-tight min-w-0">
          <span className="font-heading text-[17px] sm:text-[19px] font-bold tracking-tight text-[#0F4ABE] truncate">
            MEDCORE
          </span>
          <span className="text-[10px] sm:text-[11px] italic font-medium text-[#5C647D] truncate">
            Medical Clinical &amp; Record System
          </span>
        </span>
      </button>

      {/* Zone 2: Solid Cobalt Blue (#0F4ABE) pill nav bar on desktop (mobile/tablet uses MobileBottomNav) */}
      <nav
        aria-label="Navigasi utama unit rekam medis"
        className="hidden lg:flex lg:justify-self-center justify-center py-4 px-5 -my-4 -mx-5"
      >
        <div
          ref={navTrackRef}
          className="relative inline-flex min-w-max items-center gap-1 rounded-full bg-[#0F4ABE] p-1.5"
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
                className="nav-active-orange-pill nav-pill-jelly h-full w-full rounded-full"
              />
            </motion.div>
          )}

          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;

            if (item.id === 'sensus') {
              return (
                <div
                  key={item.id}
                  ref={sensusDropdownRef}
                  className="relative z-20 shrink-0"
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse') {
                      if (!sensusDropdownOpen) {
                        sensusHoverOpenedAtRef.current = Date.now();
                      }
                      setSensusDropdownOpen(true);
                    }
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === 'mouse') {
                      setSensusDropdownOpen(false);
                    }
                  }}
                >
                  <button
                    ref={(el) => {
                      buttonRefs.current[item.id] = el;
                    }}
                    type="button"
                    onClick={() => {
                      if (
                        sensusDropdownOpen &&
                        Date.now() - sensusHoverOpenedAtRef.current < 350
                      ) {
                        return;
                      }
                      setSensusDropdownOpen((prev) => !prev);
                    }}
                    aria-expanded={sensusDropdownOpen}
                    aria-haspopup="menu"
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative z-10 flex items-center gap-1 rounded-full px-3.5 xl:px-4 py-2 text-[13px] xl:text-sm transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                      isActive
                        ? `text-[#0A1638] font-extrabold ${
                            !sliderRect.ready ? 'nav-active-orange-pill' : ''
                          }`
                        : 'font-semibold text-white/85 hover:text-white hover:bg-white/12'
                    }`}
                  >
                    <span>{item.label}</span>
                  </button>

                  {sensusDropdownOpen && (
                    <div className="absolute left-1/2 top-full -translate-x-1/2 pt-2.5 z-50">
                      <div
                        role="menu"
                        aria-label="Submenu Sensus Rawat Inap"
                        className="neu-card w-[290px] rounded-[20px] p-2 space-y-1"
                      >
                        {SENSUS_SUBMENU_ITEMS.map((sub) => {
                          const SubIcon = sub.icon;
                          const isSubActive =
                            activeTab === 'sensus' && sensusSubTab === sub.id;
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                onSelectSensusSubTab(sub.id);
                                setSensusDropdownOpen(false);
                              }}
                              className={`flex w-full items-start gap-2.5 rounded-2xl px-3 py-2.5 text-left transition-all cursor-pointer ${
                                isSubActive
                                  ? 'bg-[#EAF1FF] text-[#0F4ABE] shadow-2xs'
                                  : 'text-[#0A1638] hover:bg-[#F3F6FC] hover:text-[#0F4ABE]'
                              }`}
                            >
                              <span
                                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                                  isSubActive
                                    ? 'bg-[#0F4ABE] text-white'
                                    : 'bg-[#EEF2FA] text-[#0F4ABE]'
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
                                  className="mt-1 h-4 w-4 text-[#0F4ABE] shrink-0"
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
                  setSensusDropdownOpen(false);
                  onSelectTab(item.id);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`relative z-10 flex items-center gap-1.5 rounded-full px-3.5 xl:px-4 py-2 text-[13px] xl:text-sm transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  isActive
                    ? `text-[#0A1638] font-extrabold ${
                        !sliderRect.ready ? 'nav-active-orange-pill' : ''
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
            className="neu-pill-3d flex items-center gap-1.5 sm:gap-2 rounded-full py-1 pl-1.5 pr-2.5 sm:pr-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4ABE] cursor-pointer"
          >
            <div className="relative h-8 w-8 overflow-hidden rounded-full ring-2 ring-[#0F4ABE]/25 shrink-0 bg-[#EAEAEA]">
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
              <p className="text-xs font-semibold text-[#0A1638] max-w-[130px] truncate">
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
                <p className="text-xs font-semibold text-[#0A1638]">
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
                          ? 'neu-subcard-3d text-[#0F4ABE]'
                          : 'hover:bg-[#F3F5F9] text-[#0A1638]'
                      }`}
                    >
                      <div className="relative h-8 w-8 overflow-hidden rounded-full shrink-0 bg-[#EAEAEA] ring-1 ring-[#0F4ABE]/20">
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
                        <UserCheck className="h-4 w-4 text-[#0F4ABE] shrink-0" aria-hidden="true" />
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
