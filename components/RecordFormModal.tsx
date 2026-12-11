'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X, FilePlus2, AlertCircle, Search, Loader2 } from 'lucide-react';
import {
  KLPCM_ELEMENTS_META,
  KLPCM_IGD_UNIT,
  KLPCM_RAJAL_UNITS,
  KLPCM_TUPOKSI_META,
  consolidateWardsForReporting,
  getRecordServiceType,
  resolveReportingWardId,
  type DailyCensusSheet,
  type DoctorMaster,
  type KlpcmServiceType,
  type MedicalRecordFile,
  type OutpatientExpeditionRow,
  type WardMaster,
} from '@/lib/rm-types';
import { createKlpcmChecklist } from '@/lib/rm-seed';
import { deriveRecordStatus, getLocalTodayIso } from '@/lib/rm-calculations';

interface RecordFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  wards: WardMaster[];
  doctors: DoctorMaster[];
  activeStaffName: string;
  existingRecords?: MedicalRecordFile[];
  censusSheets?: DailyCensusSheet[];
  expeditionRows?: OutpatientExpeditionRow[];
  onSubmit: (record: MedicalRecordFile) => void;
}

interface LookupPatientResponse {
  ok?: boolean;
  offline?: boolean;
  found?: boolean;
  patient?: {
    noRM: string;
    namaPasien: string;
    usia: number;
    jenisKelamin: 'L' | 'P';
    layanan: KlpcmServiceType;
    ruangId: string;
    unitNama: string;
    dpjpId: string;
    namaDokter: string;
    tglMasuk: string;
    tglPulang: string;
    diagnosaKode: string;
    diagnosaNama: string;
  };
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

// Exception-based default: all 8 core elements start checked so RM staff only uncheck missing items
const INITIAL_FLAGS: Record<string, boolean> = {
  identitas_pasien: true,
  ttv_lengkap: true,
  asesmen_awal_keperawatan: true,
  anamnesa: true,
  pemeriksaan_fisik: true,
  diagnosa_icd10: true,
  terapi_tindakan: true,
  resume_status_pulang: true,
  informed_consent: false,
};

function createSubmissionStamp(): {
  recordId: string;
  noteId: string;
  noteCreatedAt: string;
  updatedAt: string;
} {
  const now = new Date();
  const ts = now.getTime();
  const iso = now.toISOString();
  return {
    recordId: `rec-${ts}`,
    noteId: `note-${ts}`,
    noteCreatedAt: iso.slice(0, 16).replace('T', ' '),
    updatedAt: iso,
  };
}

export default function RecordFormModal({
  isOpen,
  onClose,
  wards,
  doctors,
  activeStaffName,
  existingRecords = [],
  censusSheets = [],
  expeditionRows = [],
  onSubmit,
}: RecordFormModalProps) {
  const [layanan, setLayanan] = useState<KlpcmServiceType>('ranap');
  const [noRM, setNoRM] = useState('');
  const [namaPasien, setNamaPasien] = useState('');
  const [usia, setUsia] = useState('');
  const [jenisKelamin, setJenisKelamin] = useState<'L' | 'P'>('L');
  const [ruangId, setRuangId] = useState(wards[0]?.id ?? '');
  const [rajalUnitId, setRajalUnitId] = useState<string>(
    KLPCM_RAJAL_UNITS[0]?.id ?? 'poli-umum'
  );
  const [dpjpId, setDpjpId] = useState(doctors[0]?.id ?? '');
  const [customDoctorName, setCustomDoctorName] = useState('');
  const [tglMasuk, setTglMasuk] = useState(() => getLocalTodayIso());
  const [tglPulang, setTglPulang] = useState(() => getLocalTodayIso());
  const [tglKembaliRM, setTglKembaliRM] = useState(() => getLocalTodayIso());
  const [diagnosaKode, setDiagnosaKode] = useState('');
  const [diagnosaNama, setDiagnosaNama] = useState('');
  const [hasInvasiveAction, setHasInvasiveAction] = useState(false);
  const [checklistFlags, setChecklistFlags] = useState<Record<string, boolean>>(
    () => ({ ...INITIAL_FLAGS })
  );
  const [catatanAwal, setCatatanAwal] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupHint, setLookupHint] = useState<string | null>(null);
  const [batchSavedCount, setBatchSavedCount] = useState(0);

