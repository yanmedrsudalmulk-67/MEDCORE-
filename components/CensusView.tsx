'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  CENSUS_WARD_GROUPS,
  SIMRS_JAMINAN_OPTIONS,
  getCensusPaymentRecapBucket,
  mapPaymentLabelToSimrsKdPj,
  normalizeCensusPaymentLabel,
  type CensusClass,
  type CensusDipindahkanPatientRow,
  type CensusDischargeWay,
  type CensusKeluarPatientRow,
  type CensusMasukPatientRow,
  type CensusMeninggalPatientRow,
  type CensusPayment,
  type CensusSheetSectionKey,
  type DailyCensusSheet,
  type SimrsPendingMutation,
  type WardMaster,
} from '@/lib/rm-types';
import {
  calculateCensusSheetSummary,
  formatIndonesianDate,
  getLocalCurrentMonthYear,
  getLocalTodayIso,
  MONTH_NAMES_ID,
  MONTH_SHORT_NAMES_ID,
} from '@/lib/rm-calculations';

function formatPatientNameWithAge(
  namaPasien: string,
  umur: number | ''
): string {
  const cleanName = namaPasien.trim();
  if (!cleanName) return umur !== '' ? `(${umur} th)` : '';
  return umur !== '' ? `${cleanName} (${umur} th)` : cleanName;
}

