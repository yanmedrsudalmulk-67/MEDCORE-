'use client';

import React, { useState } from 'react';
import { X, FilePlus2, AlertCircle } from 'lucide-react';
import type { DoctorMaster, MedicalRecordFile, WardMaster } from '@/lib/rm-types';
import { createDefaultChecklist } from '@/lib/rm-seed';
import { deriveRecordStatus } from '@/lib/rm-calculations';

interface RecordFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  wards: WardMaster[];
  doctors: DoctorMaster[];
  activeStaffName: string;
  onSubmit: (record: MedicalRecordFile) => void;
}

const COMMON_ICD10 = [
  { kode: 'I21.9', nama: 'Infark Miokard Akut (NSTEMI)' },
  { kode: 'A91', nama: 'Demam Berdarah Dengue (DBD)' },
  { kode: 'E11.9', nama: 'Diabetes Melitus Tipe 2 Tanpa Komplikasi' },
  { kode: 'J18.9', nama: 'Pneumonia Komunitas' },
  { kode: 'K35.8', nama: 'Apendisitis Akut Pasca Operasi' },
  { kode: 'I10', nama: 'Hipertensi Esensial Urgensi' },
  { kode: 'I63.9', nama: 'Stroke Iskemik Akut' },
  { kode: 'N39.0', nama: 'Infeksi Saluran Kemih' },
];