  const noRmInputRef = useRef<HTMLInputElement>(null);
  const lastQueriedRmRef = useRef<string>('');

  const consolidatedWards = consolidateWardsForReporting(wards);
  const activeRuangId = consolidatedWards.some((w) => w.id === ruangId)
    ? ruangId
    : (consolidatedWards[0]?.id ?? '');
  const isCustomDoctor = dpjpId === '__custom__';
  const activeDpjpId =
    isCustomDoctor || doctors.some((d) => d.id === dpjpId)
      ? dpjpId
      : (doctors[0]?.id ?? '');

  function findLocalCacheMatch(cleanRm: string) {
    const target = cleanRm.toUpperCase();
    const rec = existingRecords.find(
      (r) => r.noRM.trim().replace(/^RM-/i, '').toUpperCase() === target
    );
    if (rec) {
      return {
        namaPasien: rec.namaPasien,
        usia: String(rec.usia ?? ''),
        jenisKelamin: rec.jenisKelamin,
        layanan: getRecordServiceType(rec),
        ruangId: rec.ruangId,
        dpjpId: rec.dpjpId,
        namaDokter: rec.namaDokter ?? '',
        tglMasuk: rec.tglMasuk,
        tglPulang: rec.tglPulang,
        diagnosaKode: rec.diagnosaKode === '-' ? '' : rec.diagnosaKode,
        diagnosaNama: rec.diagnosaNama === '-' ? '' : rec.diagnosaNama,
      };
    }

    for (const sheet of censusSheets) {
      const allRows = [
        ...sheet.keluar.map((r) => ({ ...r, diag: r.diagnosaKeluar })),
        ...sheet.masuk.map((r) => ({ ...r, diag: '' })),
        ...sheet.pindahan.map((r) => ({ ...r, diag: '' })),
        ...sheet.dipindahkan.map((r) => ({ ...r, diag: '' })),
        ...sheet.meninggalKurang48.map((r) => ({ ...r, diag: r.diagnosaKeluar })),
        ...sheet.meninggalLebih48.map((r) => ({ ...r, diag: r.diagnosaKeluar })),
      ];
      const hit = allRows.find(
        (r) => r.noRM.trim().replace(/^RM-/i, '').toUpperCase() === target
      );
      if (hit) {
        return {
          namaPasien: hit.namaPasien,
          usia: hit.umur !== '' ? String(hit.umur) : '',
          jenisKelamin: (hit.jenisKelamin === 'P' ? 'P' : 'L') as 'L' | 'P',
          layanan: 'ranap' as const,
          ruangId: sheet.ruangId,
          dpjpId: doctors[0]?.id ?? '',
          namaDokter: '',
          tglMasuk: hit.simrsTglMasuk || sheet.tanggal,
          tglPulang: sheet.tanggal,
          diagnosaKode: '',
          diagnosaNama: hit.diag || '',
        };
      }
    }

    const exp = expeditionRows.find(
      (r) => r.noRM.trim().replace(/^RM-/i, '').toUpperCase() === target
    );
    if (exp) {
      const isIgd = exp.namaPoli.trim().toUpperCase() === 'IGD';
      const matchedPoli = KLPCM_RAJAL_UNITS.find(
        (u) => u.nama.toLowerCase() === exp.namaPoli.toLowerCase()
      );
      return {
        namaPasien: exp.namaPasien,
        usia: '',
        jenisKelamin: 'L' as const,
        layanan: isIgd ? ('igd' as const) : ('rajal' as const),
        ruangId: isIgd
          ? KLPCM_IGD_UNIT.id
          : (matchedPoli?.id ?? (KLPCM_RAJAL_UNITS[0]?.id ?? 'poli-umum')),
        dpjpId: doctors[0]?.id ?? '',
        namaDokter: '',
        tglMasuk: exp.tanggal,
        tglPulang: exp.tanggal,
        diagnosaKode: '',
        diagnosaNama: '',
      };
    }

    return null;
  }

