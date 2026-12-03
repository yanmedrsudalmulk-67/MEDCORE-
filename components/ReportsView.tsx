'use client';

import React, { useRef, useState } from 'react';
import {
  Building2,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  RotateCcw,
  Upload,
  UserPlus,
} from 'lucide-react';
import type {
  AvatarKey,
  DoctorMaster,
  MedikaStoreState,
  WardMaster,
} from '@/lib/rm-types';

interface ReportsViewProps {
  wards: WardMaster[];
  doctors: DoctorMaster[];
  totalRecords: number;
  totalCensusRows: number;
  onExportAssemblingCsv: () => void;
  onExportCensusCsv: () => void;
  onExportWardQualityCsv: () => void;
  onUpdateWardBeds: (wardId: string, beds: number) => void;
  onAddWard: (ward: WardMaster) => void;
  onAddDoctor: (doctor: DoctorMaster) => void;
  onExportJsonBackup: () => void;
  onImportJsonBackup: (parsed: MedikaStoreState) => void;
  onResetDemoData: () => void;
}

export default function ReportsView({
  wards,
  doctors,
  totalRecords,
  totalCensusRows,
  onExportAssemblingCsv,
  onExportCensusCsv,
  onExportWardQualityCsv,
  onUpdateWardBeds,
  onAddWard,
  onAddDoctor,
  onExportJsonBackup,
  onImportJsonBackup,
  onResetDemoData,
}: ReportsViewProps) {
  const [newWardName, setNewWardName] = useState('');
  const [newWardClass, setNewWardClass] = useState('Kelas II');
  const [newWardBeds, setNewWardBeds] = useState('16');
  const [wardError, setWardError] = useState('');

  const [newDocName, setNewDocName] = useState('');
  const [newDocSpec, setNewDocSpec] = useState('');
  const [docError, setDocError] = useState('');

  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const totalBeds = wards.reduce((sum, w) => sum + w.jumlahTT, 0);

  function handleAddWard(e: React.FormEvent) {
    e.preventDefault();
    const beds = Number(newWardBeds);
    if (!newWardName.trim()) {
      setWardError('Nama ruang perawatan wajib diisi.');
      return;
    }
    if (Number.isNaN(beds) || beds < 1 || beds > 200) {
      setWardError('Jumlah tempat tidur (TT) harus antara 1–200.');
      return;
    }
    onAddWard({
      id: `ward-${Date.now()}`,
      nama: newWardName.trim(),
      kelas: newWardClass.trim() || 'Umum',
      jumlahTT: beds,
    });
    setNewWardName('');
    setNewWardBeds('16');
    setWardError('');
  }

  function handleAddDoctor(e: React.FormEvent) {
    e.preventDefault();
    if (!newDocName.trim() || !newDocSpec.trim()) {
      setDocError('Nama dokter DPJP dan spesialisasi wajib diisi.');
      return;
    }
    const avatarOptions: AvatarKey[] = [
      'doctor_hendra',
      'doctor_nadia',
      'doctor_budi',
    ];
    const avatarKey = avatarOptions[doctors.length % avatarOptions.length];
    onAddDoctor({
      id: `doc-${Date.now()}`,
      nama: newDocName.trim(),
      spesialisasi: newDocSpec.trim(),
      avatarKey,
    });
    setNewDocName('');
    setNewDocSpec('');
    setDocError('');
  }

  function handleFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as MedikaStoreState;
        if (
          !parsed ||
          !Array.isArray(parsed.records) ||
          !Array.isArray(parsed.census) ||
          !Array.isArray(parsed.wards)
        ) {
          setImportError('Format file backup JSON tidak valid.');
          return;
        }
        setImportError('');
        onImportJsonBackup(parsed);
      } catch {
        setImportError('Gagal membaca file JSON. Pastikan file backup valid.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#171928] text-balance">
            Pusat Laporan &amp; Master Data RS
          </h1>
          <p className="mt-1 text-sm text-[#6E738E]">
            Ekspor laporan siap Excel (CSV), cetak rekap manajemen, backup data, serta kelola kapasitas tempat tidur (TT) &amp; DPJP.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-full border border-[#E6E8F2] bg-white px-4 py-2.5 text-xs font-semibold text-[#171928] hover:border-[#5B50F0]/40"
          >
            <Printer className="h-4 w-4 text-[#5B50F0]" aria-hidden="true" />
            <span>Cetak Laporan</span>
          </button>
          <button
            type="button"
            onClick={onExportJsonBackup}
            className="inline-flex items-center gap-2 rounded-full bg-[#181B2C] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#2B304D]"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Backup JSON</span>
          </button>
        </div>
      </div>

      {/* Signature Dark Export Hub */}
      <section className="rounded-[28px] bg-[#181B2C] p-5 sm:p-6 text-white">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div>
            <h2 className="text-base font-bold text-white">
              Ekspor Laporan Siap Excel (.CSV UTF-8)
            </h2>
            <p className="text-xs text-[#A2A7C2]">
              Format rapi dengan UTF-8 BOM sehingga langsung terbuka rapi di Microsoft Excel tanpa rumus manual.
            </p>
          </div>
          <div className="no-print flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleFileImport}
              className="hidden"
              aria-label="Pilih file backup JSON untuk dipulihkan"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restore JSON</span>
            </button>
            <button
              type="button"
              onClick={onResetDemoData}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3.5 py-2 text-xs font-semibold text-[#D6D9EE] hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Contoh</span>
            </button>
          </div>
        </div>

        {importError && (
          <p className="mt-3 text-xs text-[#FCA5A5]" role="alert">
            {importError}
          </p>
        )}

        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-[22px] bg-[#22263C] p-5 flex flex-col justify-between gap-4">
            <div>
              <FileSpreadsheet className="h-6 w-6 text-[#9B94FF]" aria-hidden="true" />
              <h3 className="mt-3 text-sm font-bold text-white">
                Rekap Assembling &amp; KLPCM
              </h3>
              <p className="mt-1 text-xs text-[#A2A7C2] leading-relaxed">
                Berisi No. RM, Pasien, Bangsal, DPJP, Diagnosa ICD-10, ketepatan 2×24 jam, dan skor kelengkapan ({totalRecords} berkas).
              </p>
            </div>
            <button
              type="button"
              onClick={onExportAssemblingCsv}
              className="w-full rounded-full bg-[#5B50F0] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#4B40DC] transition-colors"
            >
              Unduh CSV Assembling
            </button>
          </div>

          <div className="rounded-[22px] bg-gradient-to-br from-[#645CD9] to-[#4E46B8] p-5 flex flex-col justify-between gap-4">
            <div>
              <FileSpreadsheet className="h-6 w-6 text-white" aria-hidden="true" />
              <h3 className="mt-3 text-sm font-bold text-white">
                Rekap Sensus Harian &amp; Indikator
              </h3>
              <p className="mt-1 text-xs text-white/80 leading-relaxed">
                Data lengkap mutasi harian pasien, Hari Perawatan (HP), Lama Dirawat, dan ringkasan BOR/AvLOS/TOI/BTO ({totalCensusRows} baris).
              </p>
            </div>
            <button
              type="button"
              onClick={onExportCensusCsv}
              className="w-full rounded-full bg-white px-4 py-2.5 text-xs font-bold text-[#181B2C] hover:bg-[#F3F4FA] transition-colors"
            >
              Unduh CSV Sensus Harian
            </button>
          </div>

          <div className="rounded-[22px] bg-[#22263C] p-5 flex flex-col justify-between gap-4">
            <div>
              <FileSpreadsheet className="h-6 w-6 text-[#9B94FF]" aria-hidden="true" />
              <h3 className="mt-3 text-sm font-bold text-white">
                Rekap Mutu per Bangsal
              </h3>
              <p className="mt-1 text-xs text-[#A2A7C2] leading-relaxed">
                Siap setor ke Komite Mutu &amp; Direksi RS: persentase kelengkapan dokumen dan kepatuhan pengembalian per ruangan ({wards.length} bangsal).
              </p>
            </div>
            <button
              type="button"
              onClick={onExportWardQualityCsv}
              className="w-full rounded-full bg-white/15 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/25 transition-colors"
            >
              Unduh CSV Mutu Bangsal
            </button>
          </div>
        </div>
      </section>

      {/* Master Data Management: Wards (TT) & Doctors (DPJP) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Wards & Bed Count Master */}
        <section className="lg:col-span-7 rounded-[26px] border border-[#ECEEF6] bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#F0F1F7]">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#F0EFFF] text-[#5B50F0]">
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-bold text-[#171928]">
                  Master Ruang Perawatan &amp; Tempat Tidur (TT)
                </h2>
                <p className="text-xs text-[#6E738E]">
                  Mengubah jumlah TT langsung memperbarui perhitungan BOR, TOI, dan BTO.
                </p>
              </div>
            </div>
            <span className="font-mono text-xs font-bold text-[#5B50F0] tabular-nums">
              Total {totalBeds} TT
            </span>
          </div>

          <div className="mt-4 divide-y divide-[#F1F2F8]">
            {wards.map((ward) => (
              <div
                key={ward.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="text-sm font-semibold text-[#171928]">{ward.nama}</p>
                  <p className="text-xs text-[#6E738E]">{ward.kelas}</p>
                </div>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor={`tt-${ward.id}`}
                    className="text-xs text-[#6E738E]"
                  >
                    Jumlah TT:
                  </label>
                  <input
                    id={`tt-${ward.id}`}
                    type="number"
                    min={1}
                    max={200}
                    value={ward.jumlahTT}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isNaN(val) && val >= 1 && val <= 200) {
                        onUpdateWardBeds(ward.id, val);
                      }
                    }}
                    className="w-20 rounded-xl border border-[#DFE2EE] bg-[#F8F9FD] px-2.5 py-1.5 text-right font-mono text-xs font-bold text-[#171928] tabular-nums focus:border-[#5B50F0] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddWard}
            className="no-print mt-5 pt-4 border-t border-[#ECEEF6] space-y-2.5"
          >
            <p className="text-xs font-semibold text-[#171928]">
              Tambah Ruang Perawatan Baru
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="Nama ruang perawatan baru"
                placeholder="Nama bangsal (misal: R. Dahlia)"
                value={newWardName}
                onChange={(e) => setNewWardName(e.target.value)}
                className="flex-1 min-w-[150px] rounded-xl border border-[#DFE2EE] bg-[#F8F9FD] px-3 py-2 text-xs"
              />
              <input
                type="text"
                aria-label="Kelas perawatan"
                placeholder="Kelas"
                value={newWardClass}
                onChange={(e) => setNewWardClass(e.target.value)}
                className="w-28 rounded-xl border border-[#DFE2EE] bg-[#F8F9FD] px-3 py-2 text-xs"
              />
              <input
                type="number"
                min={1}
                max={200}
                aria-label="Jumlah tempat tidur"
                placeholder="TT"
                value={newWardBeds}
                onChange={(e) => setNewWardBeds(e.target.value)}
                className="w-20 rounded-xl border border-[#DFE2EE] bg-[#F8F9FD] px-3 py-2 text-xs tabular-nums"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-full bg-[#5B50F0] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4B40DC]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tambah</span>
              </button>
            </div>
            {wardError && (
              <p className="text-xs text-[#D9383A]" role="alert">
                {wardError}
              </p>
            )}
          </form>
        </section>

        {/* Doctor DPJP Master */}
        <section className="lg:col-span-5 rounded-[26px] border border-[#ECEEF6] bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2.5 pb-4 border-b border-[#F0F1F7]">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#F0EFFF] text-[#5B50F0]">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#171928]">
                Master Dokter DPJP
              </h2>
              <p className="text-xs text-[#6E738E]">
                Daftar dokter penanggung jawab untuk form assembling &amp; audit KLPCM.
              </p>
            </div>
          </div>

          <div className="mt-4 divide-y divide-[#F1F2F8]">
            {doctors.map((doc) => (
              <div key={doc.id} className="py-3">
                <p className="text-sm font-semibold text-[#171928]">{doc.nama}</p>
                <p className="text-xs text-[#6E738E]">{doc.spesialisasi}</p>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddDoctor}
            className="no-print mt-5 pt-4 border-t border-[#ECEEF6] space-y-2.5"
          >
            <p className="text-xs font-semibold text-[#171928]">
              Tambah Dokter DPJP Baru
            </p>
            <input
              type="text"
              aria-label="Nama lengkap dokter DPJP"
              placeholder="dr. Nama Lengkap, Sp.OG"
              value={newDocName}
              onChange={(e) => setNewDocName(e.target.value)}
              className="w-full rounded-xl border border-[#DFE2EE] bg-[#F8F9FD] px-3 py-2 text-xs"
            />
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Spesialisasi dokter"
                placeholder="Spesialisasi (misal: Obstetri & Ginekologi)"
                value={newDocSpec}
                onChange={(e) => setNewDocSpec(e.target.value)}
                className="flex-1 rounded-xl border border-[#DFE2EE] bg-[#F8F9FD] px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-full bg-[#181B2C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2B304D]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Simpan</span>
              </button>
            </div>
            {docError && (
              <p className="text-xs text-[#D9383A]" role="alert">
                {docError}
              </p>
            )}
          </form>
        </section>
      </div>
    </div>
  );
}
