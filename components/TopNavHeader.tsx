'use client';

import React, { useState, useRef, useEffect } from 'react';
import Image from 'next/image';
import { motion } from 'motion/react';
import {
  Activity,
  ChevronDown,
  UserCheck,
} from 'lucide-react';
import type { ActiveTab, StaffMember } from '@/lib/rm-types';
import { AVATAR_IMAGES } from '@/lib/rm-assets';

interface TopNavHeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  staff: StaffMember[];
  activeStaff: StaffMember;
  onSelectStaff: (staffId: string) => void;
  incompleteBadgeCount: number;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'ringkasan', label: 'Dashboard' },
  { id: 'assembling', label: 'Assembling' },
  { id: 'sensus', label: 'Sensus Harian' },
  { id: 'ekspedisi', label: 'Ekspedisi Rawat Jalan' },
  { id: 'laporan', label: 'Laporan' },
];

export default function TopNavHeader({
  activeTab,
  onSelectTab,
  staff,
  activeStaff,
  onSelectStaff,
  incompleteBadgeCount,
}: TopNavHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <header className="no-print flex flex-wrap items-center justify-between gap-4 lg:grid lg:grid-cols-[auto_1fr_auto] xl:grid-cols-[1fr_auto_1fr] lg:items-center pb-6 border-b border-[#D9D9D9]">
      {/* Zone 1: Brand wordmark + italic subtitle (Top-Left) */}
      <button
        type="button"
        onClick={() => onSelectTab('ringkasan')}
        className="order-1 lg:justify-self-start flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4ABE] rounded-xl pr-2 whitespace-nowrap shrink-0 group cursor-pointer"
      >
        <span className="btn-blue-3d relative flex h-10 w-10 items-center justify-center rounded-2xl text-white shrink-0 transition-transform duration-200 group-hover:scale-105">
          <Activity className="h-5 w-5" aria-hidden="true" />
        </span>
        <span className="flex flex-col leading-tight">
          <span className="font-heading text-[19px] font-bold tracking-tight text-[#0F4ABE]">
            MEDCORE
          </span>
          <span className="text-[11px] italic font-medium text-[#5C647D]">
            Medical Clinical &amp; Record System
          </span>
        </span>
      </button>

      {/* Zone 2: Solid Image-2 Cobalt Blue (#0F4ABE) clean pill nav bar (zero clipped dark box around it) */}
      <nav
        aria-label="Navigasi utama unit rekam medis"
        className="no-scrollbar order-3 lg:order-2 w-full lg:w-auto lg:justify-self-center flex justify-center overflow-x-auto lg:overflow-visible py-4 px-5 -my-4 -mx-5 max-w-[calc(100%+2.5rem)] lg:max-w-none"
      >
        <div className="inline-flex min-w-max items-center gap-1 rounded-full bg-[#0F4ABE] p-1.5">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex items-center gap-1.5 rounded-full px-3.5 xl:px-4 py-2 text-[13px] xl:text-sm font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  isActive
                    ? 'text-white'
                    : 'text-white/85 hover:text-white hover:bg-white/12'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="nav-water-glass"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    aria-hidden="true"
                    className="water-glass-pill absolute inset-0 rounded-full"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
                {item.id === 'assembling' && incompleteBadgeCount > 0 && (
                  <span
                    className={`relative z-10 ml-0.5 rounded-full px-1.5 py-0.2 text-[11px] font-bold tabular-nums ${
                      isActive
                        ? 'bg-white text-[#0F4ABE] shadow-xs'
                        : 'bg-white/22 text-white'
                    }`}
                  >
                    {incompleteBadgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Zone 3: RM staff operator switcher (Top-Right Corner) */}
      <div className="order-2 lg:order-3 lg:justify-self-end flex items-center justify-end shrink-0">
        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label={`Ganti petugas aktif: ${activeStaff.nama}`}
            className="neu-pill-3d flex items-center gap-2 rounded-full py-1 pl-1.5 pr-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4ABE] cursor-pointer"
          >
            <div className="relative h-8 w-8 overflow-hidden rounded-full bg-[#ECEFF4] ring-2 ring-[#0F4ABE]/20 shrink-0">
              <Image
                src={AVATAR_IMAGES[activeStaff.avatarKey]}
                alt={activeStaff.nama}
                fill
                sizes="32px"
                referrerPolicy="no-referrer"
                className="object-cover"
              />
            </div>
            <div className="hidden md:block text-left leading-tight">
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
              className="neu-card absolute right-0 mt-2.5 w-72 rounded-[22px] p-2.5 z-50"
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
                      <div className="relative h-8 w-8 overflow-hidden rounded-full bg-[#ECEFF4] shrink-0">
                        <Image
                          src={AVATAR_IMAGES[member.avatarKey]}
                          alt={member.nama}
                          fill
                          sizes="32px"
                          referrerPolicy="no-referrer"
                          className="object-cover"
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
