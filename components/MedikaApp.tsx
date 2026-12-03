'use client';

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2 } from 'lucide-react';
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

const STORAGE_KEY = 'medika_rm_hospital_store_v5';

// Module-level external store backed by localStorage (React 19 useSyncExternalStore compliant)
let clientCache: MedikaStoreState | null = null;
const storeListeners = new Set<() => void>();

function readClientStore(): MedikaStoreState {
  if (typeof window === 'undefined') return INITIAL_MEDIKA_STATE;
  if (clientCache) return clientCache;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const normalizedJson = saved
        .replace(/Siti Nuraini/g, 'Siti Hindun')
        .replace(/Siti Hindun, A\.Md\.PK/g, 'Siti Hindun, A.Md.Kes');
      const parsed = JSON.parse(normalizedJson) as Partial<MedikaStoreState>;
      if (
        Array.isArray(parsed.records) &&
        Array.isArray(parsed.census) &&
        Array.isArray(parsed.censusSheets) &&
        Array.isArray(parsed.expeditionRows) &&
        Array.isArray(parsed.wards)
      ) {
        clientCache = { ...INITIAL_MEDIKA_STATE, ...parsed };
        return clientCache;
      }
    }
  } catch {
    // Fall back cleanly to seed state
  }
  clientCache = INITIAL_MEDIKA_STATE;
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

function updateExternalStore(
  updater:
    | MedikaStoreState
    | ((prev: MedikaStoreState) => MedikaStoreState)
) {
  const prev = readClientStore();
  const next = typeof updater === 'function' ? updater(prev) : updater;
  clientCache = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors gracefully
  }
  storeListeners.forEach((l) => l());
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
  const [activeTab, setActiveTab] = useState<ActiveTab>('assembling');
  const [isNewRecordOpen, setIsNewRecordOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const setStore = updateExternalStore;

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
    setStore((prev) => {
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
    });
  }

  function handleMarkAllComplete(recordId: string) {
    const targetRec = store.records.find((r) => r.id === recordId);
    setStore((prev) => ({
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
    }));
    showFeedback(`Berkas ${targetRec?.noRM ?? ''} ditandai Lengkap.`);
  }

  function handleSendToDpjp(recordId: string) {
    const targetRec = store.records.find((r) => r.id === recordId);
    setStore((prev) => ({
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
    }));
    showFeedback(`Berkas ${targetRec?.noRM ?? ''} diteruskan ke DPJP.`);
  }

  function handleReopenRecord(recordId: string) {
    const targetRec = store.records.find((r) => r.id === recordId);
    setStore((prev) => ({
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
    }));
    showFeedback(`Berkas ${targetRec?.noRM ?? ''} dibuka kembali untuk revisi.`);
  }

  function handleAddNote(recordId: string, noteText: string) {
    const targetRec = store.records.find((r) => r.id === recordId);
    setStore((prev) => ({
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
    }));
    showFeedback('Catatan KLPCM berhasil disimpan.');
  }

  function handleAddRecord(newRecord: MedicalRecordFile) {
    setStore((prev) => ({
      ...prev,
      records: [newRecord, ...prev.records],
      activityLog: appendActivity(
        prev,
        'Menginput berkas assembling baru',
        `${newRecord.noRM} · ${newRecord.namaPasien}`
      ),
    }));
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
    setStore((prev) => {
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
    });
    if (!silent) {
      showFeedback(`${description} (${displayWardName}).`);
    }
  }

  function handleAddExpeditionRow(row: OutpatientExpeditionRow) {
    setStore((prev) => ({
      ...prev,
      expeditionRows: [...prev.expeditionRows, row],
      activityLog: appendActivity(
        prev,
        'Menambah baris Ekspedisi Rawat Jalan',
        `Tanggal ${row.tanggal}`
      ),
    }));
    showFeedback('Baris baru Ekspedisi Rawat Jalan ditambahkan.');
  }

  function handleUpdateExpeditionRow(
    rowId: string,
    patch: Partial<OutpatientExpeditionRow>,
    silent = true
  ) {
    setStore((prev) => ({
      ...prev,
      expeditionRows: prev.expeditionRows.map((row) =>
        row.id === rowId
          ? { ...row, ...patch, petugasInput: activeStaff.nama }
          : row
      ),
    }));
    if (!silent) {
      showFeedback('Data Ekspedisi Rawat Jalan diperbarui.');
    }
  }

  function handleDeleteExpeditionRow(rowId: string) {
    setStore((prev) => ({
      ...prev,
      expeditionRows: prev.expeditionRows.filter((row) => row.id !== rowId),
      activityLog: appendActivity(
        prev,
        'Menghapus baris Ekspedisi Rawat Jalan',
        rowId
      ),
    }));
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
    setStore((prev) => ({
      ...prev,
      wards: [...prev.wards, ward],
      activityLog: appendActivity(
        prev,
        'Menambahkan ruang perawatan baru',
        `${ward.nama} (${ward.jumlahTT} TT)`
      ),
    }));
    showFeedback(`Ruang ${ward.nama} berhasil ditambahkan.`);
  }

  function handleAddDoctor(doctor: DoctorMaster) {
    setStore((prev) => ({
      ...prev,
      doctors: [...prev.doctors, doctor],
      activityLog: appendActivity(
        prev,
        'Menambahkan master dokter DPJP',
        doctor.nama
      ),
    }));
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

  function handleQuickExportCsv() {
    if (activeTab === 'sensus') exportCensusCsv();
    else if (activeTab === 'ekspedisi') exportExpeditionCsv();
    else if (activeTab === 'ringkasan') exportWardQualityCsv();
    else exportAssemblingCsv();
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
    setStore(parsed);
    showFeedback('Data backup JSON berhasil dipulihkan.');
  }

  function handleResetDemoData() {
    setStore(INITIAL_MEDIKA_STATE);
    showFeedback('Data dikembalikan ke data awal RS.');
  }

  return (
    <div className="min-h-screen px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-[1380px] rounded-[30px] bg-white p-5 sm:p-7 shadow-xl shadow-[#181B2C]/6 border border-[#E6E9F5]">
        <TopNavHeader
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          staff={store.staff}
          activeStaff={activeStaff}
          onSelectStaff={(staffId) => {
            setStore((prev) => ({ ...prev, activeStaffId: staffId }));
            const next = store.staff.find((s) => s.id === staffId);
            if (next) showFeedback(`Petugas aktif diganti ke ${next.nama}.`);
          }}
          onQuickExportCsv={handleQuickExportCsv}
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
                  onExportCensusCsv={exportCensusCsv}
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
          className="no-print fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-full bg-[#181B2C] px-4 py-2.5 text-xs font-semibold text-white shadow-xl shadow-[#181B2C]/25"
        >
          <CheckCircle2 className="h-4 w-4 text-[#8E86FF] shrink-0" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
