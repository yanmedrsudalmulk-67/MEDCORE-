'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  WifiOff,
} from 'lucide-react';
import type {
  CityVisitMonthRow,
  DeceasedServiceFilter,
  HospitalVisitReportsData,
  KtpKkServiceFilter,
  SimrsDeceasedReportPayload,
  SimrsKtpKkReportPayload,
  VisitReportCountsRow,
  VisitReportSheetTab,
} from '@/lib/rm-types';
import {
  MONTH_NAMES_ID,
  MONTH_SHORT_NAMES_ID,
  calculateCityVisitRowTotal,
  calculateCityVisitTotals,
  calculateRajalTotals,
  calculateVisitReportRowTotal,
  formatRupiahId,
  getDeceasedNoteKey,
  getKtpKkNoteKey,
  getLocalCurrentMonthYear,
  summarizeDeceasedRows,
  summarizeKtpKkRows,
} from '@/lib/rm-calculations';

interface VisitReportsViewProps {
  data: HospitalVisitReportsData;
  ktpKkKeterangan?: Record<string, string>;
  deceasedJamMeninggal?: Record<string, string>;
  deceasedKeterangan?: Record<string, string>;
  onUpdateKunjunganRow: (
    rowId: string,
    patch: Partial<VisitReportCountsRow>
  ) => void;
  onUpdateKunjunganBulanLabel: (nextLabel: string) => void;
  onUpdateCityVisitRow: (
    rowId: string,
    patch: Partial<CityVisitMonthRow>
  ) => void;
  onUpdateCityVisitYear: (nextYear: number) => void;
  onUpdateKtpKkKeterangan?: (key: string, value: string) => void;
  onUpdateDeceasedJamMeninggal?: (key: string, value: string) => void;
  onUpdateDeceasedKeterangan?: (key: string, value: string) => void;
  onFlushManualNotes?: () => void;
  onExportCsv?: (filename: string, csvContent: string, description: string) => void;
  onVisitPeriodChange?: (params: {
    visitMonth: number;
    visitYear: number;
    cityYear: number;
  }) => void;
}

const SHEET_TABS: Array<{ id: VisitReportSheetTab; label: string }> = [
  {
    id: 'kunjungan_rajal_ranap',
    label: 'Kunjungan Rajal & Ranap',
  },
  {
    id: 'kota_luar_kota',
    label: 'Pasien Kota & Luar Kota',
  },
  {
    id: 'ktp_kk',
    label: 'Ranap & Rajal KTP/KK',
  },
  {
    id: 'pasien_meninggal',
    label: 'Data Pasien Meninggal',
  },
];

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

type KunjunganNumericKey =
  | 'ktpKk'
  | 'tunai'
  | 'bpjs'
  | 'bankesos'
  | 'prognasTcm'
  | 'jaminan'
  | 'ketenagaKerjaan'
  | 'jaminanThl'
  | 'jasaRaharja'
  | 'mcuHaji'
  | 'lakiLaki'
  | 'perempuan'
  | 'lama'
  | 'baru';

const PAYMENT_KEYS: KunjunganNumericKey[] = [
  'ktpKk',
  'tunai',
  'bpjs',
  'bankesos',
  'prognasTcm',
  'jaminan',
  'ketenagaKerjaan',
  'jaminanThl',
  'jasaRaharja',
  'mcuHaji',
];

const DEMOGRAPHIC_KEYS: KunjunganNumericKey[] = [
  'lakiLaki',
  'perempuan',
  'lama',
  'baru',
];

function parseMonthYearLabel(label: string): { monthIndex: number; year: number } {
  const current = getLocalCurrentMonthYear();
  const parts = label.trim().split(/\s+/);
  const yearCandidate = Number(parts[parts.length - 1]);
  const year =
    !Number.isNaN(yearCandidate) && yearCandidate > 1990
      ? yearCandidate
      : current.year;
  const monthStr = parts.slice(0, -1).join(' ').toUpperCase();
  const idx = MONTH_NAMES_ID.findIndex(
    (m) => m.toUpperCase() === monthStr
  );
  return {
    monthIndex: idx >= 0 ? idx + 1 : current.month,
    year,
  };
}

function formatTitleCaseMonthYear(label: string): string {
  const current = getLocalCurrentMonthYear();
  const { monthIndex, year } = parseMonthYearLabel(label);
  return `${MONTH_NAMES_ID[monthIndex - 1] ?? current.monthLabel} ${year}`;
}