export default function RecordFormModal({
  isOpen,
  onClose,
  wards,
  doctors,
  activeStaffName,
  onSubmit,
}: RecordFormModalProps) {
  const [noRM, setNoRM] = useState('');
  const [namaPasien, setNamaPasien] = useState('');
  const [usia, setUsia] = useState('45');
  const [jenisKelamin, setJenisKelamin] = useState<'L' | 'P'>('L');
  const [ruangId, setRuangId] = useState(wards[0]?.id ?? '');
  const [dpjpId, setDpjpId] = useState(doctors[0]?.id ?? '');
  const [tglMasuk, setTglMasuk] = useState('2026-11-28');
  const [tglPulang, setTglPulang] = useState('2026-12-01');
  const [tglKembaliRM, setTglKembaliRM] = useState('2026-12-02');
  const [diagnosaKode, setDiagnosaKode] = useState('A91');
  const [diagnosaNama, setDiagnosaNama] = useState('Demam Berdarah Dengue (DBD)');
  const [checklistFlags, setChecklistFlags] = useState<Record<string, boolean>>({
    resume_medis: true,
    asesmen_awal: true,
    cppt_ttd: false,
    informed_consent: true,
    ringkasan_masuk: true,
    asuhan_keperawatan: true,
  });
  const [catatanAwal, setCatatanAwal] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const activeRuangId = wards.some((w) => w.id === ruangId)
    ? ruangId
    : (wards[0]?.id ?? '');
  const activeDpjpId = doctors.some((d) => d.id === dpjpId)
    ? dpjpId
    : (doctors[0]?.id ?? '');

  if (!isOpen) return null;

  function validate(): boolean {
    const nextErrors: Record<string, string> = {};
    const cleanRM = noRM.trim();
    if (!cleanRM || cleanRM.length < 4) {
      nextErrors.noRM = 'Nomor RM wajib diisi minimal 4 karakter (misal: RM-482950).';
    }
    if (!namaPasien.trim()) {
      nextErrors.namaPasien = 'Nama pasien wajib diisi.';
    }
    const parsedAge = Number(usia);
    if (!usia || Number.isNaN(parsedAge) || parsedAge < 0 || parsedAge > 125) {
      nextErrors.usia = 'Usia harus angka valid antara 0–125 tahun.';
    }
    if (!activeRuangId) {
      nextErrors.ruangId = 'Pilih ruang perawatan.';
    }
    if (!activeDpjpId) {
      nextErrors.dpjpId = 'Pilih dokter DPJP.';
    }
    if (!tglMasuk || !tglPulang || !tglKembaliRM) {
      nextErrors.dates = 'Tanggal masuk, pulang, dan kembali ke RM wajib diisi.';
    } else if (tglPulang < tglMasuk) {
      nextErrors.dates = 'Tanggal pulang tidak boleh lebih awal dari tanggal masuk.';
    } else if (tglKembaliRM < tglPulang) {
      nextErrors.dates = 'Tanggal kembali berkas ke RM tidak boleh sebelum tanggal pulang.';
    }
    if (!diagnosaKode.trim() || !diagnosaNama.trim()) {
      nextErrors.diagnosa = 'Kode ICD-10 dan nama diagnosa wajib diisi.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;

    const checklist = createDefaultChecklist(checklistFlags);
    const derivedStatus = deriveRecordStatus(checklist, 'belum_lengkap');
    const normalizedRM = noRM.trim().toUpperCase().startsWith('RM-')
      ? noRM.trim().toUpperCase()
      : `RM-${noRM.trim().toUpperCase()}`;

    const newRecord: MedicalRecordFile = {
      id: `rec-${Date.now()}`,
      noRM: normalizedRM,
      namaPasien: namaPasien.trim(),
      usia: Number(usia),
      jenisKelamin,
      ruangId: activeRuangId,
      dpjpId: activeDpjpId,
      tglMasuk,
      tglPulang,
      tglKembaliRM,
      diagnosaKode: diagnosaKode.trim().toUpperCase(),
      diagnosaNama: diagnosaNama.trim(),
      checklist,
      status: derivedStatus,
      petugasAssembling: activeStaffName,
      catatanTambahan: catatanAwal.trim()
        ? [
            {
              id: `note-${Date.now()}`,
              text: catatanAwal.trim(),
              author: activeStaffName,
              createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
            },
          ]
        : [],
      updatedAt: new Date().toISOString(),
    };

    onSubmit(newRecord);
    setNoRM('');
    setNamaPasien('');
    setCatatanAwal('');
    setErrors({});
    onClose();
  }

  const checklistPreview = createDefaultChecklist(checklistFlags);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04123D]/65 p-2.5 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-input-berkas-title"
    >
      <div className="neu-card no-scrollbar w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-[22px] sm:rounded-[28px] p-4 sm:p-6 md:p-7">
        <div className="flex items-start justify-between gap-3 sm:gap-4 pb-3.5 sm:pb-4 border-b border-[#E4E7EE]">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="btn-blue-3d flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-2xl text-white">
              <FilePlus2 className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="modal-input-berkas-title"
                className="font-heading text-base sm:text-lg font-bold text-[#0A1638] leading-snug"
              >
                Input Berkas Rekam Medis (Assembling)
              </h2>
              <p className="text-[11px] sm:text-xs text-[#5C647D]">
                Catat berkas rawat inap yang kembali ke ruang RM dan periksa kelengkapan formulirnya.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form input berkas RM"
            className="neu-pill-3d flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#52628D] hover:text-[#0F4ABE] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="input-no-rm"
                className="block text-xs font-semibold text-[#2E324B] mb-1.5"
              >
                Nomor Rekam Medis (No. RM)
              </label>
              <input
                id="input-no-rm"
                type="text"
                placeholder="Contoh: RM-482950"
                value={noRM}
                onChange={(e) => setNoRM(e.target.value)}
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm font-mono text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4ABE]/20"
              />
              {errors.noRM && (
                <p className="mt-1 flex items-center gap-1 text-xs text-[#D9383A]" role="alert">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.noRM}</span>
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="input-nama-pasien"
                className="block text-xs font-semibold text-[#0A1638] mb-1.5"
              >
                Nama Lengkap Pasien
              </label>
              <input
                id="input-nama-pasien"
                type="text"
                placeholder="Contoh: Ny. Ratna Sari"
                value={namaPasien}
                onChange={(e) => setNamaPasien(e.target.value)}
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4ABE]/20"
              />
              {errors.namaPasien && (
                <p className="mt-1 flex items-center gap-1 text-xs text-[#D9383A]" role="alert">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.namaPasien}</span>
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="input-usia"
                  className="block text-xs font-semibold text-[#0A1638] mb-1.5"
                >
                  Usia (Thn)
                </label>
                <input
                  id="input-usia"
                  type="number"
                  min={0}
                  max={125}
                  value={usia}
                  onChange={(e) => setUsia(e.target.value)}
                  className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm tabular-nums text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
                />
                {errors.usia && (
                  <p className="mt-1 text-xs text-[#D9383A]" role="alert">
                    {errors.usia}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="input-jk"
                  className="block text-xs font-semibold text-[#0A1638] mb-1.5"
                >
                  Jenis Kelamin
                </label>
                <select
                  id="input-jk"
                  value={jenisKelamin}
                  onChange={(e) => setJenisKelamin(e.target.value as 'L' | 'P')}
                  className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3 py-2.5 text-sm text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
                >
                  <option value="L">Laki-laki (L)</option>
                  <option value="P">Perempuan (P)</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="input-ruang"
                className="block text-xs font-semibold text-[#0A1638] mb-1.5"
              >
                Ruang Perawatan
              </label>
              <select
                id="input-ruang"
                value={activeRuangId}
                onChange={(e) => setRuangId(e.target.value)}
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              >
                {wards.map((ward) => (
                  <option key={ward.id} value={ward.id}>
                    {ward.nama}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="input-dpjp"
              className="block text-xs font-semibold text-[#0A1638] mb-1.5"
            >
              Dokter DPJP
            </label>
            <select
              id="input-dpjp"
              value={activeDpjpId}
              onChange={(e) => setDpjpId(e.target.value)}
              className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
            >
              {doctors.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.nama}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="input-tgl-masuk"
                className="block text-xs font-semibold text-[#0A1638] mb-1.5"
              >
                Tanggal Masuk
              </label>
              <input
                id="input-tgl-masuk"
                type="date"
                value={tglMasuk}
                onChange={(e) => setTglMasuk(e.target.value)}
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm tabular-nums text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="input-tgl-pulang"
                className="block text-xs font-semibold text-[#0A1638] mb-1.5"
              >
                Tanggal Pulang
              </label>
              <input
                id="input-tgl-pulang"
                type="date"
                value={tglPulang}
                onChange={(e) => setTglPulang(e.target.value)}
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm tabular-nums text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="input-tgl-kembali"
                className="block text-xs font-semibold text-[#0A1638] mb-1.5"
              >
                Tgl Kembali ke RM
              </label>
              <input
                id="input-tgl-kembali"
                type="date"
                value={tglKembaliRM}
                onChange={(e) => setTglKembaliRM(e.target.value)}
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm tabular-nums text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
            </div>
          </div>
          {errors.dates && (
            <p className="flex items-center gap-1 text-xs text-[#D9383A]" role="alert">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{errors.dates}</span>
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="input-icd-preset"
                className="block text-xs font-semibold text-[#0A1638] mb-1.5"
              >
                Kode ICD-10
              </label>
              <input
                id="input-icd-preset"
                type="text"
                value={diagnosaKode}
                onChange={(e) => setDiagnosaKode(e.target.value)}
                placeholder="I21.9"
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm font-mono text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="input-diagnosa-nama"
                className="block text-xs font-semibold text-[#0A1638] mb-1.5"
              >
                Diagnosa Utama (atau pilih cepat)
              </label>
              <div className="flex gap-2">
                <input
                  id="input-diagnosa-nama"
                  type="text"
                  value={diagnosaNama}
                  onChange={(e) => setDiagnosaNama(e.target.value)}
                  className="flex-1 rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
                />
                <select
                  aria-label="Pilih contoh diagnosa ICD-10"
                  value=""
                  onChange={(e) => {
                    const found = COMMON_ICD10.find((c) => c.kode === e.target.value);
                    if (found) {
                      setDiagnosaKode(found.kode);
                      setDiagnosaNama(found.nama);
                    }
                  }}
                  className="w-32 rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-2.5 py-2 text-xs text-[#0A1638]"
                >
                  <option value="">Template...</option>
                  {COMMON_ICD10.map((c) => (
                    <option key={c.kode} value={c.kode}>
                      {c.kode} · {c.nama}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          {errors.diagnosa && (
            <p className="flex items-center gap-1 text-xs text-[#D9383A]" role="alert">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{errors.diagnosa}</span>
            </p>
          )}

          <div>
            <p className="text-xs font-semibold text-[#2E324B] mb-2">
              Cek Kelengkapan Awal Formulir (Assembling)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {checklistPreview.map((item) => (
                <label
                  key={item.id}
                  className="neu-subcard-3d flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-medium text-[#0A1638] cursor-pointer hover:border-[#0F4ABE]"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(checklistFlags[item.id])}
                    onChange={(e) =>
                      setChecklistFlags((prev) => ({
                        ...prev,
                        [item.id]: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded accent-[#0F4ABE]"
                  />
                  <span className="flex-1">{item.label}</span>
                  <span className="text-[11px] text-[#52628D]">{item.category}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="input-catatan-awal"
              className="block text-xs font-semibold text-[#0A1638] mb-1.5"
            >
              Catatan KLPCM (Opsional)
            </label>
            <textarea
              id="input-catatan-awal"
              rows={2}
              value={catatanAwal}
              onChange={(e) => setCatatanAwal(e.target.value)}
              placeholder="Misal: TTD DPJP di CPPT hari ke-2 belum terisi..."
              className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2 text-sm text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#E4E7EE]">
            <button
              type="button"
              onClick={onClose}
              className="neu-pill-3d rounded-full px-5 py-2.5 text-sm font-semibold text-[#42527C] hover:text-[#0A1638] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="btn-blue-3d rounded-full px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Simpan Berkas RM
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
