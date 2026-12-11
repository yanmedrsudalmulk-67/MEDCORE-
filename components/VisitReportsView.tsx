'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
} from 'lucide-react';
import type {
  CityVisitMonthRow,
  HospitalVisitReportsData,
  VisitReportCountsRow,
  VisitReportSheetTab,
} from '@/lib/rm-types';
import {
  MONTH_NAMES_ID,
  MONTH_SHORT_NAMES_ID,
  buildCsvContent,
  calculateCityVisitRowTotal,
  calculateCityVisitTotals,
  calculateRajalTotals,
  calculateVisitReportRowTotal,
  getLocalCurrentMonthYear,
} from '@/lib/rm-calculations';

interface VisitReportsViewProps {
  data: HospitalVisitReportsData;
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
  onExportCsv: (filename: string, csvContent: string, description: string) => void;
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
];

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
  onUpdateKunjunganRow,
  onUpdateKunjunganBulanLabel,
  onUpdateCityVisitRow,
  onUpdateCityVisitYear,
  onExportCsv,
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

  function handleExportActiveSheetCsv() {
    if (activeSheet === 'kunjungan_rajal_ranap') {
      const headers = [
        'NO',
        'POLI',
        'KTP KK',
        'TUNAI',
        'BPJS',
        'BANKESOS',
        'PROGNAS TCM',
        'JAMINAN',
        'KETENAGA KERJAAN',
        'JAMINAN THL',
        'JASA RAHARJA',
        'MCU HAJI',
        'JUMLAH',
        'LAKI-LAKI',
        'PEREMPUAN',
        'LAMA',
        'BARU',
      ];
      const rows: (string | number)[][] = [
        ...rajalRows.map((r) => [
          r.no,
          r.label,
          r.ktpKk,
          r.tunai,
          r.bpjs,
          r.bankesos,
          r.prognasTcm,
          r.jaminan,
          r.ketenagaKerjaan,
          r.jaminanThl,
          r.jasaRaharja,
          r.mcuHaji,
          calculateVisitReportRowTotal(r),
          r.lakiLaki,
          r.perempuan,
          r.lama,
          r.baru,
        ]),
        [
          '',
          'JUMLAH RAJAL',
          rajalTotals.ktpKk,
          rajalTotals.tunai,
          rajalTotals.bpjs,
          rajalTotals.bankesos,
          rajalTotals.prognasTcm,
          rajalTotals.jaminan,
          rajalTotals.ketenagaKerjaan,
          rajalTotals.jaminanThl,
          rajalTotals.jasaRaharja,
          rajalTotals.mcuHaji,
          rajalTotals.jumlah,
          rajalTotals.lakiLaki,
          rajalTotals.perempuan,
          rajalTotals.lama,
          rajalTotals.baru,
        ],
        ...ranapRows.map((r) => [
          r.no,
          r.label,
          r.ktpKk,
          r.tunai,
          r.bpjs,
          r.bankesos,
          r.prognasTcm,
          r.jaminan,
          r.ketenagaKerjaan,
          r.jaminanThl,
          r.jasaRaharja,
          r.mcuHaji,
          calculateVisitReportRowTotal(r),
          r.lakiLaki,
          r.perempuan,
          r.lama,
          r.baru,
        ]),
      ];
      const csv = buildCsvContent(headers, rows);
      const slug = data.kunjunganBulanLabel.toLowerCase().replace(/\s+/g, '-');
      onExportCsv(
        `laporan-kunjungan-rajal-ranap-${slug}.csv`,
        csv,
        'Laporan Kunjungan Rawat Jalan & Rawat Inap (.csv) berhasil diunduh.'
      );
    } else {
      const headers = [
        'NO',
        'BULAN',
        'DALAM KOTA (LAKI-LAKI)',
        'DALAM KOTA (PEREMPUAN)',
        'LUAR KOTA (LAKI-LAKI)',
        'LUAR KOTA (PEREMPUAN)',
        'TOTAL',
      ];
      const rows: (string | number)[][] = [
        ...data.kotaLuarKotaRows.map((r) => [
          r.no,
          r.bulan,
          r.dalamKotaL,
          r.dalamKotaP,
          r.luarKotaL,
          r.luarKotaP,
          calculateCityVisitRowTotal(r),
        ]),
        [
          '',
          'TOTAL',
          cityTotals.dalamKotaL,
          cityTotals.dalamKotaP,
          cityTotals.luarKotaL,
          cityTotals.luarKotaP,
          cityTotals.total,
        ],
      ];
      const csv = buildCsvContent(headers, rows);
      onExportCsv(
        `laporan-pasien-rajal-kota-luar-kota-${data.kotaLuarKotaYear}.csv`,
        csv,
        'Laporan Pasien Rawat Jalan Kota & Luar Kota (.csv) berhasil diunduh.'
      );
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
          <h1 className="font-heading text-xl sm:text-[28px] font-bold tracking-tight text-[#02499C] leading-tight text-balance">
            LAPORAN KUNJUNGAN &amp; PASIEN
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

          <button
            type="button"
            onClick={handleExportActiveSheetCsv}
            className="neu-pill-3d inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-[#000000] hover:text-[#02499C] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#02499C]" aria-hidden="true" />
            <span>Unduh CSV</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="neu-pill-3d inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-[#000000] hover:text-[#02499C] cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-[#02499C]" aria-hidden="true" />
            <span>Cetak</span>
          </button>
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
          ) : (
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
          )}
        </div>
      </div>
    </div>
  );
}