function parsePatientNameAndAgeInput(raw: string): {
  namaPasien: string;
  umur: number | '';
} {
  const upper = raw.toUpperCase();
  const closedMatch = upper.match(
    /^(.*?)\s*\(\s*(\d{1,3})\s*(?:TH|TAHUN)?\s*\)\s*$/
  );
  if (closedMatch) {
    return {
      namaPasien: closedMatch[1].trim(),
      umur: Number(closedMatch[2]),
    };
  }
  const openMatch = upper.match(
    /^(.*?)\s*\(\s*(\d{1,3})\s*(?:TH|TAHUN)?\s*$/
  );
  if (openMatch) {
    return {
      namaPasien: openMatch[1].trim(),
      umur: Number(openMatch[2]),
    };
  }
  return {
    namaPasien: upper,
    umur: '',
  };
}

function CensusPatientNameInput({
  namaPasien,
  umur,
  ariaLabel,
  onCommit,
}: {
  namaPasien: string;
  umur: number | '';
  ariaLabel: string;
  onCommit: (next: { namaPasien: string; umur: number | '' }) => void;
}) {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const displayValue = isFocused
    ? draft
    : formatPatientNameWithAge(namaPasien, umur);

  return (
    <input
      type="text"
      value={displayValue}
      aria-label={ariaLabel}
      onFocus={() => {
        setDraft(formatPatientNameWithAge(namaPasien, umur));
        setIsFocused(true);
      }}
      onChange={(e) => {
        const nextRaw = e.target.value.toUpperCase();
        setDraft(nextRaw);
        onCommit(parsePatientNameAndAgeInput(nextRaw));
      }}
      onBlur={() => {
        onCommit(parsePatientNameAndAgeInput(draft));
        setIsFocused(false);
      }}
      className="h-full w-full bg-transparent px-1.5 pr-5 text-[10px] text-black focus:outline-none"
    />
  );
}

interface CensusViewProps {
  censusSheets: DailyCensusSheet[];
  wards: WardMaster[];
  activeStaffName: string;
  onSaveSheet: (
    sheet: DailyCensusSheet,
    description: string,
    silent?: boolean
  ) => void;
  onDateChange?: (isoDate: string) => void;
  onSimrsWriteback?: (
    mutation: Omit<SimrsPendingMutation, 'id' | 'createdAt' | 'attempts'>
  ) => void;
}

const SECTION_LABELS: Record<CensusSheetSectionKey, string> = {
  masuk: 'PASIEN MASUK 24 JAM TERAKHIR',
  keluar: 'PASIEN KELUAR 24 JAM TERAKHIR',
  pindahan: 'PASIEN PINDAHAN 24 JAM TERAKHIR',
  dipindahkan: 'PASIEN DIPINDAHKAN 24 JAM TERAKHIR',
  meninggalKurang48: 'PASIEN MENINGGAL DUNIA SEBELUM 48 JAM',
  meninggalLebih48: 'PASIEN MENINGGAL DUNIA SESUDAH 48 JAM',
};

function createBlankMasukRow(): CensusMasukPatientRow {
  return {
    id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    noRM: '',
    namaPasien: '',
    kelas: '',
    jenisKelamin: '',
    umur: '',
  };
}

function createBlankKeluarRow(): CensusKeluarPatientRow {
  return {
    ...createBlankMasukRow(),
    pembayaran: '',
    los: '',
    diagnosaKeluar: '',
    caraPulang: '',
  };
}

function createBlankDipindahkanRow(): CensusDipindahkanPatientRow {
  return {
    ...createBlankMasukRow(),
    pembayaran: '',
  };
}

function createBlankMeninggalRow(): CensusMeninggalPatientRow {
  return {
    ...createBlankMasukRow(),
    pembayaran: '',
    diagnosaKeluar: '',
  };
}

function createEmptySheet(
  tanggal: string,
  ruangId: string,
  defaultTT: number
): DailyCensusSheet {
  return {
    id: `sheet-${ruangId}-${tanggal}`,
    tanggal,
    ruangId,
    pasienSebelumnyaL: 0,
    pasienSebelumnyaP: 0,
    tempatTidurTersedia: defaultTT,
    masuk: [],
    keluar: [],
    pindahan: [],
    dipindahkan: [],
    meninggalKurang48: [],
    meninggalLebih48: [],
  };
}

export default function CensusView({
  censusSheets,
  wards,
  onSaveSheet,
  onDateChange,
  onSimrsWriteback,
}: CensusViewProps) {
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalTodayIso());
  const [datePickerOpen, setDatePickerOpen] = useState<boolean>(false);
  const datePickerRef = useRef<HTMLDivElement>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    CENSUS_WARD_GROUPS[0].id
  );
  const [selectedSheetId, setSelectedSheetId] = useState<string>(
    CENSUS_WARD_GROUPS[0].sheets[0].id
  );
  const [pendingDelete, setPendingDelete] = useState<{
    section: CensusSheetSectionKey;
    idx: number;
    namaPasien: string;
    noRM: string;
  } | null>(null);

  useEffect(() => {
    if (!pendingDelete) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setPendingDelete(null);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pendingDelete]);

  useEffect(() => {
    onDateChange?.(selectedDate);
  }, [selectedDate, onDateChange]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        datePickerRef.current &&
        !datePickerRef.current.contains(e.target as Node)
      ) {
        setDatePickerOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setDatePickerOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const parsedDate = useMemo(() => {
    const current = getLocalCurrentMonthYear();
    const todayDay = new Date().getDate();
    const [y, m, d] = selectedDate.split('-').map(Number);
    return {
      year: Number.isFinite(y) ? y : current.year,
      month: Number.isFinite(m) && m >= 1 && m <= 12 ? m : current.month,
      day: Number.isFinite(d) && d >= 1 && d <= 31 ? d : todayDay,
    };
  }, [selectedDate]);

  const daysInSelectedMonth = useMemo(
    () => new Date(parsedDate.year, parsedDate.month, 0).getDate(),
    [parsedDate.year, parsedDate.month]
  );

  const formattedDateButtonLabel = useMemo(() => {
    const dayStr = String(parsedDate.day).padStart(2, '0');
    const monthName = MONTH_NAMES_ID[parsedDate.month - 1] ?? 'Desember';
    return `${dayStr} ${monthName} ${parsedDate.year}`;
  }, [parsedDate]);

  function updateDateParts(
    nextYear: number,
    nextMonth: number,
    nextDay: number,
    closeAfterSelect = false
  ) {
    const maxDay = new Date(nextYear, nextMonth, 0).getDate();
    const clampedDay = Math.min(Math.max(1, nextDay), maxDay);
    const iso = `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(
      clampedDay
    ).padStart(2, '0')}`;
    setSelectedDate(iso);
    if (closeAfterSelect) {
      setDatePickerOpen(false);
    }
  }

  const activeGroup = useMemo(
    () =>
      CENSUS_WARD_GROUPS.find((g) => g.id === selectedGroupId) ??
      CENSUS_WARD_GROUPS[0],
    [selectedGroupId]
  );

  const activeSheetMeta = useMemo(
    () =>
      activeGroup.sheets.find((s) => s.id === selectedSheetId) ??
      activeGroup.sheets[0],
    [activeGroup, selectedSheetId]
  );

  function handleSelectWardGroup(groupId: string) {
    const nextGroup =
      CENSUS_WARD_GROUPS.find((g) => g.id === groupId) ?? CENSUS_WARD_GROUPS[0];
    setSelectedGroupId(nextGroup.id);
    setSelectedSheetId(nextGroup.sheets[0].id);
  }

  const currentSheet = useMemo(() => {
    const found = censusSheets.find(
      (s) => s.tanggal === selectedDate && s.ruangId === activeSheetMeta.id
    );
    if (found) return found;
    const configuredTT =
      wards.find((w) => w.id === activeSheetMeta.id)?.jumlahTT ??
      activeSheetMeta.defaultTT;
    return createEmptySheet(
      selectedDate,
      activeSheetMeta.id,
      configuredTT
    );
  }, [censusSheets, selectedDate, activeSheetMeta, wards]);

  const summary = useMemo(
    () => calculateCensusSheetSummary(currentSheet),
    [currentSheet]
  );

  const recordedDaysInMonth = useMemo(() => {
    const prefix = `${parsedDate.year}-${String(parsedDate.month).padStart(
      2,
      '0'
    )}-`;
    const set = new Set<number>();
    for (const s of censusSheets) {
      if (s.ruangId === activeSheetMeta.id && s.tanggal.startsWith(prefix)) {
        const d = Number(s.tanggal.slice(8, 10));
        if (Number.isFinite(d)) set.add(d);
      }
    }
    return set;
  }, [censusSheets, activeSheetMeta.id, parsedDate.year, parsedDate.month]);

  function getOrAppendMasukRow(
    list: CensusMasukPatientRow[],
    idx: number
  ): CensusMasukPatientRow[] {
    const copy = [...list];
    while (copy.length <= idx) {
      copy.push(createBlankMasukRow());
    }
    return copy;
  }

  function getOrAppendKeluarRow(
    list: CensusKeluarPatientRow[],
    idx: number
  ): CensusKeluarPatientRow[] {
    const copy = [...list];
    while (copy.length <= idx) {
      copy.push(createBlankKeluarRow());
    }
    return copy;
  }

  function getOrAppendDipindahkanRow(
    list: CensusDipindahkanPatientRow[],
    idx: number
  ): CensusDipindahkanPatientRow[] {
    const copy = [...list];
    while (copy.length <= idx) {
      copy.push(createBlankDipindahkanRow());
    }
    return copy;
  }

  function getOrAppendMeninggalRow(
    list: CensusMeninggalPatientRow[],
    idx: number
  ): CensusMeninggalPatientRow[] {
    const copy = [...list];
    while (copy.length <= idx) {
      copy.push(createBlankMeninggalRow());
    }
    return copy;
  }

  const topRowCount = Math.max(
    1,
    currentSheet.masuk.length,
    currentSheet.keluar.length
  );

  const mKurangRowCount = Math.max(
    1,
    currentSheet.pindahan.length,
    currentSheet.meninggalKurang48.length
  );
  const mLebihRowCount = Math.max(
    1,
    currentSheet.dipindahkan.length,
    currentSheet.meninggalLebih48.length
  );

  function handleAddRow(section: CensusSheetSectionKey) {
    const nextSheet: DailyCensusSheet = { ...currentSheet };
    if (section === 'masuk') {
      const targetLen = Math.max(currentSheet.masuk.length, topRowCount) + 1;
      const nextRows = [...currentSheet.masuk];
      while (nextRows.length < targetLen) nextRows.push(createBlankMasukRow());
      nextSheet.masuk = nextRows;
    } else if (section === 'keluar') {
      const targetLen = Math.max(currentSheet.keluar.length, topRowCount) + 1;
      const nextRows = [...currentSheet.keluar];
      while (nextRows.length < targetLen) nextRows.push(createBlankKeluarRow());
      nextSheet.keluar = nextRows;
    } else if (section === 'pindahan') {
      const targetLen =
        Math.max(currentSheet.pindahan.length, mKurangRowCount) + 1;
      const nextRows = [...currentSheet.pindahan];
      while (nextRows.length < targetLen) nextRows.push(createBlankMasukRow());
      nextSheet.pindahan = nextRows;
    } else if (section === 'dipindahkan') {
      const targetLen =
        Math.max(currentSheet.dipindahkan.length, mLebihRowCount) + 1;
      const nextRows = [...currentSheet.dipindahkan];
      while (nextRows.length < targetLen)
        nextRows.push(createBlankDipindahkanRow());
      nextSheet.dipindahkan = nextRows;
    } else if (section === 'meninggalKurang48') {
      const targetLen =
        Math.max(currentSheet.meninggalKurang48.length, mKurangRowCount) + 1;
      const nextRows = [...currentSheet.meninggalKurang48];
      while (nextRows.length < targetLen)
        nextRows.push(createBlankMeninggalRow());
      nextSheet.meninggalKurang48 = nextRows;
    } else if (section === 'meninggalLebih48') {
      const targetLen =
        Math.max(currentSheet.meninggalLebih48.length, mLebihRowCount) + 1;
      const nextRows = [...currentSheet.meninggalLebih48];
      while (nextRows.length < targetLen)
        nextRows.push(createBlankMeninggalRow());
      nextSheet.meninggalLebih48 = nextRows;
    }
    onSaveSheet(
      nextSheet,
      `Menambah baris pada ${SECTION_LABELS[section]}`,
      false
    );
  }

  function handleDeleteRow(section: CensusSheetSectionKey, idx: number) {
    const targetRow = currentSheet[section][idx];
    setPendingDelete({
      section,
      idx,
      namaPasien: targetRow?.namaPasien ?? '',
      noRM: targetRow?.noRM ?? '',
    });
  }

  function handleConfirmDeleteRow() {
    if (!pendingDelete) return;
    const { section, idx } = pendingDelete;
    const nextSheet: DailyCensusSheet = {
      ...currentSheet,
      [section]: currentSheet[section].filter((_, i) => i !== idx),
    };
    setPendingDelete(null);
    onSaveSheet(
      nextSheet,
      `Menghapus baris pada ${SECTION_LABELS[section]}`,
      false
    );
  }

  function updateBasicRow(
    section: 'masuk' | 'pindahan',
    idx: number,
    updater: (row: CensusMasukPatientRow) => CensusMasukPatientRow
  ) {
    const rows = getOrAppendMasukRow(currentSheet[section], idx);
    rows[idx] = updater(rows[idx]);
    onSaveSheet(
      { ...currentSheet, [section]: rows },
      `Memperbarui data ${SECTION_LABELS[section]}`,
      true
    );
  }

  function updateKeluarRow(
    idx: number,
    updater: (row: CensusKeluarPatientRow) => CensusKeluarPatientRow
  ) {
    const rows = getOrAppendKeluarRow(currentSheet.keluar, idx);
    rows[idx] = updater(rows[idx]);
    onSaveSheet(
      { ...currentSheet, keluar: rows },
      'Memperbarui data PASIEN KELUAR 24 JAM TERAKHIR',
      true
    );
  }

  function updateDipindahkanRow(
    idx: number,
    updater: (row: CensusDipindahkanPatientRow) => CensusDipindahkanPatientRow
  ) {
    const rows = getOrAppendDipindahkanRow(currentSheet.dipindahkan, idx);
    rows[idx] = updater(rows[idx]);
    onSaveSheet(
      { ...currentSheet, dipindahkan: rows },
      'Memperbarui data PASIEN DIPINDAHKAN 24 JAM TERAKHIR',
      true
    );
  }

  function updateMeninggalRow(
    section: 'meninggalKurang48' | 'meninggalLebih48',
    idx: number,
    updater: (row: CensusMeninggalPatientRow) => CensusMeninggalPatientRow
  ) {
    const rows = getOrAppendMeninggalRow(currentSheet[section], idx);
    rows[idx] = updater(rows[idx]);
    onSaveSheet(
      { ...currentSheet, [section]: rows },
      `Memperbarui data ${SECTION_LABELS[section]}`,
      true
    );
  }

  function handleMetaNumberChange(
    field: 'pasienSebelumnyaL' | 'pasienSebelumnyaP' | 'tempatTidurTersedia',
    rawValue: string
  ) {
    const parsed = rawValue === '' || rawValue === '-' ? 0 : Number(rawValue);
    if (Number.isNaN(parsed)) return;
    const nextSheet: DailyCensusSheet = {
      ...currentSheet,
      [field]: parsed,
    };
    onSaveSheet(nextSheet, 'Memperbarui angka rekapitulasi sensus harian', true);
  }

  // Exact original crisp Excel styling with Cobalt Royal Blue section title bars
  const thTitleClass =
    'border border-black bg-[#02499C] px-1 py-1 text-center font-bold text-white select-none';
  const thClass =
    'border border-black bg-white px-0.5 py-0.5 text-center font-bold text-[9px] xl:text-[10px] leading-tight text-black select-none';
  const tdInputCell =
    'border border-black p-0 text-[9.5px] xl:text-[10px] leading-tight text-black h-[20px] align-middle bg-white focus-within:bg-[#EEF2F7] transition-colors';
  const tdToggleCell =
    'border border-black p-0 text-center font-mono text-[9.5px] xl:text-[10px] leading-tight text-black h-[20px] align-middle tabular-nums cursor-pointer select-none hover:bg-[#F3F4F6] transition-colors';
  const tdTotalClass =
    'border border-black bg-white px-0.5 py-0.5 text-center font-bold font-mono text-[9.5px] xl:text-[10px] leading-tight text-black tabular-nums';
  const addRowBtnClass =
    'no-print inline-flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded border border-white/50 bg-white/15 text-white hover:bg-white hover:border-white hover:text-[#02499C] transition-colors cursor-pointer';

  function renderKelasCells(
    currentKelas: CensusClass,
    onSelect: (next: CensusClass) => void
  ) {
    const opts: CensusClass[] = ['1', '2', '3', 'NON_KELAS'];
    return opts.map((k) => {
      const active = currentKelas === k;
      return (
        <td
          key={k}
          onClick={() => onSelect(active ? '' : k)}
          title={
            active
              ? 'Kelas terpilih (klik kolom kelas lain jika pasien titip kelas)'
              : 'Klik untuk ubah kelas manual (misal: pasien titip kelas)'
          }
          className={`${tdToggleCell} ${active ? 'font-bold' : ''}`}
        >
          {active ? (
            <Check
              className="mx-auto h-3 w-3 stroke-[2.75] text-[#02499C]"
              aria-label={`Kelas ${k}`}
            />
          ) : (
            ''
          )}
        </td>
      );
    });
  }

  function renderGenderCells(
    jk: 'L' | 'P' | '',
    onSelectGender: (nextGender: 'L' | 'P' | '') => void
  ) {
    return (['L', 'P'] as const).map((g) => {
      const active = jk === g;
      return (
        <td
          key={g}
          onClick={() => onSelectGender(active ? '' : g)}
          title={
            active
              ? `Jenis kelamin ${g === 'L' ? 'Laki-laki' : 'Perempuan'} terpilih (klik untuk batal)`
              : `Klik untuk pilih ${g === 'L' ? 'Laki-laki (L)' : 'Perempuan (P)'}`
          }
          className={`${tdToggleCell} ${active ? 'font-bold' : ''}`}
        >
          {active ? (
            <Check
              className="mx-auto h-3 w-3 stroke-[2.75] text-[#02499C]"
              aria-label={`Jenis Kelamin ${g}`}
            />
          ) : (
            ''
          )}
        </td>
      );
    });
  }

  function emitJaminanWriteback(
    row: CensusMasukPatientRow | undefined,
    nextPay: CensusPayment
  ) {
    if (!row?.simrsNoRawat || !onSimrsWriteback) return;
    const kdPj = mapPaymentLabelToSimrsKdPj(nextPay);
    if (!kdPj) return;
    onSimrsWriteback({
      type: 'update_jaminan',
      noRawat: row.simrsNoRawat,
      noRM: row.noRM,
      label: `Ubah jaminan ${row.namaPasien || row.noRM} -> ${nextPay}`,
      payload: {
        kdPj,
        paymentLabel: normalizeCensusPaymentLabel(nextPay) || nextPay,
      },
    });
  }

  function emitDiagnosaPulangWriteback(
    row: CensusMasukPatientRow | undefined,
    payload: { diagnosaKeluar?: string; caraPulang?: CensusDischargeWay }
  ) {
    if (!row?.simrsNoRawat || !onSimrsWriteback) return;
    onSimrsWriteback({
      type: 'update_diagnosa_pulang',
      noRawat: row.simrsNoRawat,
      noRM: row.noRM,
      label: `Update diagnosa/pulang ${row.namaPasien || row.noRM}`,
      payload: {
        ...payload,
        kdKamar: row.simrsKdKamar,
        tglMasuk: row.simrsTglMasuk,
        jamMasuk: row.simrsJamMasuk,
      },
    });
  }

  function formatPaymentTotalTooltip(totals: {
    payB: number;
    payK: number;
    payTHL: number;
    payT: number;
  }): string {
    return `BPJS/B: ${totals.payB} · KTP/K: ${totals.payK} · THL: ${totals.payTHL} · Tunai/T: ${totals.payT}`;
  }

  function renderPembayaranSelect(
    currentPay: CensusPayment,
    ariaLabel: string,
    onSelect: (next: CensusPayment) => void
  ) {
    const normalized = normalizeCensusPaymentLabel(currentPay);
    const hasBucket = getCensusPaymentRecapBucket(currentPay) !== '';
    return (
      <td className={tdInputCell}>
        <div className="relative flex h-full w-full items-center justify-center px-1">
          <span
            className={`pointer-events-none block w-full truncate text-center text-[9.5px] xl:text-[10px] ${
              hasBucket ? 'font-semibold text-black' : 'font-normal text-[#64748B]'
            }`}
          >
            {normalized || '—'}
          </span>
          <select
            aria-label={ariaLabel}
            value={normalized}
            onChange={(e) => onSelect(e.target.value as CensusPayment)}
            title={
              normalized
                ? `${normalized} (otomatis terhitung di Rekapitulasi)`
                : 'Pilih jaminan pembayaran'
            }
            className="select-no-arrow absolute inset-0 h-full w-full cursor-pointer opacity-0"
          >
            <option value="">—</option>
            {SIMRS_JAMINAN_OPTIONS.map((opt) => (
              <option key={opt.kdPj} value={opt.label}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </td>
    );
  }

  function renderCaraPulangCells(
    currentWay: CensusDischargeWay,
    onSelect: (next: CensusDischargeWay) => void
  ) {
    const opts: CensusDischargeWay[] = ['SEMBUH', 'APS', 'DIRUJUK'];
    return opts.map((w) => {
      const active = currentWay === w;
      return (
        <td
          key={w}
          onClick={() => onSelect(active ? '' : w)}
          title={`Klik untuk pilih cara pulang ${w}`}
          className={`${tdToggleCell} ${active ? 'font-bold' : ''}`}
        >
          {active ? '1' : ''}
        </td>
      );
    });
  }

  return (
    <div className="space-y-4">
      {/* Page Header matching ReportsView style + Top-Right Date Picker */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3.5 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl sm:text-[28px] font-bold tracking-tight text-black leading-tight text-balance">
            SENSUS HARIAN <span className="text-[#02499C]">RAWAT INAP</span>
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#5C647D]">
            Input mutasi pasien 24 jam, pemantauan kapasitas tempat tidur (TT), dan rekapitulasi harian tiap ruang rawat inap.
          </p>
        </div>

        <div ref={datePickerRef} className="no-print relative shrink-0">
          <button
            type="button"
            id="sensus-date-picker"
            onClick={() => setDatePickerOpen((prev) => !prev)}
            aria-expanded={datePickerOpen}
            aria-haspopup="dialog"
            className="btn-blue-3d inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <span className="tabular-nums">{formattedDateButtonLabel}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-white/90 transition-transform ${
                datePickerOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {datePickerOpen && (
            <div
              role="dialog"
              aria-label="Pilih tanggal, bulan, dan tahun sensus harian"
              className="neu-card absolute right-0 top-full z-50 mt-2.5 w-[min(20.5rem,calc(100vw-2rem))] rounded-[22px] p-3.5"
            >
              {/* Year Switcher */}
              <div className="mb-3 flex items-center justify-between rounded-xl bg-white/80 px-2.5 py-1.5 border border-[#02499C]/10">
                <button
                  type="button"
                  onClick={() =>
                    updateDateParts(
                      parsedDate.year - 1,
                      parsedDate.month,
                      parsedDate.day
                    )
                  }
                  aria-label="Tahun sebelumnya"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#000000] hover:bg-[#02499C]/10 hover:text-[#02499C] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="font-heading text-xs font-bold text-[#000000] tabular-nums">
                  Tahun {parsedDate.year}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateDateParts(
                      parsedDate.year + 1,
                      parsedDate.month,
                      parsedDate.day
                    )
                  }
                  aria-label="Tahun berikutnya"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#000000] hover:bg-[#02499C]/10 hover:text-[#02499C] transition-colors cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {/* Month Grid (Jan - Des) */}
              <div className="mb-3">
                <p className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-[#5C647D]">
                  Pilih Bulan
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {MONTH_SHORT_NAMES_ID.map((mLabel, idx) => {
                    const mNum = idx + 1;
                    const active = parsedDate.month === mNum;
                    return (
                      <button
                        key={mLabel}
                        type="button"
                        onClick={() =>
                          updateDateParts(
                            parsedDate.year,
                            mNum,
                            parsedDate.day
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
              </div>

              {/* Day Grid (01 .. daysInSelectedMonth) */}
              <div>
                <p className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-[#5C647D]">
                  Pilih Tanggal ({MONTH_NAMES_ID[parsedDate.month - 1]}{' '}
                  {parsedDate.year})
                </p>
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: daysInSelectedMonth }).map((_, idx) => {
                    const dayNum = idx + 1;
                    const isSelectedDay = parsedDate.day === dayNum;
                    const hasData = recordedDaysInMonth.has(dayNum);
                    return (
                      <button
                        key={dayNum}
                        type="button"
                        onClick={() =>
                          updateDateParts(
                            parsedDate.year,
                            parsedDate.month,
                            dayNum,
                            true
                          )
                        }
                        className={`relative flex h-8 flex-col items-center justify-center rounded-lg text-[11px] font-bold tabular-nums transition-all cursor-pointer ${
                          isSelectedDay
                            ? 'btn-blue-3d text-white'
                            : 'bg-white/75 text-[#000000] hover:bg-white hover:text-[#02499C]'
                        }`}
                      >
                        <span>{String(dayNum).padStart(2, '0')}</span>
                        {hasData && (
                          <span
                            className={`mt-0.5 h-1 w-1 rounded-full ${
                              isSelectedDay ? 'bg-white' : 'bg-[#02499C]'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Horizontal Left-to-Right Room Sheet Strip (1-Click switching without icons/sheet badges & clean spacing) */}
      <div
        role="tablist"
        aria-label="Pilih ruang rawat inap sensus harian"
        className="no-scrollbar no-print mb-2 flex items-center justify-start gap-2.5 overflow-x-auto lg:overflow-visible px-1 pt-1 pb-3"
      >
        {CENSUS_WARD_GROUPS.map((group, gIdx) => {
          const isGroupActive = group.id === activeGroup.id;
          const activeGroupStyles = [
            'bg-[#02499C] text-white shadow-[0_10px_20px_-6px_rgba(2,73,156,0.45)]',
            'bg-[#FDB0DC] text-black shadow-[0_10px_20px_-6px_rgba(253,176,220,0.55)] ring-1 ring-black/15',
            'bg-[#7093BD] text-white shadow-[0_10px_20px_-6px_rgba(112,147,189,0.45)]',
            'bg-[#02499C] text-white shadow-[0_10px_20px_-6px_rgba(2,73,156,0.45)]',
            'btn-blue-3d text-white',
          ][gIdx % 5];
          return (
            <button
              key={group.id}
              type="button"
              role="tab"
              aria-selected={isGroupActive}
              onClick={() => handleSelectWardGroup(group.id)}
              className={`inline-flex items-center rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                isGroupActive
                  ? activeGroupStyles
                  : 'neu-pill-3d text-black hover:text-[#02499C]'
              }`}
            >
              <span>{group.nama}</span>
            </button>
          );
        })}
      </div>

      {/* EXCEL WORKSHEET WITH INTEGRATED SUB-ROOM TABS FOR MULTI-ROOM WARDS */}
      <div>
        {activeGroup.sheets.length > 1 && (
          <div
            role="tablist"
            aria-label={`Pilihan sub-ruangan untuk ${activeGroup.nama}`}
            className="no-print flex items-end gap-1 pl-3"
          >
            {activeGroup.sheets.map((sheetTab) => {
              const isActive = sheetTab.id === activeSheetMeta.id;
              return (
                <button
                  key={sheetTab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setSelectedSheetId(sheetTab.id)}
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
        )}

        <div className="no-scrollbar overflow-x-auto rounded-[18px] border-2 border-black bg-white p-2.5 shadow-sm">
          <div className="w-full min-w-[960px] mx-auto bg-white text-black">
            {/* Top Title Banner with Royal Blue Highlight Line */}
            <div className="text-center pb-1">
              <div className="border-b-2 border-[#02499C] pb-0.5">
                <p className="text-[13px] font-bold tracking-wide text-black uppercase">
                  SENSUS HARIAN RAWAT INAP
                </p>
              </div>
              <p className="mt-0.5 text-[11px] font-bold tracking-wide text-black uppercase">
                DARI PUKUL 00.01 S/D 00.00 ·{' '}
                <span className="font-semibold">
                  {activeSheetMeta.label.toUpperCase()} (
                  {formatIndonesianDate(selectedDate).toUpperCase()})
                </span>
              </p>
            </div>

          {/* =================================================================== */}
          {/* BAND 1: PASIEN MASUK 24 JAM TERAKHIR | PASIEN KELUAR 24 JAM TERAKHIR */}
          {/* =================================================================== */}
          <table
            aria-label="Tabel Pasien Masuk dan Pasien Keluar 24 Jam Terakhir"
            className="w-full border-collapse border border-black table-fixed"
          >
            <colgroup>
              {/* Masuk (8 cols = 33.34%) */}
              <col className="w-[4.92%]" />
              <col className="w-[15.40%]" />
              <col className="w-[1.75%]" />
              <col className="w-[1.75%]" />
              <col className="w-[1.75%]" />
              <col className="w-[3.49%]" />
              <col className="w-[2.14%]" />
              <col className="w-[2.14%]" />
              {/* Keluar (14 cols = 66.66%) */}
              <col className="w-[4.92%]" />
              <col className="w-[12.85%]" />
              <col className="w-[1.75%]" />
              <col className="w-[1.75%]" />
              <col className="w-[1.75%]" />
              <col className="w-[3.49%]" />
              <col className="w-[2.06%]" />
              <col className="w-[2.06%]" />
              <col className="w-[8.43%]" />
              <col className="w-[5.08%]" />
              <col className="w-[10.62%]" />
              <col className="w-[4.28%]" />
              <col className="w-[3.02%]" />
              <col className="w-[4.60%]" />
            </colgroup>
            <thead>
              <tr>
                <th colSpan={8} className={`${thTitleClass} text-[11px]`}>
                  <div className="flex items-center justify-between px-1">
                    <span className="mx-auto pl-4">
                      PASIEN MASUK 24 JAM TERAKHIR
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddRow('masuk')}
                      title="Tambah baris Pasien Masuk"
                      aria-label="Tambah baris Pasien Masuk"
                      className={addRowBtnClass}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </th>
                <th colSpan={14} className={`${thTitleClass} text-[11px]`}>
                  <div className="flex items-center justify-between px-1">
                    <span className="mx-auto pl-4">
                      PASIEN KELUAR 24 JAM TERAKHIR
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddRow('keluar')}
                      title="Tambah baris Pasien Keluar"
                      aria-label="Tambah baris Pasien Keluar"
                      className={addRowBtnClass}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </th>
              </tr>
              <tr>
                {/* Masuk Headers */}
                <th rowSpan={2} className={thClass}>
                  NO. RM
                </th>
                <th rowSpan={2} className={thClass}>
                  NAMA PASIEN
                </th>
                <th colSpan={3} className={thClass}>
                  KELAS
                </th>
                <th rowSpan={2} className={thClass}>
                  NON KELAS
                </th>
                <th colSpan={2} className={thClass}>
                  <span className="block text-[8px] xl:text-[9px] leading-tight">
                    JENIS
                    <br />
                    KELAMIN
                  </span>
                </th>

                {/* Keluar Headers */}
                <th rowSpan={2} className={thClass}>
                  NO. RM
                </th>
                <th rowSpan={2} className={thClass}>
                  NAMA PASIEN
                </th>
                <th colSpan={3} className={thClass}>
                  KELAS
                </th>
                <th rowSpan={2} className={thClass}>
                  NON KELAS
                </th>
                <th colSpan={2} className={thClass}>
                  <span className="block text-[8px] xl:text-[9px] leading-tight">
                    JENIS
                    <br />
                    KELAMIN
                  </span>
                </th>
                <th rowSpan={2} className={thClass}>
                  <span className="block leading-tight">
                    JENIS
                    <br />
                    PEMBAYARAN
                  </span>
                </th>
                <th rowSpan={2} className={thClass}>
                  LAMA DIRAWAT (LOS)
                </th>
                <th rowSpan={2} className={thClass}>
                  DIAGNOSA KELUAR
                </th>
                <th colSpan={3} className={thClass}>
                  CARA PULANG
                </th>
              </tr>
              <tr>
                <th className={thClass}>1</th>
                <th className={thClass}>2</th>
                <th className={thClass}>3</th>
                <th className={thClass}>L</th>
                <th className={thClass}>P</th>

                <th className={thClass}>1</th>
                <th className={thClass}>2</th>
                <th className={thClass}>3</th>
                <th className={thClass}>L</th>
                <th className={thClass}>P</th>
                <th className={thClass}>SEMBUH</th>
                <th className={thClass}>APS</th>
                <th className={thClass}>DIRUJUK</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: topRowCount }).map((_, idx) => {
                const m = currentSheet.masuk[idx];
                const k = currentSheet.keluar[idx];
                return (
                  <tr key={`top-row-${idx}`}>
                    {/* Masuk inline cells */}
                    <td className={tdInputCell}>
                      <input
                        type="text"
                        value={m?.noRM ?? ''}
                        aria-label={`No RM Pasien Masuk baris ${idx + 1}`}
                        onChange={(e) =>
                          updateBasicRow('masuk', idx, (prev) => ({
                            ...prev,
                            noRM: e.target.value.toUpperCase(),
                          }))
                        }
                        className="h-full w-full bg-transparent px-1 text-center font-mono text-[10px] text-black focus:outline-none"
                      />
                    </td>
                    <td className={`${tdInputCell} group relative`}>
                      <CensusPatientNameInput
                        namaPasien={m?.namaPasien ?? ''}
                        umur={m?.umur ?? ''}
                        ariaLabel={`Nama Pasien Masuk baris ${idx + 1}`}
                        onCommit={(parsed) =>
                          updateBasicRow('masuk', idx, (prev) => ({
                            ...prev,
                            ...parsed,
                          }))
                        }
                      />
                      {m && (
                        <button
                          type="button"
                          onClick={() => handleDeleteRow('masuk', idx)}
                          title="Hapus baris pasien masuk"
                          aria-label={`Hapus baris pasien masuk ${idx + 1}`}
                          className="no-print hidden group-hover:inline-flex absolute right-0.5 top-1/2 -translate-y-1/2 rounded bg-red-600 p-0.5 text-white cursor-pointer"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </td>
                    {renderKelasCells(m?.kelas ?? '', (nextKelas) =>
                      updateBasicRow('masuk', idx, (prev) => ({
                        ...prev,
                        kelas: nextKelas,
                        manualClassOverride: nextKelas !== '',
                      }))
                    )}
                    {renderGenderCells(m?.jenisKelamin ?? '', (nextGender) =>
                      updateBasicRow('masuk', idx, (prev) => ({
                        ...prev,
                        jenisKelamin: nextGender,
                      }))
                    )}

                    {/* Keluar inline cells */}
                    <td className={tdInputCell}>
                      <input
                        type="text"
                        value={k?.noRM ?? ''}
                        aria-label={`No RM Pasien Keluar baris ${idx + 1}`}
                        onChange={(e) =>
                          updateKeluarRow(idx, (prev) => ({
                            ...prev,
                            noRM: e.target.value.toUpperCase(),
                          }))
                        }
                        className="h-full w-full bg-transparent px-1 text-center font-mono text-[10px] text-black focus:outline-none"
                      />
                    </td>
                    <td className={`${tdInputCell} group relative`}>
                      <CensusPatientNameInput
                        namaPasien={k?.namaPasien ?? ''}
                        umur={k?.umur ?? ''}
                        ariaLabel={`Nama Pasien Keluar baris ${idx + 1}`}
                        onCommit={(parsed) =>
                          updateKeluarRow(idx, (prev) => ({
                            ...prev,
                            ...parsed,
                          }))
                        }
                      />
                      {k && (
                        <button
                          type="button"
                          onClick={() => handleDeleteRow('keluar', idx)}
                          title="Hapus baris pasien keluar"
                          aria-label={`Hapus baris pasien keluar ${idx + 1}`}
                          className="no-print hidden group-hover:inline-flex absolute right-0.5 top-1/2 -translate-y-1/2 rounded bg-red-600 p-0.5 text-white cursor-pointer"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </td>
                    {renderKelasCells(k?.kelas ?? '', (nextKelas) =>
                      updateKeluarRow(idx, (prev) => ({
                        ...prev,
                        kelas: nextKelas,
                        manualClassOverride: nextKelas !== '',
                      }))
                    )}
                    {renderGenderCells(k?.jenisKelamin ?? '', (nextGender) =>
                      updateKeluarRow(idx, (prev) => ({
                        ...prev,
                        jenisKelamin: nextGender,
                      }))
                    )}
                    {renderPembayaranSelect(
                      k?.pembayaran ?? '',
                      `Pembayaran Pasien Keluar baris ${idx + 1}`,
                      (nextPay) => {
                        emitJaminanWriteback(k, nextPay);
                        updateKeluarRow(idx, (prev) => ({
                          ...prev,
                          pembayaran: nextPay,
                        }));
                      }
                    )}
                    <td className={tdInputCell}>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={
                          k?.los !== undefined && k?.los !== ''
                            ? String(k.los)
                            : ''
                        }
                        aria-label={`LOS Pasien Keluar baris ${idx + 1}`}
                        onChange={(e) => {
                          const cleaned = e.target.value.replace(/[^0-9]/g, '');
                          updateKeluarRow(idx, (prev) => ({
                            ...prev,
                            los: cleaned === '' ? '' : Number(cleaned),
                          }));
                        }}
                        className="h-full w-full bg-transparent px-1 text-center font-mono text-[10px] text-black focus:outline-none tabular-nums"
                      />
                    </td>
                    <td className={tdInputCell}>
                      <input
                        type="text"
                        value={k?.diagnosaKeluar ?? ''}
                        aria-label={`Diagnosa Keluar baris ${idx + 1}`}
                        onChange={(e) =>
                          updateKeluarRow(idx, (prev) => ({
                            ...prev,
                            diagnosaKeluar: e.target.value.toUpperCase(),
                          }))
                        }
                        onBlur={(e) =>
                          emitDiagnosaPulangWriteback(k, {
                            diagnosaKeluar: e.target.value.toUpperCase(),
                          })
                        }
                        className="h-full w-full bg-transparent px-1 text-center text-[10px] text-black focus:outline-none"
                      />
                    </td>
                    {renderCaraPulangCells(k?.caraPulang ?? '', (nextWay) => {
                      if (nextWay) {
                        emitDiagnosaPulangWriteback(k, { caraPulang: nextWay });
                      }
                      updateKeluarRow(idx, (prev) => ({
                        ...prev,
                        caraPulang: nextWay,
                      }));
                    })}
                  </tr>
                );
              })}

              {/* TOTAL ROW FOR BAND 1 */}
              <tr>
                <td colSpan={2} className={tdTotalClass}>
                  TOTAL
                </td>
                <td className={tdTotalClass}>{summary.masukTotals.kelas1}</td>
                <td className={tdTotalClass}>{summary.masukTotals.kelas2}</td>
                <td className={tdTotalClass}>{summary.masukTotals.kelas3}</td>
                <td className={tdTotalClass}>{summary.masukTotals.nonKelas}</td>
                <td className={tdTotalClass}>{summary.masukTotals.umurL}</td>
                <td className={tdTotalClass}>{summary.masukTotals.umurP}</td>

                <td colSpan={2} className={tdTotalClass}>
                  TOTAL
                </td>
                <td className={tdTotalClass}>{summary.keluarTotals.kelas1}</td>
                <td className={tdTotalClass}>{summary.keluarTotals.kelas2}</td>
                <td className={tdTotalClass}>{summary.keluarTotals.kelas3}</td>
                <td className={tdTotalClass}>
                  {summary.keluarTotals.nonKelas}
                </td>
                <td className={tdTotalClass}>{summary.keluarTotals.umurL}</td>
                <td className={tdTotalClass}>{summary.keluarTotals.umurP}</td>
                <td
                  className={tdTotalClass}
                  title={formatPaymentTotalTooltip(summary.keluarTotals)}
                >
                  {summary.keluarTotals.payB +
                    summary.keluarTotals.payK +
                    summary.keluarTotals.payTHL +
                    summary.keluarTotals.payT}
                </td>
                <td className={tdTotalClass}>
                  {summary.keluarTotals.totalLos}
                </td>
                <td className="border border-black bg-[#D9D9D9]" />
                <td className={tdTotalClass}>{summary.keluarTotals.sembuh}</td>
                <td className={tdTotalClass}>{summary.keluarTotals.aps}</td>
                <td className={tdTotalClass}>{summary.keluarTotals.dirujuk}</td>
              </tr>
            </tbody>
          </table>

          {/* =================================================================== */}
          {/* BAND 2: 2x2 PROPORTIONAL STACKED TABLES (50% LEFT | 50% RIGHT)      */}
          {/* Left: PASIEN PINDAHAN (Top) & PASIEN DIPINDAHKAN (Bottom)           */}
          {/* Right: PASIEN MENINGGAL <48 JAM (Top) & >48 JAM (Bottom)            */}
          {/* =================================================================== */}
          <div className="mt-2.5 flex items-stretch w-full">
            {/* Left Stacked Tables: PINDAHAN & DIPINDAHKAN (50.00% width) */}
            <div className="w-1/2 shrink-0 flex flex-col gap-2.5">
              {/* Sub-table L1: PASIEN PINDAHAN 24 JAM TERAKHIR */}
              <table
                aria-label="Tabel Pasien Pindahan 24 Jam Terakhir"
                className="w-full border-collapse border border-black table-fixed"
              >
                <colgroup>
                  <col className="w-[10.50%]" />
                  <col className="w-[56.00%]" />
                  <col className="w-[4.50%]" />
                  <col className="w-[4.50%]" />
                  <col className="w-[4.50%]" />
                  <col className="w-[9.00%]" />
                  <col className="w-[5.50%]" />
                  <col className="w-[5.50%]" />
                </colgroup>
                <thead>
                  <tr className="h-[24px]">
                    <th colSpan={8} className={`${thTitleClass} text-[10px]`}>
                      <div className="flex items-center justify-between px-1">
                        <span className="mx-auto pl-3">
                          PASIEN PINDAHAN 24 JAM TERAKHIR
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAddRow('pindahan')}
                          title="Tambah baris Pasien Pindahan"
                          aria-label="Tambah baris Pasien Pindahan"
                          className={addRowBtnClass}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </th>
                  </tr>
                  <tr className="h-[18px]">
                    <th rowSpan={2} className={thClass}>
                      NO. RM
                    </th>
                    <th rowSpan={2} className={thClass}>
                      NAMA PASIEN
                    </th>
                    <th colSpan={3} className={thClass}>
                      KELAS
                    </th>
                    <th rowSpan={2} className={thClass}>
                      NON KELAS
                    </th>
                    <th colSpan={2} className={thClass}>
                      JENIS KELAMIN
                    </th>
                  </tr>
                  <tr className="h-[18px]">
                    <th className={thClass}>1</th>
                    <th className={thClass}>2</th>
                    <th className={thClass}>3</th>
                    <th className={thClass}>L</th>
                    <th className={thClass}>P</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: mKurangRowCount }).map((_, idx) => {
                    const pIn = currentSheet.pindahan[idx];
                    return (
                      <tr key={`pindahan-${idx}`} className="h-[20px]">
                        <td className={tdInputCell}>
                          <input
                            type="text"
                            value={pIn?.noRM ?? ''}
                            aria-label={`No RM Pasien Pindahan baris ${idx + 1}`}
                            onChange={(e) =>
                              updateBasicRow('pindahan', idx, (prev) => ({
                                ...prev,
                                noRM: e.target.value.toUpperCase(),
                              }))
                            }
                            className="h-full w-full bg-transparent px-1 text-center font-mono text-[10px] text-black focus:outline-none"
                          />
                        </td>
                        <td className={`${tdInputCell} group relative`}>
                          <CensusPatientNameInput
                            namaPasien={pIn?.namaPasien ?? ''}
                            umur={pIn?.umur ?? ''}
                            ariaLabel={`Nama Pasien Pindahan baris ${idx + 1}`}
                            onCommit={(parsed) =>
                              updateBasicRow('pindahan', idx, (prev) => ({
                                ...prev,
                                ...parsed,
                              }))
                            }
                          />
                          {pIn && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRow('pindahan', idx)}
                              title="Hapus baris pasien pindahan"
                              className="no-print hidden group-hover:inline-flex absolute right-0.5 top-1/2 -translate-y-1/2 rounded bg-red-600 p-0.5 text-white cursor-pointer"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </td>
                        {renderKelasCells(pIn?.kelas ?? '', (nextKelas) =>
                          updateBasicRow('pindahan', idx, (prev) => ({
                            ...prev,
                            kelas: nextKelas,
                            manualClassOverride: nextKelas !== '',
                          }))
                        )}
                        {renderGenderCells(
                          pIn?.jenisKelamin ?? '',
                          (nextGender) =>
                            updateBasicRow('pindahan', idx, (prev) => ({
                              ...prev,
                              jenisKelamin: nextGender,
                            }))
                        )}
                      </tr>
                    );
                  })}

                  <tr className="h-[20px]">
                    <td colSpan={2} className={tdTotalClass}>
                      TOTAL
                    </td>
                    <td className={tdTotalClass}>
                      {summary.pindahanTotals.kelas1}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.pindahanTotals.kelas2}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.pindahanTotals.kelas3}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.pindahanTotals.nonKelas}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.pindahanTotals.umurL}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.pindahanTotals.umurP}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Sub-table L2: PASIEN DIPINDAHKAN 24 JAM TERAKHIR */}
              <table
                aria-label="Tabel Pasien Dipindahkan 24 Jam Terakhir"
                className="w-full border-collapse border border-black table-fixed"
              >
                <colgroup>
                  <col className="w-[10.50%]" />
                  <col className="w-[38.50%]" />
                  <col className="w-[4.50%]" />
                  <col className="w-[4.50%]" />
                  <col className="w-[4.50%]" />
                  <col className="w-[9.00%]" />
                  <col className="w-[5.50%]" />
                  <col className="w-[5.50%]" />
                  <col className="w-[17.50%]" />
                </colgroup>
                <thead>
                  <tr className="h-[24px]">
                    <th colSpan={9} className={`${thTitleClass} text-[10px]`}>
                      <div className="flex items-center justify-between px-1">
                        <span className="mx-auto pl-3">
                          PASIEN DIPINDAHKAN 24 JAM TERAKHIR
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAddRow('dipindahkan')}
                          title="Tambah baris Pasien Dipindahkan"
                          aria-label="Tambah baris Pasien Dipindahkan"
                          className={addRowBtnClass}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </th>
                  </tr>
                  <tr className="h-[18px]">
                    <th rowSpan={2} className={thClass}>
                      NO. RM
                    </th>
                    <th rowSpan={2} className={thClass}>
                      NAMA PASIEN
                    </th>
                    <th colSpan={3} className={thClass}>
                      KELAS
                    </th>
                    <th rowSpan={2} className={thClass}>
                      NON KELAS
                    </th>
                    <th colSpan={2} className={thClass}>
                      JENIS KELAMIN
                    </th>
                    <th rowSpan={2} className={thClass}>
                      <span className="block leading-tight">
                        JENIS
                        <br />
                        PEMBAYARAN
                      </span>
                    </th>
                  </tr>
                  <tr className="h-[18px]">
                    <th className={thClass}>1</th>
                    <th className={thClass}>2</th>
                    <th className={thClass}>3</th>
                    <th className={thClass}>L</th>
                    <th className={thClass}>P</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: mLebihRowCount }).map((_, idx) => {
                    const pOut = currentSheet.dipindahkan[idx];
                    return (
                      <tr key={`dipindahkan-${idx}`} className="h-[20px]">
                        <td className={tdInputCell}>
                          <input
                            type="text"
                            value={pOut?.noRM ?? ''}
                            aria-label={`No RM Pasien Dipindahkan baris ${idx + 1}`}
                            onChange={(e) =>
                              updateDipindahkanRow(idx, (prev) => ({
                                ...prev,
                                noRM: e.target.value.toUpperCase(),
                              }))
                            }
                            className="h-full w-full bg-transparent px-1 text-center font-mono text-[10px] text-black focus:outline-none"
                          />
                        </td>
                        <td className={`${tdInputCell} group relative`}>
                          <CensusPatientNameInput
                            namaPasien={pOut?.namaPasien ?? ''}
                            umur={pOut?.umur ?? ''}
                            ariaLabel={`Nama Pasien Dipindahkan baris ${idx + 1}`}
                            onCommit={(parsed) =>
                              updateDipindahkanRow(idx, (prev) => ({
                                ...prev,
                                ...parsed,
                              }))
                            }
                          />
                          {pOut && (
                            <button
                              type="button"
                              onClick={() =>
                                handleDeleteRow('dipindahkan', idx)
                              }
                              title="Hapus baris pasien dipindahkan"
                              className="no-print hidden group-hover:inline-flex absolute right-0.5 top-1/2 -translate-y-1/2 rounded bg-red-600 p-0.5 text-white cursor-pointer"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </td>
                        {renderKelasCells(pOut?.kelas ?? '', (nextKelas) =>
                          updateDipindahkanRow(idx, (prev) => ({
                            ...prev,
                            kelas: nextKelas,
                            manualClassOverride: nextKelas !== '',
                          }))
                        )}
                        {renderGenderCells(
                          pOut?.jenisKelamin ?? '',
                          (nextGender) =>
                            updateDipindahkanRow(idx, (prev) => ({
                              ...prev,
                              jenisKelamin: nextGender,
                            }))
                        )}
                        {renderPembayaranSelect(
                          pOut?.pembayaran ?? '',
                          `Pembayaran Pasien Dipindahkan baris ${idx + 1}`,
                          (nextPay) => {
                            emitJaminanWriteback(pOut, nextPay);
                            updateDipindahkanRow(idx, (prev) => ({
                              ...prev,
                              pembayaran: nextPay,
                            }));
                          }
                        )}
                      </tr>
                    );
                  })}

                  <tr className="h-[20px]">
                    <td colSpan={2} className={tdTotalClass}>
                      TOTAL
                    </td>
                    <td className={tdTotalClass}>
                      {summary.dipindahkanTotals.kelas1}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.dipindahkanTotals.kelas2}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.dipindahkanTotals.kelas3}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.dipindahkanTotals.nonKelas}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.dipindahkanTotals.umurL}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.dipindahkanTotals.umurP}
                    </td>
                    <td
                      className={tdTotalClass}
                      title={formatPaymentTotalTooltip(summary.dipindahkanTotals)}
                    >
                      {summary.dipindahkanTotals.payB +
                        summary.dipindahkanTotals.payK +
                        summary.dipindahkanTotals.payTHL +
                        summary.dipindahkanTotals.payT}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Right Stacked Tables: MENINGGAL <48J & >48J (50.00% with -ml-[1px] shared seam) */}
            <div className="w-[calc(50%+1px)] -ml-[1px] shrink-0 flex flex-col gap-2.5">
              {/* Sub-table R1: MENINGGAL SEBELUM 48 JAM */}
              <table
                aria-label="Tabel Pasien Meninggal Dunia Sebelum 48 Jam"
                className="w-full border-collapse border border-black table-fixed"
              >
                <colgroup>
                  <col className="w-[10.00%]" />
                  <col className="w-[29.00%]" />
                  <col className="w-[3.80%]" />
                  <col className="w-[3.80%]" />
                  <col className="w-[3.80%]" />
                  <col className="w-[7.60%]" />
                  <col className="w-[4.60%]" />
                  <col className="w-[4.60%]" />
                  <col className="w-[15.20%]" />
                  <col className="w-[17.60%]" />
                </colgroup>
                <thead>
                  <tr className="h-[24px]">
                    <th colSpan={10} className={`${thTitleClass} text-[10px]`}>
                      <div className="flex items-center justify-between px-1">
                        <span className="mx-auto pl-3">
                          PASIEN MENINGGAL DUNIA SEBELUM 48 JAM
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAddRow('meninggalKurang48')}
                          title="Tambah baris Pasien Meninggal Sebelum 48 Jam"
                          aria-label="Tambah baris Pasien Meninggal Sebelum 48 Jam"
                          className={addRowBtnClass}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </th>
                  </tr>
                  <tr className="h-[18px]">
                    <th rowSpan={2} className={thClass}>
                      NO. RM
                    </th>
                    <th rowSpan={2} className={thClass}>
                      NAMA PASIEN
                    </th>
                    <th colSpan={3} className={thClass}>
                      KELAS
                    </th>
                    <th rowSpan={2} className={thClass}>
                      NON KELAS
                    </th>
                    <th colSpan={2} className={thClass}>
                      JENIS KELAMIN
                    </th>
                    <th rowSpan={2} className={thClass}>
                      <span className="block leading-tight">
                        JENIS
                        <br />
                        PEMBAYARAN
                      </span>
                    </th>
                    <th rowSpan={2} className={thClass}>
                      DIAGNOSA KELUAR
                    </th>
                  </tr>
                  <tr className="h-[18px]">
                    <th className={thClass}>1</th>
                    <th className={thClass}>2</th>
                    <th className={thClass}>3</th>
                    <th className={thClass}>L</th>
                    <th className={thClass}>P</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: mKurangRowCount }).map((_, idx) => {
                    const d = currentSheet.meninggalKurang48[idx];
                    return (
                      <tr key={`m-kurang-${idx}`} className="h-[20px]">
                        <td className={tdInputCell}>
                          <input
                            type="text"
                            value={d?.noRM ?? ''}
                            aria-label={`No RM Meninggal <48 Jam baris ${idx + 1}`}
                            onChange={(e) =>
                              updateMeninggalRow(
                                'meninggalKurang48',
                                idx,
                                (prev) => ({
                                  ...prev,
                                  noRM: e.target.value.toUpperCase(),
                                })
                              )
                            }
                            className="h-full w-full bg-transparent px-1 text-center font-mono text-[10px] text-black focus:outline-none"
                          />
                        </td>
                        <td className={`${tdInputCell} group relative`}>
                          <CensusPatientNameInput
                            namaPasien={d?.namaPasien ?? ''}
                            umur={d?.umur ?? ''}
                            ariaLabel={`Nama Pasien Meninggal <48 Jam baris ${idx + 1}`}
                            onCommit={(parsed) =>
                              updateMeninggalRow(
                                'meninggalKurang48',
                                idx,
                                (prev) => ({
                                  ...prev,
                                  ...parsed,
                                })
                              )
                            }
                          />
                          {d && (
                            <button
                              type="button"
                              onClick={() =>
                                handleDeleteRow('meninggalKurang48', idx)
                              }
                              title="Hapus baris ini"
                              className="no-print hidden group-hover:inline-flex absolute right-0.5 top-1/2 -translate-y-1/2 rounded bg-red-600 p-0.5 text-white cursor-pointer"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </td>
                        {renderKelasCells(d?.kelas ?? '', (nextKelas) =>
                          updateMeninggalRow(
                            'meninggalKurang48',
                            idx,
                            (prev) => ({
                              ...prev,
                              kelas: nextKelas,
                              manualClassOverride: nextKelas !== '',
                            })
                          )
                        )}
                        {renderGenderCells(
                          d?.jenisKelamin ?? '',
                          (nextGender) =>
                            updateMeninggalRow(
                              'meninggalKurang48',
                              idx,
                              (prev) => ({
                                ...prev,
                                jenisKelamin: nextGender,
                              })
                            )
                        )}
                        {renderPembayaranSelect(
                          d?.pembayaran ?? '',
                          `Pembayaran Meninggal <48 Jam baris ${idx + 1}`,
                          (nextPay) => {
                            emitJaminanWriteback(d, nextPay);
                            updateMeninggalRow(
                              'meninggalKurang48',
                              idx,
                              (prev) => ({
                                ...prev,
                                pembayaran: nextPay,
                              })
                            );
                          }
                        )}
                        <td className={tdInputCell}>
                          <input
                            type="text"
                            value={d?.diagnosaKeluar ?? ''}
                            aria-label={`Diagnosa Meninggal <48 Jam baris ${idx + 1}`}
                            onChange={(e) =>
                              updateMeninggalRow(
                                'meninggalKurang48',
                                idx,
                                (prev) => ({
                                  ...prev,
                                  diagnosaKeluar: e.target.value.toUpperCase(),
                                })
                              )
                            }
                            onBlur={(e) =>
                              emitDiagnosaPulangWriteback(d, {
                                diagnosaKeluar: e.target.value.toUpperCase(),
                              })
                            }
                            className="h-full w-full bg-transparent px-1 text-center text-[10px] text-black focus:outline-none"
                          />
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="h-[20px]">
                    <td colSpan={2} className={tdTotalClass}>
                      TOTAL
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalKurang48Totals.kelas1}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalKurang48Totals.kelas2}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalKurang48Totals.kelas3}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalKurang48Totals.nonKelas}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalKurang48Totals.umurL}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalKurang48Totals.umurP}
                    </td>
                    <td
                      className={tdTotalClass}
                      title={formatPaymentTotalTooltip(
                        summary.meninggalKurang48Totals
                      )}
                    >
                      {summary.meninggalKurang48Totals.payB +
                        summary.meninggalKurang48Totals.payK +
                        summary.meninggalKurang48Totals.payTHL +
                        summary.meninggalKurang48Totals.payT}
                    </td>
                    <td className="border border-black bg-[#D9D9D9]" />
                  </tr>
                </tbody>
              </table>

              {/* Sub-table R2: MENINGGAL SESUDAH 48 JAM */}
              <table
                aria-label="Tabel Pasien Meninggal Dunia Sesudah 48 Jam"
                className="w-full border-collapse border border-black table-fixed"
              >
                <colgroup>
                  <col className="w-[10.00%]" />
                  <col className="w-[29.00%]" />
                  <col className="w-[3.80%]" />
                  <col className="w-[3.80%]" />
                  <col className="w-[3.80%]" />
                  <col className="w-[7.60%]" />
                  <col className="w-[4.60%]" />
                  <col className="w-[4.60%]" />
                  <col className="w-[15.20%]" />
                  <col className="w-[17.60%]" />
                </colgroup>
                <thead>
                  <tr className="h-[24px]">
                    <th colSpan={10} className={`${thTitleClass} text-[10px]`}>
                      <div className="flex items-center justify-between px-1">
                        <span className="mx-auto pl-3">
                          PASIEN MENINGGAL DUNIA SESUDAH 48 JAM
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAddRow('meninggalLebih48')}
                          title="Tambah baris Pasien Meninggal Sesudah 48 Jam"
                          aria-label="Tambah baris Pasien Meninggal Sesudah 48 Jam"
                          className={addRowBtnClass}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </th>
                  </tr>
                  <tr className="h-[18px]">
                    <th rowSpan={2} className={thClass}>
                      NO. RM
                    </th>
                    <th rowSpan={2} className={thClass}>
                      NAMA PASIEN
                    </th>
                    <th colSpan={3} className={thClass}>
                      KELAS
                    </th>
                    <th rowSpan={2} className={thClass}>
                      NON KELAS
                    </th>
                    <th colSpan={2} className={thClass}>
                      JENIS KELAMIN
                    </th>
                    <th rowSpan={2} className={thClass}>
                      <span className="block leading-tight">
                        JENIS
                        <br />
                        PEMBAYARAN
                      </span>
                    </th>
                    <th rowSpan={2} className={thClass}>
                      DIAGNOSA KELUAR
                    </th>
                  </tr>
                  <tr className="h-[18px]">
                    <th className={thClass}>1</th>
                    <th className={thClass}>2</th>
                    <th className={thClass}>3</th>
                    <th className={thClass}>L</th>
                    <th className={thClass}>P</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: mLebihRowCount }).map((_, idx) => {
                    const d = currentSheet.meninggalLebih48[idx];
                    return (
                      <tr key={`m-lebih-${idx}`} className="h-[20px]">
                        <td className={tdInputCell}>
                          <input
                            type="text"
                            value={d?.noRM ?? ''}
                            aria-label={`No RM Meninggal >48 Jam baris ${idx + 1}`}
                            onChange={(e) =>
                              updateMeninggalRow(
                                'meninggalLebih48',
                                idx,
                                (prev) => ({
                                  ...prev,
                                  noRM: e.target.value.toUpperCase(),
                                })
                              )
                            }
                            className="h-full w-full bg-transparent px-1 text-center font-mono text-[10px] text-black focus:outline-none"
                          />
                        </td>
                        <td className={`${tdInputCell} group relative`}>
                          <CensusPatientNameInput
                            namaPasien={d?.namaPasien ?? ''}
                            umur={d?.umur ?? ''}
                            ariaLabel={`Nama Pasien Meninggal >48 Jam baris ${idx + 1}`}
                            onCommit={(parsed) =>
                              updateMeninggalRow(
                                'meninggalLebih48',
                                idx,
                                (prev) => ({
                                  ...prev,
                                  ...parsed,
                                })
                              )
                            }
                          />
                          {d && (
                            <button
                              type="button"
                              onClick={() =>
                                handleDeleteRow('meninggalLebih48', idx)
                              }
                              title="Hapus baris ini"
                              className="no-print hidden group-hover:inline-flex absolute right-0.5 top-1/2 -translate-y-1/2 rounded bg-red-600 p-0.5 text-white cursor-pointer"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </td>
                        {renderKelasCells(d?.kelas ?? '', (nextKelas) =>
                          updateMeninggalRow(
                            'meninggalLebih48',
                            idx,
                            (prev) => ({
                              ...prev,
                              kelas: nextKelas,
                              manualClassOverride: nextKelas !== '',
                            })
                          )
                        )}
                        {renderGenderCells(
                          d?.jenisKelamin ?? '',
                          (nextGender) =>
                            updateMeninggalRow(
                              'meninggalLebih48',
                              idx,
                              (prev) => ({
                                ...prev,
                                jenisKelamin: nextGender,
                              })
                            )
                        )}
                        {renderPembayaranSelect(
                          d?.pembayaran ?? '',
                          `Pembayaran Meninggal >48 Jam baris ${idx + 1}`,
                          (nextPay) => {
                            emitJaminanWriteback(d, nextPay);
                            updateMeninggalRow(
                              'meninggalLebih48',
                              idx,
                              (prev) => ({
                                ...prev,
                                pembayaran: nextPay,
                              })
                            );
                          }
                        )}
                        <td className={tdInputCell}>
                          <input
                            type="text"
                            value={d?.diagnosaKeluar ?? ''}
                            aria-label={`Diagnosa Meninggal >48 Jam baris ${idx + 1}`}
                            onChange={(e) =>
                              updateMeninggalRow(
                                'meninggalLebih48',
                                idx,
                                (prev) => ({
                                  ...prev,
                                  diagnosaKeluar: e.target.value.toUpperCase(),
                                })
                              )
                            }
                            onBlur={(e) =>
                              emitDiagnosaPulangWriteback(d, {
                                diagnosaKeluar: e.target.value.toUpperCase(),
                              })
                            }
                            className="h-full w-full bg-transparent px-1 text-center text-[10px] text-black focus:outline-none"
                          />
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="h-[20px]">
                    <td colSpan={2} className={tdTotalClass}>
                      TOTAL
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalLebih48Totals.kelas1}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalLebih48Totals.kelas2}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalLebih48Totals.kelas3}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalLebih48Totals.nonKelas}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalLebih48Totals.umurL}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.meninggalLebih48Totals.umurP}
                    </td>
                    <td
                      className={tdTotalClass}
                      title={formatPaymentTotalTooltip(
                        summary.meninggalLebih48Totals
                      )}
                    >
                      {summary.meninggalLebih48Totals.payB +
                        summary.meninggalLebih48Totals.payK +
                        summary.meninggalLebih48Totals.payTHL +
                        summary.meninggalLebih48Totals.payT}
                    </td>
                    <td className="border border-black bg-[#D9D9D9]" />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* =================================================================== */}
          {/* BAND 3: REKAPITULASI (ROWS 1..15) | KETERANGAN & CATATAN            */}
          {/* =================================================================== */}
          <div className="mt-2.5 flex items-start gap-6">
            {/* Left: REKAPITULASI TABLE (46.2% fluid full-fit) */}
            <div className="w-[46.2%] min-w-[460px] shrink-0">
              <div className="border border-b-0 border-black bg-[#02499C] py-1 text-center font-bold text-[10px] text-white uppercase">
                REKAPITULASI
              </div>
              <table
                aria-label="Tabel Rekapitulasi Sensus Harian Rawat Inap"
                className="w-full border-collapse border border-black table-fixed"
              >
                <colgroup>
                  <col className="w-[5.75%]" />
                  <col className="w-[27.92%]" />
                  <col className="w-[8.12%]" />
                  <col className="w-[6.43%]" />
                  <col className="w-[6.43%]" />
                  <col className="w-[9.81%]" />
                  <col className="w-[7.78%]" />
                  <col className="w-[7.78%]" />
                  <col className="w-[4.74%]" />
                  <col className="w-[4.74%]" />
                  <col className="w-[4.74%]" />
                  <col className="w-[5.76%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th className={thClass}>NO</th>
                    <th colSpan={5} className={thClass}>
                      KETERANGAN
                    </th>
                    <th className={thClass}>L</th>
                    <th className={thClass}>P</th>
                    <th
                      colSpan={4}
                      rowSpan={6}
                      className="border border-black bg-[#D9D9D9]"
                    />
                  </tr>
                </thead>
                <tbody>
                  {/* Row 1: PASIEN SEHARI SEBELUMNYA (Editable inline) */}
                  <tr>
                    <td className={tdTotalClass}>1</td>
                    <td
                      colSpan={5}
                      className="border border-black px-2 py-0.5 font-bold text-[10px]"
                    >
                      PASIEN SEHARI SEBELUMNYA
                    </td>
                    <td className={tdInputCell}>
                      <input
                        type="number"
                        aria-label="Pasien Sehari Sebelumnya Laki-laki"
                        value={currentSheet.pasienSebelumnyaL}
                        onChange={(e) =>
                          handleMetaNumberChange(
                            'pasienSebelumnyaL',
                            e.target.value
                          )
                        }
                        className="w-full bg-transparent text-center font-bold font-mono text-[10px] text-black focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                    </td>
                    <td className={tdInputCell}>
                      <input
                        type="number"
                        aria-label="Pasien Sehari Sebelumnya Perempuan"
                        value={currentSheet.pasienSebelumnyaP}
                        onChange={(e) =>
                          handleMetaNumberChange(
                            'pasienSebelumnyaP',
                            e.target.value
                          )
                        }
                        className="w-full bg-transparent text-center font-bold font-mono text-[10px] text-black focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                    </td>
                  </tr>

                  {/* Row 2: PASIEN MASUK DALAM 24 JAM TERAKHIR */}
                  <tr>
                    <td className={tdTotalClass}>2</td>
                    <td
                      colSpan={5}
                      className="border border-black px-2 py-0.5 font-bold text-[10px]"
                    >
                      PASIEN MASUK DALAM 24 JAM TERAKHIR
                    </td>
                    <td className={tdTotalClass}>{summary.recap.masukL}</td>
                    <td className={tdTotalClass}>{summary.recap.masukP}</td>
                  </tr>

                  {/* Row 3: PASIEN PINDAH DARI RUANG LAIN */}
                  <tr>
                    <td className={tdTotalClass}>3</td>
                    <td
                      colSpan={5}
                      className="border border-black px-2 py-0.5 font-bold text-[10px]"
                    >
                      PASIEN PINDAH DARI RUANG LAIN
                    </td>
                    <td className={tdTotalClass}>{summary.recap.pindahanL}</td>
                    <td className={tdTotalClass}>{summary.recap.pindahanP}</td>
                  </tr>

                  {/* Row 4: JUMLAH 1+2+3 */}
                  <tr>
                    <td className={tdTotalClass}>4</td>
                    <td
                      colSpan={5}
                      className="border border-black px-2 py-0.5 font-bold text-[10px]"
                    >
                      JUMLAH 1+2+3
                    </td>
                    <td className={tdTotalClass}>{summary.recap.jumlah123L}</td>
                    <td className={tdTotalClass}>{summary.recap.jumlah123P}</td>
                  </tr>

                  {/* Row 5: LAMA DIRAWAT (LOS) */}
                  <tr>
                    <td className={tdTotalClass}>5</td>
                    <td
                      colSpan={5}
                      className="border border-black px-2 py-0.5 font-bold text-[10px]"
                    >
                      LAMA DIRAWAT (LOS)
                    </td>
                    <td colSpan={2} className={tdTotalClass}>
                      {summary.recap.totalLos}
                    </td>
                  </tr>

                  {/* Sub-header for Rows 6..9 */}
                  <tr>
                    <td className="border border-black" />
                    <td colSpan={5} className="border border-black" />
                    <td className={thClass}>L</td>
                    <td className={thClass}>P</td>
                    <td className={thClass}>B</td>
                    <td className={thClass}>K</td>
                    <td className={thClass}>T</td>
                    <td className={thClass}>THL</td>
                  </tr>

                  {/* Row 6: PASIEN KELUAR HIDUP */}
                  <tr>
                    <td className={tdTotalClass}>6</td>
                    <td
                      colSpan={5}
                      className="border border-black px-2 py-0.5 font-bold text-[10px]"
                    >
                      PASIEN KELUAR HIDUP
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.keluarHidupL}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.keluarHidupP}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.keluarHidupB}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.keluarHidupK}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.keluarHidupT}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.keluarHidupTHL}
                    </td>
                  </tr>

                  {/* Row 7: PASIEN DIPINDAHKAN KE RUANG LAIN */}
                  <tr>
                    <td className={tdTotalClass}>7</td>
                    <td
                      colSpan={5}
                      className="border border-black px-2 py-0.5 font-bold text-[10px]"
                    >
                      PASIEN DIPINDAHKAN KE RUANG LAIN
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.dipindahkanL}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.dipindahkanP}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.dipindahkanB}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.dipindahkanK}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.dipindahkanT}
                    </td>
                    <td className={tdTotalClass}>
                      {summary.recap.dipindahkanTHL}
                    </td>
                  </tr>

                  {/* Row 8: PASIEN MENINGGAL DUNIA */}
                  <tr>
                    <td className={tdTotalClass}>8</td>
                    <td
                      colSpan={5}
                      className="border border-black px-2 py-0.5 font-bold text-[10px]"
                    >
                      PASIEN MENINGGAL DUNIA
                    </td>
                    <td className={tdTotalClass}>{summary.recap.meninggalL}</td>
                    <td className={tdTotalClass}>{summary.recap.meninggalP}</td>
                    <td className={tdTotalClass}>{summary.recap.meninggalB}</td>
                    <td className={tdTotalClass}>{summary.recap.meninggalK}</td>
                    <td className={tdTotalClass}>{summary.recap.meninggalT}</td>
                    <td className={tdTotalClass}>
                      {summary.recap.meninggalTHL}
                    </td>
                  </tr>

                  {/* Row 9: JUMLAH 6+7+8 */}
                  <tr>
                    <td className={tdTotalClass}>9</td>
                    <td
                      colSpan={5}
                      className="border border-black px-2 py-0.5 font-bold text-[10px]"
                    >
                      JUMLAH 6+7+8
                    </td>
                    <td className={tdTotalClass}>{summary.recap.jumlah678L}</td>
                    <td className={tdTotalClass}>{summary.recap.jumlah678P}</td>
                    <td className={tdTotalClass}>{summary.recap.jumlah678B}</td>
                    <td className={tdTotalClass}>{summary.recap.jumlah678K}</td>
                    <td className={tdTotalClass}>{summary.recap.jumlah678T}</td>
                    <td className={tdTotalClass}>
                      {summary.recap.jumlah678THL}
                    </td>
                  </tr>

                  {/* Row 10: SISA PASIEN YG DIRAWAT DALAM 24 JAM */}
                  <tr>
                    <td className={tdTotalClass}>10</td>
                    <td
                      colSpan={5}
                      className="border border-black px-2 py-0.5 font-bold text-[10px]"
                    >
                      SISA PASIEN YG DIRAWAT DALAM 24 JAM
                    </td>
                    <td className={tdTotalClass}>{summary.recap.sisaL}</td>
                    <td className={tdTotalClass}>{summary.recap.sisaP}</td>
                    <td
                      colSpan={4}
                      className="border border-black bg-[#D9D9D9]"
                    />
                  </tr>

                  {/* Row 11: KELAS (2 physical rows) */}
                  <tr>
                    <td rowSpan={2} className={tdTotalClass}>
                      11
                    </td>
                    <td
                      rowSpan={2}
                      className="border border-black px-2 py-0.5 text-center font-bold text-[10px]"
                    >
                      KELAS
                    </td>
                    <td className={thClass}>1</td>
                    <td className={thClass}>2</td>
                    <td className={thClass}>3</td>
                    <td className={`${thClass} text-[8px]`}>NON KELAS</td>
                    <td colSpan={6} rowSpan={7} className="border-0 bg-white" />
                  </tr>
                  <tr>
                    <td className={tdTotalClass}>{summary.recap.kelas1}</td>
                    <td className={tdTotalClass}>{summary.recap.kelas2}</td>
                    <td className={tdTotalClass}>{summary.recap.kelas3}</td>
                    <td className={tdTotalClass}>{summary.recap.nonKelas}</td>
                  </tr>

                  {/* Row 12: CARA PASIEN PULANG (2 physical rows) */}
                  <tr>
                    <td rowSpan={2} className={tdTotalClass}>
                      12
                    </td>
                    <td
                      rowSpan={2}
                      className="border border-black px-2 py-0.5 text-center font-bold text-[10px]"
                    >
                      CARA PASIEN PULANG
                    </td>
                    <td className={`${thClass} text-[9px]`}>SEMBUH</td>
                    <td className={`${thClass} text-[9px]`}>APS</td>
                    <td colSpan={2} className={`${thClass} text-[9px]`}>
                      DIRUJUK
                    </td>
                  </tr>
                  <tr>
                    <td className={tdTotalClass}>
                      {summary.recap.pulangSembuh}
                    </td>
                    <td className={tdTotalClass}>{summary.recap.pulangAps}</td>
                    <td colSpan={2} className={tdTotalClass}>
                      {summary.recap.pulangDirujuk}
                    </td>
                  </tr>

                  {/* Subheader for Rows 13..15: JUMLAH TEMPAT TIDUR */}
                  <tr>
                    <td colSpan={4} className={thClass}>
                      JUMLAH TEMPAT TIDUR
                    </td>
                    <td colSpan={2} rowSpan={4} className="border-0 bg-white" />
                  </tr>

                  {/* Row 13: TERSEDIA (Editable inline) */}
                  <tr>
                    <td className={tdTotalClass}>13</td>
                    <td className="border border-black px-2 py-0.5 font-bold text-[9px]">
                      TERSEDIA
                    </td>
                    <td colSpan={2} className={tdInputCell}>
                      <input
                        type="number"
                        aria-label="Jumlah Tempat Tidur Tersedia"
                        value={currentSheet.tempatTidurTersedia}
                        onChange={(e) =>
                          handleMetaNumberChange(
                            'tempatTidurTersedia',
                            e.target.value
                          )
                        }
                        className="w-full bg-transparent text-center font-bold font-mono text-[10px] text-black focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                    </td>
                  </tr>

                  {/* Row 14: TERISI */}
                  <tr>
                    <td className={tdTotalClass}>14</td>
                    <td className="border border-black px-2 py-0.5 font-bold text-[9px]">
                      TERISI
                    </td>
                    <td colSpan={2} className={tdTotalClass}>
                      {summary.recap.ttTerisi}
                    </td>
                  </tr>

                  {/* Row 15: KOSONG */}
                  <tr>
                    <td className={tdTotalClass}>15</td>
                    <td className="border border-black px-2 py-0.5 font-bold text-[9px]">
                      KOSONG
                    </td>
                    <td colSpan={2} className={tdTotalClass}>
                      {summary.recap.ttKosong}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Right: KETERANGAN & CATATAN */}
            <div className="flex-1 grid grid-cols-2 gap-8 pt-4 text-[11px] leading-relaxed text-black">
              <div>
                <p className="font-bold uppercase">KETERANGAN :</p>
                <ul className="mt-1 space-y-0.5">
                  <li>L : Laki-laki</li>
                  <li>P : Perempuan</li>
                  <li>B : BPJS</li>
                  <li>K : KTP/KK</li>
                  <li>T : Tunai</li>
                  <li>APS : Atas permintaan pasien</li>
                </ul>
              </div>
              <div>
                <p className="font-bold uppercase">CATATAN :</p>
                <ul className="mt-1 space-y-0.5">
                  <li>Hari Masuk Dihitung</li>
                  <li>Hari Keluar Dihitung</li>
                  <li>
                    Hari Masuk dan Hari Keluar Pada Hari Yang Sama Dihitung Satu
                    Hari
                  </li>
                </ul>
              </div>
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* Modal Konfirmasi Hapus Baris Sensus (Ya / Tidak) */}
      {pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-census-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          onClick={() => setPendingDelete(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#E6E9F5] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="confirm-delete-census-title"
              className="font-heading text-sm font-bold text-[#171928]"
            >
              Konfirmasi Hapus Data
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#555B75]">
              Apakah Anda yakin ingin menghapus data{' '}
              <span className="font-bold text-[#171928]">
                {pendingDelete.namaPasien || `baris ke-${pendingDelete.idx + 1}`}
              </span>
              {pendingDelete.noRM ? (
                <>
                  {' '}
                  (No. RM{' '}
                  <span className="font-mono font-bold text-[#171928]">
                    {pendingDelete.noRM}
                  </span>
                  )
                </>
              ) : null}{' '}
              pada tabel{' '}
              <span className="font-semibold text-[#171928]">
                {SECTION_LABELS[pendingDelete.section]}
              </span>
              ?
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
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
    </div>
  );
}
