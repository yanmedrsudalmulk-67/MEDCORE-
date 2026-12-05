'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import {
  Building2,
  Check,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { AVATAR_IMAGES } from '@/lib/rm-assets';
import type {
  AvatarKey,
  DoctorMaster,
  MedikaStoreState,
  WardMaster,
} from '@/lib/rm-types';

interface ReportsViewProps {
  wards: WardMaster[];
  doctors: DoctorMaster[];
  totalRecords?: number;
  totalCensusRows?: number;
  onExportAssemblingCsv?: () => void;
  onExportCensusCsv?: () => void;
  onExportWardQualityCsv?: () => void;
  onUpdateWardBeds: (wardId: string, beds: number) => void;
  onAddWard: (ward: WardMaster) => void;
  onUpdateWard?: (wardId: string, patch: Partial<WardMaster>) => void;
  onDeleteWard?: (wardId: string) => void;
  onAddDoctor: (doctor: DoctorMaster) => void;
  onUpdateDoctor?: (doctorId: string, patch: Partial<DoctorMaster>) => void;
  onDeleteDoctor?: (doctorId: string) => void;
  onExportJsonBackup?: () => void;
  onImportJsonBackup?: (parsed: MedikaStoreState) => void;
  onResetDemoData?: () => void;
}

export default function ReportsView({
  wards,
  doctors,
  onUpdateWardBeds,
  onAddWard,
  onUpdateWard,
  onDeleteWard,
  onAddDoctor,
  onUpdateDoctor,
  onDeleteDoctor,
}: ReportsViewProps) {
  const [newWardName, setNewWardName] = useState('');
  const [newWardClass, setNewWardClass] = useState('Kelas II');
  const [newWardBeds, setNewWardBeds] = useState('16');
  const [wardError, setWardError] = useState('');

  // Selected / clicked row IDs so clicking the name reveals Edit & Hapus
  const [activeWardActionId, setActiveWardActionId] = useState<string | null>(null);
  const [activeDocActionId, setActiveDocActionId] = useState<string | null>(null);

  // Inline editing state for a ward
  const [editingWardId, setEditingWardId] = useState<string | null>(null);
  const [editWardName, setEditWardName] = useState('');
  const [editWardClass, setEditWardClass] = useState('');
  const [editWardBeds, setEditWardBeds] = useState('');
  const [editWardError, setEditWardError] = useState('');

  // Inline editing state for a doctor
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editDocName, setEditDocName] = useState('');
  const [editDocSpec, setEditDocSpec] = useState('');
  const [editDocError, setEditDocError] = useState('');

  const [newDocName, setNewDocName] = useState('');
  const [newDocSpec, setNewDocSpec] = useState('');
  const [docError, setDocError] = useState('');

  const totalBeds = wards.reduce((sum, w) => sum + w.jumlahTT, 0);

  function startEditingWard(ward: WardMaster) {
    setEditingWardId(ward.id);
    setEditWardName(ward.nama);
    setEditWardClass(ward.kelas);
    setEditWardBeds(String(ward.jumlahTT));
    setEditWardError('');
    setActiveWardActionId(ward.id);
  }

  function cancelEditingWard() {
    setEditingWardId(null);
    setEditWardError('');
  }

  function saveEditingWard(e: React.FormEvent, wardId: string) {
    e.preventDefault();
    const beds = Number(editWardBeds);
    if (!editWardName.trim()) {
      setEditWardError('Nama ruang perawatan wajib diisi.');
      return;
    }
    if (Number.isNaN(beds) || beds < 1 || beds > 200) {
      setEditWardError('Jumlah TT harus antara 1–200.');
      return;
    }
    if (onUpdateWard) {
      onUpdateWard(wardId, {
        nama: editWardName.trim(),
        kelas: editWardClass.trim() || 'Umum',
        jumlahTT: beds,
      });
    } else {
      onUpdateWardBeds(wardId, beds);
    }
    setEditingWardId(null);
    setEditWardError('');
  }

  function startEditingDoctor(doc: DoctorMaster) {
    setEditingDocId(doc.id);
    setEditDocName(doc.nama);
    setEditDocSpec(doc.spesialisasi);
    setEditDocError('');
    setActiveDocActionId(doc.id);
  }

  function cancelEditingDoctor() {
    setEditingDocId(null);
    setEditDocError('');
  }

  function saveEditingDoctor(e: React.FormEvent, docId: string) {
    e.preventDefault();
    if (!editDocName.trim() || !editDocSpec.trim()) {
      setEditDocError('Nama dokter dan spesialisasi wajib diisi.');
      return;
    }
    onUpdateDoctor?.(docId, {
      nama: editDocName.trim(),
      spesialisasi: editDocSpec.trim(),
    });
    setEditingDocId(null);
    setEditDocError('');
  }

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

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3.5 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl sm:text-[28px] font-bold tracking-tight text-[#0F4ABE] leading-tight text-balance">
            Pengaturan &amp; Master Data RS
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#5C647D]">
            Kelola master ruang perawatan, kapasitas tempat tidur (TT), serta daftar dokter penanggung jawab pelayanan (DPJP).
          </p>
        </div>
      </div>

      {/* Master Data Management: Wards (TT) & Doctors (DPJP) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Wards & Bed Count Master */}
        <section className="neu-card lg:col-span-7 rounded-[22px] sm:rounded-[26px] p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2.5 pb-4 border-b border-[#E4E7EE]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="neu-pill-3d flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-[#0F4ABE]">
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="font-heading text-sm sm:text-base font-bold text-[#0A1638]">
                  Master Ruang Perawatan &amp; Tempat Tidur (TT)
                </h2>
                <p className="text-[11px] sm:text-xs text-[#5C647D]">
                  Mengubah jumlah TT langsung memperbarui perhitungan BOR, TOI, dan BTO.
                </p>
              </div>
            </div>
            <span className="neu-pill-3d shrink-0 rounded-full px-3 py-1 font-mono text-xs font-bold text-[#0F4ABE] tabular-nums">
              Total {totalBeds} TT
            </span>
          </div>

          <div className="mt-4 divide-y divide-[#EFF1F6]">
            {wards.map((ward) => {
              const isEditing = editingWardId === ward.id;
              const isActionVisible = activeWardActionId === ward.id;

              return (
                <div
                  key={ward.id}
                  className="group relative rounded-xl px-2 -mx-2 py-3 transition-colors duration-150 hover:bg-[#F4F7FF]/80"
                >
                  {isEditing ? (
                    <form
                      onSubmit={(e) => saveEditingWard(e, ward.id)}
                      className="space-y-2"
                    >
                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Edit nama ruang ${ward.nama}`}
                          value={editWardName}
                          onChange={(e) => setEditWardName(e.target.value)}
                          placeholder="Nama ruang perawatan"
                          className="neu-inset-3d col-span-2 sm:flex-1 sm:min-w-[150px] rounded-xl px-3 py-1.5 text-xs font-semibold text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
                          autoFocus
                        />
                        <input
                          type="text"
                          aria-label={`Edit kelas ruang ${ward.nama}`}
                          value={editWardClass}
                          onChange={(e) => setEditWardClass(e.target.value)}
                          placeholder="Kelas"
                          className="neu-inset-3d w-full sm:w-28 rounded-xl px-2.5 py-1.5 text-xs text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
                        />
                        <input
                          type="number"
                          min={1}
                          max={200}
                          aria-label={`Edit jumlah TT ${ward.nama}`}
                          value={editWardBeds}
                          onChange={(e) => setEditWardBeds(e.target.value)}
                          placeholder="TT"
                          className="neu-inset-3d w-full sm:w-20 rounded-xl px-2.5 py-1.5 text-right font-mono text-xs font-bold text-[#0A1638] tabular-nums focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
                        />
                        <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5 justify-end">
                          <button
                            type="submit"
                            className="btn-blue-3d inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Simpan</span>
                          </button>
                          <button
                            type="button"
                            onClick={cancelEditingWard}
                            className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-[#5C647D] hover:text-[#0A1638] cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Batal</span>
                          </button>
                        </div>
                      </div>
                      {editWardError && (
                        <p className="text-[11px] text-[#D9383A]" role="alert">
                          {editWardError}
                        </p>
                      )}
                    </form>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveWardActionId((prev) =>
                            prev === ward.id ? null : ward.id
                          )
                        }
                        aria-expanded={isActionVisible}
                        title="Klik atau arahkan kursor untuk mengedit atau menghapus ruangan"
                        className="text-left min-w-0 flex-1 cursor-pointer focus:outline-none group/title"
                      >
                        <p className="text-sm font-semibold text-[#0A1638] group-hover/title:text-[#0F4ABE] transition-colors truncate">
                          {ward.nama}
                        </p>
                        <p className="text-xs text-[#5C647D] truncate">{ward.kelas}</p>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        {/* Hover or Click Action Buttons (Edit & Hapus) */}
                        <div
                          className={`no-print items-center gap-1.5 ${
                            isActionVisible
                              ? 'flex'
                              : 'hidden group-hover:flex group-focus-within:flex'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => startEditingWard(ward)}
                            aria-label={`Edit ruang ${ward.nama}`}
                            className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#0F4ABE] hover:bg-[#EEF2FF] cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteWard?.(ward.id);
                              if (activeWardActionId === ward.id) {
                                setActiveWardActionId(null);
                              }
                            }}
                            aria-label={`Hapus ruang ${ward.nama}`}
                            className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#D9383A] hover:bg-[#FEF2F2] cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        </div>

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
                  )}
                </div>
              );
            })}
          </div>

          <form
            onSubmit={handleAddWard}
            className="no-print mt-5 pt-4 border-t border-[#E4E7EE] space-y-2.5"
          >
            <p className="text-xs font-semibold text-[#0A1638]">
              Tambah Ruang Perawatan Baru
            </p>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
              <input
                type="text"
                aria-label="Nama ruang perawatan baru"
                placeholder="Nama bangsal (misal: R. Dahlia)"
                value={newWardName}
                onChange={(e) => setNewWardName(e.target.value)}
                className="neu-inset-3d col-span-2 sm:flex-1 sm:min-w-[150px] rounded-xl px-3 py-2 text-xs focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
              <input
                type="text"
                aria-label="Kelas perawatan"
                placeholder="Kelas"
                value={newWardClass}
                onChange={(e) => setNewWardClass(e.target.value)}
                className="neu-inset-3d w-full sm:w-28 rounded-xl px-3 py-2 text-xs focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
              <input
                type="number"
                min={1}
                max={200}
                aria-label="Jumlah tempat tidur"
                placeholder="TT"
                value={newWardBeds}
                onChange={(e) => setNewWardBeds(e.target.value)}
                className="neu-inset-3d w-full sm:w-20 rounded-xl px-3 py-2 text-xs tabular-nums focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                className="btn-blue-3d col-span-2 sm:col-span-1 inline-flex min-h-[38px] items-center justify-center gap-1 rounded-full px-4 py-2 text-xs font-semibold text-white cursor-pointer"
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
        <section className="neu-card lg:col-span-5 rounded-[22px] sm:rounded-[26px] p-4 sm:p-6">
          <div className="flex items-center gap-2.5 pb-4 border-b border-[#E4E7EE]">
            <span className="neu-pill-3d flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-[#0F4ABE]">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-heading text-sm sm:text-base font-bold text-[#0A1638]">
                Master Dokter DPJP
              </h2>
              <p className="text-[11px] sm:text-xs text-[#5C647D]">
                Daftar dokter penanggung jawab untuk form assembling &amp; audit KLPCM.
              </p>
            </div>
          </div>

          <div className="mt-4 divide-y divide-[#EFF1F6]">
            {doctors.map((doc) => {
              const isEditing = editingDocId === doc.id;
              const isActionVisible = activeDocActionId === doc.id;

              return (
                <div
                  key={doc.id}
                  className="group relative rounded-xl px-2 -mx-2 py-3 transition-colors duration-150 hover:bg-[#F4F7FF]/80"
                >
                  {isEditing ? (
                    <form
                      onSubmit={(e) => saveEditingDoctor(e, doc.id)}
                      className="space-y-2"
                    >
                      <input
                        type="text"
                        aria-label={`Edit nama dokter ${doc.nama}`}
                        value={editDocName}
                        onChange={(e) => setEditDocName(e.target.value)}
                        placeholder="Nama lengkap dokter DPJP"
                        className="neu-inset-3d w-full rounded-xl px-3 py-1.5 text-xs font-semibold text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
                        autoFocus
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Edit spesialisasi ${doc.nama}`}
                          value={editDocSpec}
                          onChange={(e) => setEditDocSpec(e.target.value)}
                          placeholder="Spesialisasi"
                          className="neu-inset-3d flex-1 min-w-[140px] rounded-xl px-3 py-1.5 text-xs text-[#0A1638] focus:border-[#0F4ABE] focus:bg-white focus:outline-none"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="submit"
                            className="btn-blue-3d inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Simpan</span>
                          </button>
                          <button
                            type="button"
                            onClick={cancelEditingDoctor}
                            className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-[#5C647D] hover:text-[#0A1638] cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Batal</span>
                          </button>
                        </div>
                      </div>
                      {editDocError && (
                        <p className="text-[11px] text-[#D9383A]" role="alert">
                          {editDocError}
                        </p>
                      )}
                    </form>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveDocActionId((prev) =>
                            prev === doc.id ? null : doc.id
                          )
                        }
                        aria-expanded={isActionVisible}
                        title="Klik atau arahkan kursor untuk mengedit atau menghapus dokter"
                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer focus:outline-none group/doc"
                      >
                        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full ring-2 ring-[#E4E7EE] bg-[#EAEAEA]">
                          <Image
                            src={AVATAR_IMAGES[doc.avatarKey]}
                            alt={doc.nama}
                            fill
                            sizes="40px"
                            referrerPolicy="no-referrer"
                            className="object-cover object-top"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-[#0A1638] group-hover/doc:text-[#0F4ABE] transition-colors truncate">
                            {doc.nama}
                          </p>
                          <p className="text-xs text-[#5C647D] truncate">
                            {doc.spesialisasi}
                          </p>
                        </div>
                      </button>

                      {/* Hover or Click Action Buttons (Edit & Hapus) */}
                      <div
                        className={`no-print items-center gap-1.5 shrink-0 ${
                          isActionVisible
                            ? 'flex'
                            : 'hidden group-hover:flex group-focus-within:flex'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => startEditingDoctor(doc)}
                          aria-label={`Edit dokter ${doc.nama}`}
                          className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#0F4ABE] hover:bg-[#EEF2FF] cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteDoctor?.(doc.id);
                            if (activeDocActionId === doc.id) {
                              setActiveDocActionId(null);
                            }
                          }}
                          aria-label={`Hapus dokter ${doc.nama}`}
                          className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#D9383A] hover:bg-[#FEF2F2] cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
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
            <div className="flex flex-col sm:flex-row gap-2">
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
                className="btn-blue-3d inline-flex min-h-[38px] items-center justify-center gap-1 rounded-full px-4 py-2 text-xs font-semibold text-white cursor-pointer"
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
