import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  consolidateAisyahCensusData,
  normalizeStoreState,
  patchStoreManualNotes,
  readStoreFromFile,
  reconcileSimrsJuknisLos,
  resolveAppRoot,
  writeStoreToFile,
} from './rm-file-store';
import { INITIAL_MEDIKA_STATE } from './rm-seed';
import { summarizeRmeServiceOption1 } from './rm-calculations';
import {
  findPatientInSimrsRmeCache,
  readSimrsKtpKkCache,
  readSimrsRl31Cache,
  readSimrsRmeCache,
  readSimrsRmeTrendCache,
  readSimrsSmfCache,
  readSimrsTopDiseasesCache,
  writeSimrsKtpKkCache,
  writeSimrsRl31Cache,
  writeSimrsRmeCache,
  writeSimrsRmeTrendCache,
  writeSimrsSmfCache,
  writeSimrsTopDiseasesCache,
} from './simrs-cache';
import type {
  Rl31ReportPayload,
  RmePatientAuditRow,
  SimrsKtpKkReportPayload,
  SmfCensusReportPayload,
  TopDiseasesReportPayload,
} from './rm-types';

test('reconcileSimrsJuknisLos fixes billing +1 LOS and deceased LOS for SIMRS rows while leaving manual rows untouched', () => {
  const reconciled = reconcileSimrsJuknisLos({
    ...INITIAL_MEDIKA_STATE,
    censusSheets: [
      {
        id: 'sh-1',
        tanggal: '2026-11-04',
        ruangId: 'ranap-fatimah',
        pasienSebelumnyaL: 0,
        pasienSebelumnyaP: 0,
        tempatTidurTersedia: 12,
        masuk: [
          {
            id: 'm1',
            noRM: '111',
            namaPasien: 'PINDAH PASIEN',
            kelas: '3',
            jenisKelamin: 'L',
            umur: 40,
            simrsNoRawat: 'R-PINDAH',
            simrsKdKamar: 'F1',
            simrsTglMasuk: '2026-11-04',
            simrsSynced: true,
          },
        ],
        keluar: [],
        pindahan: [],
        dipindahkan: [],
        meninggalKurang48: [],
        meninggalLebih48: [],
      },
      {
        id: 'sh-2',
        tanggal: '2026-11-10',
        ruangId: 'ranap-usman-isolasi',
        pasienSebelumnyaL: 2,
        pasienSebelumnyaP: 0,
        tempatTidurTersedia: 6,
        masuk: [],
        keluar: [
          {
            id: 'k-simrs',
            noRM: '111',
            namaPasien: 'PINDAH PASIEN',
            kelas: 'NON_KELAS',
            jenisKelamin: 'L',
            umur: 40,
            pembayaran: 'BPJS',
            los: 7, // Old billing +1 value
            diagnosaKeluar: 'A15',
            caraPulang: 'SEMBUH',
            simrsNoRawat: 'R-PINDAH',
            simrsKdKamar: 'I1',
            simrsTglMasuk: '2026-11-05',
            simrsSynced: true,
          },
          {
            id: 'k-manual',
            noRM: '999',
            namaPasien: 'MANUAL PASIEN',
            kelas: 'NON_KELAS',
            jenisKelamin: 'P',
            umur: 30,
            pembayaran: 'Tunai',
            los: 5,
            diagnosaKeluar: 'J18',
            caraPulang: 'SEMBUH',
          },
        ],
        pindahan: [],
        dipindahkan: [],
        meninggalKurang48: [
          {
            id: 'mk-simrs',
            noRM: '222',
            namaPasien: 'MENINGGAL SIMRS',
            kelas: 'NON_KELAS',
            jenisKelamin: 'L',
            umur: 60,
            pembayaran: 'BPJS',
            diagnosaKeluar: 'I61',
            simrsNoRawat: 'R-MATI',
            simrsKdKamar: 'I2',
            simrsTglMasuk: '2026-11-09',
            simrsSynced: true,
          },
        ],
        meninggalLebih48: [],
      },
    ],
    census: [
      {
        id: 'c-2',
        tanggal: '2026-11-10',
        ruangId: 'ranap-usman-isolasi',
        pasienAwal: 2,
        pasienMasuk: 0,
        pasienPindahan: 0,
        pasienDipindahkan: 0,
        keluarHidup: 2,
        meninggalKurang48: 1,
        meninggalLebih48: 0,
        lamaDirawat: 12,
        petugasInput: 'RM',
      },
    ],
  });

  const sh2 = reconciled.censusSheets.find((s) => s.tanggal === '2026-11-10')!;
  // Transferred stay uses earliest SIMRS admission date (Nov 4 -> Nov 10 = 6 days, not billing 7 or room-only 5)
  assert.equal(sh2.keluar[0].los, 6);
  assert.equal(sh2.keluar[0].simrsFirstMasukTgl, '2026-11-04');
  // Purely manual row untouched
  assert.equal(sh2.keluar[1].los, 5);
  // Deceased row gets Juknis LOS (Nov 9 -> Nov 10 = 1)
  assert.equal(sh2.meninggalKurang48[0].los, 1);
  // Synced DailyCensusEntry LD = 6 + 5 + 1 = 12
  assert.equal(reconciled.census[0].lamaDirawat, 12);
});

