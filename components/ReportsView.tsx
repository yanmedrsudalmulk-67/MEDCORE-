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
          <h1 className="font-heading text-2xl sm:text-[28px] font-bold tracking-tight text-[#0F4ABE] text-balance">
            Pusat Laporan &amp; Master Data RS
          </h1>
          <p className="mt-1 text-sm text-[#5C647D]">
            Ekspor laporan siap Excel (CSV), cetak rekap manajemen, backup data, serta kelola kapasitas tempat tidur (TT) &amp; DPJP.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="neu-pill-3d inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold text-[#0A1638] hover:text-[#0F4ABE] cursor-pointer"
          >
            <Printer className="h-4 w-4 text-[#0F4ABE]" aria-hidden="true" />
            <span>Cetak Laporan</span>
          </button>
          <button
            type="button"
            onClick={onExportJsonBackup}
            className="btn-blue-3d inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Backup JSON</span>
          </button>
        </div>
      </div>

      {/* Signature Image-2 Cobalt Royal Blue 3D Export Hub */}
      <section className="card-blue-3d rounded-[28px] p-5 sm:p-6 text-white">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/18">
          <div>
            <h2 className="font-heading text-base font-bold text-white">
              Ekspor Laporan Siap Excel (.CSV UTF-8)
            </h2>
            <p className="text-xs text-white/80">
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
              className="water-glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/30 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restore JSON</span>
            </button>
            <button
              type="button"
              onClick={onResetDemoData}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/12 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/22 cursor-pointer"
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
          <div className="neu-card rounded-[22px] p-5 text-[#0A1638] flex flex-col justify-between gap-4 transition-transform duration-200 hover:-translate-y-1">
            <div>
              <FileSpreadsheet className="h-6 w-6 text-[#0F4ABE]" aria-hidden="true" />
              <h3 className="font-heading mt-3 text-sm font-bold text-[#0A1638]">
                Rekap Assembling &amp; KLPCM
              </h3>
              <p className="mt-1 text-xs text-[#5C647D] leading-relaxed">
                Berisi No. RM, Pasien, Bangsal, DPJP, Diagnosa ICD-10, ketepatan 2×24 jam, dan skor kelengkapan ({totalRecords} berkas).
              </p>
            </div>
            <button
              type="button"
              onClick={onExportAssemblingCsv}
              className="btn-blue-3d w-full rounded-full px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              Unduh CSV Assembling
            </button>
          </div>

          <div className="neu-card rounded-[22px] p-5 text-[#0A1638] flex flex-col justify-between gap-4 transition-transform duration-200 hover:-translate-y-1">
            <div>
              <FileSpreadsheet className="h-6 w-6 text-[#0F4ABE]" aria-hidden="true" />
              <h3 className="font-heading mt-3 text-sm font-bold text-[#0A1638]">
                Rekap Sensus Harian &amp; Indikator
              </h3>
              <p className="mt-1 text-xs text-[#5C647D] leading-relaxed">
                Data lengkap mutasi harian pasien, Hari Perawatan (HP), Lama Dirawat, dan ringkasan BOR/AvLOS/TOI/BTO ({totalCensusRows} baris).
              </p>
            </div>
            <button
              type="button"
              onClick={onExportCensusCsv}
              className="btn-blue-3d w-full rounded-full px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
            >
              Unduh CSV Sensus Harian
            </button>
          </div>

          <div className="neu-card rounded-[22px] p-5 text-[#0A1638] flex flex-col justify-between gap-4 transition-transform duration-200 hover:-translate-y-1">
            <div>
              <FileSpreadsheet className="h-6 w-6 text-[#0F4ABE]" aria-hidden="true" />
              <h3 className="font-heading mt-3 text-sm font-bold text-[#0A1638]">
                Rekap Mutu per Bangsal
              </h3>
              <p className="mt-1 text-xs text-[#5C647D] leading-relaxed">
                Siap setor ke Komite Mutu &amp; Direksi RS: persentase kelengkapan dokumen dan kepatuhan pengembalian per ruangan ({wards.length} bangsal).
              </p>
            </div>
            <button
              type="button"
              onClick={onExportWardQualityCsv}
              className="btn-blue-3d w-full rounded-full px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              Unduh CSV Mutu Bangsal
            </button>
          </div>
        </div>
      </section>

      {/* Master Data Management: Wards (TT) & Doctors (DPJP) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Wards & Bed Count Master */}
        <section className="neu-card lg:col-span-7 rounded-[26px] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#E4E7EE]">
            <div className="flex items-center gap-2.5">
              <span className="neu-pill-3d flex h-9 w-9 items-center justify-center rounded-2xl text-[#0F4ABE]">
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-heading text-base font-bold text-[#0A1638]">
                  Master Ruang Perawatan &amp; Tempat Tidur (TT)
                </h2>
                <p className="text-xs text-[#5C647D]">
                  Mengubah jumlah TT langsung memperbarui perhitungan BOR, TOI, dan BTO.
                </p>
              </div>
            </div>
            <span className="neu-pill-3d rounded-full px-3 py-1 font-mono text-xs font-bold text-[#0F4ABE] tabular-nums">
              Total {totalBeds} TT
            </span>
          </div>

          <div className="mt-4 divide-y divide-[#EFF1F6]">
            {wards.map((ward) => (
              <div
                key={ward.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="text-sm font-semibold text-[#0A1638]">{ward.nama}</p>
                  <p className="text-xs text-[#5C647D]">{ward.kelas}</p>
                </div>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor={`tt-${ward.id}`}
                    className="text-xs text-[#5C647D]"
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
                    className="neu-inset-3d w-20 rounded-xl px-2.5 py-1.5 text-right font-mono text-xs font-bold text-[#0A1638] tabular-nums focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddWard}
            className="no-print mt-5 pt-4 border-t border-[#E4E7EE] space-y-2.5"
          >
            <p className="text-xs font-semibold text-[#0A1638]">
              Tambah Ruang Perawatan Baru
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="Nama ruang perawatan baru"
                placeholder="Nama bangsal (misal: R. Dahlia)"
                value={newWardName}
                onChange={(e) => setNewWardName(e.target.value)}
                className="neu-inset-3d flex-1 min-w-[150px] rounded-xl px-3 py-2 text-xs focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
              <input
                type="text"
                aria-label="Kelas perawatan"
                placeholder="Kelas"
                value={newWardClass}
                onChange={(e) => setNewWardClass(e.target.value)}
                className="neu-inset-3d w-28 rounded-xl px-3 py-2 text-xs focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
              <input
                type="number"
                min={1}
                max={200}
                aria-label="Jumlah tempat tidur"
                placeholder="TT"
                value={newWardBeds}
                onChange={(e) => setNewWardBeds(e.target.value)}
                className="neu-inset-3d w-20 rounded-xl px-3 py-2 text-xs tabular-nums focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                className="btn-blue-3d inline-flex items-center gap-1 rounded-full px-4 py-2 text-xs font-semibold text-white cursor-pointer"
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
        <section className="neu-card lg:col-span-5 rounded-[26px] p-5 sm:p-6">
          <div className="flex items-center gap-2.5 pb-4 border-b border-[#E4E7EE]">
            <span className="neu-pill-3d flex h-9 w-9 items-center justify-center rounded-2xl text-[#0F4ABE]">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-heading text-base font-bold text-[#0A1638]">
                Master Dokter DPJP
              </h2>
              <p className="text-xs text-[#5C647D]">
                Daftar dokter penanggung jawab untuk form assembling &amp; audit KLPCM.
              </p>
            </div>
          </div>

          <div className="mt-4 divide-y divide-[#EFF1F6]">
            {doctors.map((doc) => (
              <div key={doc.id} className="py-3">
                <p className="text-sm font-semibold text-[#0A1638]">{doc.nama}</p>
                <p className="text-xs text-[#5C647D]">{doc.spesialisasi}</p>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddDoctor}
            className="no-print mt-5 pt-4 border-t border-[#E4E7EE] space-y-2.5"
          >
            <p className="text-xs font-semibold text-[#0A1638]">
              Tambah Dokter DPJP Baru
            </p>
            <input
              type="text"
              aria-label="Nama lengkap dokter DPJP"
              placeholder="dr. Nama Lengkap, Sp.OG"
              value={newDocName}
              onChange={(e) => setNewDocName(e.target.value)}
              className="neu-inset-3d w-full rounded-xl px-3 py-2 text-xs focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
            />
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Spesialisasi dokter"
                placeholder="Spesialisasi (misal: Obstetri & Ginekologi)"
                value={newDocSpec}
                onChange={(e) => setNewDocSpec(e.target.value)}
                className="neu-inset-3d flex-1 rounded-xl px-3 py-2 text-xs focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                className="btn-blue-3d inline-flex items-center gap-1 rounded-full px-4 py-2 text-xs font-semibold text-white cursor-pointer"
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
