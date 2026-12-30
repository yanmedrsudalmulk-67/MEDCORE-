'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import {
  Building2,
  Check,
  Database,
  Download,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AVATAR_IMAGES } from '@/lib/rm-assets';
import {
  consolidateWardsForReporting,
  expandReportingWardChildIds,
  type AvatarKey,
  type DoctorMaster,
  type MedikaStoreState,
  type SimrsSyncStatus,
  type WardMaster,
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
  onResetLocalData?: () => void;
  storeFilePath?: string;
  simrsStatus?: SimrsSyncStatus;
  isSimrsSyncing?: boolean;
  onSyncSimrsNow?: () => void;
}

export default function ReportsView({
  wards,
  doctors,
  totalRecords = 0,
  totalCensusRows = 0,
  onUpdateWardBeds,
  onAddWard,
  onUpdateWard,
  onDeleteWard,
  onAddDoctor,
  onUpdateDoctor,
  onDeleteDoctor,
  onExportJsonBackup,
  onImportJsonBackup,
  onResetDemoData,
  onResetLocalData,
  storeFilePath,
  simrsStatus,
  isSimrsSyncing,
  onSyncSimrsNow,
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
  const [backupError, setBackupError] = useState('');
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);
  const [pendingDeleteMaster, setPendingDeleteMaster] = useState<{
    kind: 'ward' | 'doctor';
    id: string;
    name: string;
  } | null>(null);

  useEffect(() => {
    if (!pendingDeleteMaster) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setPendingDeleteMaster(null);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pendingDeleteMaster]);

  const resetLocalHandler = onResetLocalData ?? onResetDemoData;

  function handleImportFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setBackupError('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportJsonBackup) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result ?? '')) as Partial<MedikaStoreState>;
        if (
          !parsed ||
          !Array.isArray(parsed.records) ||
          !Array.isArray(parsed.census) ||
          !Array.isArray(parsed.wards)
        ) {
          setBackupError('Format file backup JSON MEDCORE RM tidak valid.');
          return;
        }
        onImportJsonBackup(parsed as MedikaStoreState);
      } catch {
        setBackupError('Gagal membaca file JSON backup.');
      }
    };
    reader.readAsText(file);
  }

  const consolidatedWards = consolidateWardsForReporting(wards);
  const totalBeds = consolidatedWards.reduce((sum, w) => sum + w.jumlahTT, 0);

  function updateConsolidatedBeds(reportingWardId: string, nextTotal: number) {
    const childIds = expandReportingWardChildIds(reportingWardId);
    const childWards = wards.filter((w) => childIds.includes(w.id));
    if (childWards.length <= 1) {
      const targetId = childWards[0]?.id ?? reportingWardId;
      onUpdateWardBeds(targetId, nextTotal);
      return;
    }
    const minSum = childWards.length;
    const clampedTotal = Math.max(minSum, nextTotal);
    const currentTotal = childWards.reduce((s, c) => s + Math.max(1, c.jumlahTT), 0);
    let delta = clampedTotal - currentTotal;
    for (const child of childWards) {
      if (delta === 0) break;
      const cur = Math.max(1, child.jumlahTT);
      const nextChild = Math.max(1, cur + delta);
      const applied = nextChild - cur;
      delta -= applied;
      if (applied !== 0) {
        onUpdateWardBeds(child.id, nextChild);
      }
    }
  }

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
    const childIds = expandReportingWardChildIds(wardId);
    const isMergedGroup =
      wards.filter((w) => childIds.includes(w.id)).length > 1;
    if (isMergedGroup) {
      updateConsolidatedBeds(wardId, beds);
    } else if (onUpdateWard) {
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
          <h1 className="font-heading text-xl sm:text-[28px] font-bold tracking-tight text-black leading-tight text-balance">
            Pengaturan &amp; <span className="text-[#02499C]">Master Data RS</span>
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
              <span className="neu-pill-3d flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-[#02499C]">
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="font-heading text-sm sm:text-base font-bold text-[#000000]">
                  Master Ruang Perawatan &amp; Tempat Tidur (TT)
                </h2>
                <p className="text-[11px] sm:text-xs text-[#5C647D]">
                  Mengubah jumlah TT langsung memperbarui perhitungan BOR, TOI, dan BTO.
                </p>
              </div>
            </div>
            <span className="neu-pill-3d shrink-0 rounded-full px-3 py-1 font-mono text-xs font-bold text-[#02499C] tabular-nums">
              Total {totalBeds} TT
            </span>
          </div>

          <div className="mt-4 divide-y divide-[#EFF1F6]">
            {consolidatedWards.map((ward) => {
              const isEditing = editingWardId === ward.id;
              const isActionVisible = activeWardActionId === ward.id;
              const childIds = expandReportingWardChildIds(ward.id);
              const subWards = wards.filter((w) => childIds.includes(w.id));
              const isMergedWard = subWards.length > 1;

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
                          className="neu-inset-3d col-span-2 sm:flex-1 sm:min-w-[150px] rounded-xl px-3 py-1.5 text-xs font-semibold text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
                          autoFocus
                        />
                        <input
                          type="text"
                          aria-label={`Edit kelas ruang ${ward.nama}`}
                          value={editWardClass}
                          onChange={(e) => setEditWardClass(e.target.value)}
                          placeholder="Kelas"
                          className="neu-inset-3d w-full sm:w-28 rounded-xl px-2.5 py-1.5 text-xs text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
                        />
                        <input
                          type="number"
                          min={1}
                          max={200}
                          aria-label={`Edit jumlah TT ${ward.nama}`}
                          value={editWardBeds}
                          onChange={(e) => setEditWardBeds(e.target.value)}
                          placeholder="TT"
                          className="neu-inset-3d w-full sm:w-20 rounded-xl px-2.5 py-1.5 text-right font-mono text-xs font-bold text-[#000000] tabular-nums focus:border-[#02499C] focus:bg-white focus:outline-none"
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
                            className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-[#5C647D] hover:text-[#000000] cursor-pointer"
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
                        <p className="text-sm font-semibold text-[#000000] group-hover/title:text-[#02499C] transition-colors truncate">
                          {ward.nama}
                        </p>
                        <p className="text-xs text-[#5C647D] truncate">
                          {ward.kelas}
                          {isMergedWard
                            ? ` (${subWards.map((sw) => `${sw.nama}: ${sw.jumlahTT} TT`).join(' + ')})`
                            : ''}
                        </p>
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
                            className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#02499C] hover:bg-[#EEF2F7] cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPendingDeleteMaster({
                                kind: 'ward',
                                id: ward.id,
                                name: ward.nama,
                              });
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
                              updateConsolidatedBeds(ward.id, val);
                            }
                          }}
                          className="neu-inset-3d w-20 rounded-xl px-2.5 py-1.5 text-right font-mono text-xs font-bold text-[#000000] tabular-nums focus:border-[#02499C] focus:bg-white focus:outline-none"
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
            <p className="text-xs font-semibold text-[#000000]">
              Tambah Ruang Perawatan Baru
            </p>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
              <input
                type="text"
                aria-label="Nama ruang perawatan baru"
                placeholder="Nama bangsal (misal: R. Dahlia)"
                value={newWardName}
                onChange={(e) => setNewWardName(e.target.value)}
                className="neu-inset-3d col-span-2 sm:flex-1 sm:min-w-[150px] rounded-xl px-3 py-2 text-xs focus:border-[#02499C] focus:bg-white focus:outline-none"
              />
              <input
                type="text"
                aria-label="Kelas perawatan"
                placeholder="Kelas"
                value={newWardClass}
                onChange={(e) => setNewWardClass(e.target.value)}
                className="neu-inset-3d w-full sm:w-28 rounded-xl px-3 py-2 text-xs focus:border-[#02499C] focus:bg-white focus:outline-none"
              />
              <input
                type="number"
                min={1}
                max={200}
                aria-label="Jumlah tempat tidur"
                placeholder="TT"
                value={newWardBeds}
                onChange={(e) => setNewWardBeds(e.target.value)}
                className="neu-inset-3d w-full sm:w-20 rounded-xl px-3 py-2 text-xs tabular-nums focus:border-[#02499C] focus:bg-white focus:outline-none"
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
            <span className="neu-pill-3d flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-[#02499C]">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-heading text-sm sm:text-base font-bold text-[#000000]">
                Master Dokter DPJP
              </h2>
              <p className="text-[11px] sm:text-xs text-[#5C647D]">
                Daftar dokter penanggung jawab untuk audit KLPCM &amp; rekam medis.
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
                        className="neu-inset-3d w-full rounded-xl px-3 py-1.5 text-xs font-semibold text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
                        autoFocus
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Edit spesialisasi ${doc.nama}`}
                          value={editDocSpec}
                          onChange={(e) => setEditDocSpec(e.target.value)}
                          placeholder="Spesialisasi"
                          className="neu-inset-3d flex-1 min-w-[140px] rounded-xl px-3 py-1.5 text-xs text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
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
                            className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-[#5C647D] hover:text-[#000000] cursor-pointer"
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
                          <p className="text-sm font-semibold text-[#000000] group-hover/doc:text-[#02499C] transition-colors truncate">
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
                          className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#02499C] hover:bg-[#EEF2F7] cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingDeleteMaster({
                              kind: 'doctor',
                              id: doc.id,
                              name: doc.nama,
                            });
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
            <p className="text-xs font-semibold text-[#000000]">
              Tambah Dokter DPJP Baru
            </p>
            <input
              type="text"
              aria-label="Nama lengkap dokter DPJP"
              placeholder="dr. Nama Lengkap, Sp.OG"
              value={newDocName}
              onChange={(e) => setNewDocName(e.target.value)}
              className="neu-inset-3d w-full rounded-xl px-3 py-2 text-xs focus:border-[#02499C] focus:bg-white focus:outline-none"
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                aria-label="Spesialisasi dokter"
                placeholder="Spesialisasi (misal: Obstetri & Ginekologi)"
                value={newDocSpec}
                onChange={(e) => setNewDocSpec(e.target.value)}
                className="neu-inset-3d flex-1 rounded-xl px-3 py-2 text-xs focus:border-[#02499C] focus:bg-white focus:outline-none"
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

      {/* SIMRS Khanza Integration Card */}
      <section className="neu-card rounded-[22px] sm:rounded-[26px] p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="neu-pill-3d flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-[#02499C]">
              <Database className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-heading text-sm sm:text-base font-bold text-[#000000]">
                Integrasi SIMRS Khanza (2 Arah &amp; Cache Offline)
              </h2>
              <p className="text-[11px] sm:text-xs text-[#5C647D]">
                Auto-sync saat terhubung LAN RSUD Al-Mulk (Aisyah 1–5 berdasarkan usia, Fatimah 1–5, Khadijah &amp; Perinatologi, Usman 1–17, ICU) serta simpan cache &amp; antrean otomatis saat offline di rumah.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="neu-pill-3d inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold">
              {simrsStatus?.connected ? (
                <>
                  <Wifi className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                  <span className="text-[#15803D]">
                    {simrsStatus.authenticated
                      ? `Online · ${simrsStatus.username}`
                      : 'Terhubung LAN RS'}
                  </span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-[#B45309]" aria-hidden="true" />
                  <span className="text-[#B45309]">
                    Offline · Cache Terakhir
                    {(simrsStatus?.pendingOutboxCount ?? 0) > 0
                      ? ` (${simrsStatus?.pendingOutboxCount} antre)`
                      : ''}
                  </span>
                </>
              )}
            </span>

            {onSyncSimrsNow && (
              <button
                type="button"
                onClick={onSyncSimrsNow}
                disabled={isSimrsSyncing}
                className="neu-pill-3d inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold text-[#02499C] cursor-pointer disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSimrsSyncing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isSimrsSyncing ? 'Sinkron...' : 'Sinkronkan'}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Local Application Folder Storage Card */}
      <section className="neu-card rounded-[22px] sm:rounded-[26px] p-4 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <span className="neu-pill-3d flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-[#02499C]">
              <FolderOpen className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-sm sm:text-base font-bold text-[#000000]">
                  Penyimpanan Data Lokal (Folder Aplikasi)
                </h2>
                <span className="neu-pill-3d rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#02499C] tabular-nums">
                  {totalRecords} Berkas · {totalCensusRows} Sensus
                </span>
              </div>
              <p className="mt-1 text-[11px] sm:text-xs text-[#5C647D]">
                Semua hasil sinkronisasi SIMRS dan input manual tersimpan otomatis ke file lokal di laptop ini:
              </p>
              <p className="mt-1 font-mono text-[11px] text-[#000000] break-all">
                {storeFilePath || 'data\\medika-store.json'}
              </p>
              {backupError && (
                <p className="mt-1.5 text-xs text-[#D9383A]" role="alert">
                  {backupError}
                </p>
              )}
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
            {onExportJsonBackup && (
              <button
                type="button"
                onClick={onExportJsonBackup}
                className="neu-pill-3d inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold text-[#000000] hover:text-[#02499C] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Backup JSON</span>
              </button>
            )}

            {onImportJsonBackup && (
              <label className="neu-pill-3d inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold text-[#02499C] cursor-pointer">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pulihkan JSON</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFileChange}
                  className="sr-only"
                />
              </label>
            )}

            {resetLocalHandler &&
              (confirmClearLocal ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      resetLocalHandler();
                      setConfirmClearLocal(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-[#D9383A] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ya, Kosongkan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearLocal(false)}
                    className="neu-pill-3d inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-bold text-[#5C647D] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Batal</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearLocal(true)}
                  className="neu-pill-3d inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold text-[#D9383A] hover:bg-[#FEF2F2] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kosongkan Data Lokal</span>
                </button>
              ))}
          </div>
        </div>
      </section>

      {/* Modal Konfirmasi Hapus Master Ruang / Dokter (Ya / Tidak) */}
      {pendingDeleteMaster && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-master-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          onClick={() => setPendingDeleteMaster(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#E6E9F5] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="confirm-delete-master-title"
              className="font-heading text-sm font-bold text-[#171928]"
            >
              Konfirmasi Hapus Data
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#555B75]">
              Apakah Anda yakin ingin menghapus{' '}
              {pendingDeleteMaster.kind === 'ward' ? 'ruang perawatan' : 'dokter'}{' '}
              <span className="font-bold text-[#171928]">
                {pendingDeleteMaster.name}
              </span>
              ?
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteMaster(null)}
                className="rounded-full border border-[#DCE0EE] bg-white px-4 py-1.5 text-xs font-semibold text-[#171928] hover:bg-[#F5F7FC] transition-colors cursor-pointer"
              >
                Tidak
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pendingDeleteMaster.kind === 'ward') {
                    for (const childId of expandReportingWardChildIds(pendingDeleteMaster.id)) {
                      if (wards.some((w) => w.id === childId)) {
                        onDeleteWard?.(childId);
                      }
                    }
                    if (activeWardActionId === pendingDeleteMaster.id) {
                      setActiveWardActionId(null);
                    }
                  } else {
                    onDeleteDoctor?.(pendingDeleteMaster.id);
                    if (activeDocActionId === pendingDeleteMaster.id) {
                      setActiveDocActionId(null);
                    }
                  }
                  setPendingDeleteMaster(null);
                }}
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