test('consolidateAisyahCensusData merges legacy split Aisyah Anak & Dewasa sheets without altering records', () => {
  const merged = consolidateAisyahCensusData({
    ...INITIAL_MEDIKA_STATE,
    wards: [
      { id: 'ranap-aisyah-anak', nama: 'Ranap Aisyah Anak', kelas: 'Kelas I–III · Anak', jumlahTT: 8 },
      { id: 'ranap-aisyah-dewasa', nama: 'Ranap Aisyah Dewasa', kelas: 'Kelas I–III · Dewasa', jumlahTT: 6 },
      { id: 'ranap-fatimah', nama: 'Ranap Fatimah', kelas: 'Kelas I–III', jumlahTT: 12 },
    ],
    records: [
      {
        id: 'rec-optimus-anak',
        noRM: '100001',
        namaPasien: 'PASIEN ANAK',
        usia: 6,
        jenisKelamin: 'L',
        ruangId: 'ranap-aisyah-anak',
        dpjpId: 'doc-dhyniek',
        tglMasuk: '2026-12-01',
        tglPulang: '2026-12-03',
        tglKembaliRM: '2026-12-04',
        diagnosaKode: 'A09',
        diagnosaNama: 'Diare',
        checklist: [],
        status: 'lengkap',
        petugasAssembling: 'RM',
        catatanTambahan: [],
        updatedAt: '2026-12-04T00:00:00Z',
      },
    ],
    censusSheets: [
      {
        id: 'sheet-ranap-aisyah-anak-2026-12-18',
        tanggal: '2026-12-18',
        ruangId: 'ranap-aisyah-anak',
        pasienSebelumnyaL: 6,
        pasienSebelumnyaP: 5,
        tempatTidurTersedia: 8,
        masuk: [{ id: 'm1', noRM: '111', namaPasien: 'ANAK 1', kelas: '3', jenisKelamin: 'L', umur: 5, simrsNoRawat: 'R1', simrsKdKamar: 'K1' }],
        keluar: [],
        pindahan: [],
        dipindahkan: [],
        meninggalKurang48: [],
        meninggalLebih48: [],
      },
      {
        id: 'sheet-ranap-aisyah-dewasa-2026-12-18',
        tanggal: '2026-12-18',
        ruangId: 'ranap-aisyah-dewasa',
        pasienSebelumnyaL: 3,
        pasienSebelumnyaP: 1,
        tempatTidurTersedia: 6,
        masuk: [{ id: 'm2', noRM: '222', namaPasien: 'DEWASA 1', kelas: '1', jenisKelamin: 'P', umur: 32, simrsNoRawat: 'R2', simrsKdKamar: 'K2' }],
        keluar: [{ id: 'k1', noRM: '333', namaPasien: 'DEWASA 2', kelas: '2', jenisKelamin: 'L', umur: 45, pembayaran: 'BPJS', los: 2, diagnosaKeluar: 'I10', caraPulang: 'SEMBUH', simrsNoRawat: 'R3', simrsKdKamar: 'K3' }],
        pindahan: [],
        dipindahkan: [],
        meninggalKurang48: [],
        meninggalLebih48: [],
      },
      // Partial day with only anak sheet present -> should still keep full 14 TT
      {
        id: 'sheet-ranap-aisyah-anak-2026-12-19',
        tanggal: '2026-12-19',
        ruangId: 'ranap-aisyah-anak',
        pasienSebelumnyaL: 2,
        pasienSebelumnyaP: 1,
        tempatTidurTersedia: 8,
        masuk: [],
        keluar: [],
        pindahan: [],
        dipindahkan: [],
        meninggalKurang48: [],
        meninggalLebih48: [],
      },
    ],
    census: [],
  });

  // Wards merged into single Ranap Aisyah (8 + 6 = 14 TT)
  assert.equal(merged.wards.length, 2);
  assert.deepEqual(merged.wards[0], {
    id: 'ranap-aisyah',
    nama: 'Ranap Aisyah',
    kelas: 'Kelas I–III · Anak & Dewasa',
    jumlahTT: 14,
  });

  // Records untouched so Mutu OPTIMUS classification stays intact
  assert.equal(merged.records[0].ruangId, 'ranap-aisyah-anak');

  // Sheets merged per date
  assert.equal(merged.censusSheets.length, 2);
  const d18 = merged.censusSheets.find((s) => s.tanggal === '2026-12-18')!;
  assert.equal(d18.ruangId, 'ranap-aisyah');
  assert.equal(d18.pasienSebelumnyaL, 9);
  assert.equal(d18.pasienSebelumnyaP, 6);
  assert.equal(d18.tempatTidurTersedia, 14);
  assert.equal(d18.masuk.length, 2);
  assert.equal(d18.keluar.length, 1);

  const d19 = merged.censusSheets.find((s) => s.tanggal === '2026-12-19')!;
  assert.equal(d19.tempatTidurTersedia, 14);

  // Synced DailyCensusEntry derived cleanly for both dates
  assert.equal(merged.census.length, 2);
  const c18 = merged.census.find((c) => c.tanggal === '2026-12-18')!;
  assert.equal(c18.ruangId, 'ranap-aisyah');
  assert.equal(c18.pasienAwal, 15);
  assert.equal(c18.pasienMasuk, 2);
  assert.equal(c18.keluarHidup, 1);
});

