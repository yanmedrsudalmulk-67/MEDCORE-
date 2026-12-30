'use client';

import React, { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Loader2,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  getRecordDoctorName,
  getRecordUnitName,
  type DoctorMaster,
  type MedicalRecordFile,
  type OptimusBinaryState,
  type OptimusKelengkapan24Row,
  type OptimusRekamMedisBundle,
  type OptimusReviewPulangRow,
  type OptimusReviewRmRow,
  type OptimusTriState,
  type WardMaster,
} from '@/lib/rm-types';
import {
  MONTH_NAMES_ID,
  formatPeriodKey,
  getLocalCurrentMonthYear,
} from '@/lib/rm-calculations';
import {
  OPTIMUS_KELENGKAPAN_24_FIELDS,
  OPTIMUS_REVIEW_PULANG_FIELDS,
  OPTIMUS_REVIEW_RM_FIELDS,
  OPTIMUS_ROOM_OPTIONS,
  computeOptimusAchievement,
  computeOptimusKelengkapan24Total,
  computeOptimusQuantitativeRecap,
  countOptimusColumnStats,
  createEmptyKelengkapan24Row,
  createEmptyReviewPulangRow,
  createEmptyReviewRmRow,
  createStarterOptimusBundle,
  generateOptimusQuantNarrative,
  mapSimrsUnitToOptimusRoom,
  mergeKlpcmIntoOptimusBundle,
  resolveOptimus24RoomName,
  type OptimusFieldDef,
  type OptimusKelengkapan24ColKey,
} from '@/lib/optimus-rm';

interface OptimusQualityViewProps {
  records: MedicalRecordFile[];
  wards: WardMaster[];
  doctors: DoctorMaster[];
  optimusBundles: Record<string, OptimusRekamMedisBundle>;
  onSaveBundle: (
    periodKey: string,
    bundle: OptimusRekamMedisBundle,
    immediate?: boolean
  ) => void;
  onNotify: (message: string) => void;
}

type OptimusTabId =
  | 'review_pulang'
  | 'review_rm'
  | 'rekap_kuantitatif'
  | 'kelengkapan_24jam';

type HeaderToken<K extends string> =
  | { type: 'single'; col: OptimusFieldDef<K> }
  | { type: 'group'; groupName: string; cols: Array<OptimusFieldDef<K>> };

function buildHeaderTokens<K extends string>(
  cols: ReadonlyArray<OptimusFieldDef<K>>
): Array<HeaderToken<K>> {
  const tokens: Array<HeaderToken<K>> = [];
  for (const col of cols) {
    if (col.group) {
      const last = tokens[tokens.length - 1];
      if (last && last.type === 'group' && last.groupName === col.group) {
        last.cols.push(col);
      } else {
        tokens.push({
          type: 'group',
          groupName: col.group,
          cols: [col],
        });
      }
    } else {
      tokens.push({ type: 'single', col });
    }
  }
  return tokens;
}

function resolveOptimusRoomDisplay(
  rawRoom: string,
  options: ReadonlyArray<string>
): string {
  const trimmed = rawRoom.trim();
  if (!trimmed) return '';
  const exact = options.find((o) => o.toLowerCase() === trimmed.toLowerCase());
  return exact ?? trimmed;
}

function OptimusRoomSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (next: string) => void;
  options: ReadonlyArray<string>;
}) {
  const displayValue = resolveOptimusRoomDisplay(value, options);
  const hasValue = Boolean(displayValue);
  return (
    <div className="relative w-full min-h-[32px] flex items-center justify-center cursor-pointer rounded-md hover:bg-[#EAF0F7]/50 focus-within:ring-1 focus-within:ring-[#02499C] transition-colors px-1.5 py-1">
      <span
        className={`block w-full text-center leading-snug select-none pointer-events-none ${
          hasValue
            ? 'text-[11px] font-semibold text-slate-800'
            : 'text-[11px] font-medium text-slate-400'
        }`}
      >
        {hasValue ? displayValue : 'Pilih Ruangan'}
      </span>
      <select
        aria-label="Ruangan"
        value={displayValue}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer appearance-none"
      >
        <option value="" className="text-slate-500 bg-white">
          Pilih Ruangan
        </option>
        {displayValue && !options.includes(displayValue) && (
          <option value={displayValue} className="text-slate-800 bg-white">
            {displayValue}
          </option>
        )}
        {options.map((opt) => (
          <option key={opt} value={opt} className="text-slate-800 bg-white">
            {opt}
          </option>
        ))}
      </select>
    </div>
  );
}

