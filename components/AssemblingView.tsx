'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Search,
  WifiOff,
} from 'lucide-react';
import {
  type KlpcmServiceType,
  type RmeAuditRecapPayload,
  type RmeDateBasis,
  type RmeServiceScope,
} from '@/lib/rm-types';
import {
  computeKlpcmCardsStats,
  getLocalCurrentMonthYear,
} from '@/lib/rm-calculations';
import RmeStatusDetailModal from './RmeStatusDetailModal';

interface AssemblingViewProps {
  initialRecap?: RmeAuditRecapPayload | null;
  onRecapLoaded?: (recap: RmeAuditRecapPayload) => void;
}

function getMonthBounds(year: number, month: number): { start: string; end: string } {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

function formatSyncTimestamp(iso?: string): string {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getPctBarColor(pct: number): string {
  if (pct >= 100) return 'bg-[#16A34A]';
  if (pct >= 70) return 'bg-[#02499C]';
  if (pct >= 45) return 'bg-[#D97706]';
  return 'bg-[#DC2626]';
}

type KlpcmColKey =
  | 'no'
  | 'noRawat'
  | 'namaPasien'
  | 'noRM'
  | 'ruanganPoli'
  | 'jaminan'
  | 'dpjp'
  | 'penjamin'
  | 'kelengkapan'
  | 'status';

interface KlpcmColumnDef {
  key: KlpcmColKey;
  label: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
}

const KLPCM_COL_WIDTHS_STORAGE_KEY = 'medcore_klpcm_col_widths_v1';

const KLPCM_COLUMNS: ReadonlyArray<KlpcmColumnDef> = [
  { key: 'no', label: 'No.', defaultWidth: 46, minWidth: 38, maxWidth: 100 },
  { key: 'noRawat', label: 'No. Rawat & Tanggal', defaultWidth: 148, minWidth: 112, maxWidth: 280 },
  { key: 'namaPasien', label: 'Nama Pasien', defaultWidth: 280, minWidth: 150, maxWidth: 560 },
  { key: 'noRM', label: 'No. RM', defaultWidth: 96, minWidth: 72, maxWidth: 220 },
  { key: 'ruanganPoli', label: 'Ruangan/Poli', defaultWidth: 132, minWidth: 88, maxWidth: 300 },
  { key: 'jaminan', label: 'Jaminan', defaultWidth: 82, minWidth: 64, maxWidth: 180 },
  { key: 'dpjp', label: 'DPJP Utama', defaultWidth: 196, minWidth: 110, maxWidth: 420 },
  { key: 'penjamin', label: 'Penjamin', defaultWidth: 96, minWidth: 70, maxWidth: 220 },
  { key: 'kelengkapan', label: 'Kelengkapan RME', defaultWidth: 126, minWidth: 104, maxWidth: 240 },
  { key: 'status', label: 'Status', defaultWidth: 108, minWidth: 88, maxWidth: 220 },
];

const DEFAULT_KLPCM_COL_WIDTHS: Record<KlpcmColKey, number> = KLPCM_COLUMNS.reduce(
  (acc, col) => {
    acc[col.key] = col.defaultWidth;
    return acc;
  },
  {} as Record<KlpcmColKey, number>
);

function clampColWidth(col: KlpcmColumnDef, width: number): number {
  return Math.max(col.minWidth, Math.min(col.maxWidth, Math.round(width)));
}

const klpcmColWidthListeners = new Set<() => void>();
let cachedColWidthsRaw: string | null = null;
let cachedColWidthsValue: Record<KlpcmColKey, number> = DEFAULT_KLPCM_COL_WIDTHS;

function subscribeKlpcmColWidths(listener: () => void): () => void {
  klpcmColWidthListeners.add(listener);
  const handleStorage = (e: StorageEvent) => {
    if (e.key === KLPCM_COL_WIDTHS_STORAGE_KEY || e.key === null) {
      listener();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage);
  }
  return () => {
    klpcmColWidthListeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage);
    }
  };
}

