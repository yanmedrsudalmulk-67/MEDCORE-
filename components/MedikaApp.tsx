'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2 } from 'lucide-react';
import { getCensusSheetLabel } from '@/lib/rm-types';
import type {
  ActiveTab,
  AvatarKey,
  CityVisitMonthRow,
  DailyCensusEntry,
  DailyCensusSheet,
  DoctorMaster,
  MedicalRecordFile,
  MedikaStoreState,
  OutpatientExpeditionRow,
  SensusSubTab,
  VisitReportCountsRow,
  WardMaster,
} from '@/lib/rm-types';
import { INITIAL_MEDIKA_STATE } from '@/lib/rm-seed';
import {
  aggregateWardQuality,
  buildCsvContent,
  calculateCensusRowMetrics,
  calculateCensusSheetSummary,
  calculateChecklistSummary,
  calculateHospitalIndicators,
  calculateReturnDays,
  deriveRecordStatus,
  isReturnOnTime,
  syncSheetToDailyCensusEntry,
} from '@/lib/rm-calculations';
import TopNavHeader from './TopNavHeader';
import MobileBottomNav from './MobileBottomNav';
import AssemblingView from './AssemblingView';
import OverviewView from './OverviewView';
import CensusView from './CensusView';
import CensusReportView from './CensusReportView';
import OutpatientExpeditionView from './OutpatientExpeditionView';
import VisitReportsView from './VisitReportsView';
import ReportsView from './ReportsView';
import RecordFormModal from './RecordFormModal';

const STORAGE_KEY = 'medika_rm_hospital_store_v7';

// Module-level external store backed by local file API + localStorage cache (React 19 useSyncExternalStore compliant)
let clientCache: MedikaStoreState | null = null;
const storeListeners = new Set<() => void>();

function normalizeStoredJson(saved: string): Partial<MedikaStoreState> {
  const normalizedJson = saved
    .replace(/Siti Nuraini/g, 'Siti Hindun')
    .replace(/Siti Hindun, A\.Md\.PK/g, 'Siti Hindun, A.Md.Kes');
  return JSON.parse(normalizedJson) as Partial<MedikaStoreState>;
}

const DOCTOR_AVATAR_BY_ID: Record<string, AvatarKey> = {
  'doc-hijrah': 'doctor_hijrah',
  'doc-niko': 'doctor_niko',
  'doc-dhyniek': 'doctor_dhyniek',
  'doc-ferry': 'doctor_ferry',
  'doc-haris': 'doctor_haris',
  'doc-billy': 'doctor_billy',
  'doc-muthiah': 'doctor_muthiah',
};

function normalizeDoctorAvatars(state: MedikaStoreState): MedikaStoreState {
  let nextState = state;
  if (Array.isArray(nextState.doctors)) {
    let changed = false;
    const doctors = nextState.doctors.map((doc) => {
      const expectedAvatar = DOCTOR_AVATAR_BY_ID[doc.id];
      if (expectedAvatar && doc.avatarKey !== expectedAvatar) {
        changed = true;
        return { ...doc, avatarKey: expectedAvatar };
      }
      return doc;
    });
    if (changed) {
      nextState = { ...nextState, doctors };
    }
  }
  if (Array.isArray(nextState.wards)) {
    const hasUsman = nextState.wards.some((w) => w.id === 'ranap-usman');
    const hasIsolasi = nextState.wards.some((w) => w.id === 'ranap-usman-isolasi');
    if (hasUsman && !hasIsolasi) {
      const nextWards = [...nextState.wards];
      const idx = nextWards.findIndex((w) => w.id === 'ranap-usman');
      nextWards.splice(idx + 1, 0, {
        id: 'ranap-usman-isolasi',
        nama: 'Ranap Usman Isolasi',
        kelas: 'Non Kelas · Isolasi',
        jumlahTT: 8,
      });
      nextState = { ...nextState, wards: nextWards };
    }
  }
  if (
    !nextState.visitReports ||
    !Array.isArray(nextState.visitReports.kunjunganRows) ||
    !Array.isArray(nextState.visitReports.kotaLuarKotaRows)
  ) {
    nextState = {
      ...nextState,
      visitReports: INITIAL_MEDIKA_STATE.visitReports,
    };
  }
  return nextState;
}

function readLocalStorageBackup(): MedikaStoreState | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed = normalizeStoredJson(saved);
    if (
      Array.isArray(parsed.records) &&
      Array.isArray(parsed.census) &&
      Array.isArray(parsed.wards)
    ) {
      return normalizeDoctorAvatars({ ...INITIAL_MEDIKA_STATE, ...parsed });
    }
  } catch {
    // Ignore malformed localStorage cache
  }
  return null;
}

