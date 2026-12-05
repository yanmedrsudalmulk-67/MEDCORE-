'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import {
  AlertCircle,
  ArrowUpRight,
  BedDouble,
  Calendar,
  CheckCircle2,
  Clock,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  ActiveTab,
  DoctorMaster,
  MedicalRecordFile,
  RecordStatus,
  WardMaster,
} from '@/lib/rm-types';
import {
  calculateAssemblingKPIs,
  calculateChecklistSummary,
  calculateLOS,
  calculateReturnDays,
  formatIndonesianDate,
  isReturnOnTime,
  type HospitalIndicators,
} from '@/lib/rm-calculations';
import { MONTHLY_TIMELINESS_TREND, RETURN_SPEED_SERIES } from '@/lib/rm-seed';
import { AVATAR_IMAGES, MEDICAL_DESK_IMAGE } from '@/lib/rm-assets';

interface AssemblingViewProps {
  records: MedicalRecordFile[];
  wards: WardMaster[];
  doctors: DoctorMaster[];
  indicators: HospitalIndicators;
  onOpenNewModal: () => void;
  onToggleChecklistItem: (recordId: string, itemId: string) => void;
  onMarkAllComplete: (recordId: string) => void;
  onSendToDpjp: (recordId: string) => void;
  onReopenRecord: (recordId: string) => void;
  onAddNote: (recordId: string, noteText: string) => void;
  onNavigateTab: (tab: ActiveTab) => void;
}

type WorkbenchTab = 'all' | 'ke_dpjp' | 'klpcm' | 'lengkap';

