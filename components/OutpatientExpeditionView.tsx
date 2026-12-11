'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  OUTPATIENT_JAMINAN_OPTIONS,
  OUTPATIENT_POLI_OPTIONS,
  type OutpatientExpeditionRow,
  type OutpatientJaminan,
  type OutpatientPoli,
} from '@/lib/rm-types';
import {
  calculateOutpatientExpeditionRecap,
  formatIndonesianDate,
  getLocalTodayIso,
} from '@/lib/rm-calculations';

interface OutpatientExpeditionViewProps {
  rows: OutpatientExpeditionRow[];
  activeStaffName: string;
  onAddRow: (row: OutpatientExpeditionRow) => void;
  onUpdateRow: (
    rowId: string,
    patch: Partial<OutpatientExpeditionRow>,
    silent?: boolean
  ) => void;
  onDeleteRow: (rowId: string) => void;
  onDateChange?: (isoDate: string) => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const KETERANGAN_OPTIONS = [
  'DIRAWAT',
  'ASSEMBLING',
  'KONTROL',
  'RUJUK',
  'PULANG',
] as const;

function getCurrentTimeHHMM(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function parseTimeParts(value: string): { hour: string; minute: string } {
  const match = value.trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if (match) {
    const h = Math.min(23, Math.max(0, Number(match[1])));
    const m = Math.min(59, Math.max(0, Number(match[2])));
    return {
      hour: String(h).padStart(2, '0'),
      minute: String(m).padStart(2, '0'),
    };
  }
  return { hour: '08', minute: '00' };
}

interface ScrollTimePickerPopoverProps {
  value: string;
  top: number;
  left: number;
  onChange: (nextTime: string) => void;
  onClose: () => void;
}

function ScrollTimePickerPopover({
  value,
  top,
  left,
  onChange,
  onClose,
}: ScrollTimePickerPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const hourListRef = useRef<HTMLDivElement>(null);
  const minuteListRef = useRef<HTMLDivElement>(null);
  const didInitialScrollRef = useRef(false);
  const { hour: selectedHour, minute: selectedMinute } = parseTimeParts(value);

  useEffect(() => {
    if (didInitialScrollRef.current) return;
    didInitialScrollRef.current = true;
    const activeHourBtn = hourListRef.current?.querySelector<HTMLButtonElement>(
      `[data-hour="${selectedHour}"]`
    );
    const activeMinBtn = minuteListRef.current?.querySelector<HTMLButtonElement>(
      `[data-minute="${selectedMinute}"]`
    );
    activeHourBtn?.scrollIntoView({ block: 'center' });
    activeMinBtn?.scrollIntoView({ block: 'center' });
  }, [selectedHour, selectedMinute]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    function handlePointerDown(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-time-trigger]')) return;
      if (popoverRef.current && !popoverRef.current.contains(target)) {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [onClose]);

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Pilih Jam Penyediaan RM"
      style={{ top, left }}
      className="no-print fixed z-50 w-[208px] rounded-xl border border-[#D4DFF5] bg-white p-2.5 shadow-2xl shadow-[#041B62]/20"
    >
      <div className="flex items-center justify-between border-b border-[#E8EEFA] pb-2 mb-2">
        <span className="font-mono text-sm font-bold text-[#05184F] tabular-nums">
          {value || `${selectedHour}:${selectedMinute}`}
        </span>
        <button
          type="button"
          onClick={() => onChange(getCurrentTimeHHMM())}
          className="rounded-full bg-[#E6EEF6] px-2.5 py-0.5 text-[10px] font-semibold text-[#02499C] hover:bg-[#DCE7FF] cursor-pointer"
        >
          Sekarang
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {/* Kolom Scroll JAM (00-23) */}
        <div>
          <p className="mb-1 text-center text-[10px] font-bold uppercase tracking-wider text-[#52628D]">
            Jam
          </p>
          <div
            ref={hourListRef}
            aria-label="Daftar pilihan jam"
            className="h-[168px] overflow-y-auto rounded-lg border border-[#E8EEFA] bg-[#F7F9FE] p-1 space-y-0.5 snap-y"
          >
            {HOURS.map((h) => {
              const isSelected = value !== '' && h === selectedHour;
              return (
                <button
                  key={h}
                  type="button"
                  data-hour={h}
                  onClick={() => onChange(`${h}:${selectedMinute}`)}
                  className={`block w-full snap-center rounded-md py-1 text-center font-mono text-xs tabular-nums cursor-pointer ${
                    isSelected
                      ? 'bg-[#02499C] font-bold text-white'
                      : 'text-[#000000] hover:bg-[#EAF0FF]'
                  }`}
                >
                  {h}
                </button>
              );
            })}
          </div>
        </div>

        {/* Kolom Scroll MENIT (00-59) */}
        <div>
          <p className="mb-1 text-center text-[10px] font-bold uppercase tracking-wider text-[#52628D]">
            Menit
          </p>
          <div
            ref={minuteListRef}
            aria-label="Daftar pilihan menit"
            className="h-[168px] overflow-y-auto rounded-lg border border-[#E8EEFA] bg-[#F7F9FE] p-1 space-y-0.5 snap-y"
          >
            {MINUTES.map((m) => {
              const isSelected = value !== '' && m === selectedMinute;
              return (
                <button
                  key={m}
                  type="button"
                  data-minute={m}
                  onClick={() => onChange(`${selectedHour}:${m}`)}
                  className={`block w-full snap-center rounded-md py-1 text-center font-mono text-xs tabular-nums cursor-pointer ${
                    isSelected
                      ? 'bg-[#02499C] font-bold text-white'
                      : 'text-[#000000] hover:bg-[#EAF0FF]'
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-[#E8EEFA] pt-2">
        <button
          type="button"
          onClick={() => {
            onChange('');
            onClose();
          }}
          className="text-[11px] font-semibold text-[#52628D] hover:text-red-600 cursor-pointer"
        >
          Kosongkan
        </button>
        <button
          type="button"
          onClick={onClose}
          className="btn-blue-3d rounded-full px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
        >
          Selesai
        </button>
      </div>
    </div>
  );
}

export default function OutpatientExpeditionView({
  rows,
  activeStaffName,
  onAddRow,
  onUpdateRow,
  onDeleteRow,
  onDateChange,
}: OutpatientExpeditionViewProps) {
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalTodayIso());
  const [filterPoli, setFilterPoli] = useState<string>('all');
  const [filterJaminan, setFilterJaminan] = useState<string>('all');
  const [filterReturn, setFilterReturn] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [pendingDeleteRow, setPendingDeleteRow] =
    useState<OutpatientExpeditionRow | null>(null);
  const [activeTimePicker, setActiveTimePicker] = useState<{
    rowId: string;
    top: number;
    left: number;
  } | null>(null);

  useEffect(() => {
    onDateChange?.(selectedDate);
  }, [selectedDate, onDateChange]);

  useEffect(() => {
    if (!pendingDeleteRow) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setPendingDeleteRow(null);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pendingDeleteRow]);

  const dateRows = useMemo(
    () => rows.filter((r) => r.tanggal === selectedDate),
    [rows, selectedDate]
  );

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateRows.filter((row) => {
      if (filterPoli !== 'all' && row.namaPoli !== filterPoli) return false;
      if (filterJaminan !== 'all' && row.jaminan !== filterJaminan) return false;
      if (filterReturn === 'kembali' && !row.pengembalian) return false;
      if (filterReturn === 'belum' && row.pengembalian) return false;
      if (q) {
        const hay = `${row.noRM} ${row.namaPasien} ${row.namaPoli} ${row.keterangan}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dateRows, filterPoli, filterJaminan, filterReturn, searchQuery]);

  const recap = useMemo(
    () => calculateOutpatientExpeditionRecap(visibleRows),
    [visibleRows]
  );

  const stats = useMemo(() => {
    const total = dateRows.length;
    const returned = dateRows.filter((r) => r.pengembalian).length;
    const pending = total - returned;
    const dirawat = dateRows.filter((r) =>
      r.keterangan.toUpperCase().includes('DIRAWAT')
    ).length;
    return {
      total,
      returned,
      pending,
      dirawat,
      returnRate: total > 0 ? Math.round((returned / total) * 100) : 0,
    };
  }, [dateRows]);

  function handleAddNewRow() {
    const defaultPoli: OutpatientPoli | '' =
      filterPoli !== 'all' ? (filterPoli as OutpatientPoli) : '';
    const defaultJaminan: OutpatientJaminan | '' =
      filterJaminan !== 'all' ? (filterJaminan as OutpatientJaminan) : '';
    onAddRow({
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tanggal: selectedDate,
      namaPoli: defaultPoli,
      noRM: '',
      namaPasien: '',
      jaminan: defaultJaminan,
      jamPenyediaanRM: getCurrentTimeHHMM(),
      keterangan: '',
      pengembalian: false,
      petugasInput: activeStaffName,
    });
  }

  function handleConfirmDelete() {
    if (!pendingDeleteRow) return;
    onDeleteRow(pendingDeleteRow.id);
    setPendingDeleteRow(null);
  }

  function handleOpenTimePicker(
    rowId: string,
    e: React.MouseEvent<HTMLButtonElement>
  ) {
    if (activeTimePicker?.rowId === rowId) {
      setActiveTimePicker(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const popoverHeight = 278;
    const popoverWidth = 208;
    const top =
      rect.bottom + popoverHeight + 8 > window.innerHeight
        ? Math.max(12, rect.top - popoverHeight - 4)
        : rect.bottom + 4;
    const left = Math.max(
      12,
      Math.min(
        window.innerWidth - popoverWidth - 12,
        rect.left + rect.width / 2 - popoverWidth / 2
      )
    );
    setActiveTimePicker({ rowId, top, left });
  }

  const activeTimeRow = useMemo(
    () =>
      activeTimePicker
        ? rows.find((r) => r.id === activeTimePicker.rowId) ?? null
        : null,
    [activeTimePicker, rows]
  );

  const thClass =
    'border border-black bg-[#02499C] px-2 py-2 text-center font-bold text-[11px] leading-tight text-white select-none uppercase';
  const tdInputCell =
    'border border-black p-0 text-[11px] leading-tight text-black h-[30px] align-middle bg-white focus-within:bg-[#F3F7FB] transition-colors';

  return (
    <div className="space-y-4">
      {/* Page Header matching other MEDCORE views */}
      <div>
        <h1 className="font-heading text-xl sm:text-[28px] font-bold tracking-tight text-black leading-tight text-balance">
          Ekspedisi <span className="text-[#02499C]">Rawat Jalan</span>
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-[#5C647D]">
          Pantau penyediaan, distribusi, dan pengembalian berkas rekam medis poliklinik rawat jalan beserta rekap harian per poli.
        </p>
      </div>

      {/* Control Toolbar & Filters */}
      <div className="neu-card no-print flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-3 rounded-[20px] sm:rounded-[22px] p-3.5 sm:px-4 sm:py-3">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 w-full">
          <div className="col-span-2 sm:col-span-1 flex items-center justify-between sm:justify-start gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#02499C] shrink-0" aria-hidden="true" />
              <label
                htmlFor="ekspedisi-date-picker"
                className="text-xs font-semibold text-black"
              >
                Tanggal:
              </label>
            </div>
            <input
              id="ekspedisi-date-picker"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker?.();
                } catch {
                  // Ignore if showPicker is unsupported
                }
              }}
              className="neu-inset-3d rounded-full px-3.5 py-1.5 text-center text-xs font-semibold text-black tabular-nums cursor-pointer focus:border-[#02499C] focus:bg-white focus:outline-none [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-inner-spin-button]:hidden [&::-webkit-clear-button]:hidden"
            />
          </div>

          <select
            aria-label="Filter Nama Poli"
            value={filterPoli}
            onChange={(e) => setFilterPoli(e.target.value)}
            className="neu-pill-3d w-full sm:w-auto rounded-full px-3 py-1.5 text-xs font-semibold text-black focus:outline-none focus:ring-2 focus:ring-[#02499C] cursor-pointer"
          >
            <option value="all">Semua Poli</option>
            {OUTPATIENT_POLI_OPTIONS.map((poli) => (
              <option key={poli} value={poli}>
                {poli}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Jaminan"
            value={filterJaminan}
            onChange={(e) => setFilterJaminan(e.target.value)}
            className="neu-pill-3d w-full sm:w-auto rounded-full px-3 py-1.5 text-xs font-semibold text-black focus:outline-none focus:ring-2 focus:ring-[#02499C] cursor-pointer"
          >
            <option value="all">Semua Jaminan</option>
            {OUTPATIENT_JAMINAN_OPTIONS.map((jam) => (
              <option key={jam} value={jam}>
                {jam}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Status Pengembalian"
            value={filterReturn}
            onChange={(e) => setFilterReturn(e.target.value)}
            className="neu-pill-3d col-span-2 sm:col-span-1 w-full sm:w-auto rounded-full px-3 py-1.5 text-xs font-semibold text-black focus:outline-none focus:ring-2 focus:ring-[#02499C] cursor-pointer"
          >
            <option value="all">Semua Pengembalian</option>
            <option value="kembali">Sudah Kembali (✓)</option>
            <option value="belum">Belum Kembali</option>
          </select>

          <div className="relative col-span-2 sm:flex-1 sm:min-w-[180px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5C647D]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari No. RM / Nama..."
              aria-label="Cari No RM atau Nama Pasien"
              className="neu-inset-3d w-full rounded-full py-1.5 pl-8 pr-3 text-xs text-black placeholder:text-[#6B7280] focus:border-[#02499C] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Compact Daily Balanced Palette Summary Strip */}
      <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-3.5">
        <div className="neu-card rounded-2xl border-t-4 border-t-[#02499C] px-3.5 sm:px-4 py-3 sm:py-3.5 transition-transform duration-200 hover:-translate-y-0.5">
          <p className="text-[11px] font-semibold text-[#5C647D]">
            Total Berkas Ekspedisi
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-[#02499C] tabular-nums">
            {stats.total}{' '}
            <span className="text-xs font-medium text-[#5C647D]">berkas</span>
          </p>
        </div>
        <div className="rounded-2xl border border-[#C8D8EC] bg-[#7093BD]/15 px-3.5 sm:px-4 py-3 sm:py-3.5 shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <p className="text-[11px] font-semibold text-[#395578]">
            Sudah Kembali (✓)
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-black tabular-nums">
            {stats.returned}{' '}
            <span className="text-xs font-medium text-[#395578]">
              ({stats.returnRate}%)
            </span>
          </p>
        </div>
        <div className="rounded-2xl border border-[#F5CBE2] bg-[#FDB0DC]/32 px-3.5 sm:px-4 py-3 sm:py-3.5 shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <p className="text-[11px] font-semibold text-black/75">
            Belum Kembali
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-black tabular-nums">
            {stats.pending}{' '}
            <span className="text-xs font-medium text-black/70">berkas</span>
          </p>
        </div>
        <div className="rounded-2xl bg-[#02499C] px-3.5 sm:px-4 py-3 sm:py-3.5 text-white shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <p className="text-[11px] font-semibold text-white/75">
            Keterangan Dirawat
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold text-[#FDB0DC] tabular-nums">
            {stats.dirawat}{' '}
            <span className="text-xs font-medium text-white/70">pasien</span>
          </p>
        </div>
      </div>

      {/* UNIFIED EXCEL / LOGBOOK SHEET: TABEL EKSPEDISI RAWAT JALAN */}
      <div className="no-scrollbar overflow-x-auto rounded-[18px] sm:rounded-[20px] border-2 border-black bg-white p-2.5 sm:p-3.5 shadow-[0_20px_38px_-12px_rgba(130,142,162,0.42)]">
        <div className="min-w-[1060px] bg-white text-black">
          {/* Header Banner */}
          <div className="text-center pb-2">
            <div className="border-b-2 border-[#02499C] pb-1 flex items-center justify-between">
              <span className="w-8" />
              <h1 className="text-sm font-bold tracking-wide text-black uppercase">
                TABEL EKSPEDISI RAWAT JALAN
              </h1>
              <button
                type="button"
                onClick={handleAddNewRow}
                title="Tambah baris ekspedisi baru"
                aria-label="Tambah baris ekspedisi rawat jalan"
                className="no-print inline-flex h-6 w-6 items-center justify-center rounded border border-black/35 bg-white text-black hover:bg-[#02499C] hover:border-[#02499C] hover:text-white transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1 text-xs font-bold tracking-wide text-black uppercase">
              TANGGAL: {formatIndonesianDate(selectedDate).toUpperCase()}
              {filterPoli !== 'all' ? ` · ${filterPoli.toUpperCase()}` : ''}
            </p>
          </div>

          <table
            aria-label="Tabel Ekspedisi Rawat Jalan"
            className="w-full border-collapse border border-black table-fixed"
          >
            <colgroup>
              <col className="w-[46px]" />
              <col className="w-[185px]" />
              <col className="w-[105px]" />
              <col />
              <col className="w-[180px]" />
              <col className="w-[130px]" />
              <col className="w-[160px]" />
              <col className="w-[116px]" />
            </colgroup>
            <thead>
              <tr>
                <th className={thClass}>NO</th>
                <th className={thClass}>NAMA POLI</th>
                <th className={thClass}>NO. RM</th>
                <th className={thClass}>NAMA PASIEN</th>
                <th className={thClass}>JAMINAN</th>
                <th className={thClass}>JAM PENYEDIAAN RM</th>
                <th className={thClass}>KETERANGAN</th>
                <th className={thClass}>PENGEMBALIAN</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="border border-black px-4 py-8 text-center text-xs text-[#6E738E]"
                  >
                    Belum ada data ekspedisi untuk tanggal ini. Klik tombol{' '}
                    <strong className="text-black">+</strong> di pojok kanan atas
                    tabel untuk menambah baris baru.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row, idx) => (
                  <tr key={row.id} className="group">
                    {/* 1. NO */}
                    <td className="border border-black bg-white px-1 py-1 text-center font-mono text-[11px] font-semibold text-black tabular-nums">
                      {idx + 1}
                    </td>

                    {/* 2. NAMA POLI (Dropdown Poli & IGD — rata tengah, tanpa tanda panah) */}
                    <td className={tdInputCell}>
                      <select
                        aria-label={`Nama Poli baris ${idx + 1}`}
                        value={row.namaPoli}
                        onChange={(e) =>
                          onUpdateRow(
                            row.id,
                            { namaPoli: e.target.value as OutpatientPoli | '' },
                            true
                          )
                        }
                        className="select-no-arrow h-full w-full appearance-none bg-transparent px-2 text-center [text-align-last:center] text-[11px] font-medium text-black focus:outline-none cursor-pointer"
                      >
                        <option value="">— Pilih Poli —</option>
                        {OUTPATIENT_POLI_OPTIONS.map((poli) => (
                          <option key={poli} value={poli}>
                            {poli}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* 3. NO. RM */}
                    <td className={tdInputCell}>
                      <input
                        type="text"
                        value={row.noRM}
                        placeholder="No. RM"
                        aria-label={`No RM baris ${idx + 1}`}
                        onChange={(e) =>
                          onUpdateRow(
                            row.id,
                            { noRM: e.target.value.toUpperCase() },
                            true
                          )
                        }
                        className="h-full w-full bg-transparent px-2 text-center font-mono text-[11px] font-semibold text-black placeholder:text-gray-300 focus:outline-none tabular-nums"
                      />
                    </td>

                    {/* 4. NAMA PASIEN (isi data tetap rata kiri) */}
                    <td className={tdInputCell}>
                      <input
                        type="text"
                        value={row.namaPasien}
                        placeholder="Ketik nama pasien..."
                        aria-label={`Nama Pasien baris ${idx + 1}`}
                        onChange={(e) =>
                          onUpdateRow(
                            row.id,
                            { namaPasien: e.target.value.toUpperCase() },
                            true
                          )
                        }
                        className="h-full w-full bg-transparent px-2.5 text-left text-[11px] font-medium text-black placeholder:text-gray-300 focus:outline-none"
                      />
                    </td>

                    {/* 5. JAMINAN (Dropdown 7 Jaminan — rata tengah, tanpa tanda panah) */}
                    <td className={tdInputCell}>
                      <select
                        aria-label={`Jaminan baris ${idx + 1}`}
                        value={row.jaminan}
                        onChange={(e) =>
                          onUpdateRow(
                            row.id,
                            { jaminan: e.target.value as OutpatientJaminan | '' },
                            true
                          )
                        }
                        className="select-no-arrow h-full w-full appearance-none bg-transparent px-2 text-center [text-align-last:center] text-[11px] font-medium text-black focus:outline-none cursor-pointer"
                      >
                        <option value="">— Pilih Jaminan —</option>
                        {OUTPATIENT_JAMINAN_OPTIONS.map((jam) => (
                          <option key={jam} value={jam}>
                            {jam}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* 6. JAM PENYEDIAAN RM (Scroll Time Picker — tanpa ikon/panah, klik area tengah) */}
                    <td className={tdInputCell}>
                      <button
                        type="button"
                        data-time-trigger={row.id}
                        onClick={(e) => handleOpenTimePicker(row.id, e)}
                        aria-label={`Jam Penyediaan RM baris ${idx + 1}`}
                        aria-haspopup="dialog"
                        aria-expanded={activeTimePicker?.rowId === row.id}
                        className={`h-full w-full bg-transparent px-2 text-center font-mono text-[11px] tabular-nums focus:outline-none cursor-pointer ${
                          row.jamPenyediaanRM
                            ? 'font-medium text-black'
                            : 'text-gray-300'
                        }`}
                      >
                        {row.jamPenyediaanRM || '—'}
                      </button>
                    </td>

                    {/* 7. KETERANGAN (Dropdown rata tengah tanpa panah seperti kolom Jaminan) */}
                    <td className={tdInputCell}>
                      <select
                        aria-label={`Keterangan baris ${idx + 1}`}
                        value={row.keterangan}
                        onChange={(e) =>
                          onUpdateRow(
                            row.id,
                            { keterangan: e.target.value },
                            true
                          )
                        }
                        className={`h-full w-full appearance-none bg-transparent px-2 text-center [text-align-last:center] text-[11px] font-medium focus:outline-none cursor-pointer ${
                          row.keterangan ? 'text-black' : 'text-gray-300'
                        }`}
                      >
                        <option value="">—</option>
                        {KETERANGAN_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                        {row.keterangan &&
                          !(KETERANGAN_OPTIONS as readonly string[]).includes(
                            row.keterangan
                          ) && (
                            <option value={row.keterangan}>
                              {row.keterangan}
                            </option>
                          )}
                      </select>
                    </td>

                    {/* 8. PENGEMBALIAN (Checkmark ✓ + tombol hapus di pojok paling kanan) */}
                    <td
                      onClick={() =>
                        onUpdateRow(
                          row.id,
                          { pengembalian: !row.pengembalian },
                          true
                        )
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onUpdateRow(
                            row.id,
                            { pengembalian: !row.pengembalian },
                            true
                          );
                        }
                      }}
                      aria-label={`Status Pengembalian baris ${idx + 1}: ${
                        row.pengembalian ? 'Sudah kembali' : 'Belum kembali'
                      }`}
                      title="Klik untuk centang/batal pengembalian berkas"
                      className="relative border border-black bg-white p-0 text-center align-middle cursor-pointer select-none hover:bg-[#F3F4F6] transition-colors"
                    >
                      <div className="flex h-[30px] items-center justify-center">
                        {row.pengembalian ? (
                          <span className="inline-flex items-center justify-center font-bold text-[#15803D] text-xs">
                            <Check className="h-4 w-4 stroke-[2.75]" />
                          </span>
                        ) : (
                          <span className="text-[10px] text-gray-300">—</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingDeleteRow(row);
                        }}
                        title="Hapus baris ini"
                        aria-label={`Hapus baris ${idx + 1}`}
                        className="no-print opacity-0 group-hover:opacity-100 focus:opacity-100 absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center rounded bg-red-600 p-1 text-white hover:bg-red-700 transition-opacity"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))
              )}

              {/* TOTAL / REKAP FOOTER ROW */}
              <tr>
                <td
                  colSpan={2}
                  className="border border-black bg-white px-2 py-1.5 text-center font-bold text-[11px] text-black"
                >
                  TOTAL BERKAS
                </td>
                <td
                  colSpan={2}
                  className="border border-black bg-white px-2 py-1.5 text-center font-bold font-mono text-[11px] text-black tabular-nums"
                >
                  {visibleRows.length} Berkas RM
                </td>
                <td
                  colSpan={3}
                  className="border border-black bg-white px-2 py-1.5 text-center font-bold text-[11px] text-black"
                >
                  TOTAL PENGEMBALIAN (✓)
                </td>
                <td className="border border-black bg-white px-2 py-1.5 text-center font-bold font-mono text-[11px] text-black tabular-nums">
                  {recap.totalKembali} / {recap.totalJumlah}
                </td>
              </tr>
            </tbody>
          </table>

          {/* REKAP DATA PER POLI (langsung di bawah tabel sesuai buku ekspedisi) */}
          <div className="mt-5 flex items-start justify-between gap-8">
            <div className="w-[620px] shrink-0">
              <table
                aria-label="Rekap Data Ekspedisi Rawat Jalan per Poli"
                className="w-full border-collapse border border-black"
              >
                <colgroup>
                  <col className="w-[235px]" />
                  <col className="w-[85px]" />
                  <col className="w-[100px]" />
                  <col className="w-[85px]" />
                  <col className="w-[115px]" />
                </colgroup>
                <thead>
                  <tr>
                    <th
                      colSpan={5}
                      className="border border-black bg-[#02499C] px-3 py-1.5 text-center font-bold text-[11px] tracking-wide text-white uppercase"
                    >
                      REKAP DATA EKSPEDISI PER POLI
                    </th>
                  </tr>
                  <tr>
                    <th className="border border-black bg-[#02499C] px-2.5 py-1.5 text-center font-bold text-[10px] text-white uppercase">
                      NAMA POLI
                    </th>
                    <th className="border border-black bg-[#02499C] px-2 py-1.5 text-center font-bold text-[10px] text-white uppercase">
                      JUMLAH
                    </th>
                    <th className="border border-black bg-[#02499C] px-2 py-1.5 text-center font-bold text-[10px] text-white uppercase">
                      STATUS
                    </th>
                    <th className="border border-black bg-[#02499C] px-2 py-1.5 text-center font-bold text-[10px] text-white uppercase">
                      KEMBALI
                    </th>
                    <th className="border border-black bg-[#02499C] px-2 py-1.5 text-center font-bold text-[10px] text-white uppercase">
                      BELUM KEMBALI
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recap.items.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="border border-black bg-white px-3 py-3 text-center text-[11px] text-[#6E738E]"
                      >
                        Belum ada data untuk direkap pada tampilan tabel saat ini.
                      </td>
                    </tr>
                  ) : (
                    recap.items.map((item) => (
                      <tr key={item.namaPoli}>
                        <td className="border border-black bg-white px-2.5 py-1.5 text-center text-[11px] font-semibold text-black">
                          {item.namaPoli}
                        </td>
                        <td className="border border-black bg-white px-2 py-1.5 text-center font-mono text-[12px] font-bold text-black tabular-nums">
                          {item.jumlah}
                        </td>
                        <td className="border border-black bg-white px-2 py-1.5 text-center text-[11px] font-medium text-black">
                          Kembali
                        </td>
                        <td className="border border-black bg-white px-2 py-1.5 text-center font-mono text-[12px] font-bold text-[#15803D] tabular-nums">
                          {item.kembali}
                        </td>
                        <td
                          className={`border border-black bg-white px-2 py-1.5 text-center font-mono text-[12px] font-bold tabular-nums ${
                            item.belumKembali > 0
                              ? 'text-[#B45309]'
                              : 'text-black/40'
                          }`}
                        >
                          {item.belumKembali}
                        </td>
                      </tr>
                    ))
                  )}

                  {/* TOTAL REKAP ROW */}
                  <tr className="border-t-2 border-black">
                    <td className="border border-black border-t-2 bg-white px-2.5 py-2 text-center text-[11px] font-bold text-black uppercase">
                      TOTAL
                    </td>
                    <td className="border border-black border-t-2 bg-white px-2 py-2 text-center font-mono text-[13px] font-extrabold text-black tabular-nums">
                      <span className="border-b-2 border-double border-black pb-0.5">
                        {recap.totalJumlah}
                      </span>
                    </td>
                    <td className="border border-black border-t-2 bg-white px-2 py-2 text-center text-[11px] font-bold text-black">
                      Kembali
                    </td>
                    <td className="border border-black border-t-2 bg-white px-2 py-2 text-center font-mono text-[13px] font-extrabold text-[#15803D] tabular-nums">
                      <span className="border-b-2 border-double border-black pb-0.5">
                        {recap.totalKembali}
                      </span>
                    </td>
                    <td
                      className={`border border-black border-t-2 bg-white px-2 py-2 text-center font-mono text-[13px] font-extrabold tabular-nums ${
                        recap.totalBelumKembali > 0
                          ? 'text-[#B45309]'
                          : 'text-black/50'
                      }`}
                    >
                      <span className="border-b-2 border-double border-black pb-0.5">
                        {recap.totalBelumKembali}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Right: Keterangan Rekap & Stamp Tanggal */}
            <div className="flex-1 pt-1 text-[11px] leading-relaxed text-black">
              <p className="font-bold uppercase">RINGKASAN REKAP :</p>
              <ul className="mt-1.5 space-y-1 text-black/85">
                <li>
                  Tanggal Ekspedisi :{' '}
                  <span className="font-bold uppercase text-black">
                    {formatIndonesianDate(selectedDate)}
                  </span>
                </li>
                <li>
                  Jumlah Poli Aktif :{' '}
                  <span className="font-bold tabular-nums text-black">
                    {recap.items.length} Poli
                  </span>
                </li>
                <li>
                  Total Berkas Keluar :{' '}
                  <span className="font-bold tabular-nums text-black">
                    {recap.totalJumlah} Berkas
                  </span>
                </li>
                <li>
                  Total Berkas Kembali :{' '}
                  <span className="font-bold tabular-nums text-[#15803D]">
                    {recap.totalKembali} Berkas
                  </span>{' '}
                  (
                  {recap.totalJumlah > 0
                    ? Math.round((recap.totalKembali / recap.totalJumlah) * 100)
                    : 0}
                  %)
                </li>
                <li>
                  Petugas Rekam Medis :{' '}
                  <span className="font-bold text-black">{activeStaffName}</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Scrollable Time Picker Popover untuk Jam Penyediaan RM */}
      {activeTimePicker && activeTimeRow && (
        <ScrollTimePickerPopover
          key={activeTimePicker.rowId}
          value={activeTimeRow.jamPenyediaanRM}
          top={activeTimePicker.top}
          left={activeTimePicker.left}
          onChange={(nextTime) =>
            onUpdateRow(activeTimeRow.id, { jamPenyediaanRM: nextTime }, true)
          }
          onClose={() => setActiveTimePicker(null)}
        />
      )}

      {/* Modal Konfirmasi Hapus Baris (Ya / Tidak) */}
      {pendingDeleteRow && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-expedition-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          onClick={() => setPendingDeleteRow(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#E6E9F5] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="confirm-delete-expedition-title"
              className="font-heading text-sm font-bold text-[#171928]"
            >
              Konfirmasi Hapus Baris
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#555B75]">
              Apakah Anda yakin ingin menghapus data baris{' '}
              <span className="font-bold text-[#171928]">
                {pendingDeleteRow.namaPasien || 'pasien tanpa nama'}
              </span>
              {pendingDeleteRow.noRM ? (
                <>
                  {' '}
                  (No. RM{' '}
                  <span className="font-mono font-bold text-[#171928]">
                    {pendingDeleteRow.noRM}
                  </span>
                  )
                </>
              ) : null}
              ?
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteRow(null)}
                className="rounded-full border border-[#DCE0EE] bg-white px-4 py-1.5 text-xs font-semibold text-[#171928] hover:bg-[#F5F7FC] transition-colors cursor-pointer"
              >
                Tidak
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="rounded-full bg-red-600 px-5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 transition-colors cursor-pointer"
              >
                Ya
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