function writeLocalStorageMirror(next: MedikaStoreState) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readClientStore(): MedikaStoreState {
  if (typeof window === 'undefined') return INITIAL_MEDIKA_STATE;
  if (clientCache) return clientCache;
  clientCache = readLocalStorageBackup() ?? INITIAL_MEDIKA_STATE;
  return clientCache;
}

function getServerStore(): MedikaStoreState {
  return INITIAL_MEDIKA_STATE;
}

function subscribeStore(listener: () => void): () => void {
  storeListeners.add(listener);
  return () => {
    storeListeners.delete(listener);
  };
}

function replaceExternalStore(next: MedikaStoreState) {
  clientCache = next;
  writeLocalStorageMirror(next);
  storeListeners.forEach((l) => l());
}

function updateExternalStore(
  updater:
    | MedikaStoreState
    | ((prev: MedikaStoreState) => MedikaStoreState)
): MedikaStoreState {
  const prev = readClientStore();
  const next = typeof updater === 'function' ? updater(prev) : updater;
  replaceExternalStore(next);
  return next;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function nowStamp(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

export default function MedikaApp() {
  const store = useSyncExternalStore(
    subscribeStore,
    readClientStore,
    getServerStore
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('ringkasan');
  const [sensusSubTab, setSensusSubTab] = useState<SensusSubTab>('harian');
  const [isNewRecordOpen, setIsNewRecordOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const userMutatedBeforeHydrateRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const pendingStateRef = useRef<MedikaStoreState | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const persistStoreToFile = useCallback((stateToSave: MedikaStoreState) => {
    pendingStateRef.current = null;

    const nextTask = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        const response = await fetch('/api/store', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(stateToSave),
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
      })
      .catch(() => {});

    saveQueueRef.current = nextTask;
  }, []);

  const setStore = useCallback(
    (
      updater:
        | MedikaStoreState
        | ((prev: MedikaStoreState) => MedikaStoreState),
      options?: { immediate?: boolean }
    ) => {
      userMutatedBeforeHydrateRef.current = true;
      const next = updateExternalStore(updater);
      pendingStateRef.current = next;

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (options?.immediate) {
        persistStoreToFile(next);
      } else {
        debounceTimerRef.current = window.setTimeout(() => {
          debounceTimerRef.current = null;
          if (pendingStateRef.current) {
            persistStoreToFile(pendingStateRef.current);
          }
        }, 250);
      }
    },
    [persistStoreToFile]
  );

  // Hydrate authoritative data from `<app>/data/medika-store.json` on startup
  useEffect(() => {
    let cancelled = false;

    async function loadFromLocalFile() {
      try {
        const res = await fetch('/api/store', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          ok?: boolean;
          fileExists?: boolean;
          filePath?: string;
          state?: MedikaStoreState;
        };
        if (cancelled) return;
        if (userMutatedBeforeHydrateRef.current) {
          return;
        }
        if (data.fileExists && data.state) {
          replaceExternalStore(normalizeDoctorAvatars(data.state));
        } else {
          // Seed or migrate existing localStorage data into `<app>/data/medika-store.json`
          const initialPayload = readLocalStorageBackup() ?? INITIAL_MEDIKA_STATE;
          replaceExternalStore(initialPayload);
          persistStoreToFile(initialPayload);
        }
      } catch {
        // Fallback to localStorage/seed if local file store is temporarily unreachable
      }
    }

    loadFromLocalFile();
    return () => {
      cancelled = true;
    };
  }, [persistStoreToFile]);

  // Flush any pending debounced edits when closing or hiding the tab
  useEffect(() => {
    function flushPendingSave() {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (!pendingStateRef.current) return;
      const payload = JSON.stringify(pendingStateRef.current);
      pendingStateRef.current = null;
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon('/api/store', blob);
      } else {
        fetch('/api/store', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        flushPendingSave();
      }
    }

    window.addEventListener('pagehide', flushPendingSave);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushPendingSave);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // Auto-dismiss feedback toast
  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const activeStaff = useMemo(
    () =>
      store.staff.find((s) => s.id === store.activeStaffId) ?? store.staff[0],
    [store.staff, store.activeStaffId]
  );

  const hospitalIndicators = useMemo(
    () => calculateHospitalIndicators(store.census, store.wards),
    [store.census, store.wards]
  );

  function showFeedback(msg: string) {
    setToastMessage(msg);
  }

  function appendActivity(
    prev: MedikaStoreState,
    action: string,
    target: string
  ) {
    return [
      {
        id: `act-${Date.now()}`,
        timestamp: nowStamp(),
        actor: activeStaff.nama,
        action,
        target,
      },
      ...prev.activityLog,
    ].slice(0, 30);
  }

  function handleToggleChecklistItem(recordId: string, itemId: string) {
    setStore(
      (prev) => {
        const nextRecords = prev.records.map((rec) => {
          if (rec.id !== recordId) return rec;
          const nextChecklist = rec.checklist.map((item) =>
            item.id === itemId ? { ...item, completed: !item.completed } : item
          );
          const nextStatus = deriveRecordStatus(nextChecklist, rec.status);
          return {
            ...rec,
            checklist: nextChecklist,
            status: nextStatus,
            petugasAssembling: activeStaff.nama,
            updatedAt: new Date().toISOString(),
          };
        });
        const updated = nextRecords.find((r) => r.id === recordId);
        return {
          ...prev,
          records: nextRecords,
          activityLog: appendActivity(
            prev,
            'Memperbarui ceklis kelengkapan formulir',
            updated ? updated.noRM : recordId
          ),
        };
      },
      { immediate: true }
    );
  }

  function handleMarkAllComplete(recordId: string) {
    const targetRec = store.records.find((r) => r.id === recordId);
    setStore(
      (prev) => ({
        ...prev,
        records: prev.records.map((rec) => {
          if (rec.id !== recordId) return rec;
          return {
            ...rec,
            checklist: rec.checklist.map((c) => ({ ...c, completed: true })),
            status: 'lengkap',
            petugasAssembling: activeStaff.nama,
            updatedAt: new Date().toISOString(),
          };
        }),
        activityLog: appendActivity(
          prev,
          'Menyelesaikan & memverifikasi berkas Lengkap',
          targetRec ? `${targetRec.noRM} · ${targetRec.namaPasien}` : recordId
        ),
      }),
      { immediate: true }
    );
    showFeedback(`Berkas ${targetRec?.noRM ?? ''} ditandai Lengkap.`);
  }

  function handleSendToDpjp(recordId: string) {
    const targetRec = store.records.find((r) => r.id === recordId);
    setStore(
      (prev) => ({
        ...prev,
        records: prev.records.map((rec) => {
          if (rec.id !== recordId) return rec;
          return {
            ...rec,
            status: 'ke_dpjp',
            petugasAssembling: activeStaff.nama,
            updatedAt: new Date().toISOString(),
          };
        }),
        activityLog: appendActivity(
          prev,
          'Mengembalikan berkas KLPCM ke DPJP',
          targetRec ? `${targetRec.noRM} · ${targetRec.namaPasien}` : recordId
        ),
      }),
      { immediate: true }
    );
    showFeedback(`Berkas ${targetRec?.noRM ?? ''} diteruskan ke DPJP.`);
  }

  function handleReopenRecord(recordId: string) {
    const targetRec = store.records.find((r) => r.id === recordId);
    setStore(
      (prev) => ({
        ...prev,
        records: prev.records.map((rec) => {
          if (rec.id !== recordId) return rec;
          return {
            ...rec,
            status: 'belum_lengkap',
            checklist: rec.checklist.map((c, idx) =>
              idx === 2 ? { ...c, completed: false } : c
            ),
            updatedAt: new Date().toISOString(),
          };
        }),
        activityLog: appendActivity(
          prev,
          'Membuka kembali berkas untuk revisi assembling',
          targetRec ? targetRec.noRM : recordId
        ),
      }),
      { immediate: true }
    );
    showFeedback(`Berkas ${targetRec?.noRM ?? ''} dibuka kembali untuk revisi.`);
  }

  function handleAddNote(recordId: string, noteText: string) {
    const targetRec = store.records.find((r) => r.id === recordId);
    setStore(
      (prev) => ({
        ...prev,
        records: prev.records.map((rec) => {
          if (rec.id !== recordId) return rec;
          return {
            ...rec,
            catatanTambahan: [
              {
                id: `note-${Date.now()}`,
                text: noteText,
                author: activeStaff.nama,
                createdAt: nowStamp(),
              },
              ...rec.catatanTambahan,
            ],
            updatedAt: new Date().toISOString(),
          };
        }),
        activityLog: appendActivity(
          prev,
          'Menambahkan catatan KLPCM',
          targetRec ? targetRec.noRM : recordId
        ),
      }),
      { immediate: true }
    );
    showFeedback('Catatan KLPCM berhasil disimpan.');
  }

  function handleAddRecord(newRecord: MedicalRecordFile) {
    setStore(
      (prev) => ({
        ...prev,
        records: [newRecord, ...prev.records],
        activityLog: appendActivity(
          prev,
          'Menginput berkas assembling baru',
          `${newRecord.noRM} · ${newRecord.namaPasien}`
        ),
      }),
      { immediate: true }
    );
    showFeedback(`Berkas ${newRecord.noRM} berhasil ditambahkan.`);
  }

  function handleSaveCensusSheet(
    sheet: DailyCensusSheet,
    description: string,
    silent = false
  ) {
    const ward = store.wards.find((w) => w.id === sheet.ruangId);
    const resolvedSheetLabel = getCensusSheetLabel(sheet.ruangId);
    const displayWardName =
      resolvedSheetLabel !== sheet.ruangId
        ? resolvedSheetLabel
        : (ward?.nama ?? sheet.ruangId);
    setStore(
      (prev) => {
        const existsIdx = prev.censusSheets.findIndex(
          (s) => s.tanggal === sheet.tanggal && s.ruangId === sheet.ruangId
        );
        const nextSheets =
          existsIdx >= 0
            ? prev.censusSheets.map((s, idx) => (idx === existsIdx ? sheet : s))
            : [sheet, ...prev.censusSheets];

        const syncedEntry: DailyCensusEntry = syncSheetToDailyCensusEntry(
          sheet,
          activeStaff.nama
        );
        const existingCensusIdx = prev.census.findIndex(
          (c) => c.tanggal === sheet.tanggal && c.ruangId === sheet.ruangId
        );
        const nextCensus =
          existingCensusIdx >= 0
            ? prev.census.map((c, idx) =>
                idx === existingCensusIdx
                  ? { ...syncedEntry, id: c.id }
                  : c
              )
            : [syncedEntry, ...prev.census];

        return {
          ...prev,
          censusSheets: nextSheets,
          census: nextCensus,
          activityLog: silent
            ? prev.activityLog
            : appendActivity(
                prev,
                description,
                `${displayWardName} · ${sheet.tanggal}`
              ),
        };
      },
      { immediate: !silent }
    );
    if (!silent) {
      showFeedback(`${description} (${displayWardName}).`);
    }
  }

  function handleAddExpeditionRow(row: OutpatientExpeditionRow) {
    setStore(
      (prev) => ({
        ...prev,
        expeditionRows: [...prev.expeditionRows, row],
        activityLog: appendActivity(
          prev,
          'Menambah baris Ekspedisi Rawat Jalan',
          `Tanggal ${row.tanggal}`
        ),
      }),
      { immediate: true }
    );
    showFeedback('Baris baru Ekspedisi Rawat Jalan ditambahkan.');
  }

  function handleUpdateExpeditionRow(
    rowId: string,
    patch: Partial<OutpatientExpeditionRow>,
    silent = true
  ) {
    setStore(
      (prev) => ({
        ...prev,
        expeditionRows: prev.expeditionRows.map((row) =>
          row.id === rowId
            ? { ...row, ...patch, petugasInput: activeStaff.nama }
            : row
        ),
      }),
      { immediate: !silent }
    );
    if (!silent) {
      showFeedback('Data Ekspedisi Rawat Jalan diperbarui.');
    }
  }

  function handleDeleteExpeditionRow(rowId: string) {
    setStore(
      (prev) => ({
        ...prev,
        expeditionRows: prev.expeditionRows.filter((row) => row.id !== rowId),
        activityLog: appendActivity(
          prev,
          'Menghapus baris Ekspedisi Rawat Jalan',
          rowId
        ),
      }),
      { immediate: true }
    );
    showFeedback('Baris Ekspedisi Rawat Jalan dihapus.');
  }

  function handleUpdateWardBeds(wardId: string, beds: number) {
    setStore((prev) => ({
      ...prev,
      wards: prev.wards.map((w) =>
        w.id === wardId ? { ...w, jumlahTT: beds } : w
      ),
    }));
  }

  function handleAddWard(ward: WardMaster) {
    setStore(
      (prev) => ({
        ...prev,
        wards: [...prev.wards, ward],
        activityLog: appendActivity(
          prev,
          'Menambahkan ruang perawatan baru',
          `${ward.nama} (${ward.jumlahTT} TT)`
        ),
      }),
      { immediate: true }
    );
    showFeedback(`Ruang ${ward.nama} berhasil ditambahkan.`);
  }

  function handleUpdateWard(wardId: string, patch: Partial<WardMaster>) {
    const target = store.wards.find((w) => w.id === wardId);
    setStore(
      (prev) => ({
        ...prev,
        wards: prev.wards.map((w) =>
          w.id === wardId ? { ...w, ...patch } : w
        ),
        activityLog: appendActivity(
          prev,
          'Memperbarui data ruang perawatan',
          `${patch.nama ?? target?.nama ?? wardId} (${patch.jumlahTT ?? target?.jumlahTT ?? 0} TT)`
        ),
      }),
      { immediate: true }
    );
    showFeedback(`Ruang ${patch.nama ?? target?.nama ?? ''} berhasil diperbarui.`);
  }

  function handleDeleteWard(wardId: string) {
    const target = store.wards.find((w) => w.id === wardId);
    setStore(
      (prev) => ({
        ...prev,
        wards: prev.wards.filter((w) => w.id !== wardId),
        activityLog: appendActivity(
          prev,
          'Menghapus ruang perawatan',
          target?.nama ?? wardId
        ),
      }),
      { immediate: true }
    );
    showFeedback(`Ruang ${target?.nama ?? ''} telah dihapus.`);
  }

  function handleAddDoctor(doctor: DoctorMaster) {
    setStore(
      (prev) => ({
        ...prev,
        doctors: [...prev.doctors, doctor],
        activityLog: appendActivity(
          prev,
          'Menambahkan master dokter DPJP',
          doctor.nama
        ),
      }),
      { immediate: true }
    );
    showFeedback(`${doctor.nama} berhasil ditambahkan.`);
  }

  function handleUpdateDoctor(doctorId: string, patch: Partial<DoctorMaster>) {
    const target = store.doctors.find((d) => d.id === doctorId);
    setStore(
      (prev) => ({
        ...prev,
        doctors: prev.doctors.map((d) =>
          d.id === doctorId ? { ...d, ...patch } : d
        ),
        activityLog: appendActivity(
          prev,
          'Memperbarui data dokter DPJP',
          patch.nama ?? target?.nama ?? doctorId
        ),
      }),
      { immediate: true }
    );
    showFeedback(`Data ${patch.nama ?? target?.nama ?? 'dokter'} berhasil diperbarui.`);
  }

  function handleDeleteDoctor(doctorId: string) {
    const target = store.doctors.find((d) => d.id === doctorId);
    setStore(
      (prev) => ({
        ...prev,
        doctors: prev.doctors.filter((d) => d.id !== doctorId),
        activityLog: appendActivity(
          prev,
          'Menghapus data dokter DPJP',
          target?.nama ?? doctorId
        ),
      }),
      { immediate: true }
    );
    showFeedback(`${target?.nama ?? 'Dokter'} telah dihapus.`);
  }

  function exportAssemblingCsv() {
    const wardMap = new Map(store.wards.map((w) => [w.id, w.nama]));
    const docMap = new Map(store.doctors.map((d) => [d.id, d.nama]));
    const headers = [
      'No. RM',
      'Nama Pasien',
      'Usia',
      'JK',
      'Ruang Perawatan',
      'DPJP',
      'Tgl Masuk',
      'Tgl Pulang',
      'Tgl Kembali RM',
      'Lama Kembali (Hari)',
      'Ketepatan <= 2x24 Jam',
      'Kode ICD-10',
      'Diagnosa Utama',
      'Kelengkapan (%)',
      'Status',
      'Petugas Assembling',
    ];
    const rows = store.records.map((r) => {
      const s = calculateChecklistSummary(r.checklist);
      return [
        r.noRM,
        r.namaPasien,
        r.usia,
        r.jenisKelamin,
        wardMap.get(r.ruangId) ?? r.ruangId,
        docMap.get(r.dpjpId) ?? r.dpjpId,
        r.tglMasuk,
        r.tglPulang,
        r.tglKembaliRM,
        calculateReturnDays(r.tglPulang, r.tglKembaliRM),
        isReturnOnTime(r.tglPulang, r.tglKembaliRM) ? 'Tepat Waktu' : 'Terlambat',
        r.diagnosaKode,
        r.diagnosaNama,
        s.percentage,
        r.status,
        r.petugasAssembling,
      ];
    });
    const csv = buildCsvContent(headers, rows);
    triggerDownload(
      `rekap-assembling-klpcm-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    showFeedback('Rekap Assembling & KLPCM (.csv) berhasil diunduh.');
  }

  function exportCensusCsv(targetSheet?: DailyCensusSheet) {
    const wardMap = new Map(store.wards.map((w) => [w.id, w.nama]));
    const sheet = targetSheet ?? store.censusSheets[0];

    if (sheet) {
      const summary = calculateCensusSheetSummary(sheet);
      const r = summary.recap;
      const resolvedLabel = getCensusSheetLabel(sheet.ruangId);
      const wardName =
        resolvedLabel !== sheet.ruangId
          ? resolvedLabel
          : (wardMap.get(sheet.ruangId) ?? sheet.ruangId);
      const headers = [
        'BAGIAN',
        'NO / NO. RM',
        'NAMA PASIEN / KETERANGAN',
        'KELAS',
        'JK (L/P)',
        'UMUR',
        'PEMBAYARAN',
        'LOS',
        'DIAGNOSA KELUAR',
        'CARA PULANG',
      ];
      const rows: (string | number)[][] = [
        ['SENSUS HARIAN RAWAT INAP DARI PUKUL 00.01 S/D 00.00', sheet.tanggal, wardName, '', '', '', '', '', '', ''],
        ...sheet.masuk.map((p) => [
          'PASIEN MASUK 24 JAM TERAKHIR',
          p.noRM,
          p.namaPasien,
          p.kelas,
          p.jenisKelamin,
          p.umur,
          '-',
          '-',
          '-',
          '-',
        ]),
        ...sheet.keluar.map((p) => [
          'PASIEN KELUAR 24 JAM TERAKHIR',
          p.noRM,
          p.namaPasien,
          p.kelas,
          p.jenisKelamin,
          p.umur,
          p.pembayaran,
          p.los,
          p.diagnosaKeluar,
          p.caraPulang,
        ]),
        ...sheet.pindahan.map((p) => [
          'PASIEN PINDAHAN 24 JAM TERAKHIR',
          p.noRM,
          p.namaPasien,
          p.kelas,
          p.jenisKelamin,
          p.umur,
          '-',
          '-',
          '-',
          '-',
        ]),
        ...sheet.dipindahkan.map((p) => [
          'PASIEN DIPINDAHKAN 24 JAM TERAKHIR',
          p.noRM,
          p.namaPasien,
          p.kelas,
          p.jenisKelamin,
          p.umur,
          p.pembayaran,
          '-',
          '-',
          '-',
        ]),
        ...sheet.meninggalKurang48.map((p) => [
          'MENINGGAL SEBELUM 48 JAM',
          p.noRM,
          p.namaPasien,
          p.kelas,
          p.jenisKelamin,
          p.umur,
          p.pembayaran,
          '-',
          p.diagnosaKeluar,
          '-',
        ]),
        ...sheet.meninggalLebih48.map((p) => [
          'MENINGGAL SESUDAH 48 JAM',
          p.noRM,
          p.namaPasien,
          p.kelas,
          p.jenisKelamin,
          p.umur,
          p.pembayaran,
          '-',
          p.diagnosaKeluar,
          '-',
        ]),
        ['REKAPITULASI', '1', 'PASIEN SEHARI SEBELUMNYA', '', `L=${r.sebelumnyaL}`, `P=${r.sebelumnyaP}`, '', '', '', ''],
        ['REKAPITULASI', '2', 'PASIEN MASUK DALAM 24 JAM TERAKHIR', '', `L=${r.masukL}`, `P=${r.masukP}`, '', '', '', ''],
        ['REKAPITULASI', '3', 'PASIEN PINDAH DARI RUANG LAIN', '', `L=${r.pindahanL}`, `P=${r.pindahanP}`, '', '', '', ''],
        ['REKAPITULASI', '4', 'JUMLAH 1+2+3', '', `L=${r.jumlah123L}`, `P=${r.jumlah123P}`, '', '', '', ''],
        ['REKAPITULASI', '5', 'LAMA DIRAWAT (LOS)', '', r.totalLos, '', '', '', '', ''],
        ['REKAPITULASI', '6', 'PASIEN KELUAR HIDUP', '', `L=${r.keluarHidupL}`, `P=${r.keluarHidupP}`, `B=${r.keluarHidupB} K=${r.keluarHidupK} T=${r.keluarHidupT} THL=${r.keluarHidupTHL}`, '', '', ''],
        ['REKAPITULASI', '7', 'PASIEN DIPINDAHKAN KE RUANG LAIN', '', `L=${r.dipindahkanL}`, `P=${r.dipindahkanP}`, `B=${r.dipindahkanB} K=${r.dipindahkanK} T=${r.dipindahkanT} THL=${r.dipindahkanTHL}`, '', '', ''],
        ['REKAPITULASI', '8', 'PASIEN MENINGGAL DUNIA', '', `L=${r.meninggalL}`, `P=${r.meninggalP}`, `B=${r.meninggalB} K=${r.meninggalK} T=${r.meninggalT} THL=${r.meninggalTHL}`, '', '', ''],
        ['REKAPITULASI', '9', 'JUMLAH 6+7+8', '', `L=${r.jumlah678L}`, `P=${r.jumlah678P}`, `B=${r.jumlah678B} K=${r.jumlah678K} T=${r.jumlah678T} THL=${r.jumlah678THL}`, '', '', ''],
        ['REKAPITULASI', '10', 'SISA PASIEN YG DIRAWAT DALAM 24 JAM', '', `L=${r.sisaL}`, `P=${r.sisaP}`, '', '', '', ''],
        ['REKAPITULASI', '11', 'KELAS', `1=${r.kelas1} | 2=${r.kelas2} | 3=${r.kelas3} | NON=${r.nonKelas}`, '', '', '', '', '', ''],
        ['REKAPITULASI', '12', 'CARA PASIEN PULANG', '', '', '', '', '', '', `SEMBUH=${r.pulangSembuh} | APS=${r.pulangAps} | DIRUJUK=${r.pulangDirujuk}`],
        ['REKAPITULASI', '13', 'TEMPAT TIDUR TERSEDIA', r.ttTersedia, '', '', '', '', '', ''],
        ['REKAPITULASI', '14', 'TEMPAT TIDUR TERISI', r.ttTerisi, '', '', '', '', '', ''],
        ['REKAPITULASI', '15', 'TEMPAT TIDUR KOSONG', r.ttKosong, '', '', '', '', '', ''],
      ];
      const csv = buildCsvContent(headers, rows);
      triggerDownload(
        `sensus-harian-${sheet.ruangId}-${sheet.tanggal}.csv`,
        csv,
        'text/csv;charset=utf-8'
      );
      showFeedback('Lembar Sensus Harian Rawat Inap (.csv) berhasil diunduh.');
      return;
    }

    const headers = [
      'Tanggal',
      'Ruang Perawatan',
      'Pasien Awal',
      'Masuk',
      'Pindahan',
      'Dipindahkan',
      'Keluar Hidup',
      'Meninggal <48j',
      'Meninggal >=48j',
      'Pasien Akhir / HP',
      'Lama Dirawat (LD)',
      'Petugas Input',
    ];
    const rows = store.census.map((c) => {
      const m = calculateCensusRowMetrics(c);
      return [
        c.tanggal,
        wardMap.get(c.ruangId) ?? c.ruangId,
        c.pasienAwal,
        c.pasienMasuk,
        c.pasienPindahan,
        c.pasienDipindahkan,
        c.keluarHidup,
        c.meninggalKurang48,
        c.meninggalLebih48,
        m.hariPerawatan,
        c.lamaDirawat,
        c.petugasInput,
      ];
    });
    const csv = buildCsvContent(headers, rows);
    triggerDownload(
      `rekap-sensus-harian-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    showFeedback('Rekap Sensus Harian (.csv) berhasil diunduh.');
  }

  function exportWardQualityCsv() {
    const wardRows = aggregateWardQuality(store.records, store.wards);
    const headers = [
      'Ruang Perawatan',
      'Kelas',
      'Jumlah TT',
      'Total Berkas',
      'Lengkap',
      'KLPCM',
      'Kelengkapan (%)',
      'Ketepatan <= 2x24 Jam (%)',
      'Rata-rata Kembali (Hari)',
    ];
    const rows = wardRows.map((w) => [
      w.namaRuang,
      w.kelas,
      w.jumlahTT,
      w.totalBerkas,
      w.lengkapCount,
      w.klpcmCount,
      w.completenessRate,
      w.onTimeRate,
      w.avgReturnDays,
    ]);
    const csv = buildCsvContent(headers, rows);
    triggerDownload(
      `rekap-mutu-bangsal-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    showFeedback('Rekap Mutu per Bangsal (.csv) berhasil diunduh.');
  }

  function handleExportJsonBackup() {
    triggerDownload(
      `backup-medika-rm-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(store, null, 2),
      'application/json'
    );
    showFeedback('File backup JSON berhasil diunduh.');
  }

  function handleImportJsonBackup(parsed: MedikaStoreState) {
    setStore(parsed, { immediate: true });
    showFeedback('Data backup JSON berhasil dipulihkan ke file lokal.');
  }

  function handleResetDemoData() {
    setStore(INITIAL_MEDIKA_STATE, { immediate: true });
    showFeedback('Data dikembalikan ke data awal RS di file lokal.');
  }

  function handleUpdateKunjunganRow(
    rowId: string,
    patch: Partial<VisitReportCountsRow>
  ) {
    setStore((prev) => ({
      ...prev,
      visitReports: {
        ...prev.visitReports,
        kunjunganRows: prev.visitReports.kunjunganRows.map((row) =>
          row.id === rowId ? { ...row, ...patch } : row
        ),
      },
    }));
  }

  function handleUpdateKunjunganBulanLabel(nextLabel: string) {
    setStore(
      (prev) => ({
        ...prev,
        visitReports: {
          ...prev.visitReports,
          kunjunganBulanLabel: nextLabel,
        },
      }),
      { immediate: true }
    );
  }

  function handleUpdateCityVisitRow(
    rowId: string,
    patch: Partial<CityVisitMonthRow>
  ) {
    setStore((prev) => ({
      ...prev,
      visitReports: {
        ...prev.visitReports,
        kotaLuarKotaRows: prev.visitReports.kotaLuarKotaRows.map((row) =>
          row.id === rowId ? { ...row, ...patch } : row
        ),
      },
    }));
  }

  function handleUpdateCityVisitYear(nextYear: number) {
    setStore(
      (prev) => ({
        ...prev,
        visitReports: {
          ...prev.visitReports,
          kotaLuarKotaYear: nextYear,
        },
      }),
      { immediate: true }
    );
  }

  return (
    <div className="min-h-screen overflow-x-clip px-2 pt-2 pb-[calc(5.75rem+env(safe-area-inset-bottom))] sm:px-4 sm:pt-4 lg:px-5 lg:py-5">
      <div
        className={`neu-shell-3d mx-auto rounded-[24px] sm:rounded-[30px] lg:rounded-[32px] p-3.5 sm:p-6 lg:p-7 transition-[max-width] duration-200 ${
          activeTab === 'sensus' || activeTab === 'laporan'
            ? 'max-w-[1560px]'
            : 'max-w-[1380px]'
        }`}
      >
        <TopNavHeader
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          sensusSubTab={sensusSubTab}
          onSelectSensusSubTab={(sub) => {
            setActiveTab('sensus');
            setSensusSubTab(sub);
          }}
          staff={store.staff}
          activeStaff={activeStaff}
          onSelectStaff={(staffId) => {
            setStore((prev) => ({ ...prev, activeStaffId: staffId }), {
              immediate: true,
            });
            const next = store.staff.find((s) => s.id === staffId);
            if (next) showFeedback(`Petugas aktif diganti ke ${next.nama}.`);
          }}
        />

        <main className="mt-4 sm:mt-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab === 'sensus' ? `sensus-${sensusSubTab}` : activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'ringkasan' && (
                <OverviewView
                  records={store.records}
                  census={store.census}
                  wards={store.wards}
                  activityLog={store.activityLog}
                  onNavigateTab={setActiveTab}
                />
              )}

              {activeTab === 'assembling' && (
                <AssemblingView
                  records={store.records}
                  wards={store.wards}
                  doctors={store.doctors}
                  indicators={hospitalIndicators}
                  onOpenNewModal={() => setIsNewRecordOpen(true)}
                  onToggleChecklistItem={handleToggleChecklistItem}
                  onMarkAllComplete={handleMarkAllComplete}
                  onSendToDpjp={handleSendToDpjp}
                  onReopenRecord={handleReopenRecord}
                  onAddNote={handleAddNote}
                  onNavigateTab={setActiveTab}
                />
              )}

              {activeTab === 'sensus' && sensusSubTab === 'harian' && (
                <CensusView
                  censusSheets={store.censusSheets}
                  wards={store.wards}
                  activeStaffName={activeStaff.nama}
                  onSaveSheet={handleSaveCensusSheet}
                />
              )}

              {activeTab === 'sensus' && sensusSubTab === 'laporan' && (
                <CensusReportView
                  census={store.census}
                  censusSheets={store.censusSheets}
                  wards={store.wards}
                />
              )}

              {activeTab === 'ekspedisi' && (
                <OutpatientExpeditionView
                  rows={store.expeditionRows}
                  activeStaffName={activeStaff.nama}
                  onAddRow={handleAddExpeditionRow}
                  onUpdateRow={handleUpdateExpeditionRow}
                  onDeleteRow={handleDeleteExpeditionRow}
                />
              )}

              {activeTab === 'laporan' && (
                <VisitReportsView
                  data={store.visitReports}
                  onUpdateKunjunganRow={handleUpdateKunjunganRow}
                  onUpdateKunjunganBulanLabel={handleUpdateKunjunganBulanLabel}
                  onUpdateCityVisitRow={handleUpdateCityVisitRow}
                  onUpdateCityVisitYear={handleUpdateCityVisitYear}
                  onExportCsv={(filename, content, feedback) => {
                    triggerDownload(filename, content, 'text/csv;charset=utf-8');
                    showFeedback(feedback);
                  }}
                />
              )}

              {activeTab === 'pengaturan' && (
                <ReportsView
                  wards={store.wards}
                  doctors={store.doctors}
                  totalRecords={store.records.length}
                  totalCensusRows={store.census.length}
                  onExportAssemblingCsv={exportAssemblingCsv}
                  onExportCensusCsv={exportCensusCsv}
                  onExportWardQualityCsv={exportWardQualityCsv}
                  onUpdateWardBeds={handleUpdateWardBeds}
                  onAddWard={handleAddWard}
                  onUpdateWard={handleUpdateWard}
                  onDeleteWard={handleDeleteWard}
                  onAddDoctor={handleAddDoctor}
                  onUpdateDoctor={handleUpdateDoctor}
                  onDeleteDoctor={handleDeleteDoctor}
                  onExportJsonBackup={handleExportJsonBackup}
                  onImportJsonBackup={handleImportJsonBackup}
                  onResetDemoData={handleResetDemoData}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Fixed Bottom Navigation Bar for Mobile & Portrait Tablet (< lg) */}
      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        sensusSubTab={sensusSubTab}
        onSelectSensusSubTab={(sub) => {
          setActiveTab('sensus');
          setSensusSubTab(sub);
        }}
      />

      {/* Input Berkas RM Modal */}
      <RecordFormModal
        isOpen={isNewRecordOpen}
        onClose={() => setIsNewRecordOpen(false)}
        wards={store.wards}
        doctors={store.doctors}
        activeStaffName={activeStaff.nama}
        onSubmit={handleAddRecord}
      />

      {/* Non-intrusive Action Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="no-print btn-blue-3d fixed bottom-24 left-1/2 -translate-x-1/2 lg:bottom-5 lg:left-auto lg:right-5 lg:translate-x-0 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-full px-4 py-2.5 text-xs font-semibold text-white"
        >
          <CheckCircle2 className="h-4 w-4 text-white shrink-0" aria-hidden="true" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
