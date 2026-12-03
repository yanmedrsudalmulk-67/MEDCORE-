'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, HardDrive, RefreshCw } from 'lucide-react';
import { getCensusSheetLabel } from '@/lib/rm-types';
import type {
  ActiveTab,
  DailyCensusEntry,
  DailyCensusSheet,
  DoctorMaster,
  MedicalRecordFile,
  MedikaStoreState,
  OutpatientExpeditionRow,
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
  calculateOutpatientExpeditionRecap,
  calculateReturnDays,
  deriveRecordStatus,
  isReturnOnTime,
  syncSheetToDailyCensusEntry,
} from '@/lib/rm-calculations';
import TopNavHeader from './TopNavHeader';
import AssemblingView from './AssemblingView';
import OverviewView from './OverviewView';
import CensusView from './CensusView';
import OutpatientExpeditionView from './OutpatientExpeditionView';
import ReportsView from './ReportsView';
import RecordFormModal from './RecordFormModal';

const STORAGE_KEY = 'medika_rm_hospital_store_v6';
type FileSyncStatus = 'loading' | 'saving' | 'saved' | 'error';

// Module-level external store backed by local file API + localStorage cache (React 19 useSyncExternalStore compliant)
let clientCache: MedikaStoreState | null = null;
const storeListeners = new Set<() => void>();