function getKlpcmColWidthsSnapshot(): Record<KlpcmColKey, number> {
  if (typeof window === 'undefined') return DEFAULT_KLPCM_COL_WIDTHS;
  try {
    const raw = window.localStorage.getItem(KLPCM_COL_WIDTHS_STORAGE_KEY);
    if (raw === cachedColWidthsRaw) return cachedColWidthsValue;
    cachedColWidthsRaw = raw;
    if (!raw) {
      cachedColWidthsValue = DEFAULT_KLPCM_COL_WIDTHS;
      return cachedColWidthsValue;
    }
    const parsed = JSON.parse(raw) as Partial<Record<KlpcmColKey, unknown>>;
    const next = { ...DEFAULT_KLPCM_COL_WIDTHS };
    for (const col of KLPCM_COLUMNS) {
      const val = Number(parsed?.[col.key]);
      if (Number.isFinite(val) && val > 0) {
        next[col.key] = clampColWidth(col, val);
      }
    }
    cachedColWidthsValue = next;
    return cachedColWidthsValue;
  } catch {
    return DEFAULT_KLPCM_COL_WIDTHS;
  }
}

function getKlpcmColWidthsServerSnapshot(): Record<KlpcmColKey, number> {
  return DEFAULT_KLPCM_COL_WIDTHS;
}

function writeKlpcmColWidths(widths: Record<KlpcmColKey, number>): void {
  try {
    const serialized = JSON.stringify(widths);
    window.localStorage.setItem(KLPCM_COL_WIDTHS_STORAGE_KEY, serialized);
    cachedColWidthsRaw = serialized;
    cachedColWidthsValue = widths;
  } catch {
    cachedColWidthsValue = widths;
  }
  for (const listener of klpcmColWidthListeners) {
    listener();
  }
}

function renderSlashBreakableText(value: string): React.ReactNode {
  if (!value.includes('/')) return value;
  const parts = value.split('/');
  return parts.map((part, idx) => (
    <React.Fragment key={idx}>
      {idx > 0 && (
        <>
          <span>/</span>
          <wbr />
        </>
      )}
      {part}
    </React.Fragment>
  ));
}

function getPctTextColor(pct: number): string {
  if (pct >= 100) return 'text-[#15803D] font-bold';
  if (pct >= 70) return 'text-[#02499C] font-bold';
  if (pct >= 45) return 'text-[#B45309] font-bold';
  return 'text-[#B91C1C] font-bold';
}

