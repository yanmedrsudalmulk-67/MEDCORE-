'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2 } from 'lucide-react';
import {
  getCensusSheetLabel,
  getRecordDoctorName,
  getRecordServiceLabel,
  getRecordServiceType,
  getRecordUnitName,
  mapPaymentLabelToSimrsKdPj,
  normalizeCensusPaymentLabel,
} from '@/lib/rm-types';
import type {
  ActiveTab,
  AvatarKey,
  CensusReportPeriodSelection,
  CityVisitMonthRow,
  DailyCensusEntry,
  DailyCensusSheet,
  DoctorMaster,
  KlpcmSubTab,
  LaporanSubTab,
  MedicalRecordFile,
  MedikaStoreState,
  OptimusRekamMedisBundle,
  OutpatientExpeditionRow,
  RmeAuditRecapPayload,
  SensusSubTab,
  SimrsPendingMutation,
  SimrsSyncStatus,
  VisitReportCountsRow,
  WardMaster,
} from '@/lib/rm-types';
import { createCleanInitialState, INITIAL_MEDIKA_STATE } from '@/lib/rm-seed';
import {
  aggregateWardQuality,
  buildCsvContent,
  calculateCensusRowMetrics,
  calculateCensusSheetSummary,
  calculateChecklistSummary,
  calculateReturnDays,
  getLocalCurrentMonthYear,
  getLocalTodayIso,
  getMissingChecklistItems,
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
import TopDiseasesView from './TopDiseasesView';
import OptimusQualityView from './OptimusQualityView';
import ReportsView from './ReportsView';
import FloatingSaveButton from './FloatingSaveButton';

const STORAGE_KEY = 'medika_rm_hospital_store_v8';
const LEGACY_STORAGE_KEYS = ['medika_rm_store_v1', 'medika_rm_hospital_store_v7'];

// Module-level external store backed by local file API + localStorage cache (React 19 useSyncExternalStore compliant)
let clientCache: MedikaStoreState | null = null;
const storeListeners = new Set<() => void>();

function normalizeStoredJson(saved: string): Partial<MedikaStoreState> {
  const normalizedJson = saved
    .replace(/Siti Nuraini/g, 'Siti Hindun')
    .replace(/Siti Hindun, A\.Md\.PK/g, 'Siti Hindun, S.Tr')
    .replace(/Siti Hindun, A\.Md\.Kes/g, 'Siti Hindun, S.Tr')
    .replace(/"Koordinator RM"/g, '"Ka. Unit RM"');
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
        kelas: 'Isolasi · Non Kelas',
        jumlahTT: 6,
      });
      nextState = { ...nextState, wards: nextWards };
    }
  }
  if (Array.isArray(nextState.staff)) {
    const filteredStaff = nextState.staff
      .filter((s) => s.id !== 'staff-dedi' && s.id !== 'staff-rina')
      .map((s) =>
        s.id === 'staff-siti'
          ? { ...s, nama: 'Siti Hindun, S.Tr', role: 'Ka. Unit RM' as const }
          : s
      );
    nextState = {
      ...nextState,
      staff:
        filteredStaff.length > 0 ? filteredStaff : INITIAL_MEDIKA_STATE.staff,
      activeStaffId:
        nextState.activeStaffId === 'staff-dedi' ||
        nextState.activeStaffId === 'staff-rina'
          ? 'staff-siti'
          : nextState.activeStaffId,
    };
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
  // Avoid synchronously serializing 30+ MB stores into ~5 MB localStorage (freezes UI thread & throws QuotaExceededError).
  // Authoritative persistence lives in data/medika-store.json via /api/store.
  if (next.records.length > 1000) return;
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
  const [klpcmSubTab, setKlpcmSubTab] = useState<KlpcmSubTab>('monitoring');
  const [sensusSubTab, setSensusSubTab] = useState<SensusSubTab>('harian');
  const [laporanSubTab, setLaporanSubTab] = useState<LaporanSubTab>('kunjungan');
  const [rmeRecap, setRmeRecap] = useState<RmeAuditRecapPayload | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [simrsStatus, setSimrsStatus] = useState<SimrsSyncStatus>({
    mode: 'rs_lan',
    connected: false,
    authenticated: false,
    sourceLabel: 'SIMRS RSUD Al-Mulk',
    pendingOutboxCount: 0,
  });
  const [isSimrsSyncing, setIsSimrsSyncing] = useState(false);
  const [showSimrsConnectedBanner, setShowSimrsConnectedBanner] = useState(false);
  const [storeFilePath, setStoreFilePath] = useState('');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSavingData, setIsSavingData] = useState(false);

  const userMutatedBeforeHydrateRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const manualNotesDebounceRef = useRef<number | null>(null);
  const simrsBannerTimerRef = useRef<number | null>(null);
  const pendingStateRef = useRef<MedikaStoreState | null>(null);
  const hasFullStoreDirtyRef = useRef(false);
  const pendingManualNotesRef = useRef<{
    deceasedJamMeninggal: Record<string, string | null>;
    deceasedKeterangan: Record<string, string | null>;
    ktpKkKeterangan: Record<string, string | null>;
  }>({
    deceasedJamMeninggal: {},
    deceasedKeterangan: {},
    ktpKkKeterangan: {},
  });
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const manualNotesQueueRef = useRef<Promise<void>>(Promise.resolve());
  const writebackQueueRef = useRef<Promise<void>>(Promise.resolve());
  const isSavingDataRef = useRef(false);
  const activeTabRef = useRef<ActiveTab>(activeTab);
  const activeCensusDateRef = useRef<string>(getLocalTodayIso());
  const activeExpeditionDateRef = useRef<string>(getLocalTodayIso());
  const activeReportPeriodRef = useRef<CensusReportPeriodSelection | undefined>(undefined);
  const activeKlpcmPeriodRef = useRef<
    { startDate: string; endDate: string } | undefined
  >(undefined);
  const activeVisitPeriodRef = useRef<{
    visitMonth: number;
    visitYear: number;
    cityYear: number;
  }>({
    visitMonth: getLocalCurrentMonthYear().month,
    visitYear: getLocalCurrentMonthYear().year,
    cityYear: getLocalCurrentMonthYear().year,
  });
  const simrsStatusRef = useRef<SimrsSyncStatus>(simrsStatus);
  const isSimrsSyncingRef = useRef(false);
  const queuedSyncOptsRef = useRef<{
    scope?: 'full' | 'visit';
    date?: string;
    reportPeriod?: CensusReportPeriodSelection;
    klpcmStartDate?: string;
    klpcmEndDate?: string;
    visitMonth?: number;
    visitYear?: number;
    cityYear?: number;
    silent?: boolean;
  } | null>(null);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    simrsStatusRef.current = simrsStatus;
  }, [simrsStatus]);

  const hasPendingManualNotes = useCallback(() => {
    const p = pendingManualNotesRef.current;
    return (
      Object.keys(p.deceasedJamMeninggal).length > 0 ||
      Object.keys(p.deceasedKeterangan).length > 0 ||
      Object.keys(p.ktpKkKeterangan).length > 0
    );
  }, []);

  const overlayPendingManualNotes = useCallback(
    (incoming: MedikaStoreState): MedikaStoreState => {
      const p = pendingManualNotesRef.current;
      const applyMap = (
        base: Record<string, string> | undefined,
        patch: Record<string, string | null>
      ): Record<string, string> | undefined => {
        if (Object.keys(patch).length === 0) return base;
        const next: Record<string, string> = { ...(base ?? {}) };
        for (const [k, v] of Object.entries(patch)) {
          if (v === null || v.trim() === '') {
            delete next[k];
          } else {
            next[k] = v;
          }
        }
        return Object.keys(next).length > 0 ? next : undefined;
      };
      if (!hasPendingManualNotes()) return incoming;
      return {
        ...incoming,
        deceasedJamMeninggal: applyMap(
          incoming.deceasedJamMeninggal,
          p.deceasedJamMeninggal
        ),
        deceasedKeterangan: applyMap(
          incoming.deceasedKeterangan,
          p.deceasedKeterangan
        ),
        ktpKkKeterangan: applyMap(incoming.ktpKkKeterangan, p.ktpKkKeterangan),
      };
    },
    [hasPendingManualNotes]
  );

  const flushManualNotesPatch = useCallback((): Promise<boolean> => {
    if (manualNotesDebounceRef.current !== null) {
      window.clearTimeout(manualNotesDebounceRef.current);
      manualNotesDebounceRef.current = null;
    }

    const p = pendingManualNotesRef.current;
    const payload: {
      deceasedJamMeninggal?: Record<string, string | null>;
      deceasedKeterangan?: Record<string, string | null>;
      ktpKkKeterangan?: Record<string, string | null>;
    } = {};

    if (Object.keys(p.deceasedJamMeninggal).length > 0) {
      payload.deceasedJamMeninggal = { ...p.deceasedJamMeninggal };
    }
    if (Object.keys(p.deceasedKeterangan).length > 0) {
      payload.deceasedKeterangan = { ...p.deceasedKeterangan };
    }
    if (Object.keys(p.ktpKkKeterangan).length > 0) {
      payload.ktpKkKeterangan = { ...p.ktpKkKeterangan };
    }

    if (
      !payload.deceasedJamMeninggal &&
      !payload.deceasedKeterangan &&
      !payload.ktpKkKeterangan
    ) {
      return manualNotesQueueRef.current.then(() => true);
    }

    let ok = true;
    const nextTask = manualNotesQueueRef.current
      .catch(() => {})
      .then(async () => {
        try {
          const response = await fetch('/api/store', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (!response.ok) {
            ok = false;
            return;
          }
          // Only clear keys whose pending value was NOT superseded while in flight
          const clearSent = (
            bucket:
              | 'deceasedJamMeninggal'
              | 'deceasedKeterangan'
              | 'ktpKkKeterangan'
          ) => {
            const sent = payload[bucket];
            if (!sent) return;
            const current = pendingManualNotesRef.current[bucket];
            for (const [k, v] of Object.entries(sent)) {
              if (current[k] === v) {
                delete current[k];
              }
            }
          };
          clearSent('deceasedJamMeninggal');
          clearSent('deceasedKeterangan');
          clearSent('ktpKkKeterangan');
        } catch {
          ok = false;
        }
      });

    manualNotesQueueRef.current = nextTask;
    return nextTask.then(() => ok);
  }, []);

  const persistStoreToFile = useCallback(
    (stateToSave: MedikaStoreState): Promise<boolean> => {
      pendingStateRef.current = null;
      hasFullStoreDirtyRef.current = false;

      let ok = true;
      const nextTask = saveQueueRef.current
        .catch(() => {})
        .then(async () => {
          await manualNotesQueueRef.current.catch(() => {});
          try {
            const response = await fetch('/api/store', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(stateToSave),
            });
            if (!response.ok) {
              ok = false;
            }
          } catch {
            ok = false;
          }
        });

      saveQueueRef.current = nextTask;
      return nextTask.then(() => ok);
    },
    []
  );

  const setStore = useCallback(
    (
      updater:
        | MedikaStoreState
        | ((prev: MedikaStoreState) => MedikaStoreState),
      options?: { immediate?: boolean }
    ) => {
      userMutatedBeforeHydrateRef.current = true;
      hasFullStoreDirtyRef.current = true;
      setHasUnsavedChanges(true);
      const next = updateExternalStore(updater);
      pendingStateRef.current = next;

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (options?.immediate) {
        void persistStoreToFile(next);
      } else {
        debounceTimerRef.current = window.setTimeout(() => {
          debounceTimerRef.current = null;
          if (pendingStateRef.current) {
            void persistStoreToFile(pendingStateRef.current);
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
        if (typeof window !== 'undefined') {
          for (const legacyKey of LEGACY_STORAGE_KEYS) {
            window.localStorage.removeItem(legacyKey);
          }
        }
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
          setStoreFilePath(data.filePath);
        }
        if (userMutatedBeforeHydrateRef.current) {
          return;
        }
        if (data.fileExists && data.state) {
          replaceExternalStore(normalizeDoctorAvatars(data.state));
        } else {
          // Initialize clean real-time store into `<app>/data/medika-store.json` without dummy data
          const initialPayload = createCleanInitialState();
          replaceExternalStore(initialPayload);
          persistStoreToFile(initialPayload);
        }
      } catch {
        // Fallback to localStorage/clean store if local file store is temporarily unreachable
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
      if (manualNotesDebounceRef.current !== null) {
        window.clearTimeout(manualNotesDebounceRef.current);
        manualNotesDebounceRef.current = null;
      }
      if (hasPendingManualNotes()) {
        const p = pendingManualNotesRef.current;
        const patchBody = JSON.stringify({
          ...(Object.keys(p.deceasedJamMeninggal).length > 0
            ? { deceasedJamMeninggal: p.deceasedJamMeninggal }
            : {}),
          ...(Object.keys(p.deceasedKeterangan).length > 0
            ? { deceasedKeterangan: p.deceasedKeterangan }
            : {}),
          ...(Object.keys(p.ktpKkKeterangan).length > 0
            ? { ktpKkKeterangan: p.ktpKkKeterangan }
            : {}),
        });
        fetch('/api/store', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: patchBody,
          keepalive: true,
        }).catch(() => {});
      }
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
      if (manualNotesDebounceRef.current !== null) {
        window.clearTimeout(manualNotesDebounceRef.current);
      }
    };
  }, [hasPendingManualNotes]);

  // Auto-dismiss feedback toast
  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  function isUserEditingField(): boolean {
    if (pendingStateRef.current !== null) return true;
    if (hasPendingManualNotes()) return true;
    if (typeof document === 'undefined') return false;
    const tag = document.activeElement?.tagName;
    return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
  }

  const triggerSimrsSync = useCallback(
    async (opts?: {
      scope?: 'full' | 'visit';
      date?: string;
      reportPeriod?: CensusReportPeriodSelection;
      klpcmStartDate?: string;
      klpcmEndDate?: string;
      visitMonth?: number;
      visitYear?: number;
      cityYear?: number;
      silent?: boolean;
    }) => {
      if (isSimrsSyncingRef.current) {
        const prevQueued = queuedSyncOptsRef.current;
        const mergedScope =
          prevQueued?.scope === 'full' || opts?.scope === 'full' || !opts?.scope
            ? 'full'
            : 'visit';
        queuedSyncOptsRef.current = {
          ...(prevQueued ?? {}),
          ...(opts ?? {}),
          scope: mergedScope,
          silent:
            prevQueued?.silent === false || opts?.silent === false
              ? false
              : true,
        };
        return;
      }
      isSimrsSyncingRef.current = true;
      setIsSimrsSyncing(true);

      let currentOpts = opts;

      try {
        while (true) {
          const syncDate =
            currentOpts?.date ??
            (activeTabRef.current === 'ekspedisi'
              ? activeExpeditionDateRef.current
              : activeCensusDateRef.current);

          try {
            const res = await fetch('/api/simrs/sync', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                scope: currentOpts?.scope ?? 'full',
                date: syncDate,
                reportPeriod:
                  currentOpts?.reportPeriod ?? activeReportPeriodRef.current,
                klpcmStartDate:
                  currentOpts?.klpcmStartDate ??
                  activeKlpcmPeriodRef.current?.startDate,
                klpcmEndDate:
                  currentOpts?.klpcmEndDate ??
                  activeKlpcmPeriodRef.current?.endDate,
                visitMonth:
                  currentOpts?.visitMonth ??
                  activeVisitPeriodRef.current.visitMonth,
                visitYear:
                  currentOpts?.visitYear ??
                  activeVisitPeriodRef.current.visitYear,
                cityYear:
                  currentOpts?.cityYear ?? activeVisitPeriodRef.current.cityYear,
              }),
            });
            const data = (await res.json()) as {
              ok?: boolean;
              offline?: boolean;
              flushedOutboxCount?: number;
              status?: SimrsSyncStatus;
              state?: MedikaStoreState;
              error?: string;
            };

            if (data.status) {
              setSimrsStatus(data.status);
              simrsStatusRef.current = data.status;
            }
            if (data.ok && !data.offline && data.state) {
              replaceExternalStore(
                overlayPendingManualNotes(normalizeDoctorAvatars(data.state))
              );
              if (!currentOpts?.silent) {
                const flushed = data.flushedOutboxCount ?? 0;
                setToastMessage(
                  flushed > 0
                    ? `Terhubung ke SIMRS: ${flushed} perubahan antre terkirim & data terbaru dimuat.`
                    : 'Data berhasil disinkronkan dengan SIMRS Khanza.'
                );
              }
            } else if (!currentOpts?.silent && data.offline) {
              setToastMessage(
                'Sedang di luar jaringan RS — menampilkan cache data terakhir.'
              );
            } else if (!currentOpts?.silent && data.error) {
              setToastMessage(data.error);
            }
          } catch {
            if (!currentOpts?.silent) {
              setToastMessage(
                'Gagal terhubung ke layanan sinkronisasi SIMRS lokal.'
              );
            }
          }

          const queued = queuedSyncOptsRef.current;
          if (!queued) break;
          queuedSyncOptsRef.current = null;
          currentOpts = queued;
        }
      } finally {
        isSimrsSyncingRef.current = false;
        setIsSimrsSyncing(false);
      }
    },
    [overlayPendingManualNotes]
  );

  const handleSimrsWriteback = useCallback(
    async (
      mutation: Omit<SimrsPendingMutation, 'id' | 'createdAt' | 'attempts'>
    ) => {
      const task = writebackQueueRef.current
        .catch(() => {})
        .then(async () => {
          try {
            const res = await fetch('/api/simrs/writeback', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(mutation),
            });
            const data = (await res.json()) as {
              ok?: boolean;
              queued?: boolean;
              pendingOutboxCount?: number;
            };
            if (typeof data.pendingOutboxCount === 'number') {
              setSimrsStatus((prev) => ({
                ...prev,
                pendingOutboxCount:
                  data.pendingOutboxCount ?? prev.pendingOutboxCount,
              }));
            }
            if (data.ok) {
              setToastMessage(
                data.queued
                  ? `Disimpan di cache lokal · antre kirim saat konek LAN RS (${
                      data.pendingOutboxCount ?? 1
                    }).`
                  : 'Perubahan tersimpan & disinkronkan ke SIMRS Khanza.'
              );
            }
          } catch {
            // Local JSON store save remains intact
          }
        });
      writebackQueueRef.current = task;
      await task;
    },
    []
  );

  const handleSaveDataNow = useCallback(async () => {
    if (isSavingDataRef.current) return;
    isSavingDataRef.current = true;
    setIsSavingData(true);

    try {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      const needFullSave =
        hasFullStoreDirtyRef.current || pendingStateRef.current !== null;
      const snapshot = needFullSave ? readClientStore() : null;
      pendingStateRef.current = null;

      await writebackQueueRef.current.catch(() => {});

      const savedNotes = await flushManualNotesPatch();
      let savedLocal = savedNotes;
      if (savedLocal && needFullSave && snapshot) {
        savedLocal = await persistStoreToFile(snapshot);
      }
      if (!savedLocal) {
        setToastMessage('Gagal menyimpan data ke folder lokal aplikasi.');
        return;
      }

      setHasUnsavedChanges(false);

      // On Laporan tab (Data Pasien Meninggal / KTP-KK), manual notes are already persisted
      // via fast PATCH and tables pull live SIMRS directly — skip blocking on a full 9-query sync.
      if (activeTabRef.current === 'laporan' && !needFullSave) {
        setToastMessage('Data tersimpan permanen di aplikasi.');
        return;
      }

      const syncDate =
        activeTabRef.current === 'ekspedisi'
          ? activeExpeditionDateRef.current
          : activeCensusDateRef.current;

      try {
        const res = await fetch('/api/simrs/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scope: activeTabRef.current === 'laporan' ? 'visit' : 'full',
            date: syncDate,
            reportPeriod: activeReportPeriodRef.current,
            klpcmStartDate: activeKlpcmPeriodRef.current?.startDate,
            klpcmEndDate: activeKlpcmPeriodRef.current?.endDate,
            visitMonth: activeVisitPeriodRef.current.visitMonth,
            visitYear: activeVisitPeriodRef.current.visitYear,
            cityYear: activeVisitPeriodRef.current.cityYear,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          offline?: boolean;
          status?: SimrsSyncStatus;
          state?: MedikaStoreState;
        };

        if (data.status) {
          setSimrsStatus(data.status);
          simrsStatusRef.current = data.status;
        }

        if (data.ok && !data.offline && data.state) {
          replaceExternalStore(
            overlayPendingManualNotes(normalizeDoctorAvatars(data.state))
          );
          setToastMessage(
            'Data tersimpan permanen & tersinkronisasi dengan SIMRS Khanza.'
          );
        } else {
          setToastMessage(
            'Data tersimpan permanen di folder aplikasi (akan sinkron otomatis saat terhubung LAN RS).'
          );
        }
      } catch {
        setToastMessage(
          'Data tersimpan permanen di folder aplikasi (akan sinkron otomatis saat terhubung LAN RS).'
        );
      }
    } finally {
      isSavingDataRef.current = false;
      setIsSavingData(false);
    }
  }, [flushManualNotesPatch, overlayPendingManualNotes, persistStoreToFile]);

  const triggerSimrsConnectedBanner = useCallback(() => {
    setShowSimrsConnectedBanner(true);
    if (simrsBannerTimerRef.current !== null) {
      window.clearTimeout(simrsBannerTimerRef.current);
    }
    simrsBannerTimerRef.current = window.setTimeout(() => {
      simrsBannerTimerRef.current = null;
      setShowSimrsConnectedBanner(false);
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (simrsBannerTimerRef.current !== null) {
        window.clearTimeout(simrsBannerTimerRef.current);
      }
    };
  }, []);

  // Auto-check SIMRS LAN connectivity & auto-sync on startup, network reconnect, and periodic polling
  useEffect(() => {
    let cancelled = false;
    let pollTick = 0;

    async function checkAndAutoSync(allowPeriodicRefresh: boolean) {
      try {
        const res = await fetch('/api/simrs/status', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          status?: SimrsSyncStatus;
        };
        if (cancelled || !data.status) return;

        const wasConnected = simrsStatusRef.current.connected;
        setSimrsStatus(data.status);
        simrsStatusRef.current = data.status;

        const transitionedOnline = !wasConnected && data.status.connected;
        if (transitionedOnline) {
          triggerSimrsConnectedBanner();
        }
        if (
          data.status.connected &&
          data.status.authenticated &&
          (transitionedOnline || (allowPeriodicRefresh && !isUserEditingField()))
        ) {
          await triggerSimrsSync({ silent: true });
        }
      } catch {
        // Keep current cache silently when offline
      }
    }

    checkAndAutoSync(true);

    const intervalId = window.setInterval(() => {
      pollTick += 1;
      checkAndAutoSync(pollTick % 2 === 0);
    }, 30_000);

    const handleOnlineOrVisible = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      checkAndAutoSync(true);
    };

    window.addEventListener('online', handleOnlineOrVisible);
    document.addEventListener('visibilitychange', handleOnlineOrVisible);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('online', handleOnlineOrVisible);
      document.removeEventListener('visibilitychange', handleOnlineOrVisible);
    };
  }, [triggerSimrsSync, triggerSimrsConnectedBanner]);

  const handleCensusDateChange = useCallback(
    (isoDate: string) => {
      if (activeCensusDateRef.current === isoDate) return;
      activeCensusDateRef.current = isoDate;
      if (simrsStatusRef.current.connected && simrsStatusRef.current.authenticated) {
        triggerSimrsSync({ date: isoDate, silent: true });
      }
    },
    [triggerSimrsSync]
  );

  const handleExpeditionDateChange = useCallback(
    (isoDate: string) => {
      if (activeExpeditionDateRef.current === isoDate) return;
      activeExpeditionDateRef.current = isoDate;
      if (simrsStatusRef.current.connected && simrsStatusRef.current.authenticated) {
        triggerSimrsSync({ date: isoDate, silent: true });
      }
    },
    [triggerSimrsSync]
  );

  const handleReportPeriodChange = useCallback(
    (period: CensusReportPeriodSelection) => {
      activeReportPeriodRef.current = period;
      if (period.type === 'bulanan') {
        activeVisitPeriodRef.current = {
          visitMonth: period.month,
          visitYear: period.year,
          cityYear: period.year,
        };
      }
      if (simrsStatusRef.current.connected && simrsStatusRef.current.authenticated) {
        triggerSimrsSync({
          reportPeriod: period,
          ...(period.type === 'bulanan'
            ? {
                visitMonth: period.month,
                visitYear: period.year,
                cityYear: period.year,
              }
            : {}),
          silent: true,
        });
      }
    },
    [triggerSimrsSync]
  );

  const handleVisitPeriodChange = useCallback(
    (params: { visitMonth: number; visitYear: number; cityYear: number }) => {
      activeVisitPeriodRef.current = params;
      if (simrsStatusRef.current.connected && simrsStatusRef.current.authenticated) {
        triggerSimrsSync({ ...params, scope: 'visit', silent: true });
      }
    },
    [triggerSimrsSync]
  );

  // Automatically refresh SIMRS visit counts whenever the user enters the Laporan tab
  useEffect(() => {
    if (
      activeTab === 'laporan' &&
      laporanSubTab === 'kunjungan' &&
      simrsStatusRef.current.connected &&
      simrsStatusRef.current.authenticated
    ) {
      triggerSimrsSync({ scope: 'visit', silent: true });
    }
  }, [activeTab, laporanSubTab, triggerSimrsSync]);

  const activeStaff = useMemo(
    () =>
      store.staff.find((s) => s.id === store.activeStaffId) ?? store.staff[0],
    [store.staff, store.activeStaffId]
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
    const existingRow = readClientStore().expeditionRows.find(
      (r) => r.id === rowId
    );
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

    if (existingRow?.simrsNoRawat) {
      if ('jaminan' in patch && patch.jaminan) {
        const kdPj = mapPaymentLabelToSimrsKdPj(patch.jaminan);
        if (kdPj) {
          handleSimrsWriteback({
            type: 'update_jaminan',
            noRawat: existingRow.simrsNoRawat,
            noRM: existingRow.noRM,
            label: `Ubah jaminan Rajal ${
              existingRow.namaPasien || existingRow.noRM
            } -> ${patch.jaminan}`,
            payload: { kdPj, paymentLabel: patch.jaminan },
          });
        }
      }
      if ('pengembalian' in patch || 'jamPenyediaanRM' in patch) {
        handleSimrsWriteback({
          type: 'update_mutasi_berkas',
          noRawat: existingRow.simrsNoRawat,
          noRM: existingRow.noRM,
          label: `Update mutasi berkas ${
            existingRow.namaPasien || existingRow.noRM
          }`,
          payload: {
            pengembalian: patch.pengembalian ?? existingRow.pengembalian,
            jamPenyediaanRM:
              patch.jamPenyediaanRM ?? existingRow.jamPenyediaanRM,
            tanggal: existingRow.tanggal,
          },
        });
      }
    }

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

  function exportAssemblingCsv(targetRecords: MedicalRecordFile[] = store.records) {
    const wardMap = new Map(store.wards.map((w) => [w.id, w]));
    const docMap = new Map(store.doctors.map((d) => [d.id, d]));
    const headers = [
      'Tgl Kunjungan/Pulang',
      'Layanan',
      'Unit / Ruang / Poli',
      'No. RM',
      'Nama Pasien',
      'Usia',
      'JK',
      'Dokter / DPJP',
      'Tgl Kembali RM',
      'Lama Kembali (Hari)',
      'Ketepatan <= 2x24 Jam',
      'Kode ICD-10',
      'Diagnosa Utama',
      'Kelengkapan (%)',
      'Status',
      'Elemen Belum Terisi',
      'Petugas Audit RM',
    ];
    const rows = targetRecords.map((r) => {
      const s = calculateChecklistSummary(r.checklist);
      const missing = getMissingChecklistItems(r)
        .map((m) => m.label)
        .join('; ');
      return [
        r.tglPulang,
        getRecordServiceLabel(getRecordServiceType(r)),
        getRecordUnitName(r, wardMap),
        r.noRM,
        r.namaPasien,
        r.usia,
        r.jenisKelamin,
        getRecordDoctorName(r, docMap),
        r.tglKembaliRM,
        calculateReturnDays(r.tglPulang, r.tglKembaliRM),
        isReturnOnTime(r.tglPulang, r.tglKembaliRM) ? 'Tepat Waktu' : 'Terlambat',
        r.diagnosaKode,
        r.diagnosaNama,
        s.percentage,
        r.status,
        missing || '-',
        r.petugasAssembling,
      ];
    });
    const csv = buildCsvContent(headers, rows);
    triggerDownload(
      `rekap-klpcm-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    showFeedback('Laporan KLPCM (.csv) berhasil diunduh.');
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
          p.pembayaran ? normalizeCensusPaymentLabel(p.pembayaran) || p.pembayaran : '-',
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
          p.pembayaran ? normalizeCensusPaymentLabel(p.pembayaran) || p.pembayaran : '-',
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
          p.pembayaran ? normalizeCensusPaymentLabel(p.pembayaran) || p.pembayaran : '-',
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
          p.pembayaran ? normalizeCensusPaymentLabel(p.pembayaran) || p.pembayaran : '-',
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

  function handleResetLocalData() {
    setStore(createCleanInitialState(), { immediate: true });
    showFeedback('Data transaksi lokal dikosongkan dan disimpan ke folder aplikasi.');
  }

  function handleUpdateKunjunganRow(
    rowId: string,
    patch: Partial<VisitReportCountsRow>
  ) {
    setStore((prev) => {
      const editKey = `${prev.visitReports.kunjunganBulanLabel.trim().toUpperCase()}::${rowId}`;
      const existingKeys = prev.manualVisitReportRowKeys ?? [];
      const nextManualKeys = existingKeys.includes(editKey)
        ? existingKeys
        : [...existingKeys, editKey];
      return {
        ...prev,
        manualVisitReportRowKeys: nextManualKeys,
        visitReports: {
          ...prev.visitReports,
          kunjunganRows: prev.visitReports.kunjunganRows.map((row) =>
            row.id === rowId ? { ...row, ...patch } : row
          ),
        },
      };
    });
  }

  function handleUpdateKunjunganBulanLabel(nextLabel: string) {
    if (simrsStatusRef.current.connected && simrsStatusRef.current.authenticated) {
      updateExternalStore((prev) => ({
        ...prev,
        visitReports: {
          ...prev.visitReports,
          kunjunganBulanLabel: nextLabel,
        },
      }));
      return;
    }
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
    setStore((prev) => {
      const editKey = `${prev.visitReports.kotaLuarKotaYear}::${rowId}`;
      const existingKeys = prev.manualCityVisitKeys ?? [];
      const nextManualCityKeys = existingKeys.includes(editKey)
        ? existingKeys
        : [...existingKeys, editKey];
      return {
        ...prev,
        manualCityVisitKeys: nextManualCityKeys,
        visitReports: {
          ...prev.visitReports,
          kotaLuarKotaRows: prev.visitReports.kotaLuarKotaRows.map((row) =>
            row.id === rowId ? { ...row, ...patch } : row
          ),
        },
      };
    });
  }

  function handleUpdateCityVisitYear(nextYear: number) {
    if (simrsStatusRef.current.connected && simrsStatusRef.current.authenticated) {
      updateExternalStore((prev) => ({
        ...prev,
        visitReports: {
          ...prev.visitReports,
          kotaLuarKotaYear: nextYear,
        },
      }));
      return;
    }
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

  const queueManualNoteField = useCallback(
    (
      bucket:
        | 'deceasedJamMeninggal'
        | 'deceasedKeterangan'
        | 'ktpKkKeterangan',
      key: string,
      value: string
    ) => {
      userMutatedBeforeHydrateRef.current = true;
      setHasUnsavedChanges(true);
      const isEmpty = value.trim() === '';
      pendingManualNotesRef.current[bucket][key] = isEmpty ? null : value;

      updateExternalStore((prev) => {
        const nextMap = { ...(prev[bucket] ?? {}) };
        if (isEmpty) {
          delete nextMap[key];
        } else {
          nextMap[key] = value;
        }
        return {
          ...prev,
          [bucket]: Object.keys(nextMap).length > 0 ? nextMap : undefined,
        };
      });

      if (manualNotesDebounceRef.current !== null) {
        window.clearTimeout(manualNotesDebounceRef.current);
      }
      manualNotesDebounceRef.current = window.setTimeout(() => {
        manualNotesDebounceRef.current = null;
        void flushManualNotesPatch();
      }, 350);
    },
    [flushManualNotesPatch]
  );

  function handleUpdateKtpKkKeterangan(key: string, value: string) {
    queueManualNoteField('ktpKkKeterangan', key, value);
  }

  function handleUpdateDeceasedJamMeninggal(key: string, value: string) {
    queueManualNoteField('deceasedJamMeninggal', key, value);
  }

  function handleUpdateDeceasedKeterangan(key: string, value: string) {
    queueManualNoteField('deceasedKeterangan', key, value);
  }

  function handleSaveOptimusBundle(
    periodKey: string,
    bundle: OptimusRekamMedisBundle,
    immediate = false
  ) {
    setStore(
      (prev) => ({
        ...prev,
        optimusBundles: {
          ...(prev.optimusBundles ?? {}),
          [periodKey]: bundle,
        },
      }),
      { immediate }
    );
  }

  return (
    <div className="min-h-screen overflow-x-clip px-2 pt-2 pb-[calc(5.75rem+env(safe-area-inset-bottom))] sm:px-4 sm:pt-3 lg:px-5 lg:pt-3 lg:pb-5">
      <div
        className={`neu-shell-3d mx-auto rounded-[24px] sm:rounded-[30px] lg:rounded-[32px] p-3.5 sm:p-5 lg:px-6 lg:py-5 transition-[max-width] duration-200 ${
          activeTab === 'sensus' ||
          activeTab === 'laporan' ||
          activeTab === 'assembling'
            ? 'max-w-[1560px]'
            : 'max-w-[1380px]'
        }`}
      >
        <TopNavHeader
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          klpcmSubTab={klpcmSubTab}
          onSelectKlpcmSubTab={(sub) => {
            setActiveTab('assembling');
            setKlpcmSubTab(sub);
          }}
          sensusSubTab={sensusSubTab}
          onSelectSensusSubTab={(sub) => {
            setActiveTab('sensus');
            setSensusSubTab(sub);
          }}
          laporanSubTab={laporanSubTab}
          onSelectLaporanSubTab={(sub) => {
            setActiveTab('laporan');
            setLaporanSubTab(sub);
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

        <main className="mt-3 sm:mt-3.5">
          <AnimatePresence mode="wait">
            <motion.div
              key={
                activeTab === 'assembling'
                  ? `assembling-${klpcmSubTab}`
                  : activeTab === 'sensus'
                  ? `sensus-${sensusSubTab}`
                  : activeTab === 'laporan'
                  ? `laporan-${laporanSubTab}`
                  : activeTab
              }
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'ringkasan' && (
                <OverviewView
                  records={store.records}
                  census={store.census}
                  censusSheets={store.censusSheets}
                  expeditionRows={store.expeditionRows}
                  visitReports={store.visitReports}
                  wards={store.wards}
                  simrsStatus={simrsStatus}
                  rmeRecap={rmeRecap}
                  onRmeRecapLoaded={setRmeRecap}
                  onNavigateTab={(tab) => {
                    setActiveTab(tab);
                    if (tab === 'assembling') {
                      setKlpcmSubTab('monitoring');
                    }
                  }}
                  onNavigateSensusSubTab={(sub) => {
                    setActiveTab('sensus');
                    setSensusSubTab(sub);
                  }}
                  onTrendPeriodChange={handleReportPeriodChange}
                />
              )}

              {activeTab === 'assembling' && klpcmSubTab === 'monitoring' && (
                <AssemblingView
                  initialRecap={rmeRecap}
                  onRecapLoaded={setRmeRecap}
                />
              )}

              {activeTab === 'assembling' && klpcmSubTab === 'optimus' && (
                <OptimusQualityView
                  records={store.records}
                  wards={store.wards}
                  doctors={store.doctors}
                  optimusBundles={store.optimusBundles ?? {}}
                  onSaveBundle={handleSaveOptimusBundle}
                  onNotify={showFeedback}
                />
              )}

              {activeTab === 'sensus' && sensusSubTab === 'harian' && (
                <CensusView
                  censusSheets={store.censusSheets}
                  wards={store.wards}
                  activeStaffName={activeStaff.nama}
                  onSaveSheet={handleSaveCensusSheet}
                  onDateChange={handleCensusDateChange}
                  onSimrsWriteback={handleSimrsWriteback}
                />
              )}

              {activeTab === 'sensus' && sensusSubTab === 'laporan' && (
                <CensusReportView
                  census={store.census}
                  censusSheets={store.censusSheets}
                  wards={store.wards}
                  onPeriodChange={handleReportPeriodChange}
                />
              )}

              {activeTab === 'ekspedisi' && (
                <OutpatientExpeditionView
                  rows={store.expeditionRows}
                  activeStaffName={activeStaff.nama}
                  onAddRow={handleAddExpeditionRow}
                  onUpdateRow={handleUpdateExpeditionRow}
                  onDeleteRow={handleDeleteExpeditionRow}
                  onDateChange={handleExpeditionDateChange}
                />
              )}

              {activeTab === 'laporan' && laporanSubTab === 'kunjungan' && (
                <VisitReportsView
                  data={store.visitReports}
                  ktpKkKeterangan={store.ktpKkKeterangan}
                  deceasedJamMeninggal={store.deceasedJamMeninggal}
                  deceasedKeterangan={store.deceasedKeterangan}
                  onUpdateKunjunganRow={handleUpdateKunjunganRow}
                  onUpdateKunjunganBulanLabel={handleUpdateKunjunganBulanLabel}
                  onUpdateCityVisitRow={handleUpdateCityVisitRow}
                  onUpdateCityVisitYear={handleUpdateCityVisitYear}
                  onUpdateKtpKkKeterangan={handleUpdateKtpKkKeterangan}
                  onUpdateDeceasedJamMeninggal={handleUpdateDeceasedJamMeninggal}
                  onUpdateDeceasedKeterangan={handleUpdateDeceasedKeterangan}
                  onFlushManualNotes={() => {
                    void flushManualNotesPatch();
                  }}
                  onExportCsv={(filename, content, feedback) => {
                    triggerDownload(filename, content, 'text/csv;charset=utf-8');
                    showFeedback(feedback);
                  }}
                  onVisitPeriodChange={handleVisitPeriodChange}
                />
              )}

              {activeTab === 'laporan' && laporanSubTab === 'penyakit' && (
                <TopDiseasesView
                  records={store.records}
                  censusSheets={store.censusSheets}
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
                  onResetLocalData={handleResetLocalData}
                  storeFilePath={storeFilePath}
                  simrsStatus={simrsStatus}
                  isSimrsSyncing={isSimrsSyncing}
                  onSyncSimrsNow={() => triggerSimrsSync({ silent: false })}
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
        klpcmSubTab={klpcmSubTab}
        onSelectKlpcmSubTab={(sub) => {
          setActiveTab('assembling');
          setKlpcmSubTab(sub);
        }}
        sensusSubTab={sensusSubTab}
        onSelectSensusSubTab={(sub) => {
          setActiveTab('sensus');
          setSensusSubTab(sub);
        }}
        laporanSubTab={laporanSubTab}
        onSelectLaporanSubTab={(sub) => {
          setActiveTab('laporan');
          setLaporanSubTab(sub);
        }}
      />

      {/* Temporary 3-second SIMRS Auto-Connect Banner (Top-Right) */}
      {showSimrsConnectedBanner && (
        <div
          role="status"
          aria-live="polite"
          data-testid="simrs-connected-banner"
          className="no-print fixed top-4 right-4 sm:top-5 sm:right-6 z-50 inline-flex items-center gap-2 rounded-full bg-[#02499C] px-4 py-2 text-xs font-bold text-white shadow-lg"
        >
          <span
            className="h-2.5 w-2.5 rounded-full bg-[#FDB0DC] shrink-0"
            aria-hidden="true"
          />
          <span>Terkoneksi SIMRS</span>
        </div>
      )}

      {/* Floating Jelly "SIMPAN DATA" Button on Mutu OPTIMUS, Sensus, Ekspedisi & Laporan */}
      <FloatingSaveButton
        visible={
          (activeTab === 'assembling' && klpcmSubTab === 'optimus') ||
          activeTab === 'sensus' ||
          activeTab === 'ekspedisi' ||
          activeTab === 'laporan'
        }
        isSaving={isSavingData}
        hasUnsavedChanges={hasUnsavedChanges}
        onSave={handleSaveDataNow}
      />

      {/* Non-intrusive Action Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className={`no-print btn-blue-3d fixed left-1/2 -translate-x-1/2 lg:left-auto lg:right-6 lg:translate-x-0 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-full px-4 py-2.5 text-xs font-semibold text-white ${
            activeTab === 'assembling' ||
            activeTab === 'sensus' ||
            activeTab === 'ekspedisi' ||
            activeTab === 'laporan'
              ? 'bottom-40 lg:bottom-20'
              : 'bottom-24 lg:bottom-5'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 text-white shrink-0" aria-hidden="true" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