export default function AssemblingView({
  records,
  wards,
  doctors,
  indicators,
  onOpenNewModal,
  onToggleChecklistItem,
  onMarkAllComplete,
  onSendToDpjp,
  onReopenRecord,
  onAddNote,
  onNavigateTab,
}: AssemblingViewProps) {
  const [selectedWard, setSelectedWard] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedTimeliness, setSelectedTimeliness] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('klpcm');
  const [selectedRecordId, setSelectedRecordId] = useState<string>(
    records[0]?.id ?? ''
  );
  const [isAddingNote, setIsAddingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');

  const wardMap = useMemo(
    () => new Map(wards.map((w) => [w.id, w])),
    [wards]
  );
  const doctorMap = useMemo(
    () => new Map(doctors.map((d) => [d.id, d])),
    [doctors]
  );

  const kpis = useMemo(() => calculateAssemblingKPIs(records), [records]);

  const activeFilterCount =
    (selectedWard !== 'all' ? 1 : 0) +
    (selectedStatus !== 'all' ? 1 : 0) +
    (selectedTimeliness !== 'all' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (workbenchTab === 'klpcm' && rec.status === 'lengkap') return false;
      if (
        workbenchTab !== 'all' &&
        workbenchTab !== 'klpcm' &&
        rec.status !== workbenchTab
      ) {
        return false;
      }
      if (selectedWard !== 'all' && rec.ruangId !== selectedWard) return false;
      if (selectedStatus !== 'all' && rec.status !== selectedStatus) return false;
      if (selectedTimeliness === 'ontime' && !isReturnOnTime(rec.tglPulang, rec.tglKembaliRM)) {
        return false;
      }
      if (selectedTimeliness === 'late' && isReturnOnTime(rec.tglPulang, rec.tglKembaliRM)) {
        return false;
      }
      if (q) {
        const ward = wardMap.get(rec.ruangId);
        const doc = doctorMap.get(rec.dpjpId);
        const haystack = [
          rec.noRM,
          rec.namaPasien,
          rec.diagnosaKode,
          rec.diagnosaNama,
          ward?.nama ?? '',
          doc?.nama ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    records,
    workbenchTab,
    selectedWard,
    selectedStatus,
    selectedTimeliness,
    searchQuery,
    wardMap,
    doctorMap,
  ]);

  const selectedRecord = useMemo(() => {
    const inFiltered = filteredRecords.find((r) => r.id === selectedRecordId);
    if (inFiltered) return inFiltered;
    return filteredRecords[0] ?? null;
  }, [filteredRecords, selectedRecordId]);

  const monthlyTrend = useMemo(() => {
    return MONTHLY_TIMELINESS_TREND.map((item, idx) =>
      idx === MONTHLY_TIMELINESS_TREND.length - 1
        ? { ...item, rate: Math.round(kpis.onTimeRate) }
        : item
    );
  }, [kpis.onTimeRate]);

  const speedPoints = useMemo(() => {
    const series = [...RETURN_SPEED_SERIES.slice(0, -1), kpis.avgReturnDays];
    const min = 1.0;
    const max = 3.2;
    const width = 260;
    const height = 74;
    return series.map((val, idx) => {
      const x = 10 + (idx / (series.length - 1)) * (width - 20);
      // Higher is better (faster return = higher on visual trend curve like reference!)
      const normalized = Math.max(0, Math.min(1, (max - val) / (max - min)));
      const y = height - 10 - normalized * (height - 22);
      return { x, y, val };
    });
  }, [kpis.avgReturnDays]);

  const linePath = useMemo(() => {
    return speedPoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
  }, [speedPoints]);

  function resetAllFilters() {
    setSelectedWard('all');
    setSelectedStatus('all');
    setSelectedTimeliness('all');
    setSearchQuery('');
    setWorkbenchTab('all');
  }

  function statusLabel(status: RecordStatus): string {
    if (status === 'lengkap') return 'Lengkap';
    if (status === 'ke_dpjp') return 'Ke DPJP';
    return 'Belum Lengkap';
  }

  function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRecord || !noteDraft.trim()) return;
    onAddNote(selectedRecord.id, noteDraft.trim());
    setNoteDraft('');
    setIsAddingNote(false);
  }

  return (
    <div className="space-y-6">
      {/* Row 1: Page Header */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3.5 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl sm:text-[28px] font-bold tracking-tight text-[#0F4ABE] leading-tight text-balance">
            Assembling &amp; KLPCM
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#5C647D]">
            Pantau kelengkapan formulir rekam medis, ketepatan pengembalian 2×24 jam, dan tindak lanjut DPJP.
          </p>
        </div>

        <div className="no-print flex items-center gap-2.5 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={resetAllFilters}
            aria-label="Reset semua filter"
            title="Reset filter"
            className="neu-pill-3d flex h-11 w-11 items-center justify-center rounded-full text-[#0A1638] hover:text-[#0F4ABE] shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onOpenNewModal}
            className="btn-blue-3d flex-1 sm:flex-initial inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4ABE] focus-visible:ring-offset-2"
          >
            <Plus className="h-4 w-4 text-white" aria-hidden="true" />
            <span>Input Berkas RM</span>
          </button>
        </div>
      </div>

      {/* Row 2: 4-Card Physical 3D Bento KPI Strip */}
      <section
        aria-label="Ringkasan indikator assembling dan efisiensi rawat inap"
        className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        {/* Card 1: Incomplete KLPCM */}
        <article className="neu-card relative flex flex-col justify-between overflow-hidden rounded-[24px] pt-5 transition-transform duration-200 hover:-translate-y-1">
          <div className="px-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#4A5472]">
                Belum Lengkap (KLPCM)
              </h2>
              <span className="neu-pill-3d flex h-8 w-8 items-center justify-center rounded-xl text-[#E5484D]">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-2xl sm:text-[28px] font-bold tracking-tight text-[#0A1638] tabular-nums">
              {kpis.incompleteCount + kpis.dpjpCount}{' '}
              <span className="text-base font-medium text-[#5C647D]">berkas</span>
            </p>
            <p className="mt-1 text-xs font-medium text-[#D9383A] tabular-nums">
              {kpis.klpcmRate}% KLPCM · {kpis.dpjpCount} sedang di DPJP
            </p>
          </div>
          <div className="relative mt-4 h-28 w-full overflow-hidden">
            <Image
              src={MEDICAL_DESK_IMAGE}
              alt="Meja kerja assembling dan berkas rekam medis rumah sakit"
              fill
              sizes="(max-width: 768px) 100vw, 25vw"
              referrerPolicy="no-referrer"
              className="object-cover object-center"
              priority
            />
          </div>
        </article>

        {/* Card 2: Return Timeliness (<= 2x24 jam) with solid Cobalt Blue bars */}
        <article className="neu-card flex flex-col justify-between rounded-[24px] p-5 transition-transform duration-200 hover:-translate-y-1">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#4A5472]">
                Ketepatan Kembali ≤ 2×24 Jam
              </h2>
              <span className="neu-pill-3d flex h-8 w-8 items-center justify-center rounded-xl text-[#0F4ABE]">
                <Calendar className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-2xl sm:text-[28px] font-bold tracking-tight text-[#0A1638] tabular-nums">
              {kpis.onTimeRate}%
            </p>
            <p className="mt-1 text-xs font-semibold text-[#0F4ABE] tabular-nums">
              {kpis.onTimeCount}/{kpis.totalRecords} berkas tepat waktu · Target ≥ 80%
            </p>
          </div>

          <div
            className="mt-5 flex items-end justify-between gap-2 h-24 pt-2"
            aria-label="Grafik tren ketepatan pengembalian berkas 7 bulan terakhir"
          >
            {monthlyTrend.map((item, idx) => {
              const isLatest = idx === monthlyTrend.length - 1;
              const heightPct = Math.max(
                18,
                Math.min(100, Math.round(((item.rate - 64) / 26) * 85 + 15))
              );
              return (
                <div
                  key={item.month}
                  className="flex flex-1 flex-col items-center gap-1.5 h-full justify-end"
                >
                  <div className="w-full flex justify-center items-end h-[72px]">
                    <div
                      title={`${item.month}: ${item.rate}%`}
                      style={{ height: `${heightPct}%` }}
                      className={`w-3.5 rounded-full transition-all duration-300 ${
                        isLatest
                          ? 'bg-[#0F4ABE] shadow-[0_6px_12px_-3px_rgba(15,74,190,0.45)]'
                          : 'bg-[#BFD3F8]'
                      }`}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-[#5C647D]">
                    {item.month}
                  </span>
                </div>
              );
            })}
          </div>
        </article>

        {/* Card 3: Average Return Time */}
        <article className="neu-card flex flex-col justify-between rounded-[24px] p-5 transition-transform duration-200 hover:-translate-y-1">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#4A5472]">
                Rata-rata Waktu Kembali
              </h2>
              <span className="neu-pill-3d flex h-8 w-8 items-center justify-center rounded-xl text-[#B45309]">
                <Clock className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-2xl sm:text-[28px] font-bold tracking-tight text-[#0A1638] tabular-nums">
              {kpis.avgReturnDays}{' '}
              <span className="text-base font-medium text-[#5C647D]">hari</span>
            </p>
            <p className="mt-1 text-xs font-semibold text-[#0F4ABE]">
              Standar mutu RS ≤ 2,0 hari setelah pulang
            </p>
          </div>

          <div className="mt-4 h-24 w-full flex items-end">
            <svg
              viewBox="0 0 260 76"
              className="h-full w-full overflow-visible"
              role="img"
              aria-label={`Tren percepatan pengembalian berkas, rata-rata saat ini ${kpis.avgReturnDays} hari`}
            >
              <path
                d={`${linePath} L 250 72 L 10 72 Z`}
                fill="#0F4ABE"
                fillOpacity="0.08"
              />
              <path
                d={linePath}
                fill="none"
                stroke="#0F4ABE"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {speedPoints.map((pt, i) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r={i === speedPoints.length - 1 ? 4.5 : 3}
                  fill={i === speedPoints.length - 1 ? '#0F4ABE' : '#FFFFFF'}
                  stroke="#0F4ABE"
                  strokeWidth="2.2"
                />
              ))}
            </svg>
          </div>
        </article>

        {/* Card 4: Live Hospital Efficiency BOR + 3 Physical 3D Mini-Tiles */}
        <article className="neu-card relative flex flex-col justify-between rounded-[24px] p-5 transition-transform duration-200 hover:-translate-y-1">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#4A5472]">
                Efisiensi RS · BOR Harian
              </h2>
              <div className="flex items-center gap-1.5">
                <span className="neu-pill-3d flex h-8 w-8 items-center justify-center rounded-xl text-[#15803D]">
                  <BedDouble className="h-4 w-4" aria-hidden="true" />
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('sensus')}
                  aria-label="Buka Sensus Harian"
                  title="Lihat Sensus Harian"
                  className="neu-pill-3d flex h-8 w-8 items-center justify-center rounded-xl text-[#0A1638] hover:text-[#0F4ABE] cursor-pointer"
                >
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="mt-2 flex items-baseline gap-2.5">
              <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#0A1638] tabular-nums">
                {indicators.bor}%
              </p>
              <span className="text-xs font-semibold text-[#15803D]">
                {indicators.isIdealBarberJohnson ? 'Ideal Depkes' : 'Evaluasi'}
              </span>
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <div className="neu-subcard-3d rounded-2xl p-2.5 flex flex-col justify-between min-h-[72px]">
                <span className="text-[11px] font-medium text-[#5C647D]">AvLOS</span>
                <div>
                  <p className="text-sm font-bold text-[#0A1638] tabular-nums">
                    {indicators.avlos}
                  </p>
                  <p className="text-[10px] text-[#5C647D]">hari</p>
                </div>
              </div>

              <div className="btn-blue-3d rounded-2xl p-2.5 text-white flex flex-col justify-between min-h-[72px]">
                <span className="text-[11px] font-semibold text-white/90">TOI</span>
                <div>
                  <p className="text-sm font-bold tabular-nums">{indicators.toi}</p>
                  <p className="text-[10px] text-white/80">hari</p>
                </div>
              </div>

              <div className="neu-subcard-3d rounded-2xl p-2.5 flex flex-col justify-between min-h-[72px]">
                <span className="text-[11px] font-medium text-[#5C647D]">BTO</span>
                <div>
                  <p className="text-sm font-bold text-[#0A1638] tabular-nums">
                    {indicators.btoAnnual}×
                  </p>
                  <p className="text-[10px] text-[#5C647D]">/tahun</p>
                </div>
              </div>
            </div>

            <div className="no-print flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#5C647D] tabular-nums">
                {indicators.totalTT} TT · {indicators.periodDays} hr sensus
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab('sensus')}
                className="btn-blue-3d rounded-full px-3.5 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                Sensus Harian
              </button>
            </div>
          </div>
        </article>
      </section>

      {/* Row 3: Clean Inline 3D Pill Filter Bar */}
      <section
        aria-label="Filter berkas rekam medis"
        className="no-print grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3"
      >
        <div className="col-span-2 sm:col-span-1 flex items-center justify-between sm:justify-start gap-2 pr-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#0A1638] whitespace-nowrap">
              Filter aktif
            </span>
            <span className="btn-blue-3d flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white tabular-nums">
              {activeFilterCount}
            </span>
          </div>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="sm:hidden neu-pill-3d inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-[#0F4ABE] whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <select
          aria-label="Filter ruang perawatan"
          value={selectedWard}
          onChange={(e) => setSelectedWard(e.target.value)}
          className="neu-pill-3d w-full sm:w-auto rounded-full px-3.5 sm:px-4 py-2 text-xs font-medium text-[#0A1638] focus:outline-none focus:ring-2 focus:ring-[#0F4ABE] cursor-pointer"
        >
          <option value="all">Semua Ruang Rawat</option>
          {wards.map((w) => (
            <option key={w.id} value={w.id}>
              {w.nama}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter status kelengkapan"
          value={selectedStatus}
          onChange={(e) => setSelectedStatus(e.target.value)}
          className="neu-pill-3d w-full sm:w-auto rounded-full px-3.5 sm:px-4 py-2 text-xs font-medium text-[#0A1638] focus:outline-none focus:ring-2 focus:ring-[#0F4ABE] cursor-pointer"
        >
          <option value="all">Semua Status</option>
          <option value="belum_lengkap">Belum Lengkap</option>
          <option value="ke_dpjp">Dikembalikan ke DPJP</option>
          <option value="lengkap">Lengkap</option>
        </select>

        <select
          aria-label="Filter ketepatan waktu kembali"
          value={selectedTimeliness}
          onChange={(e) => setSelectedTimeliness(e.target.value)}
          className="neu-pill-3d col-span-2 sm:col-span-1 w-full sm:w-auto rounded-full px-3.5 sm:px-4 py-2 text-xs font-medium text-[#0A1638] focus:outline-none focus:ring-2 focus:ring-[#0F4ABE] cursor-pointer"
        >
          <option value="all">Semua Ketepatan</option>
          <option value="ontime">Tepat Waktu (≤ 2 hari)</option>
          <option value="late">Terlambat (&gt; 2 hari)</option>
        </select>

        <div className="relative col-span-2 sm:flex-1 sm:min-w-[200px]">
          <input
            type="search"
            aria-label="Cari No. RM, nama pasien, atau kode ICD-10"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari No. RM / Pasien / ICD-10..."
            className="neu-inset-3d w-full rounded-full pl-4 pr-10 py-2 text-xs text-[#0A1638] placeholder:text-[#6B7280] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
          />
          <Search
            className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5C647D]"
            aria-hidden="true"
          />
        </div>

        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={resetAllFilters}
            className="hidden sm:inline-flex neu-pill-3d items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-[#0F4ABE] whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}
      </section>

      {/* Row 4: Solid Image-2 Cobalt Blue 3D Workbench with Seamless S-Curve Shell Notched Center Tabs */}
      <section
        aria-label="Meja kerja audit kelengkapan berkas rekam medis"
        className="card-blue-3d relative rounded-[24px] sm:rounded-[28px] px-3.5 sm:px-5 pb-5 sm:pb-6 pt-0 text-white"
      >
        {/* Top bar with seamless S-curve cutout matching .neu-shell-3d (#EAEAEA) */}
        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-5 pt-4 lg:pt-0">
          {/* Left Header */}
          <div className="lg:pt-5">
            <h2 className="font-heading text-sm font-bold text-white">
              {workbenchTab === 'klpcm'
                ? 'Berkas Belum Lengkap'
                : workbenchTab === 'ke_dpjp'
                ? 'Berkas Dikembalikan ke DPJP'
                : workbenchTab === 'lengkap'
                ? 'Berkas Sudah Lengkap'
                : 'Semua Berkas Rekam Medis'}
            </h2>
            <p className="text-[11px] text-white/80 tabular-nums">
              Menampilkan {filteredRecords.length} dari {records.length} berkas rawat inap
            </p>
          </div>

          {/* Center Smooth S-Curve Notched Cutout Island matching #EAEAEA shell */}
          <div className="relative mx-auto flex items-start justify-center self-center lg:self-start -mt-[2px]">
            {/* Left continuous S-curve shoulder */}
            <svg
              width="36"
              height="48"
              viewBox="0 0 36 48"
              fill="none"
              aria-hidden="true"
              className="hidden sm:block -mr-px shrink-0 text-[#EAEAEA]"
            >
              <path
                d="M 0 0 L 36 0 L 36 48 C 14 48 22 0 0 0 Z"
                fill="currentColor"
              />
            </svg>

            {/* Main neutral-gray notched tray */}
            <div
              role="tablist"
              aria-label="Tab status berkas assembling"
              className="flex h-auto sm:h-[48px] flex-wrap justify-center sm:flex-nowrap items-center gap-1.5 sm:gap-2 rounded-2xl sm:rounded-none bg-[#EAEAEA] px-2 py-1.5 sm:py-0 text-[#0A1638]"
            >
              {(
                [
                  { id: 'all', label: 'Semua Berkas' },
                  { id: 'ke_dpjp', label: 'Ke DPJP', count: kpis.dpjpCount },
                  {
                    id: 'klpcm',
                    label: 'Belum Lengkap',
                    count: kpis.incompleteCount + kpis.dpjpCount,
                  },
                ] as Array<{ id: WorkbenchTab; label: string; count?: number }>
              ).map((tab) => {
                const active = workbenchTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setWorkbenchTab(tab.id)}
                    className={`inline-flex h-[34px] items-center gap-1.5 sm:gap-2.5 rounded-full px-3 sm:px-4 text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4ABE] ${
                      active
                        ? 'btn-blue-3d text-white'
                        : 'neu-pill-3d text-[#0A1638] hover:text-[#0F4ABE]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {typeof tab.count === 'number' && (
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                          active
                            ? 'bg-white text-[#0F4ABE]'
                            : 'bg-[#E6EEFF] text-[#0F4ABE]'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                role="tab"
                aria-selected={workbenchTab === 'lengkap'}
                onClick={() => setWorkbenchTab('lengkap')}
                className={`lg:hidden inline-flex h-[34px] items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4ABE] ${
                  workbenchTab === 'lengkap'
                    ? 'btn-blue-3d text-white'
                    : 'neu-pill-3d text-[#0A1638] hover:text-[#0F4ABE]'
                }`}
              >
                <span>Lengkap</span>
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                    workbenchTab === 'lengkap'
                      ? 'bg-white text-[#0F4ABE]'
                      : 'bg-[#E6EEFF] text-[#0F4ABE]'
                  }`}
                >
                  {kpis.completeCount}
                </span>
              </button>
            </div>

            {/* Right continuous S-curve shoulder */}
            <svg
              width="36"
              height="48"
              viewBox="0 0 36 48"
              fill="none"
              aria-hidden="true"
              className="hidden sm:block -ml-px shrink-0 text-[#EAEAEA]"
            >
              <path
                d="M 36 0 L 0 0 L 0 48 C 22 48 14 0 36 0 Z"
                fill="currentColor"
              />
            </svg>
          </div>

          {/* Right Action Controls */}
          <div className="hidden lg:flex items-center justify-end gap-2 lg:pt-4 min-w-[160px]">
            <button
              type="button"
              onClick={() =>
                setWorkbenchTab((prev) =>
                  prev === 'lengkap' ? 'klpcm' : 'lengkap'
                )
              }
              aria-pressed={workbenchTab === 'lengkap'}
              className={`btn-orange-on-blue rounded-full px-3.5 py-1.5 text-[11px] font-extrabold text-[#0A1638] whitespace-nowrap cursor-pointer ${
                workbenchTab === 'lengkap' ? 'ring-2 ring-white' : ''
              }`}
            >
              Lengkap ({kpis.completeCount})
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              aria-label="Cetak daftar antrean assembling"
              title="Cetak daftar"
              className="btn-orange-on-blue flex h-9 w-9 items-center justify-center rounded-full text-[#0A1638] cursor-pointer"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Master-Detail Split */}
        {filteredRecords.length === 0 ? (
          <div className="rounded-[22px] border border-white/25 bg-white/12 px-6 py-12 text-center shadow-[inset_0_1px_1px_rgba(255,255,255,0.25)]">
            <p className="text-base font-semibold text-white">
              Tidak ada berkas yang cocok dengan filter saat ini
            </p>
            <p className="mt-1 text-xs text-white/80">
              Ubah kata kunci pencarian, pindah tab status, atau input berkas RM baru.
            </p>
            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={resetAllFilters}
                className="btn-orange-on-blue rounded-full px-4 py-2 text-xs font-extrabold text-[#0A1638] cursor-pointer"
              >
                Tampilkan Semua Berkas
              </button>
              <button
                type="button"
                onClick={onOpenNewModal}
                className="btn-orange-on-blue rounded-full px-4 py-2 text-xs font-extrabold text-[#0A1638] cursor-pointer"
              >
                + Input Berkas RM
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left Master List */}
            <div className="no-scrollbar lg:col-span-5 flex flex-col gap-3 max-h-[470px] overflow-y-auto px-0.5 py-0.5">
              {filteredRecords.map((rec) => {
                const isSelected = selectedRecord?.id === rec.id;
                const ward = wardMap.get(rec.ruangId);
                const doc = doctorMap.get(rec.dpjpId);
                const summary = calculateChecklistSummary(rec.checklist);
                const returnDays = calculateReturnDays(rec.tglPulang, rec.tglKembaliRM);

                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => {
                      setSelectedRecordId(rec.id);
                      setIsAddingNote(false);
                    }}
                    aria-pressed={isSelected}
                    className={`w-full flex items-center justify-between gap-3 rounded-[20px] px-4 py-3.5 text-left transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                      isSelected
                        ? 'neu-card text-[#0A1638]'
                        : 'border border-white/22 bg-white/12 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_6px_14px_-4px_rgba(4,24,84,0.28)] hover:bg-white/20'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative h-10 w-10 overflow-hidden rounded-full bg-[#EAEAEA] shrink-0 ring-2 ring-white/30">
                        {doc && (
                          <Image
                            src={AVATAR_IMAGES[doc.avatarKey]}
                            alt={doc.nama}
                            fill
                            sizes="40px"
                            referrerPolicy="no-referrer"
                            className="object-cover object-top"
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-semibold tracking-tight truncate">
                          {rec.noRM}
                        </p>
                        <p
                          className={`text-[11px] truncate ${
                            isSelected ? 'text-[#5C647D]' : 'text-white/80'
                          }`}
                        >
                          {rec.namaPasien} · {ward?.nama ?? '-'} ({returnDays} hr)
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`hidden sm:inline-block rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                          isSelected
                            ? 'btn-blue-3d text-white'
                            : rec.status === 'lengkap'
                            ? 'bg-[#EAF8EF] text-[#15803D]'
                            : rec.status === 'ke_dpjp'
                            ? 'bg-[#FEF3C7] text-[#B45309]'
                            : 'bg-white/22 text-white'
                        }`}
                      >
                        {statusLabel(rec.status)}
                      </span>
                      <div className="text-right tabular-nums">
                        <p className="text-sm font-bold">
                          {summary.completed}/{summary.total}
                        </p>
                        <p
                          className={`text-[10px] ${
                            isSelected ? 'text-[#0F4ABE]' : 'text-white/75'
                          }`}
                        >
                          {summary.percentage}%
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Physical 3D White Detail Inspection Card */}
            {selectedRecord && (() => {
              const ward = wardMap.get(selectedRecord.ruangId);
              const doc = doctorMap.get(selectedRecord.dpjpId);
              const summary = calculateChecklistSummary(selectedRecord.checklist);
              const returnDays = calculateReturnDays(
                selectedRecord.tglPulang,
                selectedRecord.tglKembaliRM
              );
              const onTime = isReturnOnTime(
                selectedRecord.tglPulang,
                selectedRecord.tglKembaliRM
              );
              const los = calculateLOS(
                selectedRecord.tglMasuk,
                selectedRecord.tglPulang
              );

              return (
                <div className="neu-card lg:col-span-7 flex flex-col justify-between rounded-[24px] p-5 sm:p-6 text-[#0A1638]">
                  {/* Top 3-column metadata header */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-5 border-b border-[#E4E7EE]">
                    <div>
                      <p className="text-[11px] font-medium text-[#5C647D]">
                        Detail Berkas RM
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xl font-bold tracking-tight text-[#0F4ABE]">
                          {selectedRecord.noRM}
                        </span>
                        <span className="rounded-full bg-[#E8EEFF] px-2.5 py-0.5 text-[11px] font-bold text-[#0F4ABE]">
                          {statusLabel(selectedRecord.status)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs font-medium text-[#0A1638]">
                        {selectedRecord.namaPasien} · {selectedRecord.usia} th (
                        {selectedRecord.jenisKelamin})
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#5C647D] tabular-nums">
                        Pulang {formatIndonesianDate(selectedRecord.tglPulang)} ·{' '}
                        {onTime ? 'Tepat waktu' : 'Terlambat'} ({returnDays} hari)
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-medium text-[#5C647D]">
                        Ruang &amp; Diagnosa ICD-10
                      </p>
                      <p className="mt-1 text-base font-bold text-[#0A1638]">
                        {ward?.nama ?? '-'}
                      </p>
                      <p className="text-xs text-[#5C647D]">{ward?.kelas ?? '-'}</p>
                      <p className="mt-1.5 text-xs text-[#0A1638] leading-snug">
                        <span className="font-mono font-semibold text-[#0F4ABE]">
                          {selectedRecord.diagnosaKode}
                        </span>{' '}
                        · {selectedRecord.diagnosaNama}
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-medium text-[#5C647D]">
                        Dokter DPJP
                      </p>
                      <div className="mt-1.5 flex items-center gap-2.5">
                        <div className="relative h-10 w-10 overflow-hidden rounded-full bg-[#EAEAEA] shrink-0 ring-2 ring-[#0F4ABE]/20">
                          {doc && (
                            <Image
                              src={AVATAR_IMAGES[doc.avatarKey]}
                              alt={doc.nama}
                              fill
                              sizes="40px"
                              referrerPolicy="no-referrer"
                              className="object-cover object-top"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#0A1638] leading-snug">
                            {doc?.nama ?? '-'}
                          </p>
                          <p className="text-[11px] text-[#5C647D] truncate">
                            {doc?.spesialisasi ?? '-'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Middle Interactive 3D Tactile KLPCM Checklist Grid */}
                  <div className="my-5">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-xs font-semibold text-[#0A1638]">
                        Ceklis Kelengkapan Formulir (klik item untuk ubah status)
                      </p>
                      <span className="text-xs font-mono font-bold text-[#0F4ABE] tabular-nums">
                        {summary.completed}/{summary.total} Lengkap
                      </span>
                    </div>

                    <div className="grid grid-cols-2 xl:grid-cols-3 gap-2.5 sm:gap-3">
                      {selectedRecord.checklist.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            onToggleChecklistItem(selectedRecord.id, item.id)
                          }
                          aria-pressed={item.completed}
                          className={`group flex flex-col justify-between rounded-2xl p-3 sm:p-3.5 text-left transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4ABE] ${
                            item.completed
                              ? 'neu-subcard-3d hover:-translate-y-0.5'
                              : 'bg-gradient-to-b from-[#FFFDF7] to-[#FEF3C7]/70 border border-[#F59E0B]/45 shadow-[inset_0_2px_2px_rgba(255,255,255,0.9),0_8px_16px_-6px_rgba(217,119,6,0.22)] hover:-translate-y-0.5'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#0A1638]">
                              {item.completed ? 'Lengkap' : 'Kurang'}
                            </span>
                            {item.completed ? (
                              <CheckCircle2
                                className="h-4 w-4 text-[#15803D] shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <AlertCircle
                                className="h-4 w-4 text-[#D97706] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <div className="mt-2.5">
                            <p className="text-xs font-semibold text-[#0A1638] leading-snug">
                              {item.label}
                            </p>
                            <p className="text-[10px] text-[#5C647D] mt-0.5">
                              {item.category}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>

                    {/* Dashed Add Note Box + Existing Notes */}
                    <div className="mt-3">
                      {!isAddingNote ? (
                        <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
                          <button
                            type="button"
                            onClick={() => setIsAddingNote(true)}
                            className="neu-pill-3d flex items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-semibold text-[#0F4ABE] shrink-0 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Tambah Catatan KLPCM</span>
                          </button>
                          {selectedRecord.catatanTambahan.length > 0 && (
                            <div className="neu-inset-3d flex-1 rounded-2xl px-3.5 py-2 text-[11px] text-[#0A1638]">
                              <span className="font-semibold text-[#0F4ABE]">Catatan terakhir:</span>{' '}
                              {selectedRecord.catatanTambahan[0].text}
                            </div>
                          )}
                        </div>
                      ) : (
                        <form
                          onSubmit={handleSaveNote}
                          className="neu-inset-3d flex flex-wrap items-center gap-2 rounded-2xl p-2.5"
                        >
                          <input
                            type="text"
                            aria-label="Tulis catatan KLPCM untuk berkas ini"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="Contoh: Paraf DPJP di resume medis belum lengkap..."
                            autoFocus
                            className="flex-1 min-w-[200px] rounded-xl border border-[#D9DCE3] bg-white px-3 py-2 text-xs text-[#0A1638] placeholder:text-[#8E95A9] focus:border-[#0F4ABE] focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="btn-blue-3d rounded-full px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsAddingNote(false);
                              setNoteDraft('');
                            }}
                            className="rounded-full px-3 py-1.5 text-xs font-medium text-[#5C647D] hover:text-[#0A1638] cursor-pointer"
                          >
                            Batal
                          </button>
                        </form>
                      )}
                    </div>
                  </div>

                  {/* Bottom Summary & Action Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[#E4E7EE]">
                    <div className="flex flex-wrap items-center gap-5 tabular-nums">
                      <div>
                        <p className="text-[11px] text-[#5C647D]">Kelengkapan</p>
                        <p className="text-base font-bold text-[#0A1638]">
                          {summary.percentage}%
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#5C647D]">Lama Rawat</p>
                        <p className="text-base font-bold text-[#0A1638]">{los} hari</p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#5C647D]">Petugas Audit</p>
                        <p className="text-xs font-semibold text-[#0A1638]">
                          {selectedRecord.petugasAssembling.split(',')[0]}
                        </p>
                      </div>
                    </div>

                    <div className="no-print flex w-full sm:w-auto items-center gap-2.5">
                      {selectedRecord.status !== 'lengkap' && (
                        <button
                          type="button"
                          onClick={() => onSendToDpjp(selectedRecord.id)}
                          aria-label={`Kembalikan berkas ${selectedRecord.noRM} ke DPJP`}
                          title="Kembalikan ke DPJP untuk dilengkapi"
                          className="neu-pill-3d flex-1 sm:flex-initial inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-[#0A1638] hover:text-[#0F4ABE] whitespace-nowrap cursor-pointer"
                        >
                          <Send className="h-3.5 w-3.5 text-[#0F4ABE]" aria-hidden="true" />
                          <span>Ke DPJP</span>
                        </button>
                      )}

                      {selectedRecord.status !== 'lengkap' ? (
                        <button
                          type="button"
                          onClick={() => onMarkAllComplete(selectedRecord.id)}
                          className="btn-blue-3d flex-1 sm:flex-initial inline-flex min-h-[40px] items-center justify-center rounded-full px-5 py-2.5 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
                        >
                          Tandai Lengkap
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onReopenRecord(selectedRecord.id)}
                          className="neu-pill-3d w-full sm:w-auto inline-flex min-h-[40px] items-center justify-center rounded-full px-5 py-2.5 text-xs font-semibold text-[#0F4ABE] whitespace-nowrap cursor-pointer"
                        >
                          Buka Revisi
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </section>
    </div>
  );
}