export default function VisitReportsView({
  data,
  ktpKkKeterangan,
  deceasedJamMeninggal,
  deceasedKeterangan,
  onUpdateKunjunganRow,
  onUpdateKunjunganBulanLabel,
  onUpdateCityVisitRow,
  onUpdateCityVisitYear,
  onUpdateKtpKkKeterangan,
  onUpdateDeceasedJamMeninggal,
  onUpdateDeceasedKeterangan,
  onFlushManualNotes,
  onVisitPeriodChange,
}: VisitReportsViewProps) {
  const [activeSheet, setActiveSheet] = useState<VisitReportSheetTab>(
    'kunjungan_rajal_ranap'
  );
  const [periodOpen, setPeriodOpen] = useState(false);
  const periodRef = useRef<HTMLDivElement>(null);

  const parsedKunjunganPeriod = useMemo(
    () => parseMonthYearLabel(data.kunjunganBulanLabel),
    [data.kunjunganBulanLabel]
  );

  const [ktpPeriod, setKtpPeriod] = useState<{ month: number; year: number }>(() => {
    const p = parseMonthYearLabel(data.kunjunganBulanLabel);
    return { month: p.monthIndex, year: p.year };
  });
  const [ktpFilter, setKtpFilter] = useState<KtpKkServiceFilter>('all');
  const [ktpPayload, setKtpPayload] = useState<SimrsKtpKkReportPayload | null>(null);
  const [ktpLoadedPeriodKey, setKtpLoadedPeriodKey] = useState<string>('');
  const [ktpError, setKtpError] = useState<string | null>(null);
  const ktpPeriodKey = `${ktpPeriod.year}-${String(ktpPeriod.month).padStart(2, '0')}`;
  const ktpLoading = activeSheet === 'ktp_kk' && ktpLoadedPeriodKey !== ktpPeriodKey;

  useEffect(() => {
    if (activeSheet !== 'ktp_kk') return;
    const controller = new AbortController();
    const qs = new URLSearchParams({
      year: String(ktpPeriod.year),
      month: String(ktpPeriod.month),
    });
    fetch(`/api/simrs/ktp-kk?${qs.toString()}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => res.json())
      .then(
        (json: {
          ok?: boolean;
          data?: SimrsKtpKkReportPayload;
          error?: string;
        }) => {
          if (controller.signal.aborted) return;
          if (json.ok && json.data) {
            setKtpPayload(json.data);
            setKtpError(null);
          } else {
            setKtpError(json.error || 'Gagal memuat data pasien KTP/KK dari SIMRS.');
          }
          setKtpLoadedPeriodKey(ktpPeriodKey);
        }
      )
      .catch(() => {
        if (!controller.signal.aborted) {
          setKtpError('Tidak dapat menghubungi server API KTP/KK SIMRS.');
          setKtpLoadedPeriodKey(ktpPeriodKey);
        }
      });

    return () => controller.abort();
  }, [activeSheet, ktpPeriod.year, ktpPeriod.month, ktpPeriodKey]);

  const ktpAllRows = useMemo(() => ktpPayload?.rows ?? [], [ktpPayload]);
  const ktpAllSummary = useMemo(
    () => summarizeKtpKkRows(ktpAllRows),
    [ktpAllRows]
  );
  const ktpFilteredRows = useMemo(
    () =>
      ktpFilter === 'all'
        ? ktpAllRows
        : ktpAllRows.filter((r) => r.layanan === ktpFilter),
    [ktpAllRows, ktpFilter]
  );
  const ktpFilteredSummary = useMemo(
    () => summarizeKtpKkRows(ktpFilteredRows),
    [ktpFilteredRows]
  );
  const ktpKeteranganMap = useMemo(
    () => ktpKkKeterangan ?? {},
    [ktpKkKeterangan]
  );

  const [deceasedPeriod, setDeceasedPeriod] = useState<{ month: number; year: number }>(() => {
    const p = parseMonthYearLabel(data.kunjunganBulanLabel);
    return { month: p.monthIndex, year: p.year };
  });
  const [deceasedFilter, setDeceasedFilter] = useState<DeceasedServiceFilter>('all');
  const [deceasedPayload, setDeceasedPayload] =
    useState<SimrsDeceasedReportPayload | null>(null);
  const [deceasedLoadedPeriodKey, setDeceasedLoadedPeriodKey] = useState<string>('');
  const [deceasedError, setDeceasedError] = useState<string | null>(null);
  const deceasedPeriodKey = `${deceasedPeriod.year}-${String(deceasedPeriod.month).padStart(2, '0')}`;
  const deceasedLoading =
    activeSheet === 'pasien_meninggal' && deceasedLoadedPeriodKey !== deceasedPeriodKey;

  useEffect(() => {
    if (activeSheet !== 'pasien_meninggal') return;
    let activeController: AbortController | null = null;
    let cancelled = false;

    const loadDeceased = (isBackgroundPoll = false) => {
      if (isBackgroundPoll && typeof document !== 'undefined') {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      }
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      const qs = new URLSearchParams({
        year: String(deceasedPeriod.year),
        month: String(deceasedPeriod.month),
      });
      fetch(`/api/simrs/deceased?${qs.toString()}`, {
        cache: 'no-store',
        signal: controller.signal,
      })
        .then((res) => res.json())
        .then(
          (json: {
            ok?: boolean;
            data?: SimrsDeceasedReportPayload;
            error?: string;
          }) => {
            if (cancelled || controller.signal.aborted) return;
            if (json.ok && json.data) {
              setDeceasedPayload(json.data);
              setDeceasedError(null);
            } else if (!isBackgroundPoll) {
              setDeceasedError(
                json.error || 'Gagal memuat data pasien meninggal dari SIMRS.'
              );
            }
            setDeceasedLoadedPeriodKey(deceasedPeriodKey);
          }
        )
        .catch(() => {
          if (!cancelled && !controller.signal.aborted && !isBackgroundPoll) {
            setDeceasedError('Tidak dapat menghubungi server API Pasien Meninggal SIMRS.');
            setDeceasedLoadedPeriodKey(deceasedPeriodKey);
          }
        });
    };

    loadDeceased(false);
    const intervalId = window.setInterval(() => loadDeceased(true), 30_000);
    const handleRefresh = () => loadDeceased(true);
    window.addEventListener('focus', handleRefresh);
    window.addEventListener('online', handleRefresh);

    return () => {
      cancelled = true;
      activeController?.abort();
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleRefresh);
      window.removeEventListener('online', handleRefresh);
    };
  }, [activeSheet, deceasedPeriod.year, deceasedPeriod.month, deceasedPeriodKey]);

  const deceasedAllRows = useMemo(() => deceasedPayload?.rows ?? [], [deceasedPayload]);
  const deceasedAllSummary = useMemo(
    () => summarizeDeceasedRows(deceasedAllRows),
    [deceasedAllRows]
  );
  const deceasedFilteredRows = useMemo(
    () =>
      deceasedFilter === 'all'
        ? deceasedAllRows
        : deceasedAllRows.filter((r) => r.layanan === deceasedFilter),
    [deceasedAllRows, deceasedFilter]
  );
  const deceasedFilteredSummary = useMemo(
    () => summarizeDeceasedRows(deceasedFilteredRows),
    [deceasedFilteredRows]
  );
  const deceasedJamMap = useMemo(
    () => deceasedJamMeninggal ?? {},
    [deceasedJamMeninggal]
  );
  const deceasedKeteranganMap = useMemo(
    () => deceasedKeterangan ?? {},
    [deceasedKeterangan]
  );

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (periodRef.current && !periodRef.current.contains(e.target as Node)) {
        setPeriodOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') setPeriodOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const rajalRows = useMemo(
    () => data.kunjunganRows.filter((r) => r.group === 'rajal'),
    [data.kunjunganRows]
  );

  const ranapRows = useMemo(
    () => data.kunjunganRows.filter((r) => r.group === 'ranap'),
    [data.kunjunganRows]
  );

  const rajalTotals = useMemo(
    () => calculateRajalTotals(data.kunjunganRows),
    [data.kunjunganRows]
  );

  const cityTotals = useMemo(
    () => calculateCityVisitTotals(data.kotaLuarKotaRows),
    [data.kotaLuarKotaRows]
  );

  function handleSelectKunjunganPeriod(monthIndex: number, year: number, closeAfter = false) {
    const monthUpper = (MONTH_NAMES_ID[monthIndex - 1] ?? 'JUNI').toUpperCase();
    onUpdateKunjunganBulanLabel(`${monthUpper} ${year}`);
    onVisitPeriodChange?.({
      visitMonth: monthIndex,
      visitYear: year,
      cityYear: data.kotaLuarKotaYear,
    });
    if (closeAfter) {
      setPeriodOpen(false);
    }
  }

  const thBlue =
    'border border-white/35 bg-[#02499C] px-0.5 sm:px-1 py-1.5 sm:py-2 text-center text-[8.5px] sm:text-[9.5px] xl:text-[10.5px] leading-tight font-bold tracking-tight text-white uppercase select-none align-middle';
  const tdNumCell =
    'border border-black p-0 text-center font-mono text-[10px] sm:text-[11px] text-[#000000] tabular-nums hover:bg-[#F3F7FF] focus-within:bg-[#E8F0FE]';
  const tdTotalCell =
    'border border-black bg-[#E5EDF5] px-0.5 sm:px-1 py-1.5 text-center font-mono text-[10px] sm:text-[11px] font-bold text-[#000000] tabular-nums';
  const numInputClass =
    'h-6 sm:h-7 w-full bg-transparent px-0.5 text-center font-mono text-[10px] sm:text-[11px] text-[#000000] tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';

  return (
    <div className="space-y-4">
      {/* Page Header + Top-Right Period & Export Actions */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3.5 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl sm:text-[28px] font-bold tracking-tight text-black leading-tight text-balance">
            LAPORAN KUNJUNGAN &amp; <span className="text-[#02499C]">PASIEN</span>
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#5C647D]">
            Rekapitulasi kunjungan Rawat Jalan &amp; Rawat Inap per poliklinik/jaminan serta laporan pasien dalam kota dan luar kota.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          {/* Period Selector Pill Button */}
          <div ref={periodRef} className="relative">
            <button
              type="button"
              onClick={() => setPeriodOpen((prev) => !prev)}
              aria-expanded={periodOpen}
              aria-haspopup="dialog"
              className="btn-blue-3d inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <span className="tabular-nums">
                {activeSheet === 'kunjungan_rajal_ranap'
                  ? formatTitleCaseMonthYear(data.kunjunganBulanLabel)
                  : activeSheet === 'ktp_kk'
                    ? `${MONTH_NAMES_ID[ktpPeriod.month - 1] ?? ''} ${ktpPeriod.year}`
                    : activeSheet === 'pasien_meninggal'
                      ? `${MONTH_NAMES_ID[deceasedPeriod.month - 1] ?? ''} ${deceasedPeriod.year}`
                      : `Tahun ${data.kotaLuarKotaYear}`}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-white/90 transition-transform ${
                  periodOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {periodOpen && (
              <div
                role="dialog"
                aria-label="Pilih periode laporan kunjungan"
                className="neu-card absolute right-0 top-full z-50 mt-2.5 w-[min(19.5rem,calc(100vw-2rem))] rounded-[22px] p-3.5"
              >
                {activeSheet === 'kunjungan_rajal_ranap' ? (
                  <>
                    <div className="mb-3 flex items-center justify-between rounded-xl bg-white/80 px-2.5 py-1.5 border border-[#02499C]/10">
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectKunjunganPeriod(
                            parsedKunjunganPeriod.monthIndex,
                            parsedKunjunganPeriod.year - 1
                          )
                        }
                        aria-label="Tahun sebelumnya"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#000000] hover:bg-[#02499C]/10 hover:text-[#02499C] transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="font-heading text-xs font-bold text-[#000000] tabular-nums">
                        Tahun {parsedKunjunganPeriod.year}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectKunjunganPeriod(
                            parsedKunjunganPeriod.monthIndex,
                            parsedKunjunganPeriod.year + 1
                          )
                        }
                        aria-label="Tahun berikutnya"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#000000] hover:bg-[#02499C]/10 hover:text-[#02499C] transition-colors cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    <p className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-[#5C647D]">
                      Pilih Bulan Laporan
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {MONTH_SHORT_NAMES_ID.map((mLabel, idx) => {
                        const mNum = idx + 1;
                        const active = parsedKunjunganPeriod.monthIndex === mNum;
                        return (
                          <button
                            key={mLabel}
                            type="button"
                            onClick={() =>
                              handleSelectKunjunganPeriod(
                                mNum,
                                parsedKunjunganPeriod.year,
                                true
                              )
                            }
                            className={`rounded-lg py-1.5 text-[11px] font-bold transition-all cursor-pointer ${
                              active
                                ? 'btn-blue-3d text-white'
                                : 'bg-white/75 text-[#000000] hover:bg-white hover:text-[#02499C]'
                            }`}
                          >
                            {mLabel}
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : activeSheet === 'ktp_kk' ? (
                  <>
                    <div className="mb-3 flex items-center justify-between rounded-xl bg-white/80 px-2.5 py-1.5 border border-[#02499C]/10">
                      <button
                        type="button"
                        onClick={() =>
                          setKtpPeriod((prev) => ({ ...prev, year: prev.year - 1 }))
                        }
                        aria-label="Tahun sebelumnya"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#000000] hover:bg-[#02499C]/10 hover:text-[#02499C] transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="font-heading text-xs font-bold text-[#000000] tabular-nums">
                        Tahun {ktpPeriod.year}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setKtpPeriod((prev) => ({ ...prev, year: prev.year + 1 }))
                        }
                        aria-label="Tahun berikutnya"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#000000] hover:bg-[#02499C]/10 hover:text-[#02499C] transition-colors cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    <p className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-[#5C647D]">
                      Pilih Bulan Laporan KTP/KK
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {MONTH_SHORT_NAMES_ID.map((mLabel, idx) => {
                        const mNum = idx + 1;
                        const active = ktpPeriod.month === mNum;
                        return (
                          <button
                            key={mLabel}
                            type="button"
                            onClick={() => {
                              setKtpPeriod((prev) => ({ ...prev, month: mNum }));
                              setPeriodOpen(false);
                            }}
                            className={`rounded-lg py-1.5 text-[11px] font-bold transition-all cursor-pointer ${
                              active
                                ? 'btn-blue-3d text-white'
                                : 'bg-white/75 text-[#000000] hover:bg-white hover:text-[#02499C]'
                            }`}
                          >
                            {mLabel}
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : activeSheet === 'pasien_meninggal' ? (
                  <>
                    <div className="mb-3 flex items-center justify-between rounded-xl bg-white/80 px-2.5 py-1.5 border border-[#02499C]/10">
                      <button
                        type="button"
                        onClick={() =>
                          setDeceasedPeriod((prev) => ({
                            ...prev,
                            year: prev.year - 1,
                          }))
                        }
                        aria-label="Tahun sebelumnya"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#000000] hover:bg-[#02499C]/10 hover:text-[#02499C] transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="font-heading text-xs font-bold text-[#000000] tabular-nums">
                        Tahun {deceasedPeriod.year}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setDeceasedPeriod((prev) => ({
                            ...prev,
                            year: prev.year + 1,
                          }))
                        }
                        aria-label="Tahun berikutnya"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#000000] hover:bg-[#02499C]/10 hover:text-[#02499C] transition-colors cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    <p className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-[#5C647D]">
                      Pilih Bulan Data Pasien Meninggal
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {MONTH_SHORT_NAMES_ID.map((mLabel, idx) => {
                        const mNum = idx + 1;
                        const active = deceasedPeriod.month === mNum;
                        return (
                          <button
                            key={mLabel}
                            type="button"
                            onClick={() => {
                              setDeceasedPeriod((prev) => ({ ...prev, month: mNum }));
                              setPeriodOpen(false);
                            }}
                            className={`rounded-lg py-1.5 text-[11px] font-bold transition-all cursor-pointer ${
                              active
                                ? 'btn-blue-3d text-white'
                                : 'bg-white/75 text-[#000000] hover:bg-white hover:text-[#02499C]'
                            }`}
                          >
                            {mLabel}
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="mb-2 px-1 text-[10px] font-bold uppercase tracking-wider text-[#5C647D]">
                      Pilih Tahun Laporan Kota &amp; Luar Kota
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(() => {
                        const y = getLocalCurrentMonthYear().year;
                        return Array.from(
                          new Set([y - 2, y - 1, y, y + 1, data.kotaLuarKotaYear])
                        ).sort((a, b) => a - b);
                      })().map((yr) => {
                        const active = data.kotaLuarKotaYear === yr;
                        return (
                          <button
                            key={yr}
                            type="button"
                            onClick={() => {
                              onUpdateCityVisitYear(yr);
                              onVisitPeriodChange?.({
                                visitMonth: parsedKunjunganPeriod.monthIndex,
                                visitYear: parsedKunjunganPeriod.year,
                                cityYear: yr,
                              });
                              setPeriodOpen(false);
                            }}
                            className={`rounded-xl py-2 text-xs font-bold tabular-nums transition-all cursor-pointer ${
                              active
                                ? 'btn-blue-3d text-white'
                                : 'bg-white/75 text-[#000000] hover:bg-white hover:text-[#02499C]'
                            }`}
                          >
                            Tahun {yr}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* EXCEL WORKSHEET WITH 2 INTEGRATED SHEET TABS (100% FULL SCREEN WIDTH WITHOUT HORIZONTAL SCROLL) */}
      <div>
        <div
          role="tablist"
          aria-label="Pilih sheet laporan kunjungan"
          className="no-print flex items-end gap-1 pl-3"
        >
          {SHEET_TABS.map((sheetTab) => {
            const isActive = sheetTab.id === activeSheet;
            return (
              <button
                key={sheetTab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setPeriodOpen(false);
                  setActiveSheet(sheetTab.id);
                }}
                className={`inline-flex items-center rounded-t-lg px-4 text-xs font-bold cursor-pointer ${
                  isActive
                    ? 'relative z-10 -mb-[2px] border-2 border-b-0 border-black bg-white pt-2 pb-2.5 text-[#02499C]'
                    : 'border border-b-0 border-black/30 bg-[#EEF2F6] py-1.5 text-[#475569] hover:bg-[#E2E8F0] hover:text-[#02499C]'
                }`}
              >
                <span>{sheetTab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="rounded-[18px] border-2 border-black bg-white p-2 sm:p-3 shadow-sm">
          {activeSheet === 'kunjungan_rajal_ranap' ? (
            <div className="w-full bg-white text-black">
              {/* Top Title Banner with Royal Blue Highlight Line */}
              <div className="text-center pb-2">
                <div className="border-b-2 border-[#02499C] pb-1">
                  <h2 className="text-xs sm:text-[13px] font-bold tracking-wide text-black uppercase">
                    LAPORAN KUNJUNGAN RAWAT JALAN DAN RAWAT INAP BULAN{' '}
                    {data.kunjunganBulanLabel.toUpperCase()}
                  </h2>
                </div>
              </div>

              <table
                aria-label={`Laporan Kunjungan Rawat Jalan dan Rawat Inap Bulan ${data.kunjunganBulanLabel}`}
                className="w-full border-collapse border border-black table-fixed"
              >
                <colgroup>
                  {/* 17 proportional columns summing to 100% so the entire table always fits 1 screen */}
                  <col className="w-[2.8%]" />
                  <col className="w-[16.2%]" />
                  <col className="w-[5.0%]" />
                  <col className="w-[5.0%]" />
                  <col className="w-[5.2%]" />
                  <col className="w-[6.0%]" />
                  <col className="w-[5.6%]" />
                  <col className="w-[5.4%]" />
                  <col className="w-[6.0%]" />
                  <col className="w-[5.8%]" />
                  <col className="w-[5.6%]" />
                  <col className="w-[5.2%]" />
                  <col className="w-[5.4%]" />
                  <col className="w-[5.4%]" />
                  <col className="w-[6.0%]" />
                  <col className="w-[4.7%]" />
                  <col className="w-[4.7%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th className={thBlue}>NO</th>
                    <th className={`${thBlue} text-left px-1.5 sm:px-2`}>POLI</th>
                    <th className={thBlue}>KTP KK</th>
                    <th className={thBlue}>TUNAI</th>
                    <th className={thBlue}>BPJS</th>
                    <th className={thBlue}>BANKESOS</th>
                    <th className={thBlue}>
                      PROGNAS
                      <br />
                      TCM
                    </th>
                    <th className={thBlue}>JAMINAN</th>
                    <th className={thBlue}>
                      KETENAGA
                      <br />
                      KERJAAN
                    </th>
                    <th className={thBlue}>
                      JAMINAN
                      <br />
                      THL
                    </th>
                    <th className={thBlue}>
                      JASA
                      <br />
                      RAHARJA
                    </th>
                    <th className={thBlue}>
                      MCU
                      <br />
                      HAJI
                    </th>
                    <th className={thBlue}>JUMLAH</th>
                    <th className={thBlue}>LAKI-LAKI</th>
                    <th className={thBlue}>PEREMPUAN</th>
                    <th className={thBlue}>LAMA</th>
                    <th className={thBlue}>BARU</th>
                  </tr>
                </thead>
                <tbody>
                  {/* 15 Rawat Jalan Rows */}
                  {rajalRows.map((row) => {
                    const rowJumlah = calculateVisitReportRowTotal(row);
                    return (
                      <tr key={row.id} className="bg-white">
                        <td className="border border-black px-0.5 py-1 text-center font-mono text-[10px] sm:text-[11px] font-bold text-black tabular-nums">
                          {row.no}
                        </td>
                        <td className="border border-black px-1.5 sm:px-2 py-1 text-left text-[9.5px] sm:text-[10.5px] xl:text-[11px] font-semibold text-black uppercase leading-tight truncate">
                          {row.label}
                        </td>
                        {PAYMENT_KEYS.map((key) => (
                          <td key={key} className={tdNumCell}>
                            <input
                              type="number"
                              min={0}
                              aria-label={`${row.label} ${key}`}
                              value={row[key]}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                onUpdateKunjunganRow(row.id, { [key]: val });
                              }}
                              className={numInputClass}
                            />
                          </td>
                        ))}
                        <td className="border border-black bg-[#F4F8FF] px-0.5 py-1 text-center font-mono text-[10px] sm:text-[11px] font-bold text-[#02499C] tabular-nums">
                          {rowJumlah}
                        </td>
                        {DEMOGRAPHIC_KEYS.map((key) => (
                          <td key={key} className={tdNumCell}>
                            <input
                              type="number"
                              min={0}
                              aria-label={`${row.label} ${key}`}
                              value={row[key]}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                onUpdateKunjunganRow(row.id, { [key]: val });
                              }}
                              className={numInputClass}
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}

                  {/* JUMLAH RAJAL Subtotal Row */}
                  <tr>
                    <td className={tdTotalCell} />
                    <td className="border border-black bg-[#E5EDF5] px-1.5 sm:px-2 py-1.5 text-left text-[10px] sm:text-[11px] font-extrabold text-[#000000] uppercase">
                      JUMLAH RAJAL
                    </td>
                    <td className={tdTotalCell}>{rajalTotals.ktpKk}</td>
                    <td className={tdTotalCell}>{rajalTotals.tunai}</td>
                    <td className={tdTotalCell}>{rajalTotals.bpjs}</td>
                    <td className={tdTotalCell}>{rajalTotals.bankesos}</td>
                    <td className={tdTotalCell}>{rajalTotals.prognasTcm}</td>
                    <td className={tdTotalCell}>{rajalTotals.jaminan}</td>
                    <td className={tdTotalCell}>{rajalTotals.ketenagaKerjaan}</td>
                    <td className={tdTotalCell}>{rajalTotals.jaminanThl}</td>
                    <td className={tdTotalCell}>{rajalTotals.jasaRaharja}</td>
                    <td className={tdTotalCell}>{rajalTotals.mcuHaji}</td>
                    <td className={`${tdTotalCell} text-[#02499C]`}>
                      {rajalTotals.jumlah}
                    </td>
                    <td className={tdTotalCell}>{rajalTotals.lakiLaki}</td>
                    <td className={tdTotalCell}>{rajalTotals.perempuan}</td>
                    <td className={tdTotalCell}>{rajalTotals.lama}</td>
                    <td className={tdTotalCell}>{rajalTotals.baru}</td>
                  </tr>

                  {/* 2 Rawat Inap Rows (Tanggal Masuk & Tanggal Keluar) */}
                  {ranapRows.map((row) => {
                    const rowJumlah = calculateVisitReportRowTotal(row);
                    return (
                      <tr key={row.id} className="bg-white">
                        <td className="border border-black px-0.5 py-1 text-center font-mono text-[10px] sm:text-[11px] font-bold text-black tabular-nums">
                          {row.no}
                        </td>
                        <td className="border border-black px-1.5 sm:px-2 py-1 text-left text-[9px] sm:text-[10px] xl:text-[10.5px] font-semibold text-black uppercase leading-tight">
                          {row.label}
                        </td>
                        {PAYMENT_KEYS.map((key) => (
                          <td key={key} className={tdNumCell}>
                            <input
                              type="number"
                              min={0}
                              aria-label={`${row.label} ${key}`}
                              value={row[key]}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                onUpdateKunjunganRow(row.id, { [key]: val });
                              }}
                              className={numInputClass}
                            />
                          </td>
                        ))}
                        <td className="border border-black bg-[#F4F8FF] px-0.5 py-1 text-center font-mono text-[10px] sm:text-[11px] font-bold text-[#02499C] tabular-nums">
                          {rowJumlah}
                        </td>
                        {DEMOGRAPHIC_KEYS.map((key) => (
                          <td key={key} className={tdNumCell}>
                            <input
                              type="number"
                              min={0}
                              aria-label={`${row.label} ${key}`}
                              value={row[key]}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                onUpdateKunjunganRow(row.id, { [key]: val });
                              }}
                              className={numInputClass}
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : activeSheet === 'kota_luar_kota' ? (
            <div className="w-full bg-white text-black">
              {/* Top Title Banner with Royal Blue Highlight Line */}
              <div className="text-center pb-2">
                <div className="border-b-2 border-[#02499C] pb-1">
                  <h2 className="text-xs sm:text-[13px] font-bold tracking-wide text-black uppercase">
                    LAPORAN PASIEN RAWAT JALAN KOTA DAN LUAR KOTA{' '}
                    {data.kotaLuarKotaYear}
                  </h2>
                </div>
              </div>

              <table
                aria-label={`Laporan Pasien Rawat Jalan Kota dan Luar Kota ${data.kotaLuarKotaYear}`}
                className="w-full border-collapse border border-black table-fixed"
              >
                <colgroup>
                  <col className="w-[6%]" />
                  <col className="w-[20%]" />
                  <col className="w-[14.5%]" />
                  <col className="w-[14.5%]" />
                  <col className="w-[14.5%]" />
                  <col className="w-[14.5%]" />
                  <col className="w-[16%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th rowSpan={2} className={thBlue}>
                      NO
                    </th>
                    <th rowSpan={2} className={thBlue}>
                      BULAN
                    </th>
                    <th colSpan={2} className={thBlue}>
                      KUNJUNGAN PASIEN DALAM KOTA
                    </th>
                    <th colSpan={2} className={thBlue}>
                      KUNJUNGAN PASIEN LUAR KOTA
                    </th>
                    <th rowSpan={2} className={thBlue}>
                      TOTAL
                    </th>
                  </tr>
                  <tr>
                    <th className={thBlue}>LAKI-LAKI</th>
                    <th className={thBlue}>PEREMPUAN</th>
                    <th className={thBlue}>LAKI-LAKI</th>
                    <th className={thBlue}>PEREMPUAN</th>
                  </tr>
                </thead>
                <tbody>
                  {data.kotaLuarKotaRows.map((row, idx) => {
                    const rowTotal = calculateCityVisitRowTotal(row);
                    const zebraBg = idx % 2 === 1 ? 'bg-[#F4F8FF]' : 'bg-white';
                    return (
                      <tr key={row.id} className={zebraBg}>
                        <td className="border border-black px-1.5 py-1 text-center font-mono text-xs font-semibold text-black tabular-nums">
                          {row.no}
                        </td>
                        <td className="border border-black px-3 py-1 text-center text-xs font-semibold text-black uppercase">
                          {row.bulan}
                        </td>
                        <td className={tdNumCell}>
                          <input
                            type="number"
                            min={0}
                            aria-label={`${row.bulan} Dalam Kota Laki-Laki`}
                            value={row.dalamKotaL}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              onUpdateCityVisitRow(row.id, { dalamKotaL: val });
                            }}
                            className="h-7 w-full bg-transparent px-2 text-center font-mono text-xs text-[#000000] tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </td>
                        <td className={tdNumCell}>
                          <input
                            type="number"
                            min={0}
                            aria-label={`${row.bulan} Dalam Kota Perempuan`}
                            value={row.dalamKotaP}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              onUpdateCityVisitRow(row.id, { dalamKotaP: val });
                            }}
                            className="h-7 w-full bg-transparent px-2 text-center font-mono text-xs text-[#000000] tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </td>
                        <td className={tdNumCell}>
                          <input
                            type="number"
                            min={0}
                            aria-label={`${row.bulan} Luar Kota Laki-Laki`}
                            value={row.luarKotaL}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              onUpdateCityVisitRow(row.id, { luarKotaL: val });
                            }}
                            className="h-7 w-full bg-transparent px-2 text-center font-mono text-xs text-[#000000] tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </td>
                        <td className={tdNumCell}>
                          <input
                            type="number"
                            min={0}
                            aria-label={`${row.bulan} Luar Kota Perempuan`}
                            value={row.luarKotaP}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              onUpdateCityVisitRow(row.id, { luarKotaP: val });
                            }}
                            className="h-7 w-full bg-transparent px-2 text-center font-mono text-xs text-[#000000] tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </td>
                        <td className="border border-black px-2 py-1 text-center font-mono text-xs font-bold text-[#02499C] tabular-nums">
                          {rowTotal}
                        </td>
                      </tr>
                    );
                  })}

                  {/* Bottom TOTAL Row */}
                  <tr>
                    <td className={tdTotalCell} />
                    <td className="border border-black bg-[#E5EDF5] px-3 py-1.5 text-center text-xs font-extrabold text-[#000000] uppercase">
                      TOTAL
                    </td>
                    <td className={`${tdTotalCell} text-xs`}>
                      {cityTotals.dalamKotaL}
                    </td>
                    <td className={`${tdTotalCell} text-xs`}>
                      {cityTotals.dalamKotaP}
                    </td>
                    <td className={`${tdTotalCell} text-xs`}>
                      {cityTotals.luarKotaL}
                    </td>
                    <td className={`${tdTotalCell} text-xs`}>
                      {cityTotals.luarKotaP}
                    </td>
                    <td className={`${tdTotalCell} text-xs text-[#02499C]`}>
                      {cityTotals.total}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : activeSheet === 'ktp_kk' ? (
            <div className="w-full bg-white text-black">
              {/* Top Title Banner with Top-Right Service Filter (Ranap / Rajal) */}
              <div className="border-b-2 border-[#02499C] pb-2 mb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xs sm:text-[13px] font-bold tracking-wide text-black uppercase">
                    LAPORAN PASIEN{' '}
                    {ktpFilter === 'ranap'
                      ? 'RAWAT INAP'
                      : ktpFilter === 'rajal'
                        ? 'RAWAT JALAN'
                        : 'RANAP & RAJAL'}{' '}
                    KTP/KK BULAN{' '}
                    {(MONTH_NAMES_ID[ktpPeriod.month - 1] ?? '').toUpperCase()}{' '}
                    {ktpPeriod.year}
                  </h2>
                  {ktpPayload?.offline && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#FDB0DC] bg-[#FFF0F7] px-2 py-0.5 text-[10px] font-bold text-black">
                      <WifiOff className="h-3 w-3" aria-hidden="true" />
                      Cache Offline
                    </span>
                  )}
                </div>

                {/* Tombol Filter Ranap / Rajal di Pojok Kanan Atas Tabel */}
                <div
                  role="group"
                  aria-label="Filter pasien Ranap atau Rajal KTP/KK"
                  className="no-print inline-flex items-center gap-1 rounded-full border border-[#C8D8EC] bg-[#EEF3F9] p-1 self-end sm:self-auto shrink-0"
                >
                  {(
                    [
                      {
                        id: 'all' as const,
                        label: 'Semua',
                        count: ktpAllSummary.totalPatients,
                      },
                      {
                        id: 'ranap' as const,
                        label: 'Ranap',
                        count: ktpAllSummary.ranapCount,
                      },
                      {
                        id: 'rajal' as const,
                        label: 'Rajal',
                        count: ktpAllSummary.rajalCount,
                      },
                    ] as const
                  ).map((opt) => {
                    const active = ktpFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setKtpFilter(opt.id)}
                        className={`rounded-full px-3 py-1 text-[11px] font-bold transition-all cursor-pointer tabular-nums ${
                          active
                            ? 'bg-[#02499C] text-white shadow-xs'
                            : 'text-[#395578] hover:bg-white hover:text-[#02499C]'
                        }`}
                      >
                        {opt.label} ({opt.count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {ktpError && (
                <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {ktpError}
                </div>
              )}

              <div className="overflow-x-auto">
                <table
                  aria-label={`Laporan Pasien ${ktpFilter === 'ranap' ? 'Ranap' : ktpFilter === 'rajal' ? 'Rajal' : 'Ranap dan Rajal'} KTP/KK`}
                  className="w-full min-w-[880px] border-collapse border border-black table-fixed text-[9.5px] xl:text-[10.5px]"
                >
                  <colgroup>
                    <col className="w-[2.8%]" />
                    <col className="w-[7.8%]" />
                    <col className="w-[4.7%]" />
                    <col className="w-[9.8%]" />
                    <col className="w-[14.5%]" />
                    <col className="w-[7.0%]" />
                    <col className="w-[7.0%]" />
                    <col className="w-[8.2%]" />
                    <col className="w-[4.5%]" />
                    <col className="w-[10.2%]" />
                    <col className="w-[9.0%]" />
                    <col className="w-[14.5%]" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th className={thBlue}>NO</th>
                      <th className={thBlue}>NO. RAWAT</th>
                      <th className={thBlue}>NO. RM</th>
                      <th className={thBlue}>NAMA PASIEN</th>
                      <th className={thBlue}>ALAMAT</th>
                      <th className={thBlue}>TANGGAL &amp; JAM MASUK</th>
                      <th className={thBlue}>TANGGAL &amp; JAM KELUAR</th>
                      <th className={thBlue}>TOTAL BIAYA</th>
                      <th className={thBlue}>LAMA RAWAT</th>
                      <th className={thBlue}>DIAGNOSA</th>
                      <th className={thBlue}>NAMA DPJP</th>
                      <th className={thBlue}>KETERANGAN</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ktpLoading && !ktpPayload ? (
                      <tr>
                        <td
                          colSpan={12}
                          className="border border-black px-4 py-10 text-center text-xs text-[#475569]"
                        >
                          <span className="inline-flex items-center gap-2 font-semibold">
                            <Loader2 className="h-4 w-4 animate-spin text-[#02499C]" />
                            Memuat data pasien Ranap &amp; Rajal KTP/KK dari SIMRS...
                          </span>
                        </td>
                      </tr>
                    ) : ktpFilteredRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={12}
                          className="border border-black px-4 py-10 text-center text-xs text-[#64748B]"
                        >
                          Tidak ada pasien{' '}
                          {ktpFilter === 'ranap'
                            ? 'Rawat Inap'
                            : ktpFilter === 'rajal'
                              ? 'Rawat Jalan'
                              : 'Ranap / Rajal'}{' '}
                          dengan penjamin KTP/KK pada bulan{' '}
                          {MONTH_NAMES_ID[ktpPeriod.month - 1]} {ktpPeriod.year}.
                        </td>
                      </tr>
                    ) : (
                      ktpFilteredRows.map((row, idx) => {
                        const zebraBg = idx % 2 === 1 ? 'bg-[#F4F8FF]' : 'bg-white';
                        const noteKey = getKtpKkNoteKey(row.layanan, row.noRawat);
                        const noteValue = ktpKeteranganMap[noteKey] ?? '';
                        return (
                          <tr key={`${row.layanan}-${row.noRawat}`} className={zebraBg}>
                            <td className="border border-black px-1 py-1.5 text-center font-mono font-semibold text-black tabular-nums align-middle">
                              {idx + 1}
                            </td>
                            <td className="overflow-hidden border border-black px-1 py-1.5 text-center font-mono text-[9.5px] xl:text-[10.5px] font-bold text-[#02499C] break-words [overflow-wrap:anywhere] align-middle">
                              <div>{renderSlashBreakableText(row.noRawat)}</div>
                              {ktpFilter === 'all' && (
                                <span
                                  className={`mt-0.5 inline-block rounded px-1.5 py-0.2 text-[8.5px] font-bold uppercase ${
                                    row.layanan === 'ranap'
                                      ? 'bg-[#02499C] text-white'
                                      : 'bg-[#FDB0DC]/45 text-black'
                                  }`}
                                >
                                  {row.layanan === 'ranap' ? 'Ranap' : 'Rajal'}
                                </span>
                              )}
                            </td>
                            <td className="overflow-hidden border border-black px-1 py-1.5 text-center font-mono font-bold text-black tabular-nums break-words [overflow-wrap:anywhere] align-middle">
                              {renderSlashBreakableText(row.noRM)}
                            </td>
                            <td className="overflow-hidden border border-black px-1.5 xl:px-2 py-1.5 text-left font-bold text-black break-words [overflow-wrap:anywhere] align-middle">
                              {row.namaPasien}
                            </td>
                            <td className="overflow-hidden border border-black px-1.5 xl:px-2 py-1.5 text-left text-[9.5px] xl:text-[10.5px] leading-snug text-black break-words [overflow-wrap:anywhere] align-middle">
                              {row.alamat}
                            </td>
                            <td className="border border-black px-1 py-1.5 text-center font-mono text-[9px] xl:text-[10px] text-black tabular-nums align-middle">
                              <div>{row.tglMasuk || '-'}</div>
                              <div className="text-[8.5px] xl:text-[9.5px] text-[#475569]">
                                {row.jamMasuk || '-'}
                              </div>
                            </td>
                            <td className="border border-black px-1 py-1.5 text-center font-mono text-[9px] xl:text-[10px] text-black tabular-nums align-middle">
                              {row.tglKeluar ? (
                                <>
                                  <div>{row.tglKeluar}</div>
                                  <div className="text-[8.5px] xl:text-[9.5px] text-[#475569]">
                                    {row.jamKeluar || '-'}
                                  </div>
                                </>
                              ) : row.layanan === 'ranap' ? (
                                <span className="inline-block rounded bg-amber-100 px-1 py-0.5 text-[8.5px] xl:text-[9px] font-sans font-bold text-amber-900">
                                  Masih Dirawat
                                </span>
                              ) : (
                                '-'
                              )}
                            </td>
                            <td className="border border-black px-1.5 py-1.5 text-right font-mono text-[9.5px] xl:text-[10px] font-bold text-black tabular-nums whitespace-nowrap align-middle">
                              {formatRupiahId(row.totalBiaya)}
                            </td>
                            <td className="border border-black px-1 py-1.5 text-center font-mono font-semibold text-black tabular-nums align-middle">
                              {row.layanan === 'ranap' && row.lamaRawat !== null
                                ? `${row.lamaRawat} Hari`
                                : '-'}
                            </td>
                            <td className="overflow-hidden border border-black px-1.5 xl:px-2 py-1.5 text-left text-[9.5px] xl:text-[10.5px] leading-snug text-black break-words [overflow-wrap:anywhere] align-middle">
                              {row.diagnosaKode ? (
                                <>
                                  <div className="font-mono font-bold text-[#02499C]">
                                    {row.diagnosaKode}
                                  </div>
                                  {row.diagnosaNama && (
                                    <div className="text-[9px] xl:text-[10px] text-black">
                                      {row.diagnosaNama}
                                    </div>
                                  )}
                                </>
                              ) : (
                                row.diagnosa || '-'
                              )}
                            </td>
                            <td className="overflow-hidden border border-black px-1.5 xl:px-2 py-1.5 text-left text-[9.5px] xl:text-[10.5px] leading-snug text-black break-words [overflow-wrap:anywhere] align-middle">
                              {row.namaDpjp}
                            </td>
                            <td className="overflow-hidden border border-black p-0 text-left align-middle hover:bg-[#F3F7FF] focus-within:bg-[#E8F0FE]">
                              <div className="relative grid min-h-[30px] w-full items-center">
                                <div
                                  aria-hidden="true"
                                  className="invisible min-h-[30px] whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-1.5 xl:px-2 py-1.5 text-[9.5px] xl:text-[10.5px] leading-snug"
                                >
                                  {noteValue ? `${noteValue} ` : ' '}
                                </div>
                                <textarea
                                  rows={1}
                                  value={noteValue}
                                  placeholder="Isi..."
                                  aria-label={`Keterangan ${row.namaPasien} (${row.noRawat})`}
                                  onChange={(e) =>
                                    onUpdateKtpKkKeterangan?.(
                                      noteKey,
                                      e.target.value
                                    )
                                  }
                                  onBlur={() => onFlushManualNotes?.()}
                                  className="no-print absolute inset-0 h-full w-full resize-none overflow-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] bg-transparent px-1.5 xl:px-2 py-1.5 text-left text-[9.5px] xl:text-[10.5px] leading-snug text-black placeholder:text-[#94A3B8] focus:bg-[#E8F0FE] focus:outline-none"
                                />
                                <span className="hidden print:block whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-1.5 xl:px-2 py-1.5 text-left text-[9.5px] xl:text-[10.5px] leading-snug text-black">
                                  {noteValue}
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {ktpFilteredRows.length > 0 && (
                    <tfoot>
                      <tr>
                        <td
                          colSpan={7}
                          className="border border-black bg-[#E5EDF5] px-3 py-1.5 text-center text-[10px] xl:text-[11px] font-extrabold text-black uppercase"
                        >
                          TOTAL KESELURUHAN ({ktpFilteredSummary.totalPatients}{' '}
                          PASIEN{' '}
                          {ktpFilter === 'ranap'
                            ? 'RANAP'
                            : ktpFilter === 'rajal'
                              ? 'RAJAL'
                              : 'RANAP & RAJAL'}{' '}
                          KTP/KK)
                        </td>
                        <td className="border border-black bg-[#E5EDF5] px-1.5 py-1.5 text-right font-mono text-[9.5px] xl:text-[10px] font-extrabold text-[#02499C] tabular-nums whitespace-nowrap">
                          {formatRupiahId(ktpFilteredSummary.totalBiaya)}
                        </td>
                        <td className="border border-black bg-[#E5EDF5] px-1 py-1.5 text-center font-mono text-[10px] xl:text-[11px] font-extrabold text-black tabular-nums">
                          {ktpFilter !== 'rajal' && ktpFilteredSummary.totalLamaRawat > 0
                            ? `${ktpFilteredSummary.totalLamaRawat} Hari`
                            : '-'}
                        </td>
                        <td colSpan={3} className="border border-black bg-[#E5EDF5] px-2 py-1.5" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          ) : (
            <div className="w-full bg-white text-black">
              {/* Top Title Banner with Top-Right Service Filter (Ranap / Rajal-IGD) */}
              <div className="border-b-2 border-[#02499C] pb-2 mb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xs sm:text-[13px] font-bold tracking-wide text-black uppercase">
                    LAPORAN DATA PASIEN MENINGGAL{' '}
                    {deceasedFilter === 'ranap'
                      ? 'RAWAT INAP'
                      : deceasedFilter === 'rajal'
                        ? 'RAJAL & IGD'
                        : 'RANAP, RAJAL & IGD'}{' '}
                    BULAN{' '}
                    {(MONTH_NAMES_ID[deceasedPeriod.month - 1] ?? '').toUpperCase()}{' '}
                    {deceasedPeriod.year}
                  </h2>
                  {deceasedPayload && !deceasedPayload.offline && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-bold text-[#166534]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-[#16A34A]"
                      />
                      Live SIMRS
                    </span>
                  )}
                  {deceasedPayload?.offline && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#FDB0DC] bg-[#FFF0F7] px-2 py-0.5 text-[10px] font-bold text-black">
                      <WifiOff className="h-3 w-3" aria-hidden="true" />
                      Cache Offline
                    </span>
                  )}
                </div>

                {/* Tombol Filter Ranap / Rajal-IGD di Pojok Kanan Atas Tabel */}
                <div
                  role="group"
                  aria-label="Filter pasien meninggal Ranap atau Rajal/IGD"
                  className="no-print inline-flex items-center gap-1 rounded-full border border-[#C8D8EC] bg-[#EEF3F9] p-1 self-end sm:self-auto shrink-0"
                >
                  {(
                    [
                      {
                        id: 'all' as const,
                        label: 'Semua',
                        count: deceasedAllSummary.totalPatients,
                      },
                      {
                        id: 'ranap' as const,
                        label: 'Ranap',
                        count: deceasedAllSummary.ranapCount,
                      },
                      {
                        id: 'rajal' as const,
                        label: 'Rajal / IGD',
                        count: deceasedAllSummary.rajalCount,
                      },
                    ] as const
                  ).map((opt) => {
                    const active = deceasedFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDeceasedFilter(opt.id)}
                        className={`rounded-full px-3 py-1 text-[11px] font-bold transition-all cursor-pointer tabular-nums ${
                          active
                            ? 'bg-[#02499C] text-white shadow-xs'
                            : 'text-[#395578] hover:bg-white hover:text-[#02499C]'
                        }`}
                      >
                        {opt.label} ({opt.count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {deceasedError && (
                <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {deceasedError}
                </div>
              )}

              <div className="overflow-x-auto">
                <table
                  aria-label={`Laporan Data Pasien Meninggal ${deceasedFilter === 'ranap' ? 'Ranap' : deceasedFilter === 'rajal' ? 'Rajal dan IGD' : 'Ranap, Rajal dan IGD'}`}
                  className="w-full min-w-[920px] border-collapse border border-black table-fixed text-[9.5px] xl:text-[10.5px]"
                >
                  <colgroup>
                    <col className="w-[2.6%]" />
                    <col className="w-[7.6%]" />
                    <col className="w-[4.5%]" />
                    <col className="w-[9.2%]" />
                    <col className="w-[13.5%]" />
                    <col className="w-[6.8%]" />
                    <col className="w-[6.8%]" />
                    <col className="w-[6.2%]" />
                    <col className="w-[7.8%]" />
                    <col className="w-[4.4%]" />
                    <col className="w-[9.6%]" />
                    <col className="w-[8.5%]" />
                    <col className="w-[12.5%]" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th className={thBlue}>NO</th>
                      <th className={thBlue}>NO. RAWAT</th>
                      <th className={thBlue}>NO. RM</th>
                      <th className={thBlue}>NAMA PASIEN</th>
                      <th className={thBlue}>ALAMAT</th>
                      <th className={thBlue}>TANGGAL &amp; JAM MASUK</th>
                      <th className={thBlue}>TANGGAL &amp; JAM KELUAR</th>
                      <th className={thBlue}>JAM MENINGGAL</th>
                      <th className={thBlue}>TOTAL BIAYA</th>
                      <th className={thBlue}>LAMA RAWAT</th>
                      <th className={thBlue}>DIAGNOSA</th>
                      <th className={thBlue}>NAMA DPJP</th>
                      <th className={thBlue}>KETERANGAN</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deceasedLoading && !deceasedPayload ? (
                      <tr>
                        <td
                          colSpan={13}
                          className="border border-black px-4 py-10 text-center text-xs text-[#475569]"
                        >
                          <span className="inline-flex items-center gap-2 font-semibold">
                            <Loader2 className="h-4 w-4 animate-spin text-[#02499C]" />
                            Memuat data pasien meninggal dari SIMRS...
                          </span>
                        </td>
                      </tr>
                    ) : deceasedFilteredRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={13}
                          className="border border-black px-4 py-10 text-center text-xs text-[#64748B]"
                        >
                          Tidak ada data pasien meninggal{' '}
                          {deceasedFilter === 'ranap'
                            ? 'Rawat Inap'
                            : deceasedFilter === 'rajal'
                              ? 'Rawat Jalan / IGD'
                              : 'Ranap / Rajal / IGD'}{' '}
                          pada bulan {MONTH_NAMES_ID[deceasedPeriod.month - 1]}{' '}
                          {deceasedPeriod.year}.
                        </td>
                      </tr>
                    ) : (
                      deceasedFilteredRows.map((row, idx) => {
                        const zebraBg = idx % 2 === 1 ? 'bg-[#F4F8FF]' : 'bg-white';
                        const rowKey = getDeceasedNoteKey(row.layanan, row.noRawat);
                        const hasManualJam = Object.prototype.hasOwnProperty.call(
                          deceasedJamMap,
                          rowKey
                        );
                        const jamMeninggalValue = hasManualJam
                          ? deceasedJamMap[rowKey]
                          : (row.jamMeninggalSimrs ?? '');
                        const noteValue = deceasedKeteranganMap[rowKey] ?? '';
                        const serviceBadgeLabel =
                          row.layanan === 'ranap'
                            ? 'Ranap'
                            : row.isIgd
                              ? 'IGD'
                              : 'Rajal';
                        return (
                          <tr key={`${row.layanan}-${row.noRawat}`} className={zebraBg}>
                            <td className="border border-black px-1 py-1.5 text-center font-mono font-semibold text-black tabular-nums align-middle">
                              {idx + 1}
                            </td>
                            <td className="overflow-hidden border border-black px-1 py-1.5 text-center font-mono text-[9.5px] xl:text-[10.5px] font-bold text-[#02499C] break-words [overflow-wrap:anywhere] align-middle">
                              <div>{renderSlashBreakableText(row.noRawat)}</div>
                              {deceasedFilter === 'all' && (
                                <span
                                  className={`mt-0.5 inline-block rounded px-1.5 py-0.2 text-[8.5px] font-bold uppercase ${
                                    row.layanan === 'ranap'
                                      ? 'bg-[#02499C] text-white'
                                      : row.isIgd
                                        ? 'bg-rose-100 text-rose-900'
                                        : 'bg-[#FDB0DC]/45 text-black'
                                  }`}
                                >
                                  {serviceBadgeLabel}
                                </span>
                              )}
                            </td>
                            <td className="overflow-hidden border border-black px-1 py-1.5 text-center font-mono font-bold text-black tabular-nums break-words [overflow-wrap:anywhere] align-middle">
                              {renderSlashBreakableText(row.noRM)}
                            </td>
                            <td className="overflow-hidden border border-black px-1.5 xl:px-2 py-1.5 text-left font-bold text-black break-words [overflow-wrap:anywhere] align-middle">
                              {row.namaPasien}
                            </td>
                            <td className="overflow-hidden border border-black px-1.5 xl:px-2 py-1.5 text-left text-[9.5px] xl:text-[10.5px] leading-snug text-black break-words [overflow-wrap:anywhere] align-middle">
                              {row.alamat}
                            </td>
                            <td className="border border-black px-1 py-1.5 text-center font-mono text-[9px] xl:text-[10px] text-black tabular-nums align-middle">
                              <div>{row.tglMasuk || '-'}</div>
                              <div className="text-[8.5px] xl:text-[9.5px] text-[#475569]">
                                {row.jamMasuk || '-'}
                              </div>
                            </td>
                            <td className="border border-black px-1 py-1.5 text-center font-mono text-[9px] xl:text-[10px] text-black tabular-nums align-middle">
                              {row.tglKeluar ? (
                                <>
                                  <div>{row.tglKeluar}</div>
                                  <div className="text-[8.5px] xl:text-[9.5px] text-[#475569]">
                                    {row.jamKeluar || '-'}
                                  </div>
                                </>
                              ) : (
                                '-'
                              )}
                            </td>
                            <td className="border border-black p-0 text-center align-middle hover:bg-[#F3F7FF] focus-within:bg-[#E8F0FE]">
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={8}
                                value={jamMeninggalValue}
                                placeholder="HH:MM"
                                aria-label={`Jam meninggal ${row.namaPasien} (${row.noRawat})`}
                                onChange={(e) =>
                                  onUpdateDeceasedJamMeninggal?.(
                                    rowKey,
                                    e.target.value
                                  )
                                }
                                onBlur={() => onFlushManualNotes?.()}
                                className="no-print h-8 w-full bg-transparent px-1 text-center font-mono text-[9.5px] xl:text-[10.5px] font-bold text-black placeholder:font-normal placeholder:text-[#94A3B8] tabular-nums focus:bg-[#E8F0FE] focus:outline-none"
                              />
                              <span className="hidden print:block px-1 py-1.5 text-center font-mono text-[9.5px] xl:text-[10.5px] font-bold text-black tabular-nums">
                                {jamMeninggalValue || '-'}
                              </span>
                            </td>
                            <td className="border border-black px-1.5 py-1.5 text-right font-mono text-[9.5px] xl:text-[10px] font-bold text-black tabular-nums whitespace-nowrap align-middle">
                              {formatRupiahId(row.totalBiaya)}
                            </td>
                            <td className="border border-black px-1 py-1.5 text-center font-mono font-semibold text-black tabular-nums align-middle">
                              {row.layanan === 'ranap' && row.lamaRawat !== null
                                ? `${row.lamaRawat} Hari`
                                : '-'}
                            </td>
                            <td className="overflow-hidden border border-black px-1.5 xl:px-2 py-1.5 text-left text-[9.5px] xl:text-[10.5px] leading-snug text-black break-words [overflow-wrap:anywhere] align-middle">
                              {row.diagnosaKode ? (
                                <>
                                  <div className="font-mono font-bold text-[#02499C]">
                                    {row.diagnosaKode}
                                  </div>
                                  {row.diagnosaNama && (
                                    <div className="text-[9px] xl:text-[10px] text-black">
                                      {row.diagnosaNama}
                                    </div>
                                  )}
                                </>
                              ) : (
                                row.diagnosa || '-'
                              )}
                            </td>
                            <td className="overflow-hidden border border-black px-1.5 xl:px-2 py-1.5 text-left text-[9.5px] xl:text-[10.5px] leading-snug text-black break-words [overflow-wrap:anywhere] align-middle">
                              {row.namaDpjp}
                            </td>
                            <td className="overflow-hidden border border-black p-0 text-left align-middle hover:bg-[#F3F7FF] focus-within:bg-[#E8F0FE]">
                              <div className="relative grid min-h-[30px] w-full items-center">
                                <div
                                  aria-hidden="true"
                                  className="invisible min-h-[30px] whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-1.5 xl:px-2 py-1.5 text-[9.5px] xl:text-[10.5px] leading-snug"
                                >
                                  {noteValue ? `${noteValue} ` : ' '}
                                </div>
                                <textarea
                                  rows={1}
                                  value={noteValue}
                                  placeholder="Isi..."
                                  aria-label={`Keterangan pasien meninggal ${row.namaPasien} (${row.noRawat})`}
                                  onChange={(e) =>
                                    onUpdateDeceasedKeterangan?.(
                                      rowKey,
                                      e.target.value
                                    )
                                  }
                                  onBlur={() => onFlushManualNotes?.()}
                                  className="no-print absolute inset-0 h-full w-full resize-none overflow-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] bg-transparent px-1.5 xl:px-2 py-1.5 text-left text-[9.5px] xl:text-[10.5px] leading-snug text-black placeholder:text-[#94A3B8] focus:bg-[#E8F0FE] focus:outline-none"
                                />
                                <span className="hidden print:block whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-1.5 xl:px-2 py-1.5 text-left text-[9.5px] xl:text-[10.5px] leading-snug text-black">
                                  {noteValue}
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {deceasedFilteredRows.length > 0 && (
                    <tfoot>
                      <tr>
                        <td
                          colSpan={8}
                          className="border border-black bg-[#E5EDF5] px-3 py-1.5 text-center text-[10px] xl:text-[11px] font-extrabold text-black uppercase"
                        >
                          TOTAL KESELURUHAN ({deceasedFilteredSummary.totalPatients}{' '}
                          PASIEN MENINGGAL{' '}
                          {deceasedFilter === 'ranap'
                            ? 'RANAP'
                            : deceasedFilter === 'rajal'
                              ? 'RAJAL / IGD'
                              : 'RANAP & RAJAL / IGD'}
                          )
                        </td>
                        <td className="border border-black bg-[#E5EDF5] px-1.5 py-1.5 text-right font-mono text-[9.5px] xl:text-[10px] font-extrabold text-[#02499C] tabular-nums whitespace-nowrap">
                          {formatRupiahId(deceasedFilteredSummary.totalBiaya)}
                        </td>
                        <td className="border border-black bg-[#E5EDF5] px-1 py-1.5 text-center font-mono text-[10px] xl:text-[11px] font-extrabold text-black tabular-nums whitespace-nowrap">
                          {deceasedFilter !== 'rajal' &&
                          deceasedFilteredSummary.totalLamaRawat > 0
                            ? `${deceasedFilteredSummary.totalLamaRawat} Hari`
                            : '-'}
                        </td>
                        <td colSpan={3} className="border border-black bg-[#E5EDF5] px-2 py-1.5" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