export default function AssemblingView({
  initialRecap = null,
  onRecapLoaded,
}: AssemblingViewProps) {
  const defaultRange = useMemo(() => {
    const { year, month } = getLocalCurrentMonthYear();
    return getMonthBounds(year, month);
  }, []);

  const [startDate, setStartDate] = useState<string>(
    () => initialRecap?.startDate || defaultRange.start
  );
  const [endDate, setEndDate] = useState<string>(
    () => initialRecap?.endDate || defaultRange.end
  );
  const [dateBasis, setDateBasis] = useState<RmeDateBasis>(
    () => initialRecap?.dateBasis || 'tgl_keluar'
  );

  const [recap, setRecap] = useState<RmeAuditRecapPayload | null>(initialRecap);
  const [loading, setLoading] = useState<boolean>(!initialRecap);
  const [error, setError] = useState<string | null>(null);

  const [serviceScope, setServiceScope] = useState<RmeServiceScope>('all');
  const [selectedUnit, setSelectedUnit] = useState<string>('all');
  const [selectedDoctor, setSelectedDoctor] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);

  const [selectedPatient, setSelectedPatient] = useState<{
    noRawat: string;
    layanan: KlpcmServiceType;
  } | null>(null);

  const persistedColWidths = useSyncExternalStore(
    subscribeKlpcmColWidths,
    getKlpcmColWidthsSnapshot,
    getKlpcmColWidthsServerSnapshot
  );
  const [dragColWidths, setDragColWidths] = useState<Record<KlpcmColKey, number> | null>(
    null
  );
  const colWidths = dragColWidths ?? persistedColWidths;
  const cleanupResizeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupResizeRef.current?.();
      cleanupResizeRef.current = null;
    };
  }, []);

  const handleColResizeStart = useCallback(
    (col: KlpcmColumnDef, event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      cleanupResizeRef.current?.();

      const startX = event.clientX;
      const startWidth = colWidths[col.key];
      let latestWidths: Record<KlpcmColKey, number> = { ...colWidths };

      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const nextWidth = clampColWidth(
          col,
          startWidth + (moveEvent.clientX - startX)
        );
        latestWidths = { ...latestWidths, [col.key]: nextWidth };
        setDragColWidths(latestWidths);
      };

      const finish = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        cleanupResizeRef.current = null;
        writeKlpcmColWidths(latestWidths);
        setDragColWidths(null);
      };

      cleanupResizeRef.current = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
      };

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    },
    [colWidths]
  );

  const handleResetColWidth = useCallback(
    (col: KlpcmColumnDef) => {
      writeKlpcmColWidths({
        ...persistedColWidths,
        [col.key]: col.defaultWidth,
      });
    },
    [persistedColWidths]
  );

  const totalTableWidth = useMemo(
    () => KLPCM_COLUMNS.reduce((sum, col) => sum + colWidths[col.key], 0),
    [colWidths]
  );

  useEffect(() => {
    let cancelled = false;
    async function loadRecap() {
      try {
        const qs = new URLSearchParams({
          startDate,
          endDate,
          dateBasis,
        });
        const res = await fetch(`/api/simrs/rme?${qs.toString()}`, {
          cache: 'no-store',
        });
        const json = (await res.json()) as {
          ok?: boolean;
          offline?: boolean;
          data?: RmeAuditRecapPayload;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error || 'Gagal memuat rekap RME dari SIMRS.');
        }
        setError(null);
        setRecap(json.data);
        onRecapLoaded?.(json.data);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat data kelengkapan RME dari SIMRS.'
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void loadRecap();
    return () => {
      cancelled = true;
    };
  }, [startDate, endDate, dateBasis, onRecapLoaded]);

  const allPatients = useMemo(() => recap?.patients ?? [], [recap]);

  const serviceCounts = useMemo(() => {
    let ranap = 0;
    let rajal = 0;
    let igd = 0;
    for (const p of allPatients) {
      if (p.layanan === 'ranap') ranap++;
      else if (p.layanan === 'igd') igd++;
      else rajal++;
    }
    return { all: allPatients.length, ranap, rajal, igd };
  }, [allPatients]);

  const unitOptions = useMemo(() => {
    const map = new Map<string, { id: string; nama: string; layanan: KlpcmServiceType }>();
    for (const p of allPatients) {
      if (serviceScope !== 'all' && p.layanan !== serviceScope) continue;
      if (!map.has(p.reportingUnitId)) {
        map.set(p.reportingUnitId, {
          id: p.reportingUnitId,
          nama: p.reportingUnitNama,
          layanan: p.layanan,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.nama.localeCompare(b.nama));
  }, [allPatients, serviceScope]);

  const doctorOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of allPatients) {
      if (serviceScope !== 'all' && p.layanan !== serviceScope) continue;
      if (p.dpjp && p.dpjp !== '-') set.add(p.dpjp);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allPatients, serviceScope]);

  const scopedPatientsBase = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPatients.filter((p) => {
      if (serviceScope !== 'all' && p.layanan !== serviceScope) return false;
      if (selectedUnit !== 'all' && p.reportingUnitId !== selectedUnit) return false;
      if (selectedDoctor !== 'all' && p.dpjp !== selectedDoctor) return false;
      if (q) {
        const hay =
          `${p.noRawat} ${p.noRM} ${p.namaPasien} ${p.dpjp} ${p.reportingUnitNama} ${p.nmUnitSimrs} ${p.diagnosaKode} ${p.diagnosaNama} ${p.penjamin}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    allPatients,
    serviceScope,
    selectedUnit,
    selectedDoctor,
    searchQuery,
  ]);

  const filteredPatients = scopedPatientsBase;

  // Synchronized Option 1 recap across all 4 cards, dynamically reacting to active filters
  const overallStats = useMemo(
    () => computeKlpcmCardsStats(allPatients, scopedPatientsBase, serviceScope),
    [allPatients, scopedPatientsBase, serviceScope]
  );

  const activeFilterBadgeLabel = useMemo(() => {
    const parts: string[] = [];
    if (serviceScope === 'ranap') parts.push('Rawat Inap');
    else if (serviceScope === 'rajal') parts.push('Rawat Jalan');
    else if (serviceScope === 'igd') parts.push('IGD');
    if (selectedUnit !== 'all') {
      const unitObj = unitOptions.find((u) => u.id === selectedUnit);
      parts.push(unitObj?.nama || 'Unit');
    }
    if (selectedDoctor !== 'all') parts.push(selectedDoctor);
    if (searchQuery.trim()) parts.push(`"${searchQuery.trim()}"`);
    if (parts.length === 0) return null;
    if (parts.length === 1) return parts[0];
    return `${parts.length} filter aktif`;
  }, [
    serviceScope,
    selectedUnit,
    unitOptions,
    selectedDoctor,
    searchQuery,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredPatients.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedPatients = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize;
    return filteredPatients.slice(startIdx, startIdx + pageSize);
  }, [filteredPatients, safePage, pageSize]);

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {/* Header Banner */}
      <div className="neu-card rounded-[22px] sm:rounded-[26px] p-4 sm:p-5 border-t-4 border-t-[#02499C]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <h1 className="font-heading text-lg sm:text-2xl font-bold tracking-tight text-black">
            Monitoring &amp; <span className="text-[#02499C]">Rekap KLPCM</span>
          </h1>
        </div>

        {/* Service Scope Tabs + Date Range Controls */}
        <div className="mt-4 pt-3.5 border-t border-[#E4E7EE] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Service Scope Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Semua Layanan', count: serviceCounts.all },
                { id: 'ranap', label: 'Rawat Inap', count: serviceCounts.ranap },
                { id: 'rajal', label: 'Rawat Jalan', count: serviceCounts.rajal },
                { id: 'igd', label: 'IGD', count: serviceCounts.igd },
              ] as const
            ).map((svc) => {
              const active = serviceScope === svc.id;
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => {
                    setServiceScope(svc.id);
                    setSelectedUnit('all');
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'btn-blue-3d text-white'
                      : 'neu-pill-3d text-black hover:text-[#02499C]'
                  }`}
                >
                  <span>{svc.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                      active
                        ? 'bg-[#FDB0DC] text-black'
                        : 'bg-[#E9EEF5] text-[#4A5472]'
                    }`}
                  >
                    {svc.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Date Range + Ranap Date Basis */}
          <div className="flex flex-wrap items-center gap-2">
            {(serviceScope === 'all' || serviceScope === 'ranap') && (
              <div className="neu-inset-3d inline-flex items-center rounded-full p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setDateBasis('tgl_keluar')}
                  className={`rounded-full px-2.5 py-1 font-bold transition-colors cursor-pointer ${
                    dateBasis === 'tgl_keluar'
                      ? 'bg-[#02499C] text-white'
                      : 'text-[#4A5472] hover:text-[#02499C]'
                  }`}
                >
                  Tgl. Pulang
                </button>
                <button
                  type="button"
                  onClick={() => setDateBasis('tgl_masuk')}
                  className={`rounded-full px-2.5 py-1 font-bold transition-colors cursor-pointer ${
                    dateBasis === 'tgl_masuk'
                      ? 'bg-[#02499C] text-white'
                      : 'text-[#4A5472] hover:text-[#02499C]'
                  }`}
                >
                  Tgl. Masuk
                </button>
              </div>
            )}

            <div className="flex items-center gap-1.5 rounded-full border border-[#D4DCE8] bg-[#F8FAFC] px-3 py-1 text-xs">
              <input
                type="date"
                aria-label="Tanggal awal periode KLPCM"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="bg-transparent font-mono text-[11.5px] font-semibold text-black focus:outline-none"
              />
              <span className="text-[#64748B] font-bold">s.d.</span>
              <input
                type="date"
                aria-label="Tanggal akhir periode KLPCM"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="bg-transparent font-mono text-[11.5px] font-semibold text-black focus:outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Offline Last-Synced Cache Notice (shown only when SIMRS LAN is unreachable) */}
      {recap?.offline && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#BFD3EB] bg-[#F1F6FC] px-4 py-2.5 text-xs text-[#1E3A5F]">
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="h-4 w-4 shrink-0 text-[#02499C]" aria-hidden="true" />
            {recap.fromCache && recap.kpis.totalBerkas > 0 ? (
              <span>
                <strong>Mode Offline (di luar LAN RSUD)</strong> — menampilkan data sinkron SIMRS terakhir pada{' '}
                <strong className="text-[#02499C]">
                  {formatSyncTimestamp(recap.syncedAt)}
                </strong>
                {recap.cacheFallbackFromPeriod
                  ? ` (periode tersimpan: ${recap.startDate} s.d. ${recap.endDate})`
                  : '.'}
              </span>
            ) : (
              <span>
                <strong>Mode Offline (di luar LAN RSUD)</strong> — belum ada data sinkron SIMRS tersimpan untuk periode ini.
              </span>
            )}
          </div>
        </div>
      )}

      {/* Overall Percentage Recap Cards — Unified Option 1 & Filter-Synchronized */}
      <section
        aria-label="Rekapan persentase kelengkapan RME terintegrasi"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5"
      >
        <div className="neu-card rounded-2xl p-4 border-t-4 border-t-[#02499C] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#5C647D]">
                {overallStats.isFiltered
                  ? 'Kelengkapan RME (Filter)'
                  : 'Kelengkapan RME Keseluruhan'}
              </p>
              {activeFilterBadgeLabel && (
                <span className="max-w-[130px] truncate rounded-full bg-[#EAF2FB] px-2 py-0.5 text-[10px] font-bold text-[#02499C]">
                  {activeFilterBadgeLabel}
                </span>
              )}
            </div>
            <p className="mt-1.5 font-heading text-2xl sm:text-[26px] font-extrabold text-[#02499C] tabular-nums">
              {overallStats.overall.totalBerkas > 0
                ? `${overallStats.overall.docsFilledPct}%`
                : '—'}
            </p>
          </div>
          <div className="mt-2.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#DCE8F6]">
              <div
                style={{
                  width: `${Math.min(100, overallStats.overall.docsFilledPct)}%`,
                }}
                className="h-full rounded-full bg-[#02499C] transition-all duration-300"
              />
            </div>
            <p className="mt-1.5 text-[11px] text-[#5C647D] tabular-nums">
              <strong className="text-black">
                {overallStats.overall.filledDocsTotal.toLocaleString('id-ID')}
              </strong>{' '}
              / {overallStats.overall.mandatoryDocsTotal.toLocaleString('id-ID')} dok wajib ·{' '}
              <strong className="text-black">
                {overallStats.overall.totalBerkas.toLocaleString('id-ID')}
              </strong>{' '}
              berkas
            </p>
          </div>
        </div>

        <div className="rounded-2xl p-4 bg-[#F4F7FB] border-2 border-[#C8D8EC] border-t-4 border-t-[#7093BD] shadow-xs flex flex-col justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#3F597A]">
              Dokumen Wajib Terisi
            </p>
            <p className="mt-1.5 font-heading text-2xl sm:text-[26px] font-extrabold text-[#166534] tabular-nums">
              {overallStats.overall.totalBerkas > 0
                ? `${overallStats.overall.docsFilledPct}%`
                : '—'}
            </p>
          </div>
          <div className="mt-2.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#DCE6F3]">
              <div
                style={{
                  width: `${Math.min(100, overallStats.overall.docsFilledPct)}%`,
                }}
                className="h-full rounded-full bg-[#16A34A] transition-all duration-300"
              />
            </div>
            <p className="mt-1.5 text-[11px] font-semibold text-[#166534] tabular-nums">
              {overallStats.overall.filledDocsTotal.toLocaleString('id-ID')} dari{' '}
              {overallStats.overall.mandatoryDocsTotal.toLocaleString('id-ID')} dokumen terisi
            </p>
            <p className="mt-0.5 text-[10.5px] text-[#475569] tabular-nums">
              {overallStats.overall.lengkapCount.toLocaleString('id-ID')} berkas lengkap 100% (
              {overallStats.overall.lengkapPct}%)
            </p>
          </div>
        </div>

        <div className="rounded-2xl p-4 bg-[#FFF5FB] border-2 border-[#F8CEE6] border-t-4 border-t-[#FDB0DC] shadow-xs flex flex-col justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#991B1B]">
              Belum Terisi (KLPCM)
            </p>
            <p className="mt-1.5 font-heading text-2xl sm:text-[26px] font-extrabold text-[#991B1B] tabular-nums">
              {overallStats.overall.totalBerkas > 0
                ? `${overallStats.overall.docsMissingPct}%`
                : '—'}
            </p>
          </div>
          <div className="mt-2.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#FCE3F2]">
              <div
                style={{
                  width: `${Math.min(100, overallStats.overall.docsMissingPct)}%`,
                }}
                className="h-full rounded-full bg-[#E47AB6] transition-all duration-300"
              />
            </div>
            <p className="mt-1.5 text-[11px] font-semibold text-[#991B1B] tabular-nums">
              {overallStats.overall.missingDocsTotal.toLocaleString('id-ID')} dokumen wajib masih kosong
            </p>
            <p className="mt-0.5 text-[10.5px] text-[#7F1D1D] tabular-nums">
              {overallStats.overall.klpcmCount.toLocaleString('id-ID')} berkas belum lengkap (
              {overallStats.overall.klpcmPct}%)
            </p>
          </div>
        </div>

        <div className="neu-card rounded-2xl p-4 border-2 border-[#C8D8EC] border-t-4 border-t-[#02499C] flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#475569]">
              Rekap per Layanan
            </p>
            {serviceScope !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setServiceScope('all');
                  setSelectedUnit('all');
                  setPage(1);
                }}
                className="rounded-full bg-[#EAF2FB] px-2 py-0.5 text-[10px] font-bold text-[#02499C] hover:bg-[#D6E6F9] cursor-pointer"
              >
                Semua
              </button>
            )}
          </div>
          <div className="mt-2 space-y-1.5 text-xs">
            {(
              [
                {
                  id: 'ranap' as const,
                  label: 'Rawat Inap',
                  stat: overallStats.ranap,
                  bar: 'bg-[#02499C]',
                },
                {
                  id: 'rajal' as const,
                  label: 'Rawat Jalan',
                  stat: overallStats.rajal,
                  bar: 'bg-[#7093BD]',
                },
                {
                  id: 'igd' as const,
                  label: 'IGD',
                  stat: overallStats.igd,
                  bar: 'bg-[#E47AB6]',
                },
              ] as const
            ).map((svc) => {
              const isSelected = serviceScope === svc.id;
              const isDimmedByScope = serviceScope !== 'all' && !isSelected;
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => {
                    setServiceScope(isSelected ? 'all' : svc.id);
                    setSelectedUnit('all');
                    setPage(1);
                  }}
                  className={`w-full text-left group rounded-lg transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#EAF2FB] px-2 py-1 ring-1 ring-[#02499C]/35'
                      : isDimmedByScope
                        ? 'opacity-50 hover:opacity-90 px-1 py-0.5'
                        : 'px-1 py-0.5 hover:bg-[#F5F8FC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-black group-hover:text-[#02499C]">
                      {svc.label}{' '}
                      {!isDimmedByScope && (
                        <span className="text-[#64748B] font-normal tabular-nums">
                          ({svc.stat.totalBerkas})
                        </span>
                      )}
                    </span>
                    {isDimmedByScope ? (
                      <span className="text-[10px] font-medium text-[#64748B]">
                        Di luar filter
                      </span>
                    ) : (
                      <span className="font-mono font-bold text-[#02499C] tabular-nums">
                        {svc.stat.totalBerkas > 0
                          ? `${svc.stat.docsFilledPct}%`
                          : '—'}
                      </span>
                    )}
                  </div>
                  {!isDimmedByScope && (
                    <div className="mt-0.5 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E8ECF2]">
                        <div
                          style={{
                            width: `${Math.min(100, svc.stat.docsFilledPct)}%`,
                          }}
                          className={`h-full rounded-full ${svc.bar}`}
                        />
                      </div>
                      <span className="text-[9.5px] font-mono text-[#64748B] tabular-nums shrink-0">
                        {svc.stat.filledDocsTotal.toLocaleString('id-ID')}/
                        {svc.stat.mandatoryDocsTotal.toLocaleString('id-ID')}
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Patient List & Filters Card */}
      <div className="neu-card rounded-[22px] sm:rounded-[26px] p-4 sm:p-5 space-y-4">
        {/* Search & Dropdown Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Cari No. Rawat, No. RM, Nama Pasien, DPJP, Diagnosa..."
              className="w-full rounded-xl border border-[#D4DCE8] bg-[#F8FAFC] pl-9 pr-3 py-2 text-xs text-black placeholder:text-[#7B859C] focus:border-[#02499C] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter Unit atau Ruangan"
            value={selectedUnit}
            onChange={(e) => {
              setSelectedUnit(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-[#D4DCE8] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-black focus:border-[#02499C] focus:bg-white focus:outline-none cursor-pointer"
          >
            <option value="all">Semua Unit / Ruangan ({unitOptions.length})</option>
            {unitOptions.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nama}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Dokter DPJP"
            value={selectedDoctor}
            onChange={(e) => {
              setSelectedDoctor(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-[#D4DCE8] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-black focus:border-[#02499C] focus:bg-white focus:outline-none cursor-pointer"
          >
            <option value="all">Semua DPJP ({doctorOptions.length})</option>
            {doctorOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        {/* Active filter reset chip */}
        {(serviceScope !== 'all' ||
          selectedUnit !== 'all' ||
          selectedDoctor !== 'all' ||
          searchQuery.trim() !== '') && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-semibold text-[#5C647D]">Filter aktif:</span>
            <button
              type="button"
              onClick={() => {
                setServiceScope('all');
                setSelectedUnit('all');
                setSelectedDoctor('all');
                setSearchQuery('');
                setPage(1);
              }}
              className="rounded-full bg-[#FEE2E2] px-2.5 py-0.5 font-bold text-[#991B1B] hover:bg-[#FECACA] cursor-pointer"
            >
              Reset Filter
            </button>
          </div>
        )}

        {/* Loading / Error State */}
        {loading && !recap && (
          <div className="flex flex-col items-center justify-center gap-2.5 py-14 text-[#475569]">
            <Loader2 className="h-7 w-7 animate-spin text-[#02499C]" />
            <p className="text-xs sm:text-sm font-semibold">
              Menarik &amp; merekap kelengkapan RME dari database SIMRS Khanza...
            </p>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
            <strong>Terjadi kendala saat mengambil data RME SIMRS:</strong> {error}
          </div>
        )}

        {/* Patient List Table */}
        {!error && (
          <div className="space-y-3">
            <div className="overflow-x-auto rounded-xl border border-[#CBD5E1]">
              <table
                style={{ width: `${totalTableWidth}px`, minWidth: '100%' }}
                className="table-fixed border-collapse text-xs"
              >
                <colgroup>
                  {KLPCM_COLUMNS.map((col) => (
                    <col
                      key={col.key}
                      style={{ width: `${colWidths[col.key]}px` }}
                    />
                  ))}
                </colgroup>
                <thead>
                  <tr className="bg-[#02499C] text-white">
                    {KLPCM_COLUMNS.map((col, colIdx) => (
                      <th
                        key={col.key}
                        className="relative border-r border-white/30 last:border-r-0 px-2 py-2.5 text-center font-bold align-middle break-words"
                      >
                        <span>{col.label}</span>
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`Atur lebar kolom ${col.label}`}
                          title="Geser untuk mengatur lebar kolom (klik ganda untuk reset)"
                          onPointerDown={(e) => handleColResizeStart(col, e)}
                          onDoubleClick={() => handleResetColWidth(col)}
                          className={`absolute right-0 top-0 bottom-0 z-20 w-2 cursor-col-resize select-none touch-none transition-colors hover:bg-[#FDB0DC]/75 active:bg-[#FDB0DC] ${
                            colIdx === KLPCM_COLUMNS.length - 1 ? '' : '-mr-1'
                          }`}
                        />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#CBD5E1]">
                  {paginatedPatients.length === 0 ? (
                    <tr>
                      <td
                        colSpan={KLPCM_COLUMNS.length}
                        className="px-4 py-10 text-center text-xs text-[#64748B]"
                      >
                        {loading
                          ? 'Memuat data kunjungan dari SIMRS...'
                          : 'Tidak ada data pasien yang cocok dengan filter periode ini.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedPatients.map((p, idx) => {
                      const rowNum = (safePage - 1) * pageSize + idx + 1;
                      return (
                        <tr
                          key={`${p.layanan}-${p.noRawat}`}
                          onClick={() =>
                            setSelectedPatient({
                              noRawat: p.noRawat,
                              layanan: p.layanan,
                            })
                          }
                          className="group bg-white hover:bg-[#F1F6FC] transition-colors cursor-pointer"
                        >
                          <td className="overflow-hidden border-r border-[#CBD5E1] px-1.5 py-2.5 text-center align-middle font-mono text-[11px] font-semibold text-[#5C647D] tabular-nums">
                            {rowNum}
                          </td>
                          <td className="overflow-hidden border-r border-[#CBD5E1] px-2 py-2.5 text-left align-middle break-words [overflow-wrap:anywhere]">
                            <p className="font-mono text-[11.5px] font-bold leading-snug text-[#02499C] group-hover:underline">
                              {renderSlashBreakableText(p.noRawat)}
                            </p>
                            {p.layanan === 'ranap' ? (
                              <div className="mt-0.5 space-y-0.5 text-[10.5px] leading-snug text-[#5C647D] tabular-nums">
                                <p>Msk: {p.tglMasuk || '-'}</p>
                                <p>Plg: {p.tglPulang || 'Dirawat'}</p>
                              </div>
                            ) : (
                              <div className="mt-0.5 space-y-0.5 text-[10.5px] leading-snug text-[#5C647D] tabular-nums">
                                <p>Tgl: {p.tglMasuk || '-'}</p>
                                <p>{p.kategori}</p>
                              </div>
                            )}
                          </td>
                          <td className="overflow-hidden border-r border-[#CBD5E1] px-2.5 py-2.5 text-left align-middle">
                            <p className="font-bold text-black leading-snug break-words [overflow-wrap:anywhere]">
                              {p.namaPasien}{' '}
                              <span className="font-normal text-[#5C647D]">
                                ({p.jenisKelamin} / {p.umurText})
                              </span>
                            </p>
                          </td>
                          <td className="overflow-hidden border-r border-[#CBD5E1] px-2 py-2.5 text-center align-middle font-mono text-[11.5px] font-bold leading-snug text-black tabular-nums break-words [overflow-wrap:anywhere]">
                            {renderSlashBreakableText(p.noRM)}
                          </td>
                          <td className="overflow-hidden border-r border-[#CBD5E1] px-2 py-2.5 text-left align-middle font-bold leading-snug text-black break-words [overflow-wrap:anywhere]">
                            {p.reportingUnitNama}
                          </td>
                          <td className="overflow-hidden border-r border-[#CBD5E1] px-1.5 py-2.5 text-center align-middle">
                            <span className="inline-flex max-w-full justify-center rounded-md bg-[#EEF4FA] px-2 py-0.5 text-[10.5px] font-bold leading-tight text-[#02499C] whitespace-normal break-words">
                              {p.kelas || '-'}
                            </span>
                          </td>
                          <td className="overflow-hidden border-r border-[#CBD5E1] px-2 py-2.5 text-left align-middle text-[#1E293B] font-medium leading-snug break-words [overflow-wrap:anywhere]">
                            {p.dpjp}
                          </td>
                          <td className="overflow-hidden border-r border-[#CBD5E1] px-1.5 py-2.5 text-center align-middle">
                            <span className="inline-flex max-w-full justify-center rounded-md bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-bold leading-tight text-[#334155] whitespace-normal break-words">
                              {p.penjamin}
                            </span>
                          </td>
                          <td className="overflow-hidden border-r border-[#CBD5E1] px-2 py-2.5 text-center align-middle">
                            <div className="flex flex-col items-center gap-1">
                              <span className="font-mono text-[11px] leading-tight tabular-nums break-words">
                                <strong className="text-black">
                                  {p.filledCount}/{p.totalMandatory}
                                </strong>{' '}
                                <span className={getPctTextColor(p.completenessPct)}>
                                  ({p.completenessPct.toFixed(1)}%)
                                </span>
                              </span>
                              <div className="h-1.5 w-full max-w-[84px] overflow-hidden rounded-full bg-[#E2E8F0]">
                                <div
                                  style={{
                                    width: `${Math.min(100, p.completenessPct)}%`,
                                  }}
                                  className={`h-full rounded-full ${getPctBarColor(
                                    p.completenessPct
                                  )}`}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="overflow-hidden px-1.5 py-2.5 text-center align-middle">
                            {p.isComplete ? (
                              <span className="inline-flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-[#86EFAC] bg-[#DCFCE7] px-2 py-0.5 text-[10.5px] font-bold leading-tight text-[#166534] whitespace-normal break-words group-hover:brightness-95">
                                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                Lengkap
                              </span>
                            ) : (
                              <span className="inline-flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-[#FCA5A5] bg-[#FEE2E2] px-2 py-0.5 text-[10.5px] font-bold leading-tight text-[#991B1B] whitespace-normal break-words group-hover:brightness-95">
                                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                {p.missingCount} KLPCM
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {filteredPatients.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C647D]">
                <div className="flex items-center gap-2">
                  <span className="tabular-nums">
                    Menampilkan{' '}
                    <strong className="text-black">
                      {(safePage - 1) * pageSize + 1}–
                      {Math.min(safePage * pageSize, filteredPatients.length)}
                    </strong>{' '}
                    dari{' '}
                    <strong className="text-black">
                      {filteredPatients.length.toLocaleString('id-ID')}
                    </strong>{' '}
                    pasien
                  </span>
                  <select
                    aria-label="Jumlah baris per halaman"
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    className="rounded-lg border border-[#D4DCE8] bg-white px-2 py-1 text-[11px] font-semibold text-black cursor-pointer"
                  >
                    <option value={25}>25 / hal</option>
                    <option value={50}>50 / hal</option>
                    <option value={100}>100 / hal</option>
                    <option value={500}>500 / hal</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4DCE8] bg-white text-black hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                    aria-label="Halaman sebelumnya"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="px-2 font-mono text-[11.5px] font-bold text-black tabular-nums">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4DCE8] bg-white text-black hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                    aria-label="Halaman berikutnya"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Exact SIMRS Status Data RME Per-Patient Modal */}
      <RmeStatusDetailModal
        key={selectedPatient ? `${selectedPatient.layanan}-${selectedPatient.noRawat}` : 'closed'}
        isOpen={Boolean(selectedPatient)}
        noRawat={selectedPatient?.noRawat ?? null}
        layanan={selectedPatient?.layanan ?? 'ranap'}
        onClose={() => setSelectedPatient(null)}
      />
    </div>
  );
}