  async function runPatientLookup(rawRm: string, force = false) {
    const clean = rawRm.trim().replace(/^RM-/i, '').trim();
    if (clean.length < 4) {
      if (force) {
        setLookupHint('Masukkan minimal 4 karakter No. RM untuk mencari.');
      }
      return;
    }
    if (!force && lastQueriedRmRef.current === clean) return;
    lastQueriedRmRef.current = clean;

    const localMatch = findLocalCacheMatch(clean);
    if (localMatch) {
      setNamaPasien(localMatch.namaPasien);
      if (localMatch.usia !== '') setUsia(localMatch.usia);
      setJenisKelamin(localMatch.jenisKelamin);
      setLayanan(localMatch.layanan);
      if (localMatch.layanan === 'ranap' && localMatch.ruangId) {
        setRuangId(resolveReportingWardId(localMatch.ruangId));
      } else if (localMatch.layanan === 'rajal' && localMatch.ruangId) {
        setRajalUnitId(localMatch.ruangId);
      }
      if (doctors.some((d) => d.id === localMatch.dpjpId)) {
        setDpjpId(localMatch.dpjpId);
        setCustomDoctorName('');
      } else if (localMatch.namaDokter) {
        setDpjpId('__custom__');
        setCustomDoctorName(localMatch.namaDokter);
      }
      if (localMatch.tglMasuk) setTglMasuk(localMatch.tglMasuk);
      if (localMatch.tglPulang) setTglPulang(localMatch.tglPulang);
      if (localMatch.diagnosaKode) setDiagnosaKode(localMatch.diagnosaKode);
      if (localMatch.diagnosaNama) setDiagnosaNama(localMatch.diagnosaNama);
      setLookupHint('Data terisi otomatis dari cache aplikasi.');
    }

    setIsLookingUp(true);
    try {
      const res = await fetch(
        `/api/simrs/patient?noRM=${encodeURIComponent(clean)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = (await res.json()) as LookupPatientResponse;
      if (data.found && data.patient) {
        const p = data.patient;
        setNamaPasien(p.namaPasien);
        setUsia(String(p.usia));
        setJenisKelamin(p.jenisKelamin);
        setLayanan(p.layanan);
        if (p.layanan === 'ranap' && p.ruangId) {
          setRuangId(resolveReportingWardId(p.ruangId));
        } else if (p.layanan === 'rajal' && p.ruangId) {
          setRajalUnitId(p.ruangId);
        }
        if (doctors.some((d) => d.id === p.dpjpId)) {
          setDpjpId(p.dpjpId);
          setCustomDoctorName('');
        } else if (p.namaDokter) {
          setDpjpId('__custom__');
          setCustomDoctorName(p.namaDokter);
        }
        if (p.tglMasuk) setTglMasuk(p.tglMasuk);
        if (p.tglPulang) setTglPulang(p.tglPulang);
        if (p.diagnosaKode) setDiagnosaKode(p.diagnosaKode);
        if (p.diagnosaNama) setDiagnosaNama(p.diagnosaNama);
        setLookupHint('Data terisi otomatis dari SIMRS Khanza.');
      } else if (!localMatch) {
        setLookupHint(
          data.offline
            ? 'Sedang offline — isi data pasien secara manual.'
            : 'No. RM tidak ditemukan di SIMRS — silakan isi manual.'
        );
      }
    } catch {
      // Preserve local cache or manual input cleanly
    } finally {
      setIsLookingUp(false);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    const clean = noRM.trim().replace(/^RM-/i, '').trim();
    if (clean.length < 4) return;
    const timer = window.setTimeout(() => {
      void runPatientLookup(clean, false);
    }, 380);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noRM, isOpen]);

  if (!isOpen) return null;

  function validate(): boolean {
    const nextErrors: Record<string, string> = {};
    const cleanRM = noRM.trim();
    if (!cleanRM || cleanRM.length < 4) {
      nextErrors.noRM = 'Nomor RM wajib diisi minimal 4 karakter (misal: 172467).';
    }
    if (!namaPasien.trim()) {
      nextErrors.namaPasien = 'Nama pasien wajib diisi.';
    }
    const parsedAge = Number(usia);
    if (
      usia.trim() === '' ||
      Number.isNaN(parsedAge) ||
      parsedAge < 0 ||
      parsedAge > 125
    ) {
      nextErrors.usia = 'Usia harus angka valid antara 0–125 tahun.';
    }
    if (layanan === 'ranap' && !activeRuangId) {
      nextErrors.ruangId = 'Pilih ruang perawatan.';
    }
    if (isCustomDoctor && !customDoctorName.trim()) {
      nextErrors.dpjpId = 'Tuliskan nama dokter pemeriksa.';
    } else if (!activeDpjpId) {
      nextErrors.dpjpId = 'Pilih dokter DPJP / Pemeriksa.';
    }

    if (layanan === 'ranap') {
      if (!tglMasuk || !tglPulang || !tglKembaliRM) {
        nextErrors.dates = 'Tanggal masuk, pulang, dan kembali ke RM wajib diisi.';
      } else if (tglPulang < tglMasuk) {
        nextErrors.dates = 'Tanggal pulang tidak boleh lebih awal dari tanggal masuk.';
      } else if (tglKembaliRM < tglPulang) {
        nextErrors.dates =
          'Tanggal kembali berkas ke RM tidak boleh sebelum tanggal pulang.';
      }
    } else {
      if (!tglPulang || !tglKembaliRM) {
        nextErrors.dates =
          'Tanggal kunjungan dan tanggal kembali berkas ke RM wajib diisi.';
      } else if (tglKembaliRM < tglPulang) {
        nextErrors.dates =
          'Tanggal kembali berkas ke RM tidak boleh sebelum tanggal kunjungan.';
      }
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  function submitRecord(keepOpenForNext: boolean) {
    if (!validate()) return;

    const checklist = createKlpcmChecklist(checklistFlags, {
      hasInvasiveAction,
    });
    const derivedStatus = deriveRecordStatus(checklist, 'belum_lengkap');
    const cleanRM = noRM.trim().toUpperCase();

    const resolvedUnitId =
      layanan === 'igd'
        ? KLPCM_IGD_UNIT.id
        : layanan === 'rajal'
          ? rajalUnitId
          : activeRuangId;
    const resolvedUnitName =
      layanan === 'igd'
        ? KLPCM_IGD_UNIT.nama
        : layanan === 'rajal'
          ? (KLPCM_RAJAL_UNITS.find((u) => u.id === rajalUnitId)?.nama ??
            'Poli Umum')
          : (consolidatedWards.find((w) => w.id === activeRuangId)?.nama ?? activeRuangId);

    const selectedDoc = doctors.find((d) => d.id === activeDpjpId);
    const resolvedDpjpId = isCustomDoctor
      ? `manual-doc-${customDoctorName
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')}`
      : activeDpjpId;
    const resolvedDoctorName = isCustomDoctor
      ? customDoctorName.trim()
      : (selectedDoc?.nama ?? '');

    const effectiveMasuk = layanan === 'ranap' ? tglMasuk : tglPulang;
    const stamp = createSubmissionStamp();

    const newRecord: MedicalRecordFile = {
      id: stamp.recordId,
      noRM: cleanRM,
      namaPasien: namaPasien.trim(),
      usia: Number(usia),
      jenisKelamin,
      layanan,
      ruangId: resolvedUnitId,
      unitNama: resolvedUnitName,
      dpjpId: resolvedDpjpId,
      namaDokter: resolvedDoctorName,
      tglMasuk: effectiveMasuk,
      tglPulang,
      tglKembaliRM,
      diagnosaKode: diagnosaKode.trim().toUpperCase() || '-',
      diagnosaNama: diagnosaNama.trim() || '-',
      checklist,
      status: derivedStatus,
      petugasAssembling: activeStaffName,
      catatanTambahan: catatanAwal.trim()
        ? [
            {
              id: stamp.noteId,
              text: catatanAwal.trim(),
              author: activeStaffName,
              createdAt: stamp.noteCreatedAt,
            },
          ]
        : [],
      updatedAt: stamp.updatedAt,
    };

    onSubmit(newRecord);
    lastQueriedRmRef.current = '';
    setNoRM('');
    setNamaPasien('');
    setUsia('');
    setDiagnosaKode('');
    setDiagnosaNama('');
    setCustomDoctorName('');
    setHasInvasiveAction(false);
    setChecklistFlags({ ...INITIAL_FLAGS });
    setCatatanAwal('');
    setLookupHint(null);
    setErrors({});

    if (keepOpenForNext) {
      setBatchSavedCount((prev) => prev + 1);
      window.setTimeout(() => {
        noRmInputRef.current?.focus();
      }, 40);
    } else {
      setBatchSavedCount(0);
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04123D]/65 p-2.5 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-input-berkas-title"
    >
      <div className="neu-card no-scrollbar w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-[22px] sm:rounded-[28px] p-4 sm:p-6 md:p-7">
        <div className="flex items-start justify-between gap-3 sm:gap-4 pb-3.5 sm:pb-4 border-b border-[#E4E7EE]">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="btn-blue-3d flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-2xl text-white">
              <FilePlus2 className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="modal-input-berkas-title"
                className="font-heading text-base sm:text-lg font-bold text-[#000000] leading-snug"
              >
                Input Berkas KLPCM (Status Pasien)
              </h2>
              <p className="text-[11px] sm:text-xs text-[#5C647D]">
                Ketik No. RM untuk isi otomatis dari SIMRS Khanza, lalu hilangkan centang hanya pada item yang kosong.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setBatchSavedCount(0);
              onClose();
            }}
            aria-label="Tutup form input berkas KLPCM"
            className="neu-pill-3d flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#52628D] hover:text-[#02499C] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitRecord(false);
          }}
          className="mt-5 space-y-5"
          noValidate
        >
          {batchSavedCount > 0 && (
            <p className="rounded-xl bg-[#EAF8EF] border border-[#BBF7D0] px-3.5 py-2 text-xs font-semibold text-[#15803D]">
              {batchSavedCount} berkas berhasil tersimpan. Silakan lanjut ketik No. RM berkas berikutnya.
            </p>
          )}