test('resolveAppRoot steps up from .next/standalone to project root', () => {
  const standalone = path.join('C:', 'apps', 'medika-rm', '.next', 'standalone');
  assert.equal(resolveAppRoot(standalone), path.join('C:', 'apps', 'medika-rm'));
  const normal = path.join('C:', 'apps', 'medika-rm');
  assert.equal(resolveAppRoot(normal), normal);
});

test('normalizeStoreState validates required arrays and fills optional defaults', () => {
  assert.equal(normalizeStoreState(null), null);
  assert.equal(normalizeStoreState([]), null);
  assert.equal(normalizeStoreState({ records: [] }), null);

  const normalized = normalizeStoreState({
    records: INITIAL_MEDIKA_STATE.records,
    census: INITIAL_MEDIKA_STATE.census,
    wards: INITIAL_MEDIKA_STATE.wards,
    ktpKkKeterangan: {
      'ranap::2026/12/13/000002': 'KTP asli sudah diterima ',
      'rajal::2026/12/17/000155': '   ',
      '': 'invalid',
    },
  });
  assert.ok(normalized);
  assert.equal(normalized.records.length, INITIAL_MEDIKA_STATE.records.length);
  assert.equal(normalized.doctors.length, INITIAL_MEDIKA_STATE.doctors.length);
  assert.equal(normalized.activeStaffId, INITIAL_MEDIKA_STATE.activeStaffId);
  assert.deepEqual(normalized.ktpKkKeterangan, {
    'ranap::2026/12/13/000002': 'KTP asli sudah diterima ',
  });
});