function AutoResizeTextarea({
  id,
  value,
  onChange,
  className,
}: {
  id: string;
  value: string;
  onChange: (nextValue: string) => void;
  className?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const syncHeight = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    syncHeight();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      syncHeight();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [value]);

  return (
    <textarea
      ref={ref}
      id={id}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${className ?? ''} overflow-hidden resize-none`}
    />
  );
}

const SUMMARY_MATRIX_ROWS: Array<{
  label: string;
  field: 'ada' | 'tidakAda' | 'tidakDiperlukan' | 'jumlah';
  rowBg: string;
}> = [
  { label: 'ADA', field: 'ada', rowBg: 'bg-emerald-50/70 text-emerald-900' },
  { label: 'TIDAK ADA', field: 'tidakAda', rowBg: 'bg-rose-50/70 text-rose-900' },
  {
    label: 'TIDAK DIPERLUKAN',
    field: 'tidakDiperlukan',
    rowBg: 'bg-slate-50 text-slate-700',
  },
  {
    label: 'JUMLAH',
    field: 'jumlah',
    rowBg: 'bg-[#EEF3FD] text-[#000000] font-black',
  },
];

function OptimusReviewMatrixTable<
  K extends string,
  Row extends {
    id: string;
    no_rm: string;
    ruangan: string;
    dpjp: string;
    keterangan: string;
  } & Record<K, OptimusTriState>,
>({
  bannerTitle,
  columns,
  rows,
  roomOptions,
  onUpdateField,
  onFillAllOne,
  onDeleteRow,
  onLookupNoRm,
}: {
  bannerTitle: string;
  columns: ReadonlyArray<OptimusFieldDef<K>>;
  rows: ReadonlyArray<Row>;
  roomOptions: ReadonlyArray<string>;
  onUpdateField: (
    rowId: string,
    field: keyof Row | K | 'no_rm' | 'ruangan' | 'dpjp' | 'keterangan',
    value: string
  ) => void;
  onFillAllOne: (rowId: string) => void;
  onDeleteRow: (rowId: string) => void;
  onLookupNoRm: (row: Row) => void;
}) {
  const headerTokens = useMemo(() => buildHeaderTokens(columns), [columns]);

  return (
    <div className="p-4 md:p-5 overflow-x-auto">
      <div className="mb-3 text-center bg-[#F4F7FE] border border-[#D4E0F7] rounded-xl py-2.5 px-4">
        <p className="text-xs md:text-sm font-black text-[#000000] uppercase tracking-wide">
          {bannerTitle}
        </p>
      </div>

      <table className="w-full text-left border-collapse border border-[#B8C9EC] bg-white text-[11px]">
        <thead>
          <tr className="bg-[#02499C] text-white border-b border-[#7093BD]">
            <th
              rowSpan={2}
              className="py-2.5 px-2 font-extrabold text-center w-10 border-r border-[#7093BD]"
            >
              NO
            </th>
            <th
              rowSpan={2}
              className="py-2.5 px-2 font-extrabold text-center min-w-[95px] border-r border-[#7093BD]"
            >
              NO. RM
            </th>
            <th
              rowSpan={2}
              className="py-2.5 px-2 font-extrabold text-center min-w-[105px] border-r border-[#7093BD]"
            >
              RUANGAN
            </th>
            <th
              rowSpan={2}
              className="py-2.5 px-2 font-extrabold text-center min-w-[165px] border-r border-[#7093BD]"
            >
              DPJP
            </th>
            {headerTokens.map((tok, idx) =>
              tok.type === 'single' ? (
                <th
                  key={`h1-${String(tok.col.key)}-${idx}`}
                  rowSpan={2}
                  className="py-2 px-1.5 font-extrabold text-[10px] text-center min-w-[74px] max-w-[105px] border-r border-[#7093BD] leading-tight"
                >
                  {tok.col.label}
                </th>
              ) : (
                <th
                  key={`hg-${tok.groupName}-${idx}`}
                  colSpan={tok.cols.length}
                  className="py-1.5 px-2 font-extrabold text-[10px] text-center border-r border-b border-[#7093BD] bg-[#0B3C9E]"
                >
                  {tok.groupName}
                </th>
              )
            )}
            <th
              rowSpan={2}
              className="py-2.5 px-2 font-extrabold text-center min-w-[125px] border-r border-[#7093BD]"
            >
              KETERANGAN
            </th>
            <th
              rowSpan={2}
              className="py-2.5 px-2 font-extrabold text-center w-16"
            >
              AKSI
            </th>
          </tr>

          <tr className="bg-[#1557D1] text-white border-b border-[#01397A]">
            {headerTokens.map((tok) =>
              tok.type === 'group'
                ? tok.cols.map((subCol) => (
                    <th
                      key={`h2-${String(subCol.key)}`}
                      className="py-1.5 px-1.5 font-extrabold text-[10px] text-center min-w-[74px] max-w-[105px] border-r border-[#346FE0] leading-tight"
                    >
                      {subCol.label}
                    </th>
                  ))
                : null
            )}
          </tr>
        </thead>

        <tbody>
          {SUMMARY_MATRIX_ROWS.map((sumRow) => (
            <tr
              key={sumRow.label}
              className={`border-b border-slate-300 text-[10px] font-extrabold ${sumRow.rowBg}`}
            >
              <td
                colSpan={4}
                className="py-1 px-3 text-right border-r border-slate-300 tracking-wide"
              >
                {sumRow.label}
              </td>
              {columns.map((col) => {
                const stat = countOptimusColumnStats(rows, col.key);
                return (
                  <td
                    key={`sum-${sumRow.label}-${String(col.key)}`}
                    className="py-1 px-1 text-center border-r border-slate-300 tabular-nums"
                  >
                    {stat[sumRow.field]}
                  </td>
                );
              })}
              <td className="py-1 px-2 border-r border-slate-300 text-center">
                -
              </td>
              <td className="py-1 px-2 text-center">-</td>
            </tr>
          ))}

          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length + 6}
                className="py-10 text-center text-gray-400 italic font-semibold"
              >
                Belum ada data. Klik &quot;Tambah Baris&quot;.
              </td>
            </tr>
          ) : (
            rows.map((row, rowIndex) => (
              <tr
                key={`${row.id}-${rowIndex}`}
                className="border-b border-slate-300 hover:bg-[#F3F7FF] transition-colors"
              >
                <td className="py-1.5 px-2 text-center font-bold text-slate-700 border-r border-slate-300 tabular-nums">
                  {rowIndex + 1}
                </td>
                <td className="py-1.5 px-1.5 border-r border-slate-300">
                  <input
                    type="text"
                    placeholder="164042"
                    value={row.no_rm}
                    onChange={(e) =>
                      onUpdateField(row.id, 'no_rm', e.target.value)
                    }
                    onBlur={() => {
                      if (row.no_rm.trim() && (!row.ruangan || !row.dpjp)) {
                        onLookupNoRm(row);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        onLookupNoRm(row);
                      }
                    }}
                    className="w-full bg-transparent outline-none text-[11px] font-bold text-slate-900 text-center tabular-nums"
                  />
                </td>
                <td className="py-1 px-1 border-r border-slate-300">
                  <OptimusRoomSelect
                    value={row.ruangan}
                    options={roomOptions}
                    onChange={(val) => onUpdateField(row.id, 'ruangan', val)}
                  />
                </td>
                <td className="py-1.5 px-1.5 border-r border-slate-300">
                  <input
                    type="text"
                    list="optimus-dpjp-list"
                    placeholder="Nama DPJP"
                    value={row.dpjp}
                    onChange={(e) =>
                      onUpdateField(row.id, 'dpjp', e.target.value)
                    }
                    className="w-full bg-transparent outline-none text-[11px] font-medium text-slate-800"
                  />
                </td>

                {columns.map((col) => {
                  const val = row[col.key];
                  return (
                    <td
                      key={`${row.id}-${String(col.key)}`}
                      className="py-1 px-1 text-center border-r border-slate-300"
                    >
                      <div className="inline-flex rounded border border-slate-200 overflow-hidden bg-slate-50">
                        {(['1', '0', 'TD'] as const).map((choice) => {
                          const selected = val === choice;
                          const activeCls =
                            choice === '1'
                              ? 'bg-[#02499C] text-white'
                              : choice === '0'
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-600 text-white';
                          return (
                            <button
                              key={choice}
                              type="button"
                              onClick={() =>
                                onUpdateField(
                                  row.id,
                                  col.key,
                                  selected ? '' : choice
                                )
                              }
                              title={
                                choice === '1'
                                  ? '1 = Ada / Lengkap'
                                  : choice === '0'
                                  ? '0 = Tidak Ada'
                                  : 'TD = Tidak Diperlukan'
                              }
                              className={`px-1.5 py-0.5 text-[9px] font-black transition-colors cursor-pointer ${
                                selected
                                  ? activeCls
                                  : 'text-slate-500 hover:bg-slate-200'
                              }`}
                            >
                              {choice}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  );
                })}

                <td className="py-1.5 px-1.5 border-r border-slate-300">
                  <input
                    type="text"
                    placeholder="Catatan"
                    value={row.keterangan}
                    onChange={(e) =>
                      onUpdateField(row.id, 'keterangan', e.target.value)
                    }
                    className="w-full bg-transparent outline-none text-[11px] text-slate-700"
                  />
                </td>
                <td className="py-1.5 px-1.5 text-center">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onFillAllOne(row.id)}
                      title="Isi cepat semua = 1"
                      className="text-[#02499C] hover:bg-[#EAF0F7] p-1 rounded transition-colors cursor-pointer"
                    >
                      <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRow(row.id)}
                      title="Hapus Baris"
                      className="text-red-500 hover:bg-red-50 p-1 rounded transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function OptimusQualityView({
  records,
  wards,
  doctors,
  optimusBundles,
  onSaveBundle,
  onNotify,
}: OptimusQualityViewProps) {
  const initialMonthYear = useMemo(() => getLocalCurrentMonthYear(), []);
  const yearOptions = useMemo(() => {
    const y = initialMonthYear.year;
    return [y - 2, y - 1, y, y + 1];
  }, [initialMonthYear.year]);

  const [selectedYear, setSelectedYear] = useState<number>(initialMonthYear.year);
  const [selectedMonth, setSelectedMonth] = useState<number>(
    initialMonthYear.month
  );
  const [activeTab, setActiveTab] = useState<OptimusTabId>('review_pulang');
  const [isPushing, setIsPushing] = useState(false);
  const [isPushModalOpen, setIsPushModalOpen] = useState(false);
  const [pendingDeleteRow, setPendingDeleteRow] = useState<{
    tab: 'review_pulang' | 'review_rm' | 'kelengkapan_24jam';
    id: string;
    label: string;
  } | null>(null);
  const [dismissedKlpcmIds, setDismissedKlpcmIds] = useState<Set<string>>(
    () => new Set()
  );

  useEffect(() => {
    if (!pendingDeleteRow) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setPendingDeleteRow(null);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pendingDeleteRow]);

  const fetchedPeriodsRef = useRef<Set<string>>(new Set());
  const onSaveBundleRef = useRef(onSaveBundle);
  const latestBundlesRef = useRef(optimusBundles);
  const latestRecordsRef = useRef(records);
  const latestWardsRef = useRef(wards);
  const latestDoctorsRef = useRef(doctors);

  useEffect(() => {
    onSaveBundleRef.current = onSaveBundle;
    latestBundlesRef.current = optimusBundles;
    latestRecordsRef.current = records;
    latestWardsRef.current = wards;
    latestDoctorsRef.current = doctors;
  }, [onSaveBundle, optimusBundles, records, wards, doctors]);

  const periodKey = useMemo(
    () => formatPeriodKey(selectedYear, selectedMonth),
    [selectedYear, selectedMonth]
  );

  const monthName = MONTH_NAMES_ID[selectedMonth - 1] ?? 'Desember';
  const periodLabel = `${monthName} ${selectedYear}`;

  const defaultDateForPeriod = useMemo(() => {
    const now = getLocalCurrentMonthYear();
    if (selectedYear === now.year && selectedMonth === now.month) {
      const today = new Date();
      return `${periodKey}-${String(today.getDate()).padStart(2, '0')}`;
    }
    return `${periodKey}-01`;
  }, [periodKey, selectedYear, selectedMonth]);

  // Automatic background pull from OPTIMUS per selected period (no manual pull button needed)
  useEffect(() => {
    if (fetchedPeriodsRef.current.has(periodKey)) return;
    const existing = latestBundlesRef.current[periodKey];
    if (existing?.lastPulledAt) {
      fetchedPeriodsRef.current.add(periodKey);
      return;
    }

    const controller = new AbortController();
    void fetch(`/api/optimus?year=${selectedYear}&month=${selectedMonth}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          json: {
            ok?: boolean;
            found?: boolean;
            bundle?: OptimusRekamMedisBundle | null;
          } | null
        ) => {
          if (controller.signal.aborted) return;
          fetchedPeriodsRef.current.add(periodKey);
          if (json?.ok && json.found && json.bundle) {
            const currentLocal = latestBundlesRef.current[periodKey];
            const merged = mergeKlpcmIntoOptimusBundle(
              currentLocal?.updatedAt ? currentLocal : json.bundle,
              latestRecordsRef.current,
              periodKey,
              {
                wards: latestWardsRef.current,
                doctors: latestDoctorsRef.current,
              }
            );
            onSaveBundleRef.current(
              periodKey,
              {
                ...merged,
                remoteRecordId:
                  json.bundle.remoteRecordId ?? merged.remoteRecordId,
                lastPulledAt: json.bundle.lastPulledAt,
              },
              false
            );
          }
        }
      )
      .catch(() => {
        // Silently keep local KLPCM + SIMRS cache when OPTIMUS unreachable
      });

    return () => {
      controller.abort();
    };
  }, [periodKey, selectedYear, selectedMonth]);

  const baseBundle = useMemo<OptimusRekamMedisBundle>(
    () =>
      optimusBundles[periodKey] ??
      createStarterOptimusBundle(periodKey, defaultDateForPeriod),
    [optimusBundles, periodKey, defaultDateForPeriod]
  );

  // Automatic real-time integration with KLPCM (3 Tupoksi) + SIMRS patient records
  const bundle = useMemo<OptimusRekamMedisBundle>(
    () =>
      mergeKlpcmIntoOptimusBundle(baseBundle, records, periodKey, {
        dismissedIds: dismissedKlpcmIds,
        wards,
        doctors,
      }),
    [baseBundle, records, periodKey, dismissedKlpcmIds, wards, doctors]
  );

  const wardMap = useMemo(() => new Map(wards.map((w) => [w.id, w])), [wards]);
  const doctorMap = useMemo(
    () => new Map(doctors.map((d) => [d.id, d])),
    [doctors]
  );

  const achievement = useMemo(
    () => computeOptimusAchievement(bundle),
    [bundle]
  );

  const quantRecap = useMemo(
    () => computeOptimusQuantitativeRecap(bundle),
    [bundle]
  );

  const autoNarrative = useMemo(
    () => generateOptimusQuantNarrative(quantRecap, periodLabel),
    [quantRecap, periodLabel]
  );

  const formatQuantPctId = (val: number, hasData: boolean) =>
    hasData ? `${val.toFixed(2).replace('.', ',')}%` : '';

  function updateBundle(
    updater: (prev: OptimusRekamMedisBundle) => OptimusRekamMedisBundle,
    immediate = false
  ) {
    const next = {
      ...updater(bundle),
      periodKey,
      updatedAt: new Date().toISOString(),
    };
    onSaveBundle(periodKey, next, immediate);
  }

  async function lookupPatientByNoRm(noRm: string): Promise<{
    noRM: string;
    namaPasien: string;
    ruangan: string;
    dpjp: string;
  } | null> {
    const cleaned = noRm.trim().replace(/^RM-/i, '');
    if (cleaned.length < 3) return null;

    const localMatch = records.find(
      (r) => r.noRM.trim().toUpperCase() === cleaned.toUpperCase()
    );
    if (localMatch) {
      return {
        noRM: localMatch.noRM,
        namaPasien: localMatch.namaPasien,
        ruangan: mapSimrsUnitToOptimusRoom(
          localMatch.ruangId,
          getRecordUnitName(localMatch, wardMap)
        ),
        dpjp: getRecordDoctorName(localMatch, doctorMap),
      };
    }

    try {
      const res = await fetch(
        `/api/simrs/patient?noRM=${encodeURIComponent(cleaned)}`,
        { cache: 'no-store' }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        found?: boolean;
        patient?: {
          noRM: string;
          namaPasien: string;
          ruangId: string;
          unitNama: string;
          namaDokter: string;
        };
      };
      if (data.ok && data.found && data.patient) {
        return {
          noRM: data.patient.noRM,
          namaPasien: data.patient.namaPasien,
          ruangan: mapSimrsUnitToOptimusRoom(
            data.patient.ruangId,
            data.patient.unitNama
          ),
          dpjp: data.patient.namaDokter || '',
        };
      }
    } catch {
      // Offline fallback cleanly handled
    }
    return null;
  }

  async function handleConfirmPushToOptimus() {
    setIsPushing(true);
    try {
      const res = await fetch('/api/optimus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year: selectedYear,
          month: selectedMonth,
          bundle,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        action?: 'update' | 'insert';
        recordId?: string;
        numerator?: number;
        denominator?: number;
        percentage?: number;
        pushedAt?: string;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Gagal mengirim data ke OPTIMUS.');
      }

      updateBundle(
        (prev) => ({
          ...prev,
          remoteRecordId: json.recordId ?? prev.remoteRecordId,
          lastPushedAt: json.pushedAt ?? new Date().toISOString(),
        }),
        true
      );
      setIsPushModalOpen(false);
      onNotify(
        `Berhasil ${
          json.action === 'update' ? 'memperbarui' : 'mengirim'
        } data Mutu RM ${periodLabel} ke OPTIMUS (${json.numerator}/${
          json.denominator
        } = ${json.percentage}%).`
      );
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Gagal mengirim data ke server OPTIMUS.'
      );
    } finally {
      setIsPushing(false);
    }
  }

  function handleAddRowActiveTab() {
    if (activeTab === 'review_pulang') {
      updateBundle((prev) => ({
        ...prev,
        review_pulang: [...prev.review_pulang, createEmptyReviewPulangRow()],
      }));
    } else if (activeTab === 'review_rm') {
      updateBundle((prev) => ({
        ...prev,
        review_rm: [...prev.review_rm, createEmptyReviewRmRow()],
      }));
    } else if (activeTab === 'kelengkapan_24jam') {
      updateBundle((prev) => ({
        ...prev,
        kelengkapan_24jam: [
          ...prev.kelengkapan_24jam,
          createEmptyKelengkapan24Row(defaultDateForPeriod),
        ],
      }));
    }
  }

  function appendIdList(
    prevIds: string[] | undefined,
    id: string
  ): string[] | undefined {
    if (!id) return prevIds;
    if (prevIds?.includes(id)) return prevIds;
    return [...(prevIds ?? []), id];
  }

  function handleUpdatePulangField(
    rowId: string,
    field: string,
    value: string
  ) {
    updateBundle((prev) => ({
      ...prev,
      manualRowIds: appendIdList(prev.manualRowIds, rowId),
      review_pulang: prev.review_pulang.map((r) =>
        r.id === rowId ? { ...r, [field]: value } : r
      ),
    }));
  }

  function handleFillAllPulangOne(rowId: string) {
    updateBundle((prev) => ({
      ...prev,
      manualRowIds: appendIdList(prev.manualRowIds, rowId),
      review_pulang: prev.review_pulang.map((r) => {
        if (r.id !== rowId) return r;
        const next: OptimusReviewPulangRow = { ...r };
        for (const f of OPTIMUS_REVIEW_PULANG_FIELDS) {
          if (!next[f.key]) next[f.key] = '1';
        }
        return next;
      }),
    }));
  }

  async function handleAutoFillPulang(row: OptimusReviewPulangRow) {
    const hit = await lookupPatientByNoRm(row.no_rm);
    if (!hit) return;
    updateBundle((prev) => ({
      ...prev,
      review_pulang: prev.review_pulang.map((r) =>
        r.id === row.id
          ? {
              ...r,
              no_rm: hit.noRM,
              ruangan: r.ruangan || hit.ruangan,
              dpjp: r.dpjp || hit.dpjp,
            }
          : r
      ),
    }));
    onNotify(`Data pasien ${hit.namaPasien} diisi otomatis.`);
  }

  function handleUpdateRmField(rowId: string, field: string, value: string) {
    updateBundle((prev) => ({
      ...prev,
      manualRowIds: appendIdList(prev.manualRowIds, rowId),
      review_rm: prev.review_rm.map((r) => {
        if (r.id !== rowId) return r;
        const next: OptimusReviewRmRow = { ...r, [field]: value };
        if (field === 'pengembalian_24_jam' && value === '1') {
          next.pengembalian_lebih_24_jam = '0';
        } else if (field === 'pengembalian_lebih_24_jam' && value === '1') {
          next.pengembalian_24_jam = '0';
        }
        return next;
      }),
    }));
  }

  function handleFillAllRmOne(rowId: string) {
    updateBundle((prev) => ({
      ...prev,
      manualRowIds: appendIdList(prev.manualRowIds, rowId),
      review_rm: prev.review_rm.map((r) => {
        if (r.id !== rowId) return r;
        const next: OptimusReviewRmRow = { ...r };
        for (const f of OPTIMUS_REVIEW_RM_FIELDS) {
          if (!next[f.key]) {
            next[f.key] = f.key === 'pengembalian_lebih_24_jam' ? '0' : '1';
          }
        }
        return next;
      }),
    }));
  }

  async function handleAutoFillRm(row: OptimusReviewRmRow) {
    const hit = await lookupPatientByNoRm(row.no_rm);
    if (!hit) return;
    updateBundle((prev) => ({
      ...prev,
      review_rm: prev.review_rm.map((r) =>
        r.id === row.id
          ? {
              ...r,
              no_rm: hit.noRM,
              ruangan: r.ruangan || hit.ruangan,
              dpjp: r.dpjp || hit.dpjp,
            }
          : r
      ),
    }));
    onNotify(`Data pasien ${hit.namaPasien} diisi otomatis.`);
  }

  function handleUpdate24Field(
    rowId: string,
    field: keyof OptimusKelengkapan24Row | OptimusKelengkapan24ColKey,
    value: string
  ) {
    updateBundle((prev) => ({
      ...prev,
      manualRowIds: appendIdList(prev.manualRowIds, rowId),
      kelengkapan_24jam: prev.kelengkapan_24jam.map((r) => {
        if (r.id !== rowId) return r;
        const next: OptimusKelengkapan24Row = { ...r, [field]: value };
        if (field === 'c5_kembali_24j' && value === '1') {
          next.c6_kembali_lebih_24j = '0';
        } else if (field === 'c6_kembali_lebih_24j' && value === '1') {
          next.c5_kembali_24j = '0';
        }
        next.total = computeOptimusKelengkapan24Total(next);
        next.keterangan = next.total === 1 ? 'Lengkap' : 'Tidak Lengkap';
        return next;
      }),
    }));
  }

  function handleMark24Complete(rowId: string) {
    updateBundle((prev) => ({
      ...prev,
      manualRowIds: appendIdList(prev.manualRowIds, rowId),
      kelengkapan_24jam: prev.kelengkapan_24jam.map((r) => {
        if (r.id !== rowId) return r;
        const next: OptimusKelengkapan24Row = {
          ...r,
          c1_identitas: '1',
          c2_riwayat: '1',
          c3_resume: '1',
          c4_instruksi: '1',
          c5_kembali_24j: '1',
          c6_kembali_lebih_24j: '0',
          total: 1,
          keterangan: 'Lengkap',
        };
        return next;
      }),
    }));
  }

  function handleConfirmDeleteRow() {
    if (!pendingDeleteRow) return;
    const { tab, id } = pendingDeleteRow;
    if (id.includes('-klpcm-') || id.includes('-simrs-')) {
      setDismissedKlpcmIds((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }
    if (tab === 'review_pulang') {
      updateBundle((prev) => ({
        ...prev,
        dismissedRowIds: appendIdList(prev.dismissedRowIds, id),
        review_pulang: prev.review_pulang.filter((r) => r.id !== id),
      }));
    } else if (tab === 'review_rm') {
      updateBundle((prev) => ({
        ...prev,
        dismissedRowIds: appendIdList(prev.dismissedRowIds, id),
        review_rm: prev.review_rm.filter((r) => r.id !== id),
      }));
    } else {
      handleDelete24Row(id);
    }
    setPendingDeleteRow(null);
  }

  function handleDelete24Row(rowId: string) {
    if (rowId.startsWith('k24-klpcm-') || rowId.includes('-simrs-')) {
      setDismissedKlpcmIds((prev) => {
        const next = new Set(prev);
        next.add(rowId);
        return next;
      });
    }
    updateBundle((prev) => ({
      ...prev,
      dismissedRowIds: appendIdList(prev.dismissedRowIds, rowId),
      kelengkapan_24jam: prev.kelengkapan_24jam.filter((r) => r.id !== rowId),
    }));
  }

  async function handleAutoFill24(row: OptimusKelengkapan24Row) {
    const hit = await lookupPatientByNoRm(row.no_rm);
    if (!hit) return;
    updateBundle((prev) => ({
      ...prev,
      kelengkapan_24jam: prev.kelengkapan_24jam.map((r) =>
        r.id === row.id
          ? {
              ...r,
              no_rm: hit.noRM,
              nama_pasien: r.nama_pasien || hit.namaPasien,
              ruangan: resolveOptimus24RoomName(r) || hit.ruangan,
            }
          : r
      ),
    }));
    onNotify(`Pasien ${hit.namaPasien} diisi otomatis.`);
  }

  const tabs: Array<{ id: OptimusTabId; label: string; count?: number }> = [
    {
      id: 'review_pulang',
      label: '1. Review Ringkasan Pulang',
      count: achievement.filledPulangCount,
    },
    {
      id: 'review_rm',
      label: '2. Review Rekam Medis',
      count: achievement.filledRmCount,
    },
    {
      id: 'rekap_kuantitatif',
      label: '3. Rekapitulasi Kuantitatif',
    },
    {
      id: 'kelengkapan_24jam',
      label: '4. Kelengkapan RM 24 Jam',
      count: achievement.filled24Count,
    },
  ];

  const displayDen = achievement.denominator || 1;
  const displayPctNum =
    achievement.denominator > 0
      ? Number(((achievement.numerator / displayDen) * 100).toFixed(2))
      : 0;
  const capaianStatus: 'Tercapai' | 'Mendekati' | 'Tidak Tercapai' =
    displayPctNum >= 100
      ? 'Tercapai'
      : displayPctNum >= 85
      ? 'Mendekati'
      : 'Tidak Tercapai';

  return (
    <div className="space-y-5 pb-4">
      <datalist id="optimus-dpjp-list">
        {doctors.map((d) => (
          <option key={d.id} value={d.nama} />
        ))}
      </datalist>

      {/* Clean Period & Push Utility Bar (Manual Pull/KLPCM Buttons Removed; Auto-Synced) */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-2xl border border-[#DCE5F7] bg-white/95 px-4 py-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-extrabold text-[#000000]">
            Periode OPTIMUS:
          </span>
          <select
            aria-label="Pilih bulan OPTIMUS"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            className="rounded-xl border border-[#D4E0F7] bg-white px-2.5 py-1.5 text-xs font-bold text-[#000000] focus:outline-none focus:ring-2 focus:ring-[#02499C]"
          >
            {MONTH_NAMES_ID.map((name, idx) => (
              <option key={name} value={idx + 1}>
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label="Pilih tahun OPTIMUS"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="rounded-xl border border-[#D4E0F7] bg-white px-2.5 py-1.5 text-xs font-bold text-[#000000] focus:outline-none focus:ring-2 focus:ring-[#02499C]"
          >
            {yearOptions.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsPushModalOpen(true)}
            className="btn-blue-3d inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-extrabold text-white cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kirim ke OPTIMUS</span>
          </button>
        </div>
      </div>

      {/* Main OPTIMUS Card with MEDCORE Cobalt Blue Theme */}
      <div className="bg-[#f8fafc] border border-white rounded-[28px] overflow-hidden shadow-[8px_8px_20px_rgba(160,175,195,0.2),-8px_-8px_20px_rgba(255,255,255,0.95)]">
        {/* Deep Cobalt Banner Header with Soft Rose CTA */}
        <div className="bg-[#02499C] p-5 flex items-center justify-between flex-wrap gap-3">
          <div>
            <h3 className="font-extrabold text-white tracking-wide text-sm md:text-base">
              Tabel Input Data Kelengkapan Pengisian Rekam Medik Elektronik 24 Jam
              Setelah Selesai Pelayanan
            </h3>
            <p className="text-[11px] font-semibold text-[#FDB0DC]">
              Unit: Rekam Medis • Bulan: {monthName} • Target: 100%
            </p>
          </div>

          {activeTab !== 'rekap_kuantitatif' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAddRowActiveTab}
                className="flex items-center justify-center bg-[#FDB0DC] text-black hover:bg-[#FA9AD1] px-4 py-1.5 rounded-xl text-xs font-black transition-colors cursor-pointer shadow-xs"
              >
                Tambah Baris
              </button>
            </div>
          )}
        </div>

        {/* Browser-Style 4 Tabs */}
        <div className="bg-[#EDF2F7] border-b border-[#C8D6E8] px-4 pt-2.5 flex flex-wrap gap-1.5">
          {tabs.map((tab) => {
            const isTabActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-t-xl text-xs font-extrabold border border-b-0 transition-all flex items-center gap-2 cursor-pointer ${
                  isTabActive
                    ? 'bg-white text-black border-[#C8D6E8] shadow-2xs -mb-px pb-2.5'
                    : 'bg-[#DFE8F2]/80 text-[#4C5570] border-transparent hover:bg-white/80 hover:text-[#02499C]'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                      isTabActive
                        ? 'bg-[#FDB0DC] text-black'
                        : 'bg-white/80 text-[#4C5570]'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* TAB 1: REVIEW RINGKASAN PULANG */}
        {activeTab === 'review_pulang' && (
          <OptimusReviewMatrixTable
            bannerTitle={`CLOSE MEDICAL RECORD REVIEW RINGKASAN PASIEN PULANG ${monthName.toUpperCase()} ${selectedYear}`}
            columns={OPTIMUS_REVIEW_PULANG_FIELDS}
            rows={bundle.review_pulang}
            roomOptions={OPTIMUS_ROOM_OPTIONS}
            onUpdateField={handleUpdatePulangField}
            onFillAllOne={handleFillAllPulangOne}
            onDeleteRow={(rowId) => {
              const target = bundle.review_pulang.find((r) => r.id === rowId);
              setPendingDeleteRow({
                tab: 'review_pulang',
                id: rowId,
                label: target?.no_rm
                  ? `No. RM ${target.no_rm}`
                  : 'baris Review Ringkasan Pulang ini',
              });
            }}
            onLookupNoRm={(row) => void handleAutoFillPulang(row)}
          />
        )}

        {/* TAB 2: REVIEW REKAM MEDIS */}
        {activeTab === 'review_rm' && (
          <OptimusReviewMatrixTable
            bannerTitle={`CLOSE MEDICAL RECORD REVIEW REKAM MEDIS ${monthName.toUpperCase()} ${selectedYear}`}
            columns={OPTIMUS_REVIEW_RM_FIELDS}
            rows={bundle.review_rm}
            roomOptions={OPTIMUS_ROOM_OPTIONS}
            onUpdateField={handleUpdateRmField}
            onFillAllOne={handleFillAllRmOne}
            onDeleteRow={(rowId) => {
              const target = bundle.review_rm.find((r) => r.id === rowId);
              setPendingDeleteRow({
                tab: 'review_rm',
                id: rowId,
                label: target?.no_rm
                  ? `No. RM ${target.no_rm}`
                  : 'baris Review Rekam Medis ini',
              });
            }}
            onLookupNoRm={(row) => void handleAutoFillRm(row)}
          />
        )}

        {/* TAB 3: REKAPITULASI KUANTITATIF */}
        {activeTab === 'rekap_kuantitatif' && (
          <div className="p-4 sm:p-6 space-y-5 overflow-x-auto bg-white">
            {/* 4-line official spreadsheet header */}
            <div className="text-center py-1 space-y-0.5 text-black">
              <p className="text-sm sm:text-base font-black uppercase tracking-wide">
                REKAPITULASI ANALISIS KUANTITATIF
              </p>
              <p className="text-xs sm:text-sm font-extrabold uppercase">
                REKAM MEDIS RAWAT INAP
              </p>
              <p className="text-xs sm:text-sm font-extrabold uppercase">
                RSUD AL MULK KOTA SUKABUMI
              </p>
              <p className="text-xs font-bold uppercase text-[#334155]">
                BULAN {monthName.toUpperCase()} {selectedYear}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Top Left Table (preserved real summary data) */}
              <table className="w-full border-collapse border border-[#B8C9EC] bg-white text-xs">
                <thead>
                  <tr className="bg-[#02499C] text-white border-b border-[#01397A]">
                    <th className="py-2.5 px-2 border-r border-[#7093BD] text-center w-10">
                      NO
                    </th>
                    <th className="py-2.5 px-3 border-r border-[#7093BD] text-left">
                      KRITERIA ANALISA
                    </th>
                    <th className="py-2.5 px-2 border-r border-[#7093BD] text-center">
                      LENGKAP / 24 JAM
                    </th>
                    <th className="py-2.5 px-2 text-center">
                      TIDAK LENGKAP / 24 JAM
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {quantRecap.summaryRows.map((sr) => (
                    <tr key={sr.no} className="border-b border-slate-300">
                      <td className="py-1.5 px-2 text-center border-r border-slate-300 font-bold">
                        {sr.no}.
                      </td>
                      <td className="py-1.5 px-3 border-r border-slate-300 font-bold">
                        {sr.label}
                      </td>
                      <td className="py-1.5 px-2 text-center border-r border-slate-300 font-bold text-[#02499C] tabular-nums">
                        {sr.pctOk.toFixed(2).replace('.', ',')}%
                      </td>
                      <td className="py-1.5 px-2 text-center font-bold text-rose-700 tabular-nums">
                        {sr.pctNo.toFixed(2).replace('.', ',')}%
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-[#EEF3FD] font-black">
                    <td
                      colSpan={2}
                      className="py-1.5 px-3 border-r border-slate-300 text-right text-[#000000]"
                    >
                      AVERAGE
                    </td>
                    <td className="py-1.5 px-2 text-center border-r border-slate-300 text-[#02499C] tabular-nums">
                      {quantRecap.overallAvg.toFixed(2).replace('.', ',')}%
                    </td>
                    <td className="py-1.5 px-2 text-center text-rose-800 tabular-nums">
                      {(100 - quantRecap.overallAvg).toFixed(2).replace('.', ',')}%
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Top Right Table (preserved editable penyediaan RM waktu) */}
              <table className="w-full border-collapse border border-[#B8C9EC] bg-white text-xs">
                <thead>
                  <tr className="bg-[#02499C] text-white border-b border-[#01397A]">
                    <th className="py-2.5 px-2 border-r border-[#7093BD] text-center w-10">
                      NO
                    </th>
                    <th className="py-2.5 px-3 border-r border-[#7093BD] text-left">
                      KRITERIA ANALISA
                    </th>
                    <th className="py-2.5 px-3 text-center">WAKTU (HH:MM:SS)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-slate-300">
                    <td className="py-2 px-2 text-center border-r border-slate-300 font-bold">
                      1.
                    </td>
                    <td className="py-2 px-3 border-r border-slate-300 font-bold">
                      PENYEDIAAN REKAM MEDIS RAWAT JALAN
                    </td>
                    <td className="py-2 px-3 text-center">
                      <input
                        type="text"
                        value={bundle.penyediaan_rm_rajal || '00:02:00'}
                        onChange={(e) =>
                          updateBundle((prev) => ({
                            ...prev,
                            penyediaan_rm_rajal: e.target.value,
                          }))
                        }
                        className="w-28 text-center border border-slate-300 rounded px-2 py-1 font-mono font-bold focus:outline-none focus:ring-1 focus:ring-[#02499C]"
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-2 text-center border-r border-slate-300 font-bold">
                      2.
                    </td>
                    <td className="py-2 px-3 border-r border-slate-300 font-bold">
                      PENYEDIAAN REKAM MEDIS RAWAT INAP
                    </td>
                    <td className="py-2 px-3 text-center">
                      <input
                        type="text"
                        value={bundle.penyediaan_rm_ranap || '00:03:00'}
                        onChange={(e) =>
                          updateBundle((prev) => ({
                            ...prev,
                            penyediaan_rm_ranap: e.target.value,
                          }))
                        }
                        className="w-28 text-center border border-slate-300 rounded px-2 py-1 font-mono font-bold focus:outline-none focus:ring-1 focus:ring-[#02499C]"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Excel-styled Quantitative Criteria Breakdown Table */}
            <table className="w-full min-w-[760px] border-collapse border border-black bg-white text-xs text-black">
              <thead>
                <tr className="bg-white font-black">
                  <th
                    rowSpan={3}
                    className="border border-black py-2 px-2 text-center w-12 align-middle"
                  >
                    NO
                  </th>
                  <th
                    rowSpan={3}
                    className="border border-black py-2 px-3 text-center align-middle"
                  >
                    KRITERIA ANALISA
                  </th>
                  <th
                    colSpan={5}
                    className="border border-black py-1.5 px-2 text-center uppercase"
                  >
                    KELENGKAPAN
                  </th>
                </tr>
                <tr className="bg-white font-black">
                  <th
                    rowSpan={2}
                    className="border border-black py-1.5 px-2 text-center w-20 align-middle"
                  >
                    ADA
                  </th>
                  <th
                    rowSpan={2}
                    className="border border-black py-1.5 px-2 text-center w-24 align-middle"
                  >
                    TIDAK ADA
                  </th>
                  <th
                    rowSpan={2}
                    className="border border-black py-1.5 px-2 text-center w-24 align-middle"
                  >
                    JUMLAH
                  </th>
                  <th
                    colSpan={2}
                    className="border border-black py-1 px-2 text-center uppercase"
                  >
                    PERSENTASE %
                  </th>
                </tr>
                <tr className="bg-white font-bold">
                  <th className="border border-black py-1 px-2 text-center w-24">
                    Lengkap
                  </th>
                  <th className="border border-black py-1 px-2 text-center w-28">
                    Tidak lengkap
                  </th>
                </tr>
              </thead>
              <tbody>
                {/* A. Kelengkapan Pengisian RME 1x24 jam (Green #92D050) */}
                <tr className="bg-[#92D050] font-bold text-black">
                  <td className="border border-black py-1.5 px-2 text-center font-black">
                    A.
                  </td>
                  <td className="border border-black py-1.5 px-3 font-black">
                    Kelengkapan Pengisian RME 1x24 jam
                  </td>
                  <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                    {quantRecap.rm1x24.ada}
                  </td>
                  <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                    {quantRecap.rm1x24.tidakAda}
                  </td>
                  <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                    {quantRecap.rm1x24.jumlah}
                  </td>
                  <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                    {formatQuantPctId(
                      quantRecap.rm1x24.pctOk,
                      quantRecap.rm1x24.jumlah > 0
                    )}
                  </td>
                  <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                    {formatQuantPctId(
                      quantRecap.rm1x24.pctNo,
                      quantRecap.rm1x24.jumlah > 0
                    )}
                  </td>
                </tr>
                <tr className="bg-white font-black">
                  <td
                    colSpan={5}
                    className="border border-black py-1.5 px-3 italic"
                  >
                    AVERAGE (Kelengkapan Pengisian RME 1x24 jam)
                  </td>
                  <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                    {formatQuantPctId(
                      quantRecap.rm1x24.pctOk,
                      quantRecap.rm1x24.jumlah > 0
                    )}
                  </td>
                  <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                    {formatQuantPctId(
                      quantRecap.rm1x24.pctNo,
                      quantRecap.rm1x24.jumlah > 0
                    )}
                  </td>
                </tr>

                {/* Spacer */}
                <tr aria-hidden="true">
                  <td colSpan={7} className="h-2.5 border-x border-black bg-white" />
                </tr>

                {/* B. Identitas Pasien (Gold #FFC000) */}
                <tr className="bg-[#FFC000] font-black text-black">
                  <td className="border border-black py-1.5 px-2 text-center">B.</td>
                  <td className="border border-black py-1.5 px-3">
                    Identitas Pasien
                  </td>
                  <td className="border border-black py-1.5 px-2" />
                  <td className="border border-black py-1.5 px-2" />
                  <td className="border border-black py-1.5 px-2" />
                  <td className="border border-black py-1.5 px-2" />
                  <td className="border border-black py-1.5 px-2" />
                </tr>
                {quantRecap.identitasItems.map((item, itemIdx) => (
                  <tr key={`id-${item.no}`} className="bg-white">
                    <td className="border border-black py-1 px-2 text-center font-semibold">
                      {itemIdx + 1}.
                    </td>
                    <td className="border border-black py-1 px-3">
                      {item.label}
                    </td>
                    <td className="border border-black py-1 px-2 text-center font-bold tabular-nums">
                      {item.stat.ada}
                    </td>
                    <td className="border border-black py-1 px-2 text-center font-bold tabular-nums">
                      {item.stat.tidakAda}
                    </td>
                    <td className="border border-black py-1 px-2 text-center font-bold tabular-nums">
                      {item.stat.jumlah}
                    </td>
                    <td className="border border-black py-1 px-2 text-center tabular-nums">
                      {formatQuantPctId(item.stat.pctOk, item.stat.jumlah > 0)}
                    </td>
                    <td className="border border-black py-1 px-2 text-center tabular-nums">
                      {formatQuantPctId(item.stat.pctNo, item.stat.jumlah > 0)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-white font-black">
                  <td
                    colSpan={5}
                    className="border border-black py-1.5 px-3 italic"
                  >
                    AVERAGE (Identitas Pasien)
                  </td>
                  <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                    {formatQuantPctId(
                      quantRecap.avgIdentitas,
                      quantRecap.hasIdentitasData
                    )}
                  </td>
                  <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                    {formatQuantPctId(
                      100 - quantRecap.avgIdentitas,
                      quantRecap.hasIdentitasData
                    )}
                  </td>
                </tr>

                {/* Grouped Sections C, D, Total Average, E, F, G */}
                {quantRecap.sections.map((sec, secIdx) => {
                  const styleConfigs = [
                    {
                      badgeNo: 'C.',
                      label: 'Anamnesis Dan Resume',
                      headerCls: 'bg-[#B4C6E7] text-black',
                      stripeCls: 'bg-[#D9E1F2]',
                      avgLabel: 'AVERAGE (Anamnesis Dan Resume)',
                    },
                    {
                      badgeNo: 'D.',
                      label: 'Rencana Asuhan, Pelaksanaan Asuhan, Tindak Lanjut',
                      headerCls: 'bg-[#E6B8B7] text-black',
                      stripeCls: 'bg-[#F2DCDB]',
                      avgLabel: 'AVERAGE',
                    },
                    {
                      badgeNo: 'E.',
                      label: 'Informed Consent',
                      headerCls: 'bg-[#B1A0C7] text-black italic',
                      stripeCls: 'bg-[#E4DFEC]',
                      avgLabel: 'AVERAGE (Informed Consent)',
                    },
                    {
                      badgeNo: 'F.',
                      label: 'General Consent',
                      headerCls: 'bg-[#F79646] text-black italic',
                      stripeCls: 'bg-[#FCD5B4]',
                      avgLabel: 'AVERAGE (General Consent)',
                    },
                    {
                      badgeNo: 'G.',
                      label: 'Pengkajian Keperawatan',
                      headerCls: 'bg-[#DC2626] text-white',
                      stripeCls: 'bg-white',
                      avgLabel: 'AVERAGE (Pengkajian Keperawatan)',
                    },
                  ];
                  const cfg = styleConfigs[secIdx] ?? styleConfigs[0];
                  const hasSecData = sec.items.some((i) => i.stat.jumlah > 0);

                  return (
                    <Fragment key={sec.title}>
                      <tr aria-hidden="true">
                        <td
                          colSpan={7}
                          className="h-2.5 border-x border-black bg-white"
                        />
                      </tr>

                      <tr className={`${cfg.headerCls} font-black`}>
                        <td className="border border-black py-1.5 px-2 text-center not-italic">
                          {cfg.badgeNo}
                        </td>
                        <td className="border border-black py-1.5 px-3">
                          {cfg.label}
                        </td>
                        <td className="border border-black py-1.5 px-2" />
                        <td className="border border-black py-1.5 px-2" />
                        <td className="border border-black py-1.5 px-2" />
                        <td className="border border-black py-1.5 px-2" />
                        <td className="border border-black py-1.5 px-2" />
                      </tr>

                      {sec.items.map((item, itemIdx) => {
                        const rowBg =
                          itemIdx % 2 === 1 ? cfg.stripeCls : 'bg-white';
                        return (
                          <tr key={`${sec.title}-${item.no}`} className={rowBg}>
                            <td className="border border-black py-1 px-2 text-center font-bold">
                              {itemIdx + 1}.
                            </td>
                            <td className="border border-black py-1 px-3">
                              {item.label}
                            </td>
                            <td className="border border-black py-1 px-2 text-center font-bold tabular-nums">
                              {item.stat.ada}
                            </td>
                            <td className="border border-black py-1 px-2 text-center font-bold tabular-nums">
                              {item.stat.tidakAda}
                            </td>
                            <td className="border border-black py-1 px-2 text-center font-bold tabular-nums">
                              {item.stat.jumlah}
                            </td>
                            <td className="border border-black py-1 px-2 text-center tabular-nums">
                              {formatQuantPctId(
                                item.stat.pctOk,
                                item.stat.jumlah > 0
                              )}
                            </td>
                            <td className="border border-black py-1 px-2 text-center tabular-nums">
                              {formatQuantPctId(
                                item.stat.pctNo,
                                item.stat.jumlah > 0
                              )}
                            </td>
                          </tr>
                        );
                      })}

                      <tr className="bg-white font-black">
                        <td
                          colSpan={5}
                          className="border border-black py-1.5 px-3 italic"
                        >
                          {cfg.avgLabel}
                        </td>
                        <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                          {formatQuantPctId(sec.avg, hasSecData)}
                        </td>
                        <td className="border border-black py-1.5 px-2 text-center tabular-nums">
                          {formatQuantPctId(100 - sec.avg, hasSecData)}
                        </td>
                      </tr>

                      {/* Total Average row directly after section 4 (Rencana Asuhan) matching reference Image 2 */}
                      {secIdx === 1 && (
                        <tr className="bg-[#F8FAFC] font-black text-black border-y-2 border-black">
                          <td
                            colSpan={5}
                            className="border border-black py-2 px-3 italic uppercase"
                          >
                            Total Average (KELENGKAPAN PENGISIAN REKAM MEDIS)
                          </td>
                          <td className="border border-black py-2 px-2 text-center tabular-nums">
                            {formatQuantPctId(
                              quantRecap.totalCoreAvg,
                              quantRecap.hasTotalCoreAvg
                            )}
                          </td>
                          <td className="border border-black py-2 px-2 text-center tabular-nums">
                            {formatQuantPctId(
                              quantRecap.totalCoreNoAvg,
                              quantRecap.hasTotalCoreAvg
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>

            {/* Hasil Analisis, Rekomendasi & Tindak Lanjut Otomatis (sesuai regulasi RM) */}
            <div className="w-full min-w-[760px] border border-black bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black bg-[#F8FAFC] px-3 py-2">
                <div>
                  <p className="text-xs font-black uppercase text-black">
                    Hasil Analisis, Rekomendasi &amp; Tindak Lanjut
                  </p>
                  <p className="text-[10px] text-[#475569]">
                    Narasi otomatis berbasis regulasi: Permenkes RI No. 24 Tahun
                    2022 · Kepmenkes No. 129/Menkes/SK/II/2008 (SPM RS) ·
                    STARKES MRMIK
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateBundle(
                      (prev) => ({
                        ...prev,
                        hasil_analisis: '',
                        rekomendasi: undefined,
                        tindak_lanjut: undefined,
                      }),
                      true
                    )
                  }
                  className="no-print inline-flex items-center gap-1 rounded-full border border-[#B8C9EC] bg-white px-3 py-1 text-[11px] font-bold text-[#02499C] hover:bg-[#EEF4FF] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Reset Narasi Otomatis</span>
                </button>
              </div>

              <div className="divide-y divide-black">
                <div className="p-3 space-y-1.5">
                  <label
                    htmlFor="optimus-hasil-analisis"
                    className="block text-xs font-bold text-black"
                  >
                    Hasil Analisis
                  </label>
                  <AutoResizeTextarea
                    id="optimus-hasil-analisis"
                    value={bundle.hasil_analisis || autoNarrative.hasilAnalisis}
                    onChange={(nextVal) =>
                      updateBundle((prev) => ({
                        ...prev,
                        hasil_analisis: nextVal,
                      }))
                    }
                    className="w-full rounded border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-black outline-none focus:border-[#02499C]"
                  />
                </div>

                <div className="p-3 space-y-1.5">
                  <label
                    htmlFor="optimus-rekomendasi"
                    className="block text-xs font-bold text-black"
                  >
                    Rekomendasi
                  </label>
                  <AutoResizeTextarea
                    id="optimus-rekomendasi"
                    value={bundle.rekomendasi ?? autoNarrative.rekomendasi}
                    onChange={(nextVal) =>
                      updateBundle((prev) => ({
                        ...prev,
                        rekomendasi: nextVal,
                      }))
                    }
                    className="w-full rounded border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-black outline-none focus:border-[#02499C]"
                  />
                </div>

                <div className="p-3 space-y-1.5">
                  <label
                    htmlFor="optimus-tindak-lanjut"
                    className="block text-xs font-bold text-black"
                  >
                    Tindak Lanjut
                  </label>
                  <AutoResizeTextarea
                    id="optimus-tindak-lanjut"
                    value={bundle.tindak_lanjut ?? autoNarrative.tindakLanjut}
                    onChange={(nextVal) =>
                      updateBundle((prev) => ({
                        ...prev,
                        tindak_lanjut: nextVal,
                      }))
                    }
                    className="w-full rounded border border-slate-300 bg-white p-2.5 text-xs leading-relaxed text-black outline-none focus:border-[#02499C]"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: KELENGKAPAN RM 24 JAM */}
        {activeTab === 'kelengkapan_24jam' && (
          <div className="p-5 space-y-5 overflow-x-auto">
            <div className="text-center bg-[#F4F7FE] border border-[#D4E0F7] rounded-xl py-3 px-4">
              <p className="text-xs md:text-sm font-black text-[#000000] uppercase">
                KELENGKAPAN PENGISIAN REKAM MEDIS 24 JAM SETELAH SELESAI PELAYANAN
              </p>
              <p className="text-xs font-bold text-[#4C5570] uppercase">
                UOBK RSUD AL-MULK KOTA SUKABUMI • BULAN{' '}
                {monthName.toUpperCase()} TAHUN {selectedYear}
              </p>
            </div>

            <div className="flex flex-col xl:flex-row gap-5 items-start">
              <div className="flex-1 w-full overflow-x-auto">
                <table className="w-full text-left border-collapse border border-[#B8C9EC] bg-white text-xs min-w-[960px]">
                  <thead>
                    <tr className="bg-[#02499C] text-white border-b border-[#7093BD]">
                      <th
                        rowSpan={2}
                        className="py-2.5 px-2 font-extrabold text-center w-10 border-r border-[#7093BD]"
                      >
                        NO
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-2 font-extrabold text-center w-32 border-r border-[#7093BD]"
                      >
                        TANGGAL
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-3 font-extrabold text-center min-w-[180px] border-r border-[#7093BD]"
                      >
                        NAMA PASIEN
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-2 font-extrabold text-center w-24 border-r border-[#7093BD]"
                      >
                        NO.RM
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-2 font-extrabold text-center min-w-[130px] border-r border-[#7093BD]"
                      >
                        NAMA RUANGAN
                      </th>
                      <th
                        colSpan={6}
                        className="py-1.5 px-2 font-extrabold text-center border-r border-b border-[#7093BD] bg-[#0B3C9E]"
                      >
                        KELENGKAPAN REKAM MEDIS
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-2 font-extrabold text-center min-w-[120px] border-r border-[#7093BD]"
                      >
                        KETERANGAN
                      </th>
                      <th
                        rowSpan={2}
                        className="py-2.5 px-2 font-extrabold text-center w-16"
                      >
                        AKSI
                      </th>
                    </tr>
                    <tr className="bg-[#1557D1] text-white border-b border-[#01397A]">
                      {['1', '2', '3', '4', '5', '6'].map((lbl) => (
                        <th
                          key={lbl}
                          className="py-1.5 px-2 font-extrabold text-center w-14 border-r border-[#346FE0]"
                        >
                          {lbl}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody>
                    {bundle.kelengkapan_24jam.length === 0 ? (
                      <tr>
                        <td
                          colSpan={13}
                          className="py-10 text-center text-gray-400 italic font-semibold"
                        >
                          Belum ada data pasien. Klik &quot;Tambah Baris&quot;.
                        </td>
                      </tr>
                    ) : (
                      bundle.kelengkapan_24jam.map((row, rowIdx) => {
                        const totalVal = computeOptimusKelengkapan24Total(row);
                        const roomDisplay = resolveOptimus24RoomName(row);
                        const hasAnyData = Boolean(
                          row.no_rm.trim() ||
                            row.nama_pasien.trim() ||
                            row.c1_identitas ||
                            row.c2_riwayat ||
                            row.c3_resume ||
                            row.c4_instruksi ||
                            row.c5_kembali_24j ||
                            row.c6_kembali_lebih_24j
                        );
                        return (
                          <tr
                            key={`${row.id}-${rowIdx}`}
                            className="border-b border-slate-300 hover:bg-[#F3F7FF]"
                          >
                            <td className="py-1.5 px-2 text-center font-bold border-r border-slate-300 tabular-nums">
                              {rowIdx + 1}
                            </td>
                            <td className="py-1.5 px-1.5 border-r border-slate-300">
                              <input
                                type="date"
                                value={row.tanggal}
                                onChange={(e) =>
                                  handleUpdate24Field(
                                    row.id,
                                    'tanggal',
                                    e.target.value
                                  )
                                }
                                className="w-full bg-transparent outline-none text-xs font-semibold text-slate-800 text-center"
                              />
                            </td>
                            <td className="py-1.5 px-2 border-r border-slate-300">
                              <input
                                type="text"
                                placeholder="Nama Pasien"
                                value={row.nama_pasien}
                                onChange={(e) =>
                                  handleUpdate24Field(
                                    row.id,
                                    'nama_pasien',
                                    e.target.value
                                  )
                                }
                                className="w-full bg-transparent outline-none text-xs font-bold text-slate-900 uppercase placeholder:normal-case placeholder:font-normal"
                              />
                            </td>
                            <td className="py-1.5 px-2 border-r border-slate-300">
                              <input
                                type="text"
                                placeholder="164042"
                                value={row.no_rm}
                                onChange={(e) =>
                                  handleUpdate24Field(
                                    row.id,
                                    'no_rm',
                                    e.target.value
                                  )
                                }
                                onBlur={() => {
                                  if (row.no_rm.trim() && !row.nama_pasien) {
                                    void handleAutoFill24(row);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleAutoFill24(row);
                                  }
                                }}
                                className="w-full bg-transparent outline-none text-xs font-semibold text-slate-800 text-center tabular-nums"
                              />
                            </td>
                            <td className="py-1 px-1.5 border-r border-slate-300">
                              <OptimusRoomSelect
                                value={roomDisplay}
                                options={OPTIMUS_ROOM_OPTIONS}
                                onChange={(val) =>
                                  handleUpdate24Field(row.id, 'ruangan', val)
                                }
                              />
                            </td>

                            {OPTIMUS_KELENGKAPAN_24_FIELDS.map((col) => {
                              const currentVal = row[col.key];
                              return (
                                <td
                                  key={col.key}
                                  className="py-1 px-1 text-center border-r border-slate-300"
                                >
                                  <div className="inline-flex rounded border border-slate-200 overflow-hidden bg-slate-50">
                                    {(['1', '0'] as const).map((choice) => {
                                      const selected = currentVal === choice;
                                      const activeCls =
                                        choice === '1'
                                          ? col.key === 'c6_kembali_lebih_24j'
                                            ? 'bg-rose-600 text-white'
                                            : 'bg-[#02499C] text-white'
                                          : 'bg-slate-600 text-white';
                                      return (
                                        <button
                                          key={choice}
                                          type="button"
                                          onClick={() =>
                                            handleUpdate24Field(
                                              row.id,
                                              col.key,
                                              selected
                                                ? ''
                                                : (choice as OptimusBinaryState)
                                            )
                                          }
                                          className={`px-1.5 py-0.5 text-[10px] font-black transition-colors cursor-pointer ${
                                            selected
                                              ? activeCls
                                              : 'text-slate-500 hover:bg-slate-200'
                                          }`}
                                        >
                                          {choice}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </td>
                              );
                            })}

                            <td className="py-1.5 px-2 text-center border-r border-slate-300">
                              {!hasAnyData ? (
                                <span className="text-xs font-semibold text-slate-400">
                                  —
                                </span>
                              ) : (
                                <span
                                  className={`inline-flex items-center justify-center whitespace-nowrap rounded-md px-2.5 py-0.5 text-[11px] font-bold ${
                                    totalVal === 1
                                      ? 'bg-[#EAF0F7] text-[#02499C] border border-[#BFD6F0]'
                                      : 'bg-rose-100 text-rose-800 border border-rose-200'
                                  }`}
                                >
                                  {totalVal === 1 ? 'Lengkap' : 'Tidak Lengkap'}
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-1.5 text-center">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleMark24Complete(row.id)}
                                  title="Lengkap <= 24 Jam"
                                  className="text-[#02499C] hover:bg-[#EAF0F7] p-1 rounded cursor-pointer"
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingDeleteRow({
                                      tab: 'kelengkapan_24jam',
                                      id: row.id,
                                      label:
                                        row.nama_pasien || row.no_rm
                                          ? `${row.no_rm || '-'} · ${row.nama_pasien || 'Pasien'}`
                                          : 'baris Kelengkapan 24 Jam ini',
                                    })
                                  }
                                  title="Hapus Baris"
                                  className="text-red-500 hover:bg-red-50 p-1 rounded cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}

                    <tr className="bg-[#EEF3FD] font-black border-t-2 border-[#B8C9EC]">
                      <td
                        colSpan={11}
                        className="py-2 px-3 text-right border-r border-[#B8C9EC] text-[#000000]"
                      >
                        TOTAL LENGKAP ≤ 24 JAM
                      </td>
                      <td className="py-2 px-2 text-center border-r border-[#B8C9EC] text-[#02499C] whitespace-nowrap tabular-nums">
                        {
                          bundle.kelengkapan_24jam.filter(
                            (r) => computeOptimusKelengkapan24Total(r) === 1
                          ).length
                        }{' '}
                        Lengkap
                      </td>
                      <td className="py-2 px-2 text-center text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        / {bundle.kelengkapan_24jam.length} Pasien
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Right Legend Box */}
              <div className="w-full xl:w-72 shrink-0 bg-white border border-[#B8C9EC] rounded-xl p-4 space-y-2 text-xs">
                <p className="font-black text-[#000000] uppercase border-b border-slate-200 pb-1.5">
                  Keterangan Kolom (1 – 6)
                </p>
                <ol className="space-y-1 text-slate-700 font-semibold list-decimal list-inside">
                  <li>Identitas Pasien</li>
                  <li>Riwayat Keluar Masuk</li>
                  <li>Resume</li>
                  <li>Instruksi Dokter</li>
                  <li>Kembali dalam waktu 24 jam</li>
                  <li>Kembali lebih dari 24 jam</li>
                </ol>
                <div className="pt-2 border-t border-slate-200 space-y-1 text-[11px]">
                  <p className="font-bold text-slate-800">
                    Numerator:{' '}
                    <span className="font-black text-[#02499C]">
                      {achievement.numerator}
                    </span>
                  </p>
                  <p className="font-bold text-slate-800">
                    Denomerator:{' '}
                    <span className="font-black">
                      {achievement.filled24Count}
                    </span>
                  </p>
                  <p className="font-bold text-slate-800">
                    Standar:{' '}
                    <span className="font-black text-[#02499C]">100% (1)</span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Persentase Capaian Card */}
      <div className="bg-[#f4f7f9] border border-white rounded-[28px] shadow-[10px_10px_25px_rgba(160,175,195,0.22),-10px_-10px_25px_rgba(255,255,255,0.95)] p-6 md:p-8 flex flex-col items-center justify-center gap-4 w-full">
        <span className="text-sm md:text-base font-semibold text-gray-500 tracking-wide">
          Persentase Capaian
        </span>

        <div className="flex flex-wrap items-center justify-center gap-3 md:gap-4">
          <div className="bg-white/90 border border-slate-200/80 rounded-2xl px-5 py-2.5 flex items-center gap-2.5 shadow-2xs">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Numerator:
            </span>
            <span className="text-lg md:text-xl font-black text-[#02499C] tabular-nums">
              {achievement.numerator}
            </span>
          </div>
          <span className="text-slate-300 font-black text-xl select-none">
            /
          </span>
          <div className="bg-white/90 border border-slate-200/80 rounded-2xl px-5 py-2.5 flex items-center gap-2.5 shadow-2xs">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Denumerator:
            </span>
            <span className="text-lg md:text-xl font-black text-slate-800 tabular-nums">
              {displayDen}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-center gap-5 mt-1">
          <span
            className={`text-[60px] md:text-[72px] font-bold leading-none tracking-tight transition-all duration-500 drop-shadow-[0_4px_8px_rgba(0,0,0,0.15)] ${
              capaianStatus === 'Tercapai'
                ? 'text-[#02499C]'
                : capaianStatus === 'Mendekati'
                ? 'text-amber-500'
                : 'text-red-500'
            }`}
          >
            {displayPctNum}%
          </span>

          <span
            className={`px-6 py-2.5 rounded-full text-sm md:text-base font-bold shadow-[inset_1px_1px_3px_rgba(0,0,0,0.06),2px_2px_6px_rgba(160,175,195,0.2)] transition-colors duration-500 ${
              capaianStatus === 'Tercapai'
                ? 'bg-[#EAF0F7] text-[#02499C] border border-[#C8D9FA]'
                : capaianStatus === 'Mendekati'
                ? 'bg-amber-50 text-amber-600 border border-amber-100/50'
                : 'bg-red-50 text-red-600 border border-red-100/50'
            }`}
          >
            {capaianStatus === 'Mendekati' ? 'Mendekati Target' : capaianStatus}
          </span>
        </div>
      </div>

      {/* Modal Konfirmasi Hapus Baris OPTIMUS (Ya / Tidak) */}
      {pendingDeleteRow && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-optimus-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          onClick={() => setPendingDeleteRow(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#E6E9F5] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="confirm-delete-optimus-title"
              className="font-heading text-sm font-bold text-[#171928]"
            >
              Konfirmasi Hapus Baris OPTIMUS
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#555B75]">
              Apakah Anda yakin ingin menghapus data{' '}
              <span className="font-bold text-[#171928]">
                {pendingDeleteRow.label}
              </span>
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
                onClick={handleConfirmDeleteRow}
                className="rounded-full bg-red-600 px-5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 transition-colors cursor-pointer"
              >
                Ya
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal Before Pushing to Live OPTIMUS Server */}
      {isPushModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="optimus-push-modal-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/45 p-4 backdrop-blur-xs"
        >
          <div className="bg-white border border-slate-200 w-full max-w-md rounded-[26px] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EAF0F7] text-[#02499C]">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h3
                    id="optimus-push-modal-title"
                    className="font-heading text-base font-bold text-[#000000]"
                  >
                    Konfirmasi Kirim ke OPTIMUS
                  </h3>
                  <p className="text-xs text-slate-500">
                    {bundle.remoteRecordId
                      ? 'Perbarui data bulan ini di server OPTIMUS'
                      : 'Simpan data baru bulan ini ke server OPTIMUS'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isPushing && setIsPushModalOpen(false)}
                className="rounded-full p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup dialog konfirmasi"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#F4F7FE] border border-[#D4E0F7] p-3.5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Unit / Indikator</span>
                <span className="font-bold text-[#000000]">
                  Rekam Medis (IMP-Unit)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Periode Data</span>
                <span className="font-bold text-[#000000]">{periodLabel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Numerator / Denominator</span>
                <span className="font-bold text-[#02499C]">
                  {achievement.numerator} / {achievement.denominator}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Persentase Capaian</span>
                <span className="font-extrabold text-[#02499C]">
                  {achievement.percentage}% (Target 100%)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Baris Terisi</span>
                <span className="font-semibold text-[#000000]">
                  Pulang: {achievement.filledPulangCount} • RM:{' '}
                  {achievement.filledRmCount} • 24j: {achievement.filled24Count}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsPushModalOpen(false)}
                disabled={isPushing}
                className="rounded-full bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmPushToOptimus()}
                disabled={isPushing}
                className="btn-blue-3d inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold text-white disabled:opacity-60 cursor-pointer"
              >
                {isPushing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isPushing ? 'Mengirim...' : 'Ya, Kirim ke OPTIMUS'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