          {/* Jenis Layanan Selector */}
          <div>
            <p className="block text-xs font-semibold text-[#000000] mb-2">
              Jenis Layanan Pasien
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'ranap', label: 'Rawat Inap' },
                  { id: 'rajal', label: 'Rawat Jalan' },
                  { id: 'igd', label: 'IGD' },
                ] as Array<{ id: KlpcmServiceType; label: string }>
              ).map((opt) => {
                const active = layanan === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLayanan(opt.id)}
                    aria-pressed={active}
                    className={`rounded-xl py-2 px-3 text-xs font-bold transition-all cursor-pointer ${
                      active
                        ? 'btn-blue-3d text-white'
                        : 'neu-pill-3d text-[#000000] hover:text-[#02499C]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="input-no-rm"
                className="block text-xs font-semibold text-[#2E324B] mb-1.5"
              >
                Nomor Rekam Medis (No. RM)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  ref={noRmInputRef}
                  id="input-no-rm"
                  type="text"
                  placeholder="Contoh: 172467"
                  value={noRM}
                  onChange={(e) => {
                    setNoRM(e.target.value);
                    setLookupHint(null);
                  }}
                  className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm font-mono text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#02499C]/20"
                />
                <button
                  type="button"
                  onClick={() => void runPatientLookup(noRM, true)}
                  disabled={isLookingUp}
                  title="Cari data pasien dari SIMRS Khanza / cache lokal"
                  className="neu-pill-3d inline-flex h-[42px] shrink-0 items-center gap-1 rounded-xl px-3 text-xs font-bold text-[#02499C] cursor-pointer disabled:opacity-60"
                >
                  {isLookingUp ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Cari</span>
                </button>
              </div>
              {lookupHint && (
                <p className="mt-1 text-[11px] font-medium text-[#02499C]">
                  {lookupHint}
                </p>
              )}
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
                className="block text-xs font-semibold text-[#000000] mb-1.5"
              >
                Nama Lengkap Pasien
              </label>
              <input
                id="input-nama-pasien"
                type="text"
                placeholder="Terisi otomatis atau ketik nama pasien"
                value={namaPasien}
                onChange={(e) => setNamaPasien(e.target.value)}
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#02499C]/20"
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
                  className="block text-xs font-semibold text-[#000000] mb-1.5"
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
                  className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm tabular-nums text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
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
                  className="block text-xs font-semibold text-[#000000] mb-1.5"
                >
                  Jenis Kelamin
                </label>
                <select
                  id="input-jk"
                  value={jenisKelamin}
                  onChange={(e) => setJenisKelamin(e.target.value as 'L' | 'P')}
                  className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
                >
                  <option value="L">Laki-laki (L)</option>
                  <option value="P">Perempuan (P)</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="input-ruang"
                className="block text-xs font-semibold text-[#000000] mb-1.5"
              >
                {layanan === 'ranap'
                  ? 'Ruang Perawatan'
                  : layanan === 'rajal'
                    ? 'Poliklinik Tujuan'
                    : 'Unit Pelayanan'}
              </label>
              {layanan === 'ranap' && (
                <select
                  id="input-ruang"
                  value={activeRuangId}
                  onChange={(e) => setRuangId(e.target.value)}
                  className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
                >
                  {consolidatedWards.map((ward) => (
                    <option key={ward.id} value={ward.id}>
                      {ward.nama}
                    </option>
                  ))}
                </select>
              )}
              {layanan === 'rajal' && (
                <select
                  id="input-ruang"
                  value={rajalUnitId}
                  onChange={(e) => setRajalUnitId(e.target.value)}
                  className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
                >
                  {KLPCM_RAJAL_UNITS.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.nama}
                    </option>
                  ))}
                </select>
              )}
              {layanan === 'igd' && (
                <input
                  id="input-ruang"
                  type="text"
                  value="IGD (Instalasi Gawat Darurat)"
                  readOnly
                  className="w-full rounded-xl border border-[#D4DFF5] bg-[#EEF2F9] px-3.5 py-2.5 text-sm font-semibold text-[#000000]"
                />
              )}
            </div>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="input-dpjp"
              className="block text-xs font-semibold text-[#000000]"
            >
              Dokter DPJP / Pemeriksa
            </label>
            <select
              id="input-dpjp"
              value={activeDpjpId}
              onChange={(e) => setDpjpId(e.target.value)}
              className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
            >
              {doctors.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.nama}
                </option>
              ))}
              <option value="__custom__">
                Dokter Lainnya (Dokter Umum / Jaga IGD / Gigi)...
              </option>
            </select>
            {isCustomDoctor && (
              <input
                type="text"
                aria-label="Nama dokter pemeriksa lainnya"
                placeholder="Ketik nama dokter pemeriksa..."
                value={customDoctorName}
                onChange={(e) => setCustomDoctorName(e.target.value)}
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2 text-sm text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
              />
            )}
            {errors.dpjpId && (
              <p className="text-xs text-[#D9383A]" role="alert">
                {errors.dpjpId}
              </p>
            )}
          </div>

          <div
            className={`grid grid-cols-1 ${
              layanan === 'ranap' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
            } gap-4`}
          >
            {layanan === 'ranap' && (
              <div>
                <label
                  htmlFor="input-tgl-masuk"
                  className="block text-xs font-semibold text-[#000000] mb-1.5"
                >
                  Tanggal Masuk
                </label>
                <input
                  id="input-tgl-masuk"
                  type="date"
                  value={tglMasuk}
                  onChange={(e) => setTglMasuk(e.target.value)}
                  className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm tabular-nums text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
                />
              </div>
            )}
            <div>
              <label
                htmlFor="input-tgl-pulang"
                className="block text-xs font-semibold text-[#000000] mb-1.5"
              >
                {layanan === 'ranap' ? 'Tanggal Pulang' : 'Tanggal Kunjungan'}
              </label>
              <input
                id="input-tgl-pulang"
                type="date"
                value={tglPulang}
                onChange={(e) => setTglPulang(e.target.value)}
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm tabular-nums text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="input-tgl-kembali"
                className="block text-xs font-semibold text-[#000000] mb-1.5"
              >
                Tgl Kembali ke RM
              </label>
              <input
                id="input-tgl-kembali"
                type="date"
                value={tglKembaliRM}
                onChange={(e) => setTglKembaliRM(e.target.value)}
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm tabular-nums text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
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
                className="block text-xs font-semibold text-[#000000] mb-1.5"
              >
                Kode ICD-10 (Opsional)
              </label>
              <input
                id="input-icd-preset"
                type="text"
                value={diagnosaKode}
                onChange={(e) => setDiagnosaKode(e.target.value)}
                placeholder="Misal: I21.9 atau -"
                className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm font-mono text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="input-diagnosa-nama"
                className="block text-xs font-semibold text-[#000000] mb-1.5"
              >
                Diagnosa Utama (Opsional)
              </label>
              <div className="flex gap-2">
                <input
                  id="input-diagnosa-nama"
                  type="text"
                  placeholder="Kosongkan jika belum ditulis dokter di status pasien"
                  value={diagnosaNama}
                  onChange={(e) => setDiagnosaNama(e.target.value)}
                  className="flex-1 rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2.5 text-sm text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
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
                  className="w-32 rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-2.5 py-2 text-xs text-[#000000]"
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

          {/* Ceklis Manual 3 Tupoksi (Pola Uncheck yang Kurang Saja) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#2E324B]">
                  Ceklis Kelengkapan Status Pasien (Uncheck item yang kurang saja)
                </p>
                <p className="text-[11px] text-[#5C647D]">
                  Semua elemen inti default-nya dianggap lengkap; matikan centang pada bagian yang belum terisi.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-full bg-[#F5F8FF] border border-[#D4DFF5] px-3 py-1 text-[11px] font-semibold text-[#02499C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasInvasiveAction}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setHasInvasiveAction(checked);
                    setChecklistFlags((prev) => ({
                      ...prev,
                      informed_consent: checked,
                    }));
                  }}
                  className="h-3.5 w-3.5 rounded accent-[#02499C]"
                />
                <span>Ada Tindakan Invasif / Operasi (Wajib Consent)</span>
              </label>
            </div>

            <div className="space-y-3">
              {KLPCM_TUPOKSI_META.map((tupoksi) => {
                const items = KLPCM_ELEMENTS_META.filter(
                  (el) =>
                    el.tupoksi === tupoksi.id &&
                    (!el.conditional || hasInvasiveAction)
                );
                return (
                  <div
                    key={tupoksi.id}
                    className="rounded-2xl border border-[#E2E8F5] bg-[#F8FAFF] p-3"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <p className="text-xs font-bold text-[#02499C]">
                        {tupoksi.penanggungJawab}{' '}
                        <span className="font-normal text-[#5C647D]">
                          ({tupoksi.label})
                        </span>
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {items.map((el) => (
                        <label
                          key={el.id}
                          className={`flex items-start gap-2.5 rounded-xl px-3 py-2 text-xs text-[#000000] cursor-pointer transition-colors ${
                            checklistFlags[el.id]
                              ? 'neu-subcard-3d'
                              : 'bg-[#FFFDF5] border border-[#F59E0B]/60'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(checklistFlags[el.id])}
                            onChange={(e) =>
                              setChecklistFlags((prev) => ({
                                ...prev,
                                [el.id]: e.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 rounded accent-[#02499C]"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold">{el.label}</span>
                            <span className="block text-[10px] text-[#5C647D]">
                              {el.description}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="input-catatan-awal"
              className="block text-xs font-semibold text-[#000000] mb-1.5"
            >
              Catatan Kekurangan KLPCM (Opsional)
            </label>
            <textarea
              id="input-catatan-awal"
              rows={2}
              value={catatanAwal}
              onChange={(e) => setCatatanAwal(e.target.value)}
              placeholder="Misal: Lembar tanda tangan DPJP di resume medis / TTV perawat belum lengkap..."
              className="w-full rounded-xl border border-[#D4DFF5] bg-[#F5F8FF] px-3.5 py-2 text-sm text-[#000000] focus:border-[#02499C] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-[#E4E7EE]">
            <button
              type="button"
              onClick={() => {
                setBatchSavedCount(0);
                onClose();
              }}
              className="neu-pill-3d rounded-full px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#42527C] hover:text-[#000000] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => submitRecord(true)}
              className="neu-pill-3d rounded-full px-5 py-2.5 text-xs sm:text-sm font-bold text-[#02499C] hover:bg-[#EAF0F7] cursor-pointer"
            >
              Simpan &amp; Input Lagi
            </button>
            <button
              type="submit"
              className="btn-blue-3d rounded-full px-6 py-2.5 text-xs sm:text-sm font-semibold text-white cursor-pointer"
            >
              Simpan Berkas
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
