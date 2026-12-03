'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import {
  AlertCircle,
  ArrowLeft,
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
      {/* Row 1: Page Header matching reference layout */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <button
            type="button"
            onClick={() => onNavigateTab('ringkasan')}
            aria-label="Kembali ke Ringkasan Instalasi RM"
            className="mt-0.5 flex h-10 w-10 items-center justify-center rounded-full border border-[#E6E8F2] bg-white text-[#2E324B] hover:border-[#5B50F0]/50 hover:text-[#5B50F0] transition-colors shrink-0"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#171928] leading-tight text-balance">
              Assembling &amp; KLPCM
            </h1>
            <p className="mt-1 text-sm text-[#6E738E]">
              Pantau kelengkapan formulir rekam medis, ketepatan pengembalian 2×24 jam, dan tindak lanjut DPJP.
            </p>
          </div>
        </div>

        <div className="no-print flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={resetAllFilters}
            aria-label="Reset semua filter"
            title="Reset filter"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#E6E8F2] bg-white text-[#2E324B] hover:border-[#5B50F0]/40 hover:text-[#5B50F0] transition-colors"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onOpenNewModal}
            className="inline-flex items-center gap-2 rounded-full bg-[#5B50F0] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#4B40DC] shadow-md shadow-[#5B50F0]/25 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B50F0] focus-visible:ring-offset-2"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Input Berkas RM</span>
          </button>
        </div>
      </div>

      {/* Row 2: 4-Card Bento KPI Strip matching reference visual architecture */}
      <section
        aria-label="Ringkasan indikator assembling dan efisiensi rawat inap"
        className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        {/* Card 1: Incomplete KLPCM with studio desk photography */}
        <article className="relative flex flex-col justify-between overflow-hidden rounded-[24px] border border-[#ECEEF6] bg-[#FAFBFD] pt-5">
          <div className="px-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#4B506B]">
                Belum Lengkap (KLPCM)
              </h2>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FFF0F0] text-[#E5484D]">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-2xl sm:text-[28px] font-bold tracking-tight text-[#171928] tabular-nums">
              {kpis.incompleteCount + kpis.dpjpCount}{' '}
              <span className="text-base font-medium text-[#6E738E]">berkas</span>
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

        {/* Card 2: Return Timeliness (<= 2x24 jam) with indigo vertical gradient pill bars */}
        <article className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF6] bg-[#FAFBFD] p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#4B506B]">
                Ketepatan Kembali ≤ 2×24 Jam
              </h2>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F0EFFF] text-[#5B50F0]">
                <Calendar className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-2xl sm:text-[28px] font-bold tracking-tight text-[#171928] tabular-nums">
              {kpis.onTimeRate}%
            </p>
            <p className="mt-1 text-xs font-medium text-[#5B50F0] tabular-nums">
              {kpis.onTimeCount}/{kpis.totalRecords} berkas tepat waktu · Target ≥ 80%
            </p>
          </div>

          <div
            className="mt-5 flex items-end justify-between gap-2 h-24 pt-2"
            aria-label="Grafik tren ketepatan pengembalian berkas 7 bulan terakhir"
          >
            {monthlyTrend.map((item, idx) => {
              const isLatest = idx === monthlyTrend.length - 1;
              // Scale visual height dynamically across 55%..92% so progression is crisp like reference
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
                          ? 'bg-gradient-to-t from-[#5B50F0] to-[#7D75FF]'
                          : 'bg-gradient-to-t from-[#6E66F5]/85 to-[#C4C0FF]'
                      }`}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-[#7C819D]">
                    {item.month}
                  </span>
                </div>
              );
            })}
          </div>
        </article>

        {/* Card 3: Average Return Time with hollow-node indigo line chart */}
        <article className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF6] bg-[#FAFBFD] p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#4B506B]">
                Rata-rata Waktu Kembali
              </h2>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E8F8F9] text-[#0E9AA7]">
                <Clock className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-2xl sm:text-[28px] font-bold tracking-tight text-[#171928] tabular-nums">
              {kpis.avgReturnDays}{' '}
              <span className="text-base font-medium text-[#6E738E]">hari</span>
            </p>
            <p className="mt-1 text-xs font-medium text-[#0E9AA7]">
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
              <defs>
                <linearGradient id="speedAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#5B50F0" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="#5B50F0" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <path
                d={`${linePath} L 250 72 L 10 72 Z`}
                fill="url(#speedAreaGrad)"
              />
              <path
                d={linePath}
                fill="none"
                stroke="#5B50F0"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {speedPoints.map((pt, i) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r={i === speedPoints.length - 1 ? 4.2 : 3}
                  fill="#FFFFFF"
                  stroke="#5B50F0"
                  strokeWidth="2.2"
                />
              ))}
            </svg>
          </div>
        </article>

        {/* Card 4: Live Hospital Efficiency BOR + 3 Mini-Tiles (AvLOS / TOI / BTO) + Dark CTA */}
        <article className="relative flex flex-col justify-between rounded-[24px] border border-[#ECEEF6] bg-[#FAFBFD] p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#4B506B]">
                Efisiensi RS · BOR Harian
              </h2>
              <div className="flex items-center gap-1.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EAF8EF] text-[#16A34A]">
                  <BedDouble className="h-4 w-4" aria-hidden="true" />
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('sensus')}
                  aria-label="Buka Sensus Harian"
                  title="Lihat Sensus Harian"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E6E8F2] bg-white text-[#171928] hover:border-[#5B50F0] hover:text-[#5B50F0] transition-colors"
                >
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="mt-2 flex items-baseline gap-2.5">
              <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#171928] tabular-nums">
                {indicators.bor}%
              </p>
              <span className="text-xs font-semibold text-[#16A34A]">
                {indicators.isIdealBarberJohnson ? 'Ideal Depkes' : 'Evaluasi'}
              </span>
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-white border border-[#ECEEF6] p-2.5 flex flex-col justify-between min-h-[72px]">
                <span className="text-[11px] font-medium text-[#6E738E]">AvLOS</span>
                <div>
                  <p className="text-sm font-bold text-[#171928] tabular-nums">
                    {indicators.avlos}
                  </p>
                  <p className="text-[10px] text-[#7C819D]">hari</p>
                </div>
              </div>

              <div className="rounded-2xl bg-gradient-to-b from-[#6C63FF] to-[#564CE8] p-2.5 text-white flex flex-col justify-between min-h-[72px] shadow-md shadow-[#5B50F0]/25">
                <span className="text-[11px] font-medium text-white/80">TOI</span>
                <div>
                  <p className="text-sm font-bold tabular-nums">{indicators.toi}</p>
                  <p className="text-[10px] text-white/80">hari</p>
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-[#ECEEF6] p-2.5 flex flex-col justify-between min-h-[72px]">
                <span className="text-[11px] font-medium text-[#6E738E]">BTO</span>
                <div>
                  <p className="text-sm font-bold text-[#171928] tabular-nums">
                    {indicators.btoAnnual}×
                  </p>
                  <p className="text-[10px] text-[#7C819D]">/tahun</p>
                </div>
              </div>
            </div>

            <div className="no-print flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#6E738E] tabular-nums">
                {indicators.totalTT} TT · {indicators.periodDays} hr sensus
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab('sensus')}
                className="rounded-full bg-[#181B2C] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#2C314D] shadow-sm transition-colors whitespace-nowrap"
              >
                Sensus Harian
              </button>
            </div>
          </div>
        </article>
      </section>

      {/* Row 3: Clean Inline Filter Bar matching reference */}
      <section
        aria-label="Filter berkas rekam medis"
        className="no-print flex flex-wrap items-center gap-3"
      >
        <div className="flex items-center gap-2 pr-1">
          <span className="text-xs font-semibold text-[#171928] whitespace-nowrap">
            Filter aktif
          </span>
          <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-[#181B2C] px-1.5 text-[11px] font-semibold text-white tabular-nums">
            {activeFilterCount}
          </span>
        </div>

        <select
          aria-label="Filter ruang perawatan"
          value={selectedWard}
          onChange={(e) => setSelectedWard(e.target.value)}
          className="rounded-full border border-[#E6E8F2] bg-[#F8F9FD] px-4 py-2 text-xs font-medium text-[#2E324B] focus:border-[#5B50F0] focus:bg-white focus:outline-none"
        >
          <option value="all">Semua Bangsal</option>
          {wards.map((w) => (
            <option key={w.id} value={w.id}>
              {w.nama} ({w.kelas})
            </option>
          ))}
        </select>

        <select
          aria-label="Filter status kelengkapan"
          value={selectedStatus}
          onChange={(e) => setSelectedStatus(e.target.value)}
          className="rounded-full border border-[#E6E8F2] bg-[#F8F9FD] px-4 py-2 text-xs font-medium text-[#2E324B] focus:border-[#5B50F0] focus:bg-white focus:outline-none"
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
          className="rounded-full border border-[#E6E8F2] bg-[#F8F9FD] px-4 py-2 text-xs font-medium text-[#2E324B] focus:border-[#5B50F0] focus:bg-white focus:outline-none"
        >
          <option value="all">Semua Ketepatan</option>
          <option value="ontime">Tepat Waktu (≤ 2 hari)</option>
          <option value="late">Terlambat (&gt; 2 hari)</option>
        </select>

        <div className="relative flex-1 min-w-[200px]">
          <input
            type="search"
            aria-label="Cari No. RM, nama pasien, atau kode ICD-10"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari No. RM / Pasien / ICD-10..."
            className="w-full rounded-full border border-[#E6E8F2] bg-[#F8F9FD] pl-4 pr-10 py-2 text-xs text-[#171928] placeholder:text-[#8E93AC] focus:border-[#5B50F0] focus:bg-white focus:outline-none"
          />
          <Search
            className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#6E738E]"
            aria-hidden="true"
          />
        </div>

        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={resetAllFilters}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold text-[#5B50F0] hover:bg-[#F2F1FF] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}
      </section>

      {/* Row 4: Signature Dark Midnight Master-Detail Workbench with Exact Reference S-Curve Notched Center Tabs */}
      <section
        aria-label="Meja kerja audit kelengkapan berkas rekam medis"
        className="relative rounded-[28px] bg-[#181B2C] px-5 pb-6 pt-0 text-white shadow-xl shadow-[#181B2C]/15"
      >
        {/* Top bar with seamless S-curve white notch cutout matching reference 100% */}
        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-5 pt-4 lg:pt-0">
          {/* Left Header */}
          <div className="lg:pt-5">
            <h2 className="text-sm font-semibold text-white">
              {workbenchTab === 'klpcm'
                ? 'Berkas Belum Lengkap'
                : workbenchTab === 'ke_dpjp'
                ? 'Berkas Dikembalikan ke DPJP'
                : workbenchTab === 'lengkap'
                ? 'Berkas Sudah Lengkap'
                : 'Semua Berkas Rekam Medis'}
            </h2>
            <p className="text-[11px] text-[#9BA0BC] tabular-nums">
              Menampilkan {filteredRecords.length} dari {records.length} berkas rawat inap
            </p>
          </div>

          {/* Center Smooth S-Curve Notched Cutout Island matching first reference image */}
          <div className="relative mx-auto flex items-start justify-center self-center lg:self-start">
            {/* Left continuous S-curve shoulder */}
            <svg
              width="36"
              height="48"
              viewBox="0 0 36 48"
              fill="none"
              aria-hidden="true"
              className="hidden sm:block -mr-px shrink-0 text-white"
            >
              <path
                d="M 0 0 L 36 0 L 36 48 C 14 48 22 0 0 0 Z"
                fill="currentColor"
              />
            </svg>

            {/* Main white notched tray with zero competing corner radius on sm+ so SVG defines the full smooth curve */}
            <div
              role="tablist"
              aria-label="Tab status berkas assembling"
              className="flex h-auto sm:h-[48px] flex-wrap sm:flex-nowrap items-center gap-1.5 rounded-2xl sm:rounded-none bg-white px-1.5 py-1.5 sm:py-0 text-[#171928]"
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
                    className={`inline-flex h-[34px] items-center gap-2.5 rounded-full px-4 text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B50F0] ${
                      active
                        ? 'bg-gradient-to-r from-[#5347EE] via-[#6257F7] to-[#776EFF] text-white shadow-sm shadow-[#5B50F0]/25'
                        : 'bg-[#F8F9FD] text-[#22263A] shadow-[0_1px_3px_rgba(24,27,44,0.04)] hover:bg-[#F2F4FB]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {typeof tab.count === 'number' && (
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                          active
                            ? 'bg-white text-[#5347EE]'
                            : 'bg-white text-[#22263A] shadow-[0_1px_2px_rgba(24,27,44,0.05)]'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Right continuous S-curve shoulder */}
            <svg
              width="36"
              height="48"
              viewBox="0 0 36 48"
              fill="none"
              aria-hidden="true"
              className="hidden sm:block -ml-px shrink-0 text-white"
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
              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                workbenchTab === 'lengkap'
                  ? 'bg-[#5B50F0] text-white'
                  : 'bg-[#242840] text-[#C8CCE3] hover:bg-[#313654] hover:text-white'
              }`}
            >
              Lengkap ({kpis.completeCount})
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              aria-label="Cetak daftar antrean assembling"
              title="Cetak daftar"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#242840] text-[#C8CCE3] hover:bg-[#313654] hover:text-white transition-colors"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Master-Detail Split */}
        {filteredRecords.length === 0 ? (
          <div className="rounded-[22px] bg-[#22263C] px-6 py-12 text-center">
            <p className="text-base font-semibold text-white">
              Tidak ada berkas yang cocok dengan filter saat ini
            </p>
            <p className="mt-1 text-xs text-[#9BA0BC]">
              Ubah kata kunci pencarian, pindah tab status, atau input berkas RM baru.
            </p>
            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={resetAllFilters}
                className="rounded-full bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
              >
                Tampilkan Semua Berkas
              </button>
              <button
                type="button"
                onClick={onOpenNewModal}
                className="rounded-full bg-[#5B50F0] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4B40DC]"
              >
                + Input Berkas RM
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left Master List */}
            <div className="lg:col-span-5 flex flex-col gap-2.5 max-h-[470px] overflow-y-auto pr-1">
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
                    className={`w-full flex items-center justify-between gap-3 rounded-[20px] px-4 py-3.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                      isSelected
                        ? 'bg-[#5B50F0] text-white shadow-lg shadow-[#5B50F0]/30'
                        : 'bg-[#22263C] text-[#E6E8F5] hover:bg-[#2A2F4A]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative h-10 w-10 overflow-hidden rounded-full bg-[#333856] shrink-0 ring-2 ring-white/15">
                        {doc && (
                          <Image
                            src={AVATAR_IMAGES[doc.avatarKey]}
                            alt={doc.nama}
                            fill
                            sizes="40px"
                            referrerPolicy="no-referrer"
                            className="object-cover"
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-semibold tracking-tight truncate">
                          {rec.noRM}
                        </p>
                        <p
                          className={`text-[11px] truncate ${
                            isSelected ? 'text-white/80' : 'text-[#9BA0BC]'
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
                            ? 'bg-white text-[#3F35C4]'
                            : rec.status === 'lengkap'
                            ? 'bg-[#1F3A32] text-[#6EE7B7]'
                            : rec.status === 'ke_dpjp'
                            ? 'bg-[#3A3020] text-[#FCD34D]'
                            : 'bg-[#2E334E] text-[#D0D4EA]'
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
                            isSelected ? 'text-white/75' : 'text-[#8F94B0]'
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

            {/* Right Vibrant Indigo Detail Inspection Card */}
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
                <div className="lg:col-span-7 flex flex-col justify-between rounded-[24px] bg-gradient-to-br from-[#645CD9] via-[#5951C9] to-[#4E46B8] p-5 sm:p-6 shadow-inner">
                  {/* Top 3-column metadata header matching reference */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-5 border-b border-white/15">
                    <div>
                      <p className="text-[11px] font-medium text-white/70">
                        Detail Berkas RM
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xl font-bold tracking-tight text-white">
                          {selectedRecord.noRM}
                        </span>
                        <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          {statusLabel(selectedRecord.status)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs font-medium text-white/95">
                        {selectedRecord.namaPasien} · {selectedRecord.usia} th (
                        {selectedRecord.jenisKelamin})
                      </p>
                      <p className="mt-0.5 text-[11px] text-white/75 tabular-nums">
                        Pulang {formatIndonesianDate(selectedRecord.tglPulang)} ·{' '}
                        {onTime ? 'Tepat waktu' : 'Terlambat'} ({returnDays} hari)
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-medium text-white/70">
                        Ruang &amp; Diagnosa ICD-10
                      </p>
                      <p className="mt-1 text-base font-bold text-white">
                        {ward?.nama ?? '-'}
                      </p>
                      <p className="text-xs text-white/80">{ward?.kelas ?? '-'}</p>
                      <p className="mt-1.5 text-xs text-white/95 leading-snug">
                        <span className="font-mono font-semibold">
                          {selectedRecord.diagnosaKode}
                        </span>{' '}
                        · {selectedRecord.diagnosaNama}
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-medium text-white/70">
                        Dokter DPJP
                      </p>
                      <div className="mt-1.5 flex items-center gap-2.5">
                        <div className="relative h-10 w-10 overflow-hidden rounded-full bg-white/20 shrink-0 ring-2 ring-white/30">
                          {doc && (
                            <Image
                              src={AVATAR_IMAGES[doc.avatarKey]}
                              alt={doc.nama}
                              fill
                              sizes="40px"
                              referrerPolicy="no-referrer"
                              className="object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white leading-snug">
                            {doc?.nama ?? '-'}
                          </p>
                          <p className="text-[11px] text-white/75 truncate">
                            {doc?.spesialisasi ?? '-'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Middle Interactive KLPCM Checklist Grid */}
                  <div className="my-5">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-xs font-semibold text-white/90">
                        Ceklis Kelengkapan Formulir (klik item untuk ubah status)
                      </p>
                      <span className="text-xs font-mono text-white/80 tabular-nums">
                        {summary.completed}/{summary.total} Lengkap
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                      {selectedRecord.checklist.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            onToggleChecklistItem(selectedRecord.id, item.id)
                          }
                          aria-pressed={item.completed}
                          className={`group flex flex-col justify-between rounded-2xl p-3.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                            item.completed
                              ? 'bg-white/16 hover:bg-white/24'
                              : 'bg-[#2B256B]/55 hover:bg-[#2B256B]/75 ring-1 ring-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white">
                              {item.completed ? 'Lengkap' : 'Kurang'}
                            </span>
                            {item.completed ? (
                              <CheckCircle2
                                className="h-4 w-4 text-[#A7F3D0] shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <AlertCircle
                                className="h-4 w-4 text-[#FDE68A] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <div className="mt-2.5">
                            <p className="text-xs font-semibold text-white leading-snug">
                              {item.label}
                            </p>
                            <p className="text-[10px] text-white/70 mt-0.5">
                              {item.category}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>

                    {/* Dashed Add Note Box + Existing Notes (matching "+ Add item" card motif) */}
                    <div className="mt-3">
                      {!isAddingNote ? (
                        <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
                          <button
                            type="button"
                            onClick={() => setIsAddingNote(true)}
                            className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-white/40 px-4 py-2.5 text-xs font-semibold text-white hover:border-white hover:bg-white/10 transition-colors shrink-0"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Tambah Catatan KLPCM</span>
                          </button>
                          {selectedRecord.catatanTambahan.length > 0 && (
                            <div className="flex-1 rounded-2xl bg-black/15 px-3.5 py-2 text-[11px] text-white/90">
                              <span className="font-semibold">Catatan terakhir:</span>{' '}
                              {selectedRecord.catatanTambahan[0].text}
                            </div>
                          )}
                        </div>
                      ) : (
                        <form
                          onSubmit={handleSaveNote}
                          className="flex flex-wrap items-center gap-2 rounded-2xl bg-black/20 p-2.5"
                        >
                          <input
                            type="text"
                            aria-label="Tulis catatan KLPCM untuk berkas ini"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="Contoh: Paraf DPJP di resume medis belum lengkap..."
                            autoFocus
                            className="flex-1 min-w-[200px] rounded-xl bg-white/15 px-3 py-2 text-xs text-white placeholder:text-white/60 focus:outline-none focus:ring-2 focus:ring-white/50"
                          />
                          <button
                            type="submit"
                            className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#181B2C] hover:bg-[#F3F4FA]"
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsAddingNote(false);
                              setNoteDraft('');
                            }}
                            className="rounded-full px-3 py-1.5 text-xs font-medium text-white/80 hover:text-white"
                          >
                            Batal
                          </button>
                        </form>
                      )}
                    </div>
                  </div>

                  {/* Bottom Summary & Action Footer matching reference */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/15">
                    <div className="flex flex-wrap items-center gap-5 tabular-nums">
                      <div>
                        <p className="text-[11px] text-white/70">Kelengkapan</p>
                        <p className="text-base font-bold text-white">
                          {summary.percentage}%
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-white/70">Lama Rawat</p>
                        <p className="text-base font-bold text-white">{los} hari</p>
                      </div>
                      <div>
                        <p className="text-[11px] text-white/70">Petugas Audit</p>
                        <p className="text-xs font-semibold text-white">
                          {selectedRecord.petugasAssembling.split(',')[0]}
                        </p>
                      </div>
                    </div>

                    <div className="no-print flex items-center gap-2">
                      {selectedRecord.status !== 'lengkap' && (
                        <button
                          type="button"
                          onClick={() => onSendToDpjp(selectedRecord.id)}
                          aria-label={`Kembalikan berkas ${selectedRecord.noRM} ke DPJP`}
                          title="Kembalikan ke DPJP untuk dilengkapi"
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                        >
                          <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline">Ke DPJP</span>
                        </button>
                      )}

                      {selectedRecord.status !== 'lengkap' ? (
                        <button
                          type="button"
                          onClick={() => onMarkAllComplete(selectedRecord.id)}
                          className="rounded-full bg-white px-5 py-2.5 text-xs font-bold text-[#181B2C] hover:bg-[#F2F3FA] shadow-md transition-colors whitespace-nowrap"
                        >
                          Tandai Lengkap
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onReopenRecord(selectedRecord.id)}
                          className="rounded-full bg-white/15 px-5 py-2.5 text-xs font-semibold text-white hover:bg-white/25 border border-white/30 transition-colors whitespace-nowrap"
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
