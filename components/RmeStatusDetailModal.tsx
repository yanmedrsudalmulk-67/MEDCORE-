'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import type {
  KlpcmServiceType,
  RmeDocumentPreviewPayload,
  RmePatientDetailItem,
  RmePatientDetailPayload,
} from '@/lib/rm-types';

interface RmeStatusDetailModalProps {
  isOpen: boolean;
  noRawat: string | null;
  layanan: KlpcmServiceType;
  onClose: () => void;
}

function getStatusBadgeClasses(
  tone: RmePatientDetailPayload['header']['statusPulangTone']
): string {
  switch (tone) {
    case 'green':
      return 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC]';
    case 'blue':
      return 'bg-[#DBEAFE] text-[#1E40AF] border-[#93C5FD]';
    case 'orange':
      return 'bg-[#FFEDD5] text-[#C2410C] border-[#FED7AA]';
    case 'red':
      return 'bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]';
    case 'amber':
      return 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]';
    default:
      return 'bg-[#F3F4F6] text-[#4B5563] border-[#D1D5DB]';
  }
}

function getPreviewBadgeClasses(
  tone?: 'green' | 'blue' | 'red' | 'amber' | 'slate'
): string {
  switch (tone) {
    case 'green':
      return 'bg-[#DCFCE7] text-[#166534] border border-[#86EFAC] px-2 py-0.5 rounded font-bold';
    case 'blue':
      return 'bg-[#DBEAFE] text-[#1E40AF] border border-[#93C5FD] px-2 py-0.5 rounded font-bold';
    case 'red':
      return 'bg-[#FEE2E2] text-[#991B1B] border border-[#FCA5A5] px-2 py-0.5 rounded font-bold';
    case 'amber':
      return 'bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] px-2 py-0.5 rounded font-bold';
    default:
      return '';
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openPrintableStatusWindow(detail: RmePatientDetailPayload) {
  const isRanap = detail.layanan === 'ranap';
  const serviceTitle = isRanap
    ? 'RAWAT INAP'
    : detail.layanan === 'igd'
      ? 'IGD'
      : 'RAWAT JALAN';
  const progressColor =
    detail.summary.completenessPct >= 100
      ? '#22c55e'
      : detail.summary.completenessPct >= 60
        ? '#eab308'
        : '#ef4444';

  const missingRowsHtml = detail.missingMandatory
    .map(
      (item, idx) => `
      <tr style="background:#fff5f5;">
        <td align="center" style="color:#991b1b;"><b>${idx + 1}</b></td>
        <td><b style="color:#991b1b;">${escapeHtml(item.nmDokumen)}</b></td>
        <td align="center"><span style="color:#991b1b;font-weight:bold;">✕ Belum Diisi</span></td>
        <td align="center"><span style="color:#b45309;font-weight:bold;">${escapeHtml(item.prioritasText || 'Wajib Diisi')}</span></td>
      </tr>`
    )
    .join('');

  const filledRowsHtml = detail.filledMandatory
    .map(
      (item, idx) => `
      <tr style="background:${idx % 2 === 0 ? '#f8fafc' : '#ffffff'};">
        <td align="center"><b>${idx + 1}</b></td>
        <td><b>${escapeHtml(item.nmDokumen)}</b></td>
        <td align="center"><span style="color:#166534;font-weight:bold;">✓ ${escapeHtml(item.statusText)}</span></td>
      </tr>`
    )
    .join('');

  const supportRowsHtml = detail.supportingDocs
    .map(
      (item, idx) => `
      <tr style="background:${idx % 2 === 0 ? '#f8fafc' : '#ffffff'};">
        <td align="center"><b>${idx + 1}</b></td>
        <td>${escapeHtml(item.nmDokumen)}</td>
        <td align="center"><span style="color:#0369a1;font-weight:bold;">✓ ${escapeHtml(item.statusText)}</span></td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Status Data RME - ${escapeHtml(detail.header.noRawat)}</title>
  <style>
    body { font-family: Tahoma, Arial, sans-serif; font-size: 11px; color: #1e293b; margin: 16px; }
    h2 { margin: 0 0 8px 0; font-size: 14px; color: #0f4c5c; text-align: center; }
    .sub { text-align: center; font-size: 10px; color: #475569; margin-bottom: 10px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    .hdr { background: #f8fafc; border: 1px solid #cbd5e1; }
    .hdr td { padding: 4px 8px; }
    .data th { color: #fff; padding: 5px 7px; border: 1px solid #cbd5e1; text-align: left; }
    .data td { border: 1px solid #cbd5e1; padding: 4px 7px; }
    .sec { font-weight: bold; font-size: 11.5px; margin: 10px 0 4px 0; }
    .box { padding: 8px 10px; border-radius: 5px; margin-bottom: 10px; }
    @media print { body { margin: 8px; } }
  </style></head><body>
  <h2>STATUS DATA REKAM MEDIS ELEKTRONIK (RME) ${serviceTitle}</h2>
  <div class="sub">UOBK RSUD AL-MULK KOTA SUKABUMI · Dicetak via MEDCORE</div>
  <table class="hdr">
    <tr>
      <td width="15%"><b>No. Rawat</b></td><td width="35%">: ${escapeHtml(detail.header.noRawat)}</td>
      <td width="18%"><b>No. Rekam Medis</b></td><td width="32%">: <b>${escapeHtml(detail.header.noRM)}</b></td>
    </tr>
    <tr>
      <td><b>Nama Pasien</b></td><td>: <b>${escapeHtml(detail.header.namaPasien)}</b> (${escapeHtml(detail.header.jenisKelaminLabel)} / ${escapeHtml(detail.header.umurText)})</td>
      <td><b>${isRanap ? 'Tgl. Masuk Ranap' : 'Tgl. Kunjungan'}</b></td><td>: ${escapeHtml(detail.header.tglMasukLabel)}</td>
    </tr>
    <tr>
      <td><b>${isRanap ? 'Ruang / Bangsal' : 'Poliklinik / Unit'}</b></td><td>: <b>${escapeHtml(detail.header.ruangAtauPoliLabel)}${detail.header.kamarKelasLabel ? ` (${escapeHtml(detail.header.kamarKelasLabel)})` : ''}</b></td>
      <td><b>${isRanap ? 'Status Pulang' : 'Status Periksa'}</b></td><td>: <b>${escapeHtml(detail.header.statusPulangLabel)}</b></td>
    </tr>
    <tr>
      <td><b>DPJP Utama</b></td><td>: ${escapeHtml(detail.header.dpjpUtama)}</td>
      <td><b>Cara Bayar / Penjamin</b></td><td>: ${escapeHtml(detail.header.penjamin)}</td>
    </tr>
  </table>
  <div class="box" style="background:${detail.summary.isComplete ? '#f0fdf4' : '#fff1f2'}; border:1px solid ${detail.summary.isComplete ? '#86efac' : '#fca5a5'};">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <b>AUDIT KELENGKAPAN RME ${serviceTitle}: ${detail.summary.filledCount} / ${detail.summary.totalMandatory} Dokumen Wajib Terisi (${detail.summary.completenessPct.toFixed(1)}%)</b>
      <b style="color:${detail.summary.isComplete ? '#166534' : '#991b1b'};">${detail.summary.isComplete ? '✓ LENGKAP 100% (STANDAR MUTU)' : `⚠ BELUM LENGKAP (${detail.summary.missingCount} DOKUMEN KLPCM)`}</b>
    </div>
    <div style="background:#e2e8f0;height:10px;border-radius:4px;margin-top:6px;">
      <div style="background:${progressColor};height:10px;border-radius:4px;width:${Math.min(100, detail.summary.completenessPct)}%;"></div>
    </div>
  </div>
  ${
    detail.missingMandatory.length > 0
      ? `<div class="sec" style="color:#991b1b;">⚠ DOKUMEN WAJIB YANG BELUM TERISI (KLPCM):</div>
      <table class="data"><thead><tr style="background:#991b1b;"><th width="6%" style="text-align:center;">No.</th><th width="54%">Nama Dokumen Wajib</th><th width="20%" style="text-align:center;">Status Data</th><th width="20%" style="text-align:center;">Prioritas Asuhan</th></tr></thead><tbody>${missingRowsHtml}</tbody></table>`
      : ''
  }
  ${
    detail.filledMandatory.length > 0
      ? `<div class="sec" style="color:#0f4c5c;">● DOKUMEN WAJIB YANG SUDAH TERISI (VERIFIED):</div>
      <table class="data"><thead><tr style="background:#0f4c5c;"><th width="6%" style="text-align:center;">No.</th><th width="70%">Nama Dokumen RME</th><th width="24%" style="text-align:center;">Status Data</th></tr></thead><tbody>${filledRowsHtml}</tbody></table>`
      : ''
  }
  ${
    detail.supportingDocs.length > 0
      ? `<div class="sec" style="color:#334155;">● DOKUMEN PENDUKUNG / OBSERVASI & TINDAKAN LAINNYA YANG TERSEDIA:</div>
      <table class="data"><thead><tr style="background:#334155;"><th width="6%" style="text-align:center;">No.</th><th width="70%">Nama Dokumen / Formulir Tambahan</th><th width="24%" style="text-align:center;">Status Data</th></tr></thead><tbody>${supportRowsHtml}</tbody></table>`
      : ''
  }
  <div class="box" style="background:#f8fafc;border:1px solid #cbd5e1;">
    <b>Status Verifikasi Rekam Medis: </b>
    <span style="color:${detail.summary.isComplete ? '#166534' : '#991b1b'};font-weight:bold;">${escapeHtml(detail.verificationMessage)}</span>
  </div>
  </body></html>`;

  const w = window.open('', '_blank', 'width=960,height=780');
  if (!w) {
    window.print();
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  window.setTimeout(() => {
    w.print();
  }, 250);
}

export default function RmeStatusDetailModal({
  isOpen,
  noRawat,
  layanan,
  onClose,
}: RmeStatusDetailModalProps) {
  const [detail, setDetail] = useState<RmePatientDetailPayload | null>(null);
  const [loading, setLoading] = useState(Boolean(isOpen && noRawat));
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<RmeDocumentPreviewPayload | null>(
    null
  );
  const [activePreviewTitle, setActivePreviewTitle] = useState<string>('');

  useEffect(() => {
    if (!isOpen || !noRawat) return;
    let cancelled = false;
    async function fetchDetail() {
      try {
        const qs = new URLSearchParams({
          noRawat: noRawat!,
          layanan,
        });
        const res = await fetch(`/api/simrs/rme/detail?${qs.toString()}`, {
          cache: 'no-store',
        });
        const json = (await res.json()) as {
          ok?: boolean;
          data?: RmePatientDetailPayload;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error || 'Gagal memuat Status Data RME dari SIMRS.');
        }
        setError(null);
        setDetail(json.data);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Gagal terhubung ke SIMRS untuk membaca Status Data RME.'
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void fetchDetail();
    return () => {
      cancelled = true;
    };
  }, [isOpen, noRawat, layanan, reloadTick]);

  const handleManualRefresh = useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewOpen) {
          setPreviewOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, previewOpen, onClose]);

  async function handleOpenPreview(item: RmePatientDetailItem) {
    if (!noRawat || !item.previewKey) return;
    setActivePreviewTitle(item.nmDokumen);
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewData(null);

    try {
      const qs = new URLSearchParams({
        noRawat,
        key: item.previewKey,
        layanan: detail?.layanan ?? layanan,
      });
      const res = await fetch(`/api/simrs/rme/preview?${qs.toString()}`, {
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: RmeDocumentPreviewPayload;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Gagal membuka preview dokumen.');
      }
      setPreviewData(json.data);
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : 'Gagal memuat isi dokumen dari SIMRS.'
      );
    } finally {
      setPreviewLoading(false);
    }
  }

  if (!isOpen || !noRawat) return null;

  const isRanap = (detail?.layanan ?? layanan) === 'ranap';
  const serviceHeading = isRanap
    ? 'Rawat Inap'
    : (detail?.layanan ?? layanan) === 'igd'
      ? 'IGD'
      : 'Rawat Jalan';

  const pct = detail?.summary.completenessPct ?? 0;
  const barColor =
    pct >= 100
      ? 'bg-[#22C55E]'
      : pct >= 60
        ? 'bg-[#EAB308]'
        : 'bg-[#EF4444]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Status Data Rekam Medis Elektronik (RME) ${serviceHeading}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !previewOpen) {
          onClose();
        }
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-[1040px] flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-2xl">
        {/* Top Window Header Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-[#CBD5E1] bg-[#0F4C5C] px-4 py-3 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <FileText className="h-4 w-4 text-white" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm sm:text-[15px] font-bold tracking-tight">
                Status Data Rekam Medis Elektronik (RME) {serviceHeading}
              </h2>
              <p className="truncate text-[11px] text-white/80">
                Ringkasan Ketersediaan Data RME {serviceHeading} ·{' '}
                {detail?.fromCache ? 'Cache SIMRS Terakhir (Offline)' : 'Sumber Live SIMRS Khanza'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog Status Data RME"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/25 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4 bg-[#FAFBFC]">
          {loading && !detail && (
            <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-[#475569]">
              <Loader2 className="h-7 w-7 animate-spin text-[#02499C]" />
              <p className="text-xs sm:text-sm font-semibold">
                Memuat Status Data RME pasien {noRawat} dari SIMRS Khanza...
              </p>
            </div>
          )}

          {error && !loading && (
            <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-xs sm:text-sm text-[#991B1B]">
              <p className="font-bold">Gagal memuat Status Data RME</p>
              <p className="mt-1">{error}</p>
            </div>
          )}

          {detail && (
            <>
              {/* 1. Patient Identity Header Table (exact match to Khanza layout) */}
              <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-3 shadow-2xs">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
                  <div className="grid grid-cols-[128px_1fr] gap-2 items-baseline">
                    <span className="font-bold text-[#334155]">No. Rawat</span>
                    <span className="font-mono font-semibold text-black">
                      : {detail.header.noRawat}
                    </span>
                  </div>
                  <div className="grid grid-cols-[142px_1fr] gap-2 items-baseline">
                    <span className="font-bold text-[#334155]">No. Rekam Medis</span>
                    <span className="font-mono font-bold text-black">
                      : {detail.header.noRM}
                    </span>
                  </div>

                  <div className="grid grid-cols-[128px_1fr] gap-2 items-baseline">
                    <span className="font-bold text-[#334155]">Nama Pasien</span>
                    <span className="text-black">
                      : <strong className="font-bold">{detail.header.namaPasien}</strong>{' '}
                      <span className="text-[#475569]">
                        ({detail.header.jenisKelaminLabel} / {detail.header.umurText})
                      </span>
                    </span>
                  </div>
                  <div className="grid grid-cols-[142px_1fr] gap-2 items-baseline">
                    <span className="font-bold text-[#334155]">
                      {isRanap ? 'Tgl. Masuk Ranap' : 'Tgl. Kunjungan'}
                    </span>
                    <span className="font-mono text-[#1E293B]">
                      : {detail.header.tglMasukLabel}
                    </span>
                  </div>

                  <div className="grid grid-cols-[128px_1fr] gap-2 items-baseline">
                    <span className="font-bold text-[#334155]">
                      {isRanap ? 'Ruang / Bangsal' : 'Poliklinik / Unit'}
                    </span>
                    <span className="font-bold text-[#0F4C5C]">
                      : {detail.header.ruangAtauPoliLabel}
                      {detail.header.kamarKelasLabel
                        ? ` (${detail.header.kamarKelasLabel})`
                        : ''}
                    </span>
                  </div>
                  <div className="grid grid-cols-[142px_1fr] gap-2 items-center">
                    <span className="font-bold text-[#334155]">
                      {isRanap ? 'Status Pulang' : 'Status Periksa'}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span>:</span>
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-bold ${getStatusBadgeClasses(
                          detail.header.statusPulangTone
                        )}`}
                      >
                        {detail.header.statusPulangLabel}
                      </span>
                    </span>
                  </div>

                  <div className="grid grid-cols-[128px_1fr] gap-2 items-baseline">
                    <span className="font-bold text-[#334155]">DPJP Utama</span>
                    <span className="text-black font-medium">
                      : {detail.header.dpjpUtama}
                    </span>
                  </div>
                  <div className="grid grid-cols-[142px_1fr] gap-2 items-baseline">
                    <span className="font-bold text-[#334155]">
                      Cara Bayar / Penjamin
                    </span>
                    <span className="text-black font-semibold">
                      : {detail.header.penjamin}
                    </span>
                  </div>

                  {!isRanap && detail.header.statusPasienRs && (
                    <>
                      <div className="grid grid-cols-[128px_1fr] gap-2 items-center">
                        <span className="font-bold text-[#334155]">
                          Status Pasien RS
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span>:</span>
                          <span
                            className={`inline-flex items-center rounded border px-2 py-0.5 text-[10.5px] font-bold ${
                              detail.header.statusPasienRs === 'PASIEN BARU'
                                ? 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC]'
                                : 'bg-[#DBEAFE] text-[#1E40AF] border-[#93C5FD]'
                            }`}
                          >
                            {detail.header.statusPasienRs}
                          </span>
                        </span>
                      </div>
                      <div className="grid grid-cols-[142px_1fr] gap-2 items-center">
                        <span className="font-bold text-[#334155]">
                          Status Kunjungan
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span>:</span>
                          <span
                            className={`inline-flex items-center rounded border px-2 py-0.5 text-[10.5px] font-bold ${
                              detail.header.statusKunjungan === 'KUNJUNGAN BARU'
                                ? 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC]'
                                : 'bg-[#F3E8FF] text-[#6B21A8] border-[#D8B4FE]'
                            }`}
                          >
                            {detail.header.statusKunjungan}
                          </span>
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* 2. Audit Progress Banner (exact match to Khanza banner) */}
              <div
                className={`rounded-xl border px-4 py-3 ${
                  !detail.summary.hasMapping
                    ? 'border-[#CBD5E1] bg-[#F8FAFC]'
                    : detail.summary.isComplete
                      ? 'border-[#86EFAC] bg-[#F0FDF4]'
                      : 'border-[#FCA5A5] bg-[#FFF1F2]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs sm:text-[13px] font-extrabold text-[#0F172A] tracking-tight">
                      AUDIT KELENGKAPAN RME {serviceHeading.toUpperCase()}:{' '}
                      <span className="font-mono">
                        {detail.summary.filledCount} / {detail.summary.totalMandatory}
                      </span>{' '}
                      Dokumen Wajib Terisi ({detail.summary.completenessPct.toFixed(1)}%)
                    </p>
                    <div className="mt-2 h-3.5 w-full overflow-hidden rounded bg-[#E2E8F0]">
                      <div
                        style={{
                          width: `${Math.min(100, Math.max(0, detail.summary.completenessPct))}%`,
                        }}
                        className={`h-full rounded transition-all duration-300 ${barColor}`}
                      />
                    </div>
                  </div>

                  <div className="shrink-0">
                    {!detail.summary.hasMapping ? (
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-[#F1F5F9] px-3 py-1.5 text-xs font-bold text-[#475569]">
                        BELUM ADA MAPPING WAJIB
                      </span>
                    ) : detail.summary.isComplete ? (
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-[#86EFAC] bg-[#DCFCE7] px-3 py-1.5 text-xs font-extrabold text-[#166534]">
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        LENGKAP 100% (STANDAR MUTU)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-[#FCA5A5] bg-[#FEE2E2] px-3 py-1.5 text-xs font-extrabold text-[#991B1B]">
                        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        BELUM LENGKAP ({detail.summary.missingCount} DOKUMEN KLPCM)
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* 3. Section 1 (Red): DOKUMEN WAJIB YANG BELUM TERISI (KLPCM) */}
              {detail.missingMandatory.length > 0 && (
                <div>
                  <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#991B1B]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      DOKUMEN WAJIB YANG BELUM TERISI (KLPCM / PERLU DILENGKAPI{' '}
                      {isRanap ? 'DPJP/PERAWAT BANGSAL' : 'DPJP/PERAWAT POLI/IGD'}):
                    </span>
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-[#CBD5E1]">
                    <table className="w-full min-w-[600px] border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#991B1B] text-white">
                          <th className="w-[7%] border border-[#CBD5E1]/40 px-2.5 py-2 text-center font-bold">
                            No.
                          </th>
                          <th className="w-[53%] border border-[#CBD5E1]/40 px-3 py-2 text-left font-bold">
                            Nama Dokumen Wajib {serviceHeading}
                          </th>
                          <th className="w-[20%] border border-[#CBD5E1]/40 px-2.5 py-2 text-center font-bold">
                            Status Data
                          </th>
                          <th className="w-[20%] border border-[#CBD5E1]/40 px-2.5 py-2 text-center font-bold">
                            Prioritas Asuhan
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.missingMandatory.map((item, idx) => (
                          <tr
                            key={item.id}
                            className="bg-[#FFF5F5] hover:bg-[#FEE2E2]/55 transition-colors"
                          >
                            <td className="border border-[#CBD5E1] px-2.5 py-2 text-center font-mono font-bold text-[#991B1B]">
                              {idx + 1}
                            </td>
                            <td className="border border-[#CBD5E1] px-3 py-2 font-bold text-[#991B1B]">
                              {item.nmDokumen}
                            </td>
                            <td className="border border-[#CBD5E1] px-2.5 py-2 text-center">
                              <span className="inline-flex items-center gap-1 rounded border border-[#FCA5A5] bg-[#FEE2E2] px-2.5 py-0.5 text-[11px] font-bold text-[#991B1B]">
                                <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                Belum Diisi
                              </span>
                            </td>
                            <td className="border border-[#CBD5E1] px-2.5 py-2 text-center font-bold text-[#B45309]">
                              {item.prioritasText || 'Wajib Diisi'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 4. Section 2 (Teal #0F4C5C): DOKUMEN WAJIB YANG SUDAH TERISI (VERIFIED) */}
              {detail.filledMandatory.length > 0 && (
                <div>
                  <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#0F4C5C]">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#0F4C5C] inline-block" />
                    <span>DOKUMEN WAJIB YANG SUDAH TERISI (VERIFIED):</span>
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-[#CBD5E1]">
                    <table className="w-full min-w-[600px] border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#0F4C5C] text-white">
                          <th className="w-[7%] border border-[#CBD5E1]/40 px-2.5 py-2 text-center font-bold">
                            No.
                          </th>
                          <th className="w-[53%] border border-[#CBD5E1]/40 px-3 py-2 text-left font-bold">
                            Nama Dokumen RME
                          </th>
                          <th className="w-[20%] border border-[#CBD5E1]/40 px-2.5 py-2 text-center font-bold">
                            Status Data
                          </th>
                          <th className="w-[20%] border border-[#CBD5E1]/40 px-2.5 py-2 text-center font-bold">
                            Preview Dokumen
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.filledMandatory.map((item, idx) => (
                          <tr
                            key={item.id}
                            className={
                              idx % 2 === 0
                                ? 'bg-[#F8FAFC] hover:bg-[#EFF6FF]/60'
                                : 'bg-white hover:bg-[#EFF6FF]/60'
                            }
                          >
                            <td className="border border-[#CBD5E1] px-2.5 py-2 text-center font-mono font-bold text-black">
                              {idx + 1}
                            </td>
                            <td className="border border-[#CBD5E1] px-3 py-2 font-bold text-[#0F172A]">
                              {item.nmDokumen}
                            </td>
                            <td className="border border-[#CBD5E1] px-2.5 py-2 text-center">
                              <span className="inline-flex items-center gap-1 rounded border border-[#86EFAC] bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-bold text-[#166534]">
                                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                {item.statusText}
                              </span>
                            </td>
                            <td className="border border-[#CBD5E1] px-2.5 py-1.5 text-center">
                              {item.previewKey ? (
                                <button
                                  type="button"
                                  onClick={() => void handleOpenPreview(item)}
                                  className="inline-flex items-center gap-1.5 rounded bg-[#0F4C5C] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#0B3A47] transition-colors cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>Lihat</span>
                                </button>
                              ) : (
                                <span
                                  title="Preview isi formulir hanya tersedia saat terhubung ke LAN SIMRS"
                                  className="inline-flex items-center gap-1 rounded bg-[#E2E8F0] px-2.5 py-1 text-[10.5px] font-semibold text-[#64748B]"
                                >
                                  Offline
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 5. Section 3 (Slate #334155): DOKUMEN PENDUKUNG / OBSERVASI & TINDAKAN LAINNYA */}
              {detail.supportingDocs.length > 0 && (
                <div>
                  <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-[#334155]">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#334155] inline-block" />
                    <span>
                      DOKUMEN PENDUKUNG / OBSERVASI &amp; TINDAKAN LAINNYA YANG TERSEDIA:
                    </span>
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-[#CBD5E1]">
                    <table className="w-full min-w-[600px] border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#334155] text-white">
                          <th className="w-[7%] border border-[#CBD5E1]/40 px-2.5 py-2 text-center font-bold">
                            No.
                          </th>
                          <th className="w-[53%] border border-[#CBD5E1]/40 px-3 py-2 text-left font-bold">
                            Nama Dokumen / Formulir Tambahan
                          </th>
                          <th className="w-[20%] border border-[#CBD5E1]/40 px-2.5 py-2 text-center font-bold">
                            Status Data
                          </th>
                          <th className="w-[20%] border border-[#CBD5E1]/40 px-2.5 py-2 text-center font-bold">
                            Preview Dokumen
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.supportingDocs.map((item, idx) => (
                          <tr
                            key={item.id}
                            className={
                              idx % 2 === 0
                                ? 'bg-[#F8FAFC] hover:bg-[#F1F5F9]'
                                : 'bg-white hover:bg-[#F1F5F9]'
                            }
                          >
                            <td className="border border-[#CBD5E1] px-2.5 py-2 text-center font-mono font-bold text-[#334155]">
                              {idx + 1}
                            </td>
                            <td className="border border-[#CBD5E1] px-3 py-2 font-medium text-[#1E293B]">
                              {item.nmDokumen}
                            </td>
                            <td className="border border-[#CBD5E1] px-2.5 py-2 text-center">
                              <span className="inline-flex items-center gap-1 rounded border border-[#7DD3FC] bg-[#E0F2FE] px-2.5 py-0.5 text-[11px] font-bold text-[#0369A1]">
                                ✓ {item.statusText}
                              </span>
                            </td>
                            <td className="border border-[#CBD5E1] px-2.5 py-1.5 text-center">
                              {item.previewKey ? (
                                <button
                                  type="button"
                                  onClick={() => void handleOpenPreview(item)}
                                  className="inline-flex items-center gap-1.5 rounded bg-[#334155] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#1E293B] transition-colors cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>Lihat</span>
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded bg-[#E2E8F0] px-2.5 py-1 text-[10.5px] font-semibold text-[#64748B]">
                                  Offline
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 6. Footer Status Verifikasi Rekam Medis */}
              <div className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 text-xs leading-relaxed">
                <strong className="text-[#334155]">
                  Status Verifikasi Rekam Medis {serviceHeading}:{' '}
                </strong>
                <span
                  className={
                    detail.summary.isComplete
                      ? 'font-bold text-[#166534]'
                      : 'font-bold text-[#991B1B]'
                  }
                >
                  {detail.verificationMessage}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Bottom Action Bar (matching Khanza: Cetak | Refresh | Keluar) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#CBD5E1] bg-[#F1F5F9] px-4 py-2.5">
          <span className="text-[11px] text-[#64748B]">
            {detail?.fromCache
              ? 'Menampilkan data sinkron SIMRS terakhir (Mode Offline)'
              : 'Data dibaca real-time dari SIMRS Khanza'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!detail}
              onClick={() => detail && openPrintableStatusWindow(detail)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-bold text-[#0F172A] shadow-2xs hover:bg-[#F8FAFC] disabled:opacity-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-[#02499C]" aria-hidden="true" />
              <span>Cetak</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleManualRefresh}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-bold text-[#0F172A] shadow-2xs hover:bg-[#F8FAFC] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#02499C] ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#991B1B] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#7F1D1D] transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </div>

      {/* Nested Modal: Preview Isi Dokumen RME (`👁 Lihat`) */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview Dokumen RME: ${activePreviewTitle}`}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPreviewOpen(false);
          }}
        >
          <div className="flex max-h-[88vh] w-full max-w-[920px] flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-[#CBD5E1] bg-[#02499C] px-4 py-3 text-white">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold">
                  Preview Dokumen RME: {previewData?.title || activePreviewTitle}
                </h3>
                <p className="truncate text-[11px] text-white/80">
                  No. Rawat: {noRawat}
                  {previewData?.subtitle ? ` · ${previewData.subtitle}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                aria-label="Tutup preview dokumen"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#FAFBFC]">
              {previewLoading && (
                <div className="flex flex-col items-center justify-center gap-2 py-12 text-[#475569]">
                  <Loader2 className="h-6 w-6 animate-spin text-[#02499C]" />
                  <p className="text-xs font-semibold">
                    Mengambil isi dokumen dari SIMRS...
                  </p>
                </div>
              )}

              {previewError && !previewLoading && (
                <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B]">
                  {previewError}
                </div>
              )}

              {previewData && !previewLoading && previewData.sections.length === 0 && (
                <div className="rounded-xl border border-[#CBD5E1] bg-white p-6 text-center text-xs text-[#64748B]">
                  Tidak ada baris rincian yang dapat ditampilkan untuk dokumen ini.
                </div>
              )}

              {previewData &&
                !previewLoading &&
                previewData.sections.map((section, sIdx) => (
                  <div
                    key={`${section.heading}-${sIdx}`}
                    className="overflow-hidden rounded-xl border border-[#CBD5E1] bg-white shadow-2xs"
                  >
                    <div className="bg-[#0F4C5C] px-3.5 py-2 text-[11px] font-bold uppercase tracking-wide text-white">
                      {section.heading}
                    </div>

                    {section.type === 'kv' && section.rows && (
                      <div className="divide-y divide-[#E2E8F0] text-xs">
                        {section.rows.map((row, rIdx) => (
                          <div
                            key={`${row.label}-${rIdx}`}
                            className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-1 sm:gap-3 px-3.5 py-2"
                          >
                            <span className="font-bold text-[#475569]">
                              {row.label}
                            </span>
                            <span className="whitespace-pre-wrap break-words text-[#0F172A]">
                              {row.badgeTone ? (
                                <span
                                  className={getPreviewBadgeClasses(row.badgeTone)}
                                >
                                  {row.value}
                                </span>
                              ) : (
                                row.value
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {section.type === 'table' &&
                      section.columns &&
                      section.tableRows && (
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[540px] border-collapse text-xs">
                            <thead>
                              <tr className="bg-[#F1F5F9] text-[#334155]">
                                {section.columns.map((col) => (
                                  <th
                                    key={col}
                                    className="border-b border-[#CBD5E1] px-3 py-2 text-left font-bold"
                                  >
                                    {col}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E8F0]">
                              {section.tableRows.map((tr, rIdx) => (
                                <tr
                                  key={rIdx}
                                  className={
                                    rIdx % 2 === 0 ? 'bg-white' : 'bg-[#F8FAFC]'
                                  }
                                >
                                  {tr.map((cell, cIdx) => (
                                    <td
                                      key={cIdx}
                                      className="px-3 py-2 align-top whitespace-pre-wrap break-words text-[#0F172A]"
                                    >
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                  </div>
                ))}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#CBD5E1] bg-[#F1F5F9] px-4 py-2.5">
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="rounded-lg bg-[#02499C] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#01397A] cursor-pointer"
              >
                Tutup Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