function normalizeStoredJson(saved: string): Partial<MedikaStoreState> {
  const normalizedJson = saved
    .replace(/Siti Nuraini/g, 'Siti Hindun')
    .replace(/Siti Hindun, A\.Md\.PK/g, 'Siti Hindun, A.Md.Kes');
  return JSON.parse(normalizedJson) as Partial<MedikaStoreState>;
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
      return { ...INITIAL_MEDIKA_STATE, ...parsed };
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
  const [isNewRecordOpen, setIsNewRecordOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [fileSyncStatus, setFileSyncStatus] = useState<FileSyncStatus>('loading');
  const [storageFilePath, setStorageFilePath] = useState<string>('data/medika-store.json');

  const userMutatedBeforeHydrateRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const pendingStateRef = useRef<MedikaStoreState | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const latestSaveSeqRef = useRef(0);

  const persistStoreToFile = useCallback((stateToSave: MedikaStoreState) => {
    const seq = ++latestSaveSeqRef.current;
    pendingStateRef.current = null;
    setFileSyncStatus('saving');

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
        const result = (await response.json()) as {
          ok?: boolean;
          filePath?: string;
        };
        if (result.filePath) {
          setStorageFilePath(result.filePath);
        }
        if (seq === latestSaveSeqRef.current && !pendingStateRef.current) {
          setFileSyncStatus('saved');
        }
      })
      .catch(() => {
        if (seq === latestSaveSeqRef.current) {
          setFileSyncStatus('error');
        }
      });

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
        setFileSyncStatus('saving');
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
        if (data.filePath) {
          setStorageFilePath(data.filePath);
        }
        if (userMutatedBeforeHydrateRef.current) {
          return;
        }
        if (data.fileExists && data.state) {
          replaceExternalStore(data.state);
          setFileSyncStatus('saved');
        } else {
          // Seed or migrate existing localStorage data into `<app>/data/medika-store.json`
          const initialPayload = readLocalStorageBackup() ?? INITIAL_MEDIKA_STATE;
          replaceExternalStore(initialPayload);
          persistStoreToFile(initialPayload);
        }
      } catch {
        if (!cancelled) {
          setFileSyncStatus('error');
        }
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

  const incompleteBadgeCount = useMemo(
    () => store.records.filter((r) => r.status !== 'lengkap').length,
    [store.records]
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

  function exportExpeditionCsv(
    targetRows?: OutpatientExpeditionRow[],
    selectedDate?: string
  ) {
    const list = targetRows ?? store.expeditionRows;
    const headers = [
      'NO',
      'TANGGAL',
      'NAMA POLI',
      'NO. RM',
      'NAMA PASIEN',
      'JAMINAN',
      'JAM PENYEDIAAN RM',
      'KETERANGAN',
      'PENGEMBALIAN',
      'PETUGAS',
    ];
    const recap = calculateOutpatientExpeditionRecap(list);
    const rows: (string | number)[][] = [
      ...list.map((r, idx) => [
        idx + 1,
        r.tanggal,
        r.namaPoli || '-',
        r.noRM,
        r.namaPasien,
        r.jaminan || '-',
        r.jamPenyediaanRM || '-',
        r.keterangan || '-',
        r.pengembalian ? 'Sudah Kembali' : 'Belum Kembali',
        r.petugasInput,
      ]),
      ['', '', '', '', '', '', '', '', '', ''],
      ['REKAP', 'NAMA POLI', 'JUMLAH', 'STATUS', 'KEMBALI', 'BELUM KEMBALI', '', '', '', ''],
      ...recap.items.map((item) => [
        'REKAP',
        item.namaPoli,
        item.jumlah,
        'Kembali',
        item.kembali,
        item.belumKembali,
        '',
        '',
        '',
        '',
      ]),
      [
        'TOTAL',
        'TOTAL KESELURUHAN',
        recap.totalJumlah,
        'Kembali',
        recap.totalKembali,
        recap.totalBelumKembali,
        '',
        '',
        '',
        '',
      ],
    ];
    const csv = buildCsvContent(headers, rows);
    const stamp = selectedDate ?? new Date().toISOString().slice(0, 10);
    triggerDownload(
      `ekspedisi-rawat-jalan-${stamp}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    showFeedback('Rekap Ekspedisi Rawat Jalan (.csv) berhasil diunduh.');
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

  return (
    <div className="min-h-screen px-2.5 py-3 sm:px-5 sm:py-5">
      <div
        className={`neu-shell-3d mx-auto rounded-[32px] transition-[max-width] duration-200 ${
          activeTab === 'sensus'
            ? 'max-w-[1560px] p-4 sm:p-5'
            : 'max-w-[1380px] p-5 sm:p-7'
        }`}
      >
        <TopNavHeader
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          staff={store.staff}
          activeStaff={activeStaff}
          onSelectStaff={(staffId) => {
            setStore((prev) => ({ ...prev, activeStaffId: staffId }), {
              immediate: true,
            });
            const next = store.staff.find((s) => s.id === staffId);
            if (next) showFeedback(`Petugas aktif diganti ke ${next.nama}.`);
          }}
          incompleteBadgeCount={incompleteBadgeCount}
        />

        <main className="mt-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'ringkasan' && (
                <OverviewView
                  records={store.records}
                  wards={store.wards}
                  indicators={hospitalIndicators}
                  activityLog={store.activityLog}
                  onNavigateTab={setActiveTab}
                  onOpenNewRecord={() => setIsNewRecordOpen(true)}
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

              {activeTab === 'sensus' && (
                <CensusView
                  censusSheets={store.censusSheets}
                  wards={store.wards}
                  activeStaffName={activeStaff.nama}
                  onSaveSheet={handleSaveCensusSheet}
                />
              )}

              {activeTab === 'ekspedisi' && (
                <OutpatientExpeditionView
                  rows={store.expeditionRows}
                  activeStaffName={activeStaff.nama}
                  onAddRow={handleAddExpeditionRow}
                  onUpdateRow={handleUpdateExpeditionRow}
                  onDeleteRow={handleDeleteExpeditionRow}
                  onExportExpeditionCsv={exportExpeditionCsv}
                />
              )}

              {activeTab === 'laporan' && (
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
                  onAddDoctor={handleAddDoctor}
                  onExportJsonBackup={handleExportJsonBackup}
                  onImportJsonBackup={handleImportJsonBackup}
                  onResetDemoData={handleResetDemoData}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Local File Storage Indicator Bar */}
        <footer className="no-print mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#D9D9D9] pt-4 text-[11px] text-[#5C647D]">
          <div className="flex items-center gap-2 min-w-0">
            <HardDrive className="h-3.5 w-3.5 text-[#0F4ABE] shrink-0" aria-hidden="true" />
            <span className="font-semibold text-[#0A1638] shrink-0">
              Penyimpanan Lokal:
            </span>
            <code
              title={storageFilePath}
              className="truncate rounded-md bg-white border border-[#D9DCE3] px-2 py-0.5 font-mono text-[10px] text-[#0F4ABE] shadow-2xs"
            >
              {storageFilePath}
            </code>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {fileSyncStatus === 'loading' && (
              <span className="neu-pill-3d rounded-full px-2.5 py-0.5 font-medium text-[#5C647D]">
                Memuat data file...
              </span>
            )}
            {fileSyncStatus === 'saving' && (
              <span className="rounded-full bg-[#E8EEFF] px-2.5 py-0.5 font-medium text-[#0F4ABE]">
                Menyimpan ke file...
              </span>
            )}
            {fileSyncStatus === 'saved' && (
              <span className="rounded-full bg-[#EAF8EF] px-2.5 py-0.5 font-medium text-[#15803D]">
                Tersimpan otomatis di komputer
              </span>
            )}
            {fileSyncStatus === 'error' && (
              <button
                type="button"
                onClick={() => persistStoreToFile(readClientStore())}
                className="inline-flex items-center gap-1 rounded-full bg-[#FFF0F0] px-2.5 py-0.5 font-semibold text-[#D9383A] hover:bg-[#FFE2E2] transition-colors"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Gagal simpan · Coba lagi</span>
              </button>
            )}
          </div>
        </footer>
      </div>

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
          className="no-print btn-blue-3d fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-full px-4 py-2.5 text-xs font-semibold text-white"
        >
          <CheckCircle2 className="h-4 w-4 text-white shrink-0" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
