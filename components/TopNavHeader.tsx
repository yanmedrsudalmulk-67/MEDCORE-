'use client';

import React, { useState, useRef, useEffect } from 'react';
import Image from 'next/image';
import {
  Activity,
  ChevronDown,
  Download,
  FileSpreadsheet,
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
  onQuickExportCsv: () => void;
  incompleteBadgeCount: number;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'ringkasan', label: 'Ringkasan' },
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
  onQuickExportCsv,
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
    <header className="no-print flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#ECEEF6]">
      {/* Zone 1: Brand wordmark + requested italic subtitle */}
      <button
        type="button"
        onClick={() => onSelectTab('assembling')}
        className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B50F0] rounded-xl pr-2 whitespace-nowrap shrink-0"
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#5B50F0] to-[#7B72FF] text-white shadow-sm shadow-[#5B50F0]/25 shrink-0">
          <Activity className="h-5 w-5" aria-hidden="true" />
        </span>
        <span className="flex flex-col leading-tight">
          <span className="text-[19px] font-bold tracking-tight text-[#171928]">
            MEDCORE
          </span>
          <span className="text-[11px] italic font-medium text-[#6E738E]">
            Medical Clinical &amp; Record System
          </span>
        </span>
      </button>

      {/* Zone 2: Signature dark charcoal floating pill nav bar */}
      <nav
        aria-label="Navigasi utama instalasi rekam medis"
        className="order-3 lg:order-2 w-full lg:w-auto overflow-x-auto rounded-full bg-[#181B2C] p-1.5 shadow-sm"
      >
        <div className="inline-flex min-w-max items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  isActive
                    ? 'bg-[#5B50F0] text-white shadow-sm shadow-[#5B50F0]/40'
                    : 'text-[#B5B9D0] hover:text-white'
                }`}
              >
                <span>{item.label}</span>
                {item.id === 'assembling' && incompleteBadgeCount > 0 && (
                  <span
                    className={`ml-0.5 rounded-full px-1.5 py-0.2 text-[11px] font-semibold tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-white/10 text-[#D4D7E8]'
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

      {/* Zone 3: Functional quick export & RM staff operator switcher */}
      <div className="order-2 lg:order-3 flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onQuickExportCsv}
          aria-label="Ekspor data tampilan saat ini ke CSV Excel"
          title="Ekspor ke Excel (CSV)"
          className="inline-flex items-center gap-2 rounded-full border border-[#E6E8F2] bg-[#F8F9FD] px-3.5 py-2 text-xs font-semibold text-[#2E324B] hover:border-[#5B50F0]/40 hover:bg-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B50F0]"
        >
          <FileSpreadsheet className="h-4 w-4 text-[#5B50F0]" aria-hidden="true" />
          <span className="hidden sm:inline">Ekspor Excel</span>
          <Download className="h-3.5 w-3.5 text-[#6C718C]" aria-hidden="true" />
        </button>

        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label={`Ganti petugas aktif: ${activeStaff.nama}`}
            className="flex items-center gap-2 rounded-full border border-[#E6E8F2] bg-white py-1 pl-1.5 pr-3 hover:border-[#5B50F0]/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B50F0]"
          >
            <div className="relative h-8 w-8 overflow-hidden rounded-full bg-[#ECEEF6] shrink-0">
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
              <p className="text-xs font-semibold text-[#171928] max-w-[130px] truncate">
                {activeStaff.nama.split(',')[0]}
              </p>
              <p className="text-[11px] text-[#6E738E]">{activeStaff.role}</p>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-[#6E738E]" aria-hidden="true" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Pilih petugas ruang rekam medis"
              className="absolute right-0 mt-2 w-72 rounded-2xl border border-[#E6E8F2] bg-white p-2 shadow-xl shadow-[#181B2C]/10 z-50"
            >
              <div className="px-3 py-2 border-b border-[#F0F1F7]">
                <p className="text-xs font-semibold text-[#171928]">
                  Petugas Aktif Ruang RM
                </p>
                <p className="text-[11px] text-[#6E738E]">
                  Setiap input & audit tercatat atas nama petugas ini.
                </p>
              </div>
              <div className="mt-1 space-y-1">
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
                      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                        selected
                          ? 'bg-[#F2F1FF] text-[#3F35C4]'
                          : 'hover:bg-[#F7F8FC] text-[#171928]'
                      }`}
                    >
                      <div className="relative h-8 w-8 overflow-hidden rounded-full bg-[#ECEEF6] shrink-0">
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
                        <p className="text-[11px] text-[#6E738E] truncate">
                          {member.jabatan}
                        </p>
                      </div>
                      {selected && (
                        <UserCheck className="h-4 w-4 text-[#5B50F0] shrink-0" aria-hidden="true" />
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