test('readStoreFromFile and writeStoreToFile persist cleanly and serialize concurrent writes', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'medika-rm-store-'));
  const targetFile = path.join(tempDir, 'data', 'medika-store.json');

  try {
    const initialRead = await readStoreFromFile(targetFile);
    assert.equal(initialRead.fileExists, false);
    assert.equal(initialRead.state.records.length, INITIAL_MEDIKA_STATE.records.length);

    const firstState = {
      ...INITIAL_MEDIKA_STATE,
      activeStaffId: 'staff-siti',
    };
    const finalState = {
      ...INITIAL_MEDIKA_STATE,
      activeStaffId: 'staff-siti',
      expeditionRows: [
        ...INITIAL_MEDIKA_STATE.expeditionRows,
        {
          id: 'exp-test-persist',
          tanggal: '2026-12-03',
          namaPoli: 'Poli Umum' as const,
          noRM: '999001',
          namaPasien: 'UJI PERSISTENSI',
          jaminan: 'BPJS' as const,
          jamPenyediaanRM: '09:15',
          keterangan: '',
          pengembalian: false,
          petugasInput: 'Siti Hindun, S.Tr',
        },
      ],
    };

    await Promise.all([
      writeStoreToFile(firstState, targetFile),
      writeStoreToFile(finalState, targetFile),
    ]);

    const afterRead = await readStoreFromFile(targetFile);
    assert.equal(afterRead.fileExists, true);
    assert.equal(afterRead.state.activeStaffId, 'staff-siti');
    assert.equal(
      afterRead.state.expeditionRows.some((r) => r.id === 'exp-test-persist'),
      true
    );

    // Verify lightweight manual notes patch updates & deletes keys without losing other data
    await Promise.all([
      patchStoreManualNotes(
        { deceasedJamMeninggal: { 'ranap::2026/12/23/000220': '16:35' } },
        targetFile
      ),
      patchStoreManualNotes(
        { deceasedKeterangan: { 'ranap::2026/12/23/000220': 'Keluarga sudah konfirmasi' } },
        targetFile
      ),
    ]);
    const patchedRead = await readStoreFromFile(targetFile);
    assert.deepEqual(patchedRead.state.deceasedJamMeninggal, {
      'ranap::2026/12/23/000220': '16:35',
    });
    assert.deepEqual(patchedRead.state.deceasedKeterangan, {
      'ranap::2026/12/23/000220': 'Keluarga sudah konfirmasi',
    });
    assert.equal(
      patchedRead.state.expeditionRows.some((r) => r.id === 'exp-test-persist'),
      true
    );

    // Clearing a key deletes it cleanly
    await patchStoreManualNotes(
      { deceasedJamMeninggal: { 'ranap::2026/12/23/000220': null } },
      targetFile
    );
    const clearedRead = await readStoreFromFile(targetFile);
    assert.equal(clearedRead.state.deceasedJamMeninggal, undefined);
    assert.deepEqual(clearedRead.state.deceasedKeterangan, {
      'ranap::2026/12/23/000220': 'Keluarga sudah konfirmasi',
    });
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('SIMRS offline cache persists RME recap, patient lookup, trend, and top diseases safely', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'medika-simrs-cache-'));
  try {
    const samplePatient: RmePatientAuditRow = {
      noRawat: '2026/12/10/000999',
      noRM: '175001',
      namaPasien: 'UJIAN OFFLINE',
      jenisKelamin: 'P',
      umurText: '29 Th',
      layanan: 'ranap',
      kdUnit: 'K01',
      nmUnitSimrs: 'AISYAH 1',
      reportingUnitId: 'ranap-aisyah',
      reportingUnitNama: 'Ranap Aisyah',
      tglMasuk: '2026-12-08',
      jamMasuk: '09:00:00',
      tglPulang: '2026-12-10',
      statusPulang: 'Membaik',
      kategori: 'Semua',
      kdPj: 'BPJ',
      penjamin: 'BPJS',
      dpjp: 'dr. Hj. Hijrah, Sp.PD',
      diagnosaKode: 'J18',
      diagnosaNama: 'Pneumonia',
      filledCount: 8,
      totalMandatory: 13,
      missingCount: 5,
      completenessPct: 61.5,
      isComplete: false,
      missingDocNames: ['Resume Medis Pulang'],
      filledDocNames: ['CPPT / SOAP Rawat Inap'],
    };

    const summary = summarizeRmeServiceOption1([samplePatient]);
    await writeSimrsRmeCache(
      {
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        dateBasis: 'tgl_keluar',
        syncedAt: '2026-12-10T16:30:00.000Z',
        offline: false,
        kpis: {
          ...summary,
          standarMutuTercapai: false,
          onTimeRate: 100,
          avgReturnDays: 0,
          byService: {
            ranap: summary,
            rajal: summarizeRmeServiceOption1([]),
            igd: summarizeRmeServiceOption1([]),
          },
        },
        patients: [samplePatient],
        byUnit: [],
        byDoctor: [],
        byDocument: [],
        byPenjamin: [],
      },
      tempRoot
    );

    const exact = await readSimrsRmeCache(
      '2026-12-01',
      '2026-12-31',
      'tgl_keluar',
      tempRoot
    );
    assert.ok(exact);
    assert.equal(exact.exactMatch, true);
    assert.equal(exact.payload.offline, true);
    assert.equal(exact.payload.fromCache, true);
    assert.equal(exact.payload.cacheFallbackFromPeriod, false);
    assert.equal(exact.payload.kpis.docsFilledPct, 61.5);
    assert.equal(exact.payload.kpis.docsMissingPct, 38.5);

    // Fallback when uncached period is queried offline
    const fallback = await readSimrsRmeCache(
      '2026-11-01',
      '2026-11-30',
      'tgl_keluar',
      tempRoot
    );
    assert.ok(fallback);
    assert.equal(fallback.exactMatch, false);
    assert.equal(fallback.payload.cacheFallbackFromPeriod, true);
    assert.equal(fallback.payload.patients.length, 1);

    const foundPatient = await findPatientInSimrsRmeCache(
      '2026/12/10/000999',
      'ranap',
      tempRoot
    );
    assert.ok(foundPatient);
    assert.equal(foundPatient.row.namaPasien, 'UJIAN OFFLINE');

    await writeSimrsRmeTrendCache(
      [
        {
          periodKey: '2026-12',
          totalBerkas: 1,
          lengkapCount: 0,
          klpcmCount: 1,
          lengkapPct: 0,
          avgCompletenessPct: 61.5,
          filledDocsTotal: 8,
          mandatoryDocsTotal: 13,
          docsFilledPct: 61.5,
        },
      ],
      tempRoot
    );
    const cachedTrend = await readSimrsRmeTrendCache(['2026-12'], tempRoot);
    assert.equal(cachedTrend.length, 1);
    assert.equal(cachedTrend[0].docsFilledPct, 61.5);

    const sampleDiseases: TopDiseasesReportPayload = {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      periodLabel: 'Desember 2026',
      source: 'simrs',
      generatedAt: '2026-12-10T16:30:00.000Z',
      categories: {
        ranap: {
          category: 'ranap',
          totalCasesInCategory: 10,
          rows: [
            {
              rank: 1,
              kodeIcd10: 'J18',
              namaPenyakit: 'Pneumonia',
              lakiLaki: 6,
              perempuan: 4,
              kasusBaru: 10,
              kasusLama: 0,
              totalKasus: 10,
              persentase: 100,
            },
          ],
        },
        rl52: {
          category: 'rl52',
          totalCasesInCategory: 3,
          rows: [
            {
              rank: 1,
              kodeIcd10: 'T14',
              namaPenyakit: 'Open wound',
              baruLakiLaki: 2,
              baruPerempuan: 1,
              lakiLaki: 2,
              perempuan: 1,
              kasusBaru: 3,
              kasusLama: 0,
              totalKasus: 3,
              persentase: 100,
            },
          ],
        },
        rl53: { category: 'rl53', totalCasesInCategory: 3, rows: [] },
        kematian: { category: 'kematian', totalCasesInCategory: 0, rows: [] },
      },
      ranapRooms: [],
    };
    await writeSimrsTopDiseasesCache(sampleDiseases, tempRoot);
    const cachedTop = await readSimrsTopDiseasesCache(
      '2026-12-01',
      '2026-12-31',
      tempRoot
    );
    assert.ok(cachedTop);
    assert.equal(cachedTop.exactMatch, true);
    assert.equal(cachedTop.payload.offline, true);
    assert.equal(cachedTop.payload.fromCache, true);
    assert.equal(cachedTop.payload.categories.ranap.rows[0].kodeIcd10, 'J18');
    assert.equal(cachedTop.payload.categories.rl52.rows[0].baruLakiLaki, 2);

    const sampleKtp: SimrsKtpKkReportPayload = {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      periodLabel: 'Desember 2026',
      source: 'simrs',
      generatedAt: '2026-12-17T07:00:00.000Z',
      rows: [
        {
          noRawat: '2026/12/13/000002',
          noRM: '165957',
          namaPasien: 'ALMAHIRA',
          alamat: 'CIKUNDUL',
          layanan: 'ranap',
          tglMasuk: '2026-12-13',
          jamMasuk: '07:16:29',
          tglKeluar: '2026-12-17',
          jamKeluar: '11:06:48',
          totalBiaya: 2426998,
          lamaRawat: 5,
          diagnosaKode: 'A90',
          diagnosaNama: 'Dengue fever [classical dengue]',
          diagnosa: 'A90 - Dengue fever [classical dengue]',
          namaDpjp: 'dr. Dhyniek Nurul F.L.A.Sp.A',
        },
      ],
    };
    await writeSimrsKtpKkCache(sampleKtp, tempRoot);
    const cachedKtp = await readSimrsKtpKkCache(
      '2026-12-01',
      '2026-12-31',
      tempRoot
    );
    assert.ok(cachedKtp);
    assert.equal(cachedKtp.exactMatch, true);
    assert.equal(cachedKtp.payload.source, 'cache');
    assert.equal(cachedKtp.payload.rows[0].totalBiaya, 2426998);
    assert.equal(cachedKtp.payload.rows[0].diagnosaKode, 'A90');

    const sampleRl31: Rl31ReportPayload = {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      periodDays: 31,
      periodLabel: 'Desember 2026',
      bannerLabel: 'BULAN : DESEMBER 2026',
      source: 'simrs',
      generatedAt: '2026-12-17T15:00:00.000Z',
      recordedDatesCount: 17,
      totalTT: 53,
      rows: [
        {
          no: 1,
          category: 'non_intensif',
          label: 'Non Intensif',
          description: 'Umum, Penyakit Dalam, Anak, dll.',
          jumlahTT: 47,
          hariPerawatan: 600,
          lamaDirawat: 480,
          keluarHidup: 148,
          matiKurang48: 1,
          matiLebih48: 1,
          pasienMati: 2,
          keluarHidupDanMati: 150,
          pasienAwal: 20,
          pasienMasuk: 140,
          pasienPindahan: 0,
          pasienDipindahkan: 0,
          pasienSisa: 10,
          masukKeluarHariSama: 2,
          bor: 41.2,
          alos: 3.2,
          bto: 3.2,
          toi: 5.71,
          ndr: 6.67,
          gdr: 13.33,
          includedRooms: ['AISYAH 1 (4 TT)'],
        },
        {
          no: 2,
          category: 'icu',
          label: 'ICU',
          description: 'ICU',
          jumlahTT: 4,
          hariPerawatan: 40,
          lamaDirawat: 30,
          keluarHidup: 9,
          matiKurang48: 0,
          matiLebih48: 1,
          pasienMati: 1,
          keluarHidupDanMati: 10,
          pasienAwal: 2,
          pasienMasuk: 8,
          pasienPindahan: 0,
          pasienDipindahkan: 0,
          pasienSisa: 0,
          masukKeluarHariSama: 0,
          bor: 32.3,
          alos: 3,
          bto: 2.5,
          toi: 8.4,
          ndr: 100,
          gdr: 100,
          includedRooms: ['ICU Tanpa Ventilator (4 TT)'],
        },
        {
          no: 3,
          category: 'nicu',
          label: 'NICU',
          description: 'NICU',
          jumlahTT: 0,
          hariPerawatan: 0,
          lamaDirawat: 0,
          keluarHidup: 0,
          matiKurang48: 0,
          matiLebih48: 0,
          pasienMati: 0,
          keluarHidupDanMati: 0,
          pasienAwal: 0,
          pasienMasuk: 0,
          pasienPindahan: 0,
          pasienDipindahkan: 0,
          pasienSisa: 0,
          masukKeluarHariSama: 0,
          bor: null,
          alos: null,
          bto: null,
          toi: null,
          ndr: null,
          gdr: null,
          includedRooms: [],
        },
        {
          no: 4,
          category: 'picu',
          label: 'PICU',
          description: 'PICU',
          jumlahTT: 1,
          hariPerawatan: 0,
          lamaDirawat: 0,
          keluarHidup: 0,
          matiKurang48: 0,
          matiLebih48: 0,
          pasienMati: 0,
          keluarHidupDanMati: 0,
          pasienAwal: 0,
          pasienMasuk: 0,
          pasienPindahan: 0,
          pasienDipindahkan: 0,
          pasienSisa: 0,
          masukKeluarHariSama: 0,
          bor: null,
          alos: null,
          bto: null,
          toi: null,
          ndr: null,
          gdr: null,
          includedRooms: ['PICU Dengan Ventilator (1 TT)'],
        },
        {
          no: 5,
          category: 'intensif_lainnya',
          label: 'Intensif lainnya',
          description: 'HCU, ICCU/ICVCU, RICU',
          jumlahTT: 1,
          hariPerawatan: 0,
          lamaDirawat: 0,
          keluarHidup: 0,
          matiKurang48: 0,
          matiLebih48: 0,
          pasienMati: 0,
          keluarHidupDanMati: 0,
          pasienAwal: 0,
          pasienMasuk: 0,
          pasienPindahan: 0,
          pasienDipindahkan: 0,
          pasienSisa: 0,
          masukKeluarHariSama: 0,
          bor: null,
          alos: null,
          bto: null,
          toi: null,
          ndr: null,
          gdr: null,
          includedRooms: ['USMAN 6 (HCU) (1 TT)'],
        },
      ],
      average: {
        no: 77,
        label: 'Rata-rata',
        bor: 36.8,
        alos: 3.1,
        bto: 2.9,
        toi: 7.06,
        ndr: 53.34,
        gdr: 56.67,
        filledCounts: { bor: 2, alos: 2, bto: 2, toi: 2, ndr: 2, gdr: 2 },
      },
    };
    await writeSimrsRl31Cache(sampleRl31, tempRoot);
    const cachedRl31 = await readSimrsRl31Cache(
      '2026-12-01',
      '2026-12-31',
      tempRoot
    );
    assert.ok(cachedRl31);
    assert.equal(cachedRl31.exactMatch, true);
    assert.equal(cachedRl31.payload.source, 'cache');
    assert.equal(cachedRl31.payload.rows.length, 5);
    assert.equal(cachedRl31.payload.average.ndr, 53.34);

    const sampleSmf: SmfCensusReportPayload = {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      periodDays: 31,
      periodLabel: 'Desember 2026',
      bannerLabel: 'BULAN : DESEMBER 2026',
      source: 'simrs',
      generatedAt: '2026-12-18T06:00:00.000Z',
      recordedDatesCount: 18,
      rows: [
        {
          no: 1,
          smfId: 'penyakit_dalam',
          label: 'Penyakit Dalam',
          doctors: ['dr. Hijrah Saputra WR Sp.PD'],
          pasienAwal: 5,
          pasienMasuk: 40,
          keluarHidup: 39,
          matiKurang48: 0,
          matiLebih48: 1,
          pasienMati: 1,
          keluarHidupDanMati: 40,
          hariPerawatan: 150,
          lamaDirawat: 140,
          masukKeluarHariSama: 1,
          pasienSisa: 5,
          alos: 3.5,
          ndr: 25,
          gdr: 25,
        },
      ],
      totals: {
        pasienAwal: 5,
        pasienMasuk: 40,
        keluarHidup: 39,
        matiKurang48: 0,
        matiLebih48: 1,
        pasienMati: 1,
        keluarHidupDanMati: 40,
        hariPerawatan: 150,
        lamaDirawat: 140,
        masukKeluarHariSama: 1,
        pasienSisa: 5,
        alos: 3.5,
        ndr: 25,
        gdr: 25,
      },
    };
    await writeSimrsSmfCache(sampleSmf, tempRoot);
    const cachedSmf = await readSimrsSmfCache('2026-12-01', '2026-12-31', tempRoot);
    assert.ok(cachedSmf);
    assert.equal(cachedSmf.exactMatch, true);
    assert.equal(cachedSmf.payload.source, 'cache');
    assert.equal(cachedSmf.payload.rows[0].smfId, 'penyakit_dalam');
    assert.equal(cachedSmf.payload.totals.ndr, 25);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
