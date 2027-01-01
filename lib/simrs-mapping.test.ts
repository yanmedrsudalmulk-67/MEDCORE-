import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OUTPATIENT_POLI_OPTIONS,
  SIMRS_JAMINAN_OPTIONS,
  getCensusPaymentRecapBucket,
  mapPaymentLabelToSimrsKdPj,
  mapSimrsPenjabToPaymentLabel,
  normalizeCensusPaymentLabel,
  type DailyCensusSheet,
  type MedicalRecordFile,
  type OutpatientExpeditionRow,
} from './rm-types';
import {
  RSUD_DOCTORS_MASTER,
  RSUD_WARDS_MASTER,
  createDefaultChecklist,
  createEmptyVisitReportsState,
} from './rm-seed';
import {
  classifyInpatientOutcome,
  computePatientAgeYears,
  decryptKhanzaAes,
  encryptKhanzaAes,
  isDalamKotaSukabumi,
  mapSimrsBangsalToDefaultClass,
  mapSimrsBangsalToRl31Category,
  mapSimrsBangsalToSheetId,
  mapSimrsDokterToDoctorId,
  mapSimrsKelasToCensusClass,
  mapSimrsPenjabToVisitColumn,
  mapSimrsPoliToExpeditionPoli,
  mapSimrsPoliToKlpcmUnit,
  mapSimrsPoliToVisitReportRowId,
  mapSimrsSpecialistToSmfId,
  mergeSimrsAssemblingRecords,
  mergeSimrsCensusSheet,
  mergeSimrsExpeditionRows,
  mergeSimrsVisitReports,
  reconcileSyncedCensusSheets,
  resolveSimrsDoctorForKlpcm,
} from './simrs-mapping';
import { syncSheetToDailyCensusEntry } from './rm-calculations';
import {
  buildLiveBedOccupancyFromSimrsRows,
  buildRl31ReportFromSimrsRows,
  buildSmfReportFromSimrsRows,
  pullDailyCensusSheetsFromSimrs,
  pullVisitReportsFromSimrs,
} from './simrs-sync';

test('decryptKhanzaAes and encryptKhanzaAes handle round-trip and unpadded Base64', () => {
  const sample = 'localhost:3306/sik';
  const encrypted = encryptKhanzaAes(sample);
  assert.equal(decryptKhanzaAes(encrypted), sample);

  const unpadded = encrypted.replace(/=+$/, '');
  assert.equal(decryptKhanzaAes(unpadded), sample);
  assert.equal(decryptKhanzaAes(''), '');
  assert.equal(decryptKhanzaAes('not-valid-base64!@#'), '');
});

test('computePatientAgeYears resolves Hr/Bl/Th and date-of-birth fallback', () => {
  assert.equal(computePatientAgeYears(12, 'Hr'), 0);
  assert.equal(computePatientAgeYears(5, 'Bl'), 0);
  assert.equal(computePatientAgeYears(17, 'Th'), 17);
  assert.equal(computePatientAgeYears(18, 'Th'), 18);
  assert.equal(
    computePatientAgeYears(null, null, '2010-05-15', '2026-05-14'),
    15
  );
  assert.equal(
    computePatientAgeYears(null, null, '2010-05-15', '2026-05-15'),
    16
  );
  assert.equal(computePatientAgeYears(null, null, '0000-00-00', '2026-05-15'), null);
});

test('mapSimrsBangsalToSheetId routes validated RSUD Al-Mulk rooms and ignores legacy rooms', () => {
  // Aisyah 1..5 split dynamically by age (< 18 -> anak, >= 18 -> dewasa)
  assert.equal(mapSimrsBangsalToSheetId('B0010', 'AISYAH 1', 5), 'ranap-aisyah-anak');
  assert.equal(mapSimrsBangsalToSheetId('B0010', 'AISYAH 1', 17), 'ranap-aisyah-anak');
  assert.equal(mapSimrsBangsalToSheetId('B0096', 'AISYAH 5', 18), 'ranap-aisyah-dewasa');
  assert.equal(mapSimrsBangsalToSheetId('', 'Aisyah 3', null), 'ranap-aisyah-dewasa');
  assert.equal(mapSimrsBangsalToSheetId('B9999', 'AISYAH 6', 10), null);

  // Fatimah 1..5 only (exclude Fatimah Isolasi/IW)
  assert.equal(mapSimrsBangsalToSheetId('B0005', 'FATIMAH 1', 30), 'ranap-fatimah');
  assert.equal(mapSimrsBangsalToSheetId('B0083', 'FATIMAH 5', 30), 'ranap-fatimah');
  assert.equal(mapSimrsBangsalToSheetId('B0116', 'FATIMAH ISOLASI', 30), null);
  assert.equal(mapSimrsBangsalToSheetId('B0118', 'FATIMAH IW', 30), null);

  // Khadijah Dewasa & Bayi
  assert.equal(mapSimrsBangsalToSheetId('B0070', 'KHADIJAH 1', 28), 'ranap-khadijah-dewasa');
  assert.equal(mapSimrsBangsalToSheetId('B0009', 'KHADIJAH (ISOLASI)', 28), 'ranap-khadijah-dewasa');
  assert.equal(mapSimrsBangsalToSheetId('B0071', 'ROOMING IN KHADIJAH 1', 0), 'ranap-khadijah-bayi');
  assert.equal(mapSimrsBangsalToSheetId('B0012', 'PERINATOLOGI', 0), 'ranap-khadijah-bayi');
  assert.equal(mapSimrsBangsalToSheetId('B0120', 'PERINATALOGI II', 0), 'ranap-khadijah-bayi');
  assert.equal(mapSimrsBangsalToSheetId('B0020', 'INKUBATOR', 0), 'ranap-khadijah-bayi');

  // Usman regular 1..5, 7..11 -> ranap-usman; USMAN 6 (HCU) -> ranap-icu; Isolasi 12..17 -> ranap-usman-isolasi
  assert.equal(mapSimrsBangsalToSheetId('B0103', 'USMAN 6 (HCU)', 50), 'ranap-icu');
  assert.equal(mapSimrsBangsalToSheetId('B0108', 'USMAN 11', 42), 'ranap-usman');
  assert.equal(mapSimrsBangsalToSheetId('B0109', 'USMAN 12 (ISOLASI)', 42), 'ranap-usman-isolasi');
  assert.equal(mapSimrsBangsalToSheetId('B0013', 'USMAN BIN AFFAN (ISOLASI)', 42), 'ranap-usman-isolasi');

  // ICU / HCU / PICU / Khalid I merged into ICU
  assert.equal(mapSimrsBangsalToSheetId('B0067', 'ICU', 60), 'ranap-icu');
  assert.equal(mapSimrsBangsalToSheetId('B0092', 'ICU Dengan Ventilator', 60), 'ranap-icu');
  assert.equal(mapSimrsBangsalToSheetId('B0043', 'KHALID BIN WALID I (ICU)', 60), 'ranap-icu');
  assert.equal(mapSimrsBangsalToSheetId('B0095', 'HCU Tanpa Ventilator', 60), 'ranap-icu');
  assert.equal(mapSimrsBangsalToSheetId('B0094', 'PICU Dengan Ventilator', 2), 'ranap-icu');

  // Legacy unused wards & non-inpatient units
  assert.equal(mapSimrsBangsalToSheetId('B0001', 'HAFSAH', 30), null);
  assert.equal(mapSimrsBangsalToSheetId('B0002', 'MARYAM', 30), null);
  assert.equal(mapSimrsBangsalToSheetId('B0003', 'SUMAYAH', 30), null);
  assert.equal(mapSimrsBangsalToSheetId('B0004', 'ZAENAB', 30), null);
  assert.equal(mapSimrsBangsalToSheetId('B0019', 'IGD', 30), null);
});

test('mapSimrsBangsalToDefaultClass and mapSimrsKelasToCensusClass enforce RSUD Al-Mulk room classes', () => {
  // Ranap Aisyah: 1->1, 2->2, 3..5->3
  assert.equal(mapSimrsBangsalToDefaultClass('B0010', 'AISYAH 1'), '1');
  assert.equal(mapSimrsBangsalToDefaultClass('B0078', 'AISYAH 2'), '2');
  assert.equal(mapSimrsBangsalToDefaultClass('B0079', 'AISYAH 3'), '3');
  assert.equal(mapSimrsBangsalToDefaultClass('B0086', 'AISYAH 4'), '3');
  assert.equal(mapSimrsBangsalToDefaultClass('B0096', 'AISYAH 5'), '3');

  // Ranap Fatimah: 1..2->1, 3..4->2, 5->3
  assert.equal(mapSimrsBangsalToDefaultClass('B0005', 'FATIMAH 1'), '1');
  assert.equal(mapSimrsBangsalToDefaultClass('B0080', 'FATIMAH 2'), '1');
  assert.equal(mapSimrsBangsalToDefaultClass('B0081', 'FATIMAH 3'), '2');
  assert.equal(mapSimrsBangsalToDefaultClass('B0115', 'FATIMAH 4'), '2');
  assert.equal(mapSimrsBangsalToDefaultClass('B0083', 'FATIMAH 5'), '3');

  // Ranap Usman: 1..5->1, 7..11->2, 6 (HCU) & 12..17 Isolasi -> NON_KELAS
  assert.equal(mapSimrsBangsalToDefaultClass('B0098', 'USMAN 1'), '1');
  assert.equal(mapSimrsBangsalToDefaultClass('B0102', 'USMAN 5'), '1');
  assert.equal(mapSimrsBangsalToDefaultClass('B0103', 'USMAN 6 (HCU)'), 'NON_KELAS');
  assert.equal(mapSimrsBangsalToDefaultClass('B0104', 'USMAN 7'), '2');
  assert.equal(mapSimrsBangsalToDefaultClass('B0108', 'USMAN 11'), '2');
  assert.equal(mapSimrsBangsalToDefaultClass('B0109', 'USMAN 12 (ISOLASI)'), 'NON_KELAS');
  assert.equal(mapSimrsBangsalToDefaultClass('B0114', 'USMAN 17 (ISOLASI)'), 'NON_KELAS');

  // Ranap Khadijah & Perinatologi & ICU
  assert.equal(mapSimrsBangsalToDefaultClass('B0070', 'KHADIJAH 1'), '1');
  assert.equal(mapSimrsBangsalToDefaultClass('B0072', 'KHADIJAH 2'), '2');
  assert.equal(mapSimrsBangsalToDefaultClass('B0117', 'KHADIJAH 3'), '3');
  assert.equal(mapSimrsBangsalToDefaultClass('B0012', 'PERINATOLOGI'), 'NON_KELAS');
  assert.equal(mapSimrsBangsalToDefaultClass('B0092', 'ICU Dengan Ventilator'), 'NON_KELAS');
  assert.equal(mapSimrsBangsalToDefaultClass('B0093', 'ICU Tanpa Ventilator'), 'NON_KELAS');
  assert.equal(mapSimrsBangsalToDefaultClass('B0094', 'PICU Dengan Ventilator'), 'NON_KELAS');

  // Room class takes precedence over SEP entitlement (manual titip-kelas handled in app UI)
  assert.equal(
    mapSimrsKelasToCensusClass('3', 'Kelas 3', 'ranap-aisyah-dewasa', 'B0010', 'AISYAH 1'),
    '1'
  );
  assert.equal(
    mapSimrsKelasToCensusClass('1', '', 'ranap-usman', 'B0104', 'USMAN 7'),
    '2'
  );

  // Generic fallbacks when room code/name not provided
  assert.equal(mapSimrsKelasToCensusClass('1', '', 'ranap-fatimah'), '1');
  assert.equal(mapSimrsKelasToCensusClass('', 'Kelas II', 'ranap-fatimah'), '2');
  assert.equal(mapSimrsKelasToCensusClass(null, 'Kelas 3', 'ranap-usman'), '3');
  assert.equal(mapSimrsKelasToCensusClass('', 'VIP', 'ranap-icu'), 'NON_KELAS');
  assert.equal(mapSimrsKelasToCensusClass('', 'Isolasi', 'ranap-usman-isolasi'), 'NON_KELAS');
  assert.equal(mapSimrsKelasToCensusClass('', 'VIP', 'ranap-fatimah'), '');
});

test('classifyInpatientOutcome distinguishes discharge ways, transfers, and <48h vs >=48h deaths', () => {
  assert.deepEqual(
    classifyInpatientOutcome({ sttsPulang: '-', tglKeluar: '0000-00-00' }),
    { section: null, caraPulang: '' }
  );
  assert.deepEqual(
    classifyInpatientOutcome({ sttsPulang: 'Pindah Kamar', tglKeluar: '2026-12-02' }),
    { section: 'dipindahkan', caraPulang: '' }
  );
  assert.deepEqual(
    classifyInpatientOutcome({ sttsPulang: 'Sembuh', tglKeluar: '2026-12-02' }),
    { section: 'keluar', caraPulang: 'SEMBUH' }
  );
  assert.deepEqual(
    classifyInpatientOutcome({ sttsPulang: 'APS', tglKeluar: '2026-12-02' }),
    { section: 'keluar', caraPulang: 'APS' }
  );
  assert.deepEqual(
    classifyInpatientOutcome({
      sttsPulang: 'Membaik',
      tglKeluar: '2026-12-02',
      hasRujuk: true,
    }),
    { section: 'keluar', caraPulang: 'DIRUJUK' }
  );
  assert.deepEqual(
    classifyInpatientOutcome({
      sttsPulang: 'Meninggal',
      firstMasukTgl: '2026-12-01',
      firstMasukJam: '10:00:00',
      tglKeluar: '2026-12-02',
      jamKeluar: '12:00:00',
    }),
    { section: 'meninggalKurang48', caraPulang: '' }
  );
  assert.deepEqual(
    classifyInpatientOutcome({
      sttsPulang: 'Meninggal',
      firstMasukTgl: '2026-12-01',
      firstMasukJam: '08:00:00',
      tglKeluar: '2026-12-03',
      jamKeluar: '09:00:00',
    }),
    { section: 'meninggalLebih48', caraPulang: '' }
  );
});

test('all 12 SIMRS_JAMINAN_OPTIONS and legacy payment codes normalize and map 2-way', () => {
  assert.equal(SIMRS_JAMINAN_OPTIONS.length, 12);

  for (const option of SIMRS_JAMINAN_OPTIONS) {
    assert.equal(normalizeCensusPaymentLabel(option.label), option.label);
    assert.equal(normalizeCensusPaymentLabel(option.kdPj), option.label);
    assert.equal(normalizeCensusPaymentLabel(option.simrsName), option.label);
    assert.equal(getCensusPaymentRecapBucket(option.label), option.recapBucket);
    assert.equal(mapPaymentLabelToSimrsKdPj(option.label), option.kdPj);
    assert.equal(
      mapSimrsPenjabToPaymentLabel(option.kdPj, option.simrsName),
      option.label
    );
  }

  // Legacy 4-letter/short codes remain backward compatible
  assert.equal(normalizeCensusPaymentLabel('B'), 'BPJS');
  assert.equal(normalizeCensusPaymentLabel('K'), 'KTP/KK');
  assert.equal(normalizeCensusPaymentLabel('THL'), 'Jaminan Kesehatan THL');
  assert.equal(normalizeCensusPaymentLabel('T'), 'Tunai');

  assert.equal(getCensusPaymentRecapBucket('B'), 'B');
  assert.equal(getCensusPaymentRecapBucket('K'), 'K');
  assert.equal(getCensusPaymentRecapBucket('THL'), 'THL');
  assert.equal(getCensusPaymentRecapBucket('T'), 'T');

  assert.equal(mapPaymentLabelToSimrsKdPj('B'), 'BPJ');
  assert.equal(mapPaymentLabelToSimrsKdPj('T'), 'A02');
  assert.equal(mapPaymentLabelToSimrsKdPj('K'), 'A03');
  assert.equal(mapPaymentLabelToSimrsKdPj('THL'), 'THL');
});

test('outpatient poli, visit report row/column, and city origin helpers map RSUD Al-Mulk codes', () => {
  assert.equal(OUTPATIENT_POLI_OPTIONS.length, 22);
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('IGD'));
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('Laboratorium'));
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('Poli KIA'));
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('Rawat Jalan'));
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('Poli Geriatri'));
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('Emergency Kebidanan (EK)'));
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('Medical Check Up Covid (MCU)'));
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('Radiologi'));
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('MOW / MOP'));
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('Iterasi Obat'));
  assert.ok(OUTPATIENT_POLI_OPTIONS.includes('Kesehatan Lingkungan'));
  assert.equal(mapSimrsPoliToExpeditionPoli('U0016', ''), 'Poli Penyakit Dalam');
  assert.equal(mapSimrsPoliToExpeditionPoli('P003', ''), 'Poli Anak');
  assert.equal(mapSimrsPoliToExpeditionPoli('P006', ''), 'Laboratorium');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0017', ''), 'Poli KIA');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0019', ''), 'Rawat Jalan');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0020', ''), 'Medical Check Up (MCU)');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0021', ''), 'Poli Geriatri');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0022', ''), 'Emergency Kebidanan (EK)');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0023', ''), 'Medical Check Up Covid (MCU)');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0024', ''), 'Radiologi');
  assert.equal(mapSimrsPoliToExpeditionPoli('', 'Klinik Saraf Pagi'), 'Poli Saraf');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0027', ''), 'MOW / MOP');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0028', ''), 'Iterasi Obat');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0029', ''), 'Medical Check Up Vaksin Internasional');
  assert.equal(mapSimrsPoliToExpeditionPoli('U0030', ''), 'Kesehatan Lingkungan');
  assert.equal(mapSimrsPoliToExpeditionPoli('IGDK', ''), 'IGD');
  assert.equal(mapSimrsPoliToExpeditionPoli('', 'IGD'), 'IGD');
  assert.equal(mapSimrsPoliToExpeditionPoli('', 'Unit Gawat Darurat'), 'IGD');

  assert.equal(mapSimrsPoliToVisitReportRowId('U0016', ''), 'vj-1');
  assert.equal(mapSimrsPoliToVisitReportRowId('IGDK', ''), 'vj-15');
  assert.equal(mapSimrsPoliToVisitReportRowId('U0028', ''), 'vj-16');
  assert.equal(mapSimrsPoliToVisitReportRowId('', 'Iterasi Obat'), 'vj-16');
  assert.equal(mapSimrsPoliToVisitReportRowId('U0029', ''), 'vj-13');
  assert.equal(mapSimrsPoliToVisitReportRowId('', 'Radiologi'), 'vj-12');

  assert.equal(mapSimrsPenjabToVisitColumn('A03'), 'ktpKk');
  assert.equal(mapSimrsPenjabToVisitColumn('A02'), 'tunai');
  assert.equal(mapSimrsPenjabToVisitColumn('BPJ'), 'bpjs');
  assert.equal(mapSimrsPenjabToVisitColumn('BKK'), 'ketenagaKerjaan');
  assert.equal(mapSimrsPenjabToVisitColumn('JRS'), 'jasaRaharja');

  assert.equal(isDalamKotaSukabumi('KOTA SUKABUMI', ''), true);
  assert.equal(isDalamKotaSukabumi('SUKABUMI', ''), true);
  assert.equal(isDalamKotaSukabumi('KAB. SUKABUMI', ''), false);
  assert.equal(isDalamKotaSukabumi('', 'Jl. Pelabuhan II Kota Sukabumi'), true);
});

test('mergeSimrsCensusSheet and mergeSimrsExpeditionRows preserve manual overrides and local rows', () => {
  const existingSheet: DailyCensusSheet = {
    id: 'ranap-aisyah-anak-2026-12-02',
    tanggal: '2026-12-02',
    ruangId: 'ranap-aisyah-anak',
    pasienSebelumnyaL: 1,
    pasienSebelumnyaP: 1,
    tempatTidurTersedia: 12,
    masuk: [
      {
        id: 'row-existing-1',
        noRM: '172467',
        namaPasien: 'NURUL',
        kelas: '1',
        jenisKelamin: 'P',
        umur: 13,
        simrsNoRawat: '2026/12/02/000001',
        simrsKdKamar: 'A1-01',
        manualClassOverride: true,
      },
      {
        id: 'row-manual-only',
        noRM: '999001',
        namaPasien: 'PASIEN MANUAL LOKAL',
        kelas: '2',
        jenisKelamin: 'L',
        umur: 8,
      },
    ],
    keluar: [],
    pindahan: [],
    dipindahkan: [],
    meninggalKurang48: [],
    meninggalLebih48: [],
  };

  const incomingSheet: DailyCensusSheet = {
    id: 'simrs-ranap-aisyah-anak-2026-12-02',
    tanggal: '2026-12-02',
    ruangId: 'ranap-aisyah-anak',
    pasienSebelumnyaL: 2,
    pasienSebelumnyaP: 1,
    tempatTidurTersedia: 0,
    simrsSyncedAt: '2026-12-02T09:00:00Z',
    masuk: [
      {
        id: 'simrs-row-1',
        noRM: '172467',
        namaPasien: 'NURUL QOLBY',
        kelas: '3',
        jenisKelamin: 'P',
        umur: 13,
        simrsNoRawat: '2026/12/02/000001',
        simrsKdKamar: 'A1-01',
        simrsSynced: true,
      },
    ],
    keluar: [],
    pindahan: [],
    dipindahkan: [],
    meninggalKurang48: [],
    meninggalLebih48: [],
  };

  const mergedSheet = mergeSimrsCensusSheet(existingSheet, incomingSheet);
  assert.equal(mergedSheet.tempatTidurTersedia, 12);
  assert.equal(mergedSheet.masuk.length, 2);
  assert.equal(mergedSheet.masuk[0].id, 'row-existing-1');
  assert.equal(mergedSheet.masuk[0].namaPasien, 'NURUL QOLBY');
  assert.equal(mergedSheet.masuk[0].kelas, '1');
  assert.equal(mergedSheet.masuk[0].manualClassOverride, true);
  assert.equal(mergedSheet.masuk[1].id, 'row-manual-only');

  const existingExpedition: OutpatientExpeditionRow[] = [
    {
      id: 'exp-other-date',
      tanggal: '2026-12-01',
      noRM: '111111',
      namaPasien: 'PASIEN KEMARIN',
      namaPoli: 'Poli Umum',
      jaminan: 'BPJS',
      jamPenyediaanRM: '08:05',
      keterangan: '',
      pengembalian: false,
      petugasInput: 'Siti Hindun',
    },
    {
      id: 'exp-simrs-today',
      tanggal: '2026-12-02',
      noRM: '222222',
      namaPasien: 'BUDI LAMA',
      namaPoli: 'Poli Anak',
      jaminan: 'Tunai',
      jamPenyediaanRM: '09:06',
      keterangan: 'Catatan lokal RM',
      pengembalian: true,
      petugasInput: 'Siti Hindun',
      simrsNoRawat: '2026/12/02/000010',
    },
    {
      id: 'exp-igd-prev-empty',
      tanggal: '2026-12-02',
      noRM: '444444',
      namaPasien: 'PASIEN IGD LAMA',
      namaPoli: '',
      jaminan: 'Tunai',
      jamPenyediaanRM: '04:15',
      keterangan: '',
      pengembalian: true,
      petugasInput: 'SIMRS Khanza',
      simrsNoRawat: '2026/12/02/000011',
    },
    {
      id: 'exp-manual-today',
      tanggal: '2026-12-02',
      noRM: '333333',
      namaPasien: 'MANUAL HARI INI',
      namaPoli: 'Poli Gigi',
      jaminan: 'KTP/KK',
      jamPenyediaanRM: '',
      keterangan: '',
      pengembalian: false,
      petugasInput: 'Siti Hindun',
    },
  ];

  const incomingToday: OutpatientExpeditionRow[] = [
    {
      id: 'simrs-exp-1',
      tanggal: '2026-12-02',
      noRM: '222222',
      namaPasien: 'BUDI TERBARU',
      namaPoli: 'Poli Anak',
      jaminan: 'BPJS',
      jamPenyediaanRM: '',
      keterangan: '',
      pengembalian: false,
      petugasInput: 'SIMRS Khanza',
      simrsNoRawat: '2026/12/02/000010',
      simrsSynced: true,
    },
    {
      id: 'simrs-exp-2',
      tanggal: '2026-12-02',
      noRM: '444444',
      namaPasien: 'PASIEN IGD BARU',
      namaPoli: 'IGD',
      jaminan: 'Tunai',
      jamPenyediaanRM: '04:15',
      keterangan: '',
      pengembalian: false,
      petugasInput: 'SIMRS Khanza',
      simrsNoRawat: '2026/12/02/000011',
      simrsSynced: true,
    },
  ];

  const mergedExp = mergeSimrsExpeditionRows(
    existingExpedition,
    '2026-12-02',
    incomingToday
  );
  assert.equal(mergedExp.length, 4);
  assert.equal(mergedExp[0].id, 'exp-other-date');
  assert.equal(mergedExp[1].id, 'exp-simrs-today');
  assert.equal(mergedExp[1].jaminan, 'BPJS');
  assert.equal(mergedExp[1].jamPenyediaanRM, '09:06');
  assert.equal(mergedExp[1].keterangan, 'Catatan lokal RM');
  assert.equal(mergedExp[1].pengembalian, true);
  assert.equal(mergedExp[2].id, 'exp-igd-prev-empty');
  assert.equal(mergedExp[2].namaPoli, 'IGD');
  assert.equal(mergedExp[2].pengembalian, true);
  assert.equal(mergedExp[3].id, 'exp-manual-today');
});

test('mapSimrsDokterToDoctorId and mergeSimrsAssemblingRecords preserve RM checklist and local records', () => {
  assert.equal(
    mapSimrsDokterToDoctorId('D00163', '', RSUD_DOCTORS_MASTER),
    'doc-hijrah'
  );
  assert.equal(
    mapSimrsDokterToDoctorId('D00373', '', RSUD_DOCTORS_MASTER),
    'doc-billy'
  );
  assert.equal(
    mapSimrsDokterToDoctorId('D99999', 'dr. Haris Nur, Sp.N', RSUD_DOCTORS_MASTER),
    'doc-haris'
  );

  const existingChecklist = createDefaultChecklist({
    resume_medis: true,
    asesmen_awal: true,
    cppt_ttd: true,
    informed_consent: true,
    ringkasan_masuk: true,
    asuhan_keperawatan: true,
  });

  const existing: MedicalRecordFile[] = [
    {
      id: 'rec-existing-simrs',
      noRM: '172467',
      namaPasien: 'NAMA LAMA',
      usia: 13,
      jenisKelamin: 'P',
      ruangId: 'ranap-aisyah-anak',
      dpjpId: 'doc-dhyniek',
      tglMasuk: '2026-12-01',
      tglPulang: '2026-12-05',
      tglKembaliRM: '2026-12-06',
      diagnosaKode: 'A91',
      diagnosaNama: 'DBD',
      checklist: existingChecklist,
      status: 'lengkap',
      petugasAssembling: 'Rina Kartika, A.Md.PK',
      catatanTambahan: [
        { id: 'n1', text: 'Sudah dicek', author: 'Rina', createdAt: '2026-12-06' },
      ],
      updatedAt: '2026-12-06T08:00:00Z',
      simrsNoRawat: '2026/12/01/000088',
    },
    {
      id: 'rec-local-only',
      noRM: '900001',
      namaPasien: 'INPUT MANUAL LOKAL',
      usia: 40,
      jenisKelamin: 'L',
      ruangId: 'ranap-fatimah',
      dpjpId: 'doc-hijrah',
      tglMasuk: '2026-12-04',
      tglPulang: '2026-12-06',
      tglKembaliRM: '2026-12-06',
      diagnosaKode: 'I10',
      diagnosaNama: 'Hipertensi',
      checklist: createDefaultChecklist(),
      status: 'belum_lengkap',
      petugasAssembling: 'Siti Hindun, A.Md.Kes',
      catatanTambahan: [],
      updatedAt: '2026-12-06T08:30:00Z',
    },
  ];

  const incoming: MedicalRecordFile[] = [
    {
      id: 'simrs-rec-2026_12_01_000088',
      noRM: '172467',
      namaPasien: 'NURUL QOLBY TERBARU',
      usia: 13,
      jenisKelamin: 'P',
      ruangId: 'ranap-aisyah-anak',
      dpjpId: 'doc-dhyniek',
      tglMasuk: '2026-12-01',
      tglPulang: '2026-12-05',
      tglKembaliRM: '2026-12-05',
      diagnosaKode: 'A91',
      diagnosaNama: 'Dengue fever',
      checklist: createDefaultChecklist({ cppt_ttd: false }),
      status: 'belum_lengkap',
      petugasAssembling: 'SIMRS Khanza',
      catatanTambahan: [],
      updatedAt: '2026-12-06T09:00:00Z',
      simrsNoRawat: '2026/12/01/000088',
      simrsSynced: true,
    },
  ];

  const merged = mergeSimrsAssemblingRecords(existing, incoming);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'rec-existing-simrs');
  assert.equal(merged[0].namaPasien, 'NURUL QOLBY TERBARU');
  assert.equal(merged[0].status, 'lengkap');
  assert.equal(merged[0].tglKembaliRM, '2026-12-06');
  assert.equal(merged[0].catatanTambahan.length, 1);
  assert.equal(merged[1].id, 'rec-local-only');
});

test('mapSimrsPoliToKlpcmUnit, resolveSimrsDoctorForKlpcm, and deletedNoRawat filtering handle Ranap+Rajal+IGD', () => {
  assert.deepEqual(mapSimrsPoliToKlpcmUnit('IGDK', 'IGD'), {
    layanan: 'igd',
    ruangId: 'unit-igd',
    unitNama: 'IGD',
  });
  assert.deepEqual(mapSimrsPoliToKlpcmUnit('P001', 'Poli Umum'), {
    layanan: 'rajal',
    ruangId: 'poli-umum',
    unitNama: 'Poli Umum',
  });
  assert.equal(mapSimrsPoliToKlpcmUnit('P006', 'Laboratorium'), null);
  assert.equal(mapSimrsPoliToKlpcmUnit('U0024', 'Radiologi'), null);

  assert.deepEqual(
    resolveSimrsDoctorForKlpcm('D00163', 'dr. Hijrah', RSUD_DOCTORS_MASTER),
    {
      dpjpId: 'doc-hijrah',
      namaDokter: 'dr. Hijrah Saputra WR, Sp.PD',
    }
  );
  assert.deepEqual(
    resolveSimrsDoctorForKlpcm('DU001', 'dr. Andi Pratama', RSUD_DOCTORS_MASTER),
    {
      dpjpId: 'simrs-doc-du001',
      namaDokter: 'dr. Andi Pratama',
    }
  );

  const recPrevMonth: MedicalRecordFile = {
    id: 'simrs-prev-month',
    noRM: '111000',
    namaPasien: 'Pasien Bulan Lalu',
    usia: 40,
    jenisKelamin: 'L',
    layanan: 'rajal',
    ruangId: 'poli-umum',
    dpjpId: 'simrs-doc-du001',
    tglMasuk: '2026-11-15',
    tglPulang: '2026-11-15',
    tglKembaliRM: '2026-11-15',
    diagnosaKode: 'J00',
    diagnosaNama: 'ISPA',
    checklist: createDefaultChecklist(),
    status: 'belum_lengkap',
    petugasAssembling: 'Siti Hindun, S.Tr',
    catatanTambahan: [],
    updatedAt: '2026-11-15T10:00:00Z',
    simrsNoRawat: '2026/11/15/000001',
  };

  const incomingDec: MedicalRecordFile = {
    ...recPrevMonth,
    id: 'simrs-dec-deleted',
    tglMasuk: '2026-12-06',
    tglPulang: '2026-12-06',
    simrsNoRawat: '2026/12/06/000099',
  };

  const mergedWindow = mergeSimrsAssemblingRecords([recPrevMonth], [incomingDec], {
    windowStart: '2026-12-01',
    windowEnd: '2026-12-06',
    deletedNoRawat: ['2026/12/06/000099'],
  });
  assert.equal(mergedWindow.length, 1);
  assert.equal(mergedWindow[0].id, 'simrs-prev-month');
});

test('mergeSimrsVisitReports protects manual row edits while accepting untouched SIMRS updates', () => {
  const existing = createEmptyVisitReportsState(new Date(2026, 11, 6));
  existing.kunjunganRows = existing.kunjunganRows.map((r) =>
    r.id === 'vj-1' ? { ...r, bpjs: 99, lakiLaki: 50, perempuan: 49 } : r
  );
  existing.kotaLuarKotaRows = existing.kotaLuarKotaRows.map((r) =>
    r.id === 'klk-12' ? { ...r, dalamKotaL: 88 } : r
  );

  const incoming = createEmptyVisitReportsState(new Date(2026, 11, 6));
  incoming.kunjunganRows = incoming.kunjunganRows.map((r) =>
    r.id === 'vj-1'
      ? { ...r, bpjs: 12 }
      : r.id === 'vj-2'
      ? { ...r, bpjs: 45, lakiLaki: 20, perempuan: 25 }
      : r
  );
  incoming.kotaLuarKotaRows = incoming.kotaLuarKotaRows.map((r) =>
    r.id === 'klk-12'
      ? { ...r, dalamKotaL: 5 }
      : r.id === 'klk-11'
      ? { ...r, luarKotaP: 17 }
      : r
  );

  const merged = mergeSimrsVisitReports(existing, incoming, {
    manualVisitReportRowKeys: ['DESEMBER 2026::vj-1'],
    manualCityVisitKeys: ['2026::klk-12'],
  });

  assert.equal(merged.kunjunganRows.find((r) => r.id === 'vj-1')?.bpjs, 99);
  assert.equal(merged.kunjunganRows.find((r) => r.id === 'vj-2')?.bpjs, 45);
  assert.equal(merged.kotaLuarKotaRows.find((r) => r.id === 'klk-12')?.dalamKotaL, 88);
  assert.equal(merged.kotaLuarKotaRows.find((r) => r.id === 'klk-11')?.luarKotaP, 17);
});

test('pullVisitReportsFromSimrs uses MIN(tgl_masuk) for Ranap Masuk and filters Kota/Luar Kota to Ralan only', async () => {
  const executedSql: string[] = [];
  const mockConn = {
    query: async (sql: string) => {
      executedSql.push(sql);
      if (sql.includes('FROM reg_periksa rp') && sql.includes('GROUP BY rp.kd_poli')) {
        return [
          [
            {
              kd_poli: 'IGDK',
              nm_poli: 'IGD',
              kd_pj: 'BPJ',
              png_jawab: 'BPJS',
              jk: 'L',
              stts_daftar: 'Baru',
              cnt: 12,
            },
          ],
          [],
        ];
      }
      if (sql.includes('MIN(ki.tgl_masuk)')) {
        return [
          [
            {
              kd_pj: 'BPJ',
              png_jawab: 'BPJS',
              jk: 'P',
              stts_daftar: 'Lama',
              cnt: 5,
            },
          ],
          [],
        ];
      }
      if (sql.includes("stts_pulang != 'Pindah Kamar'")) {
        return [
          [
            {
              kd_pj: 'A02',
              png_jawab: 'TUNAI',
              jk: 'L',
              stts_daftar: 'Lama',
              cnt: 3,
            },
          ],
          [],
        ];
      }
      if (sql.includes('MONTH(rp.tgl_registrasi)')) {
        return [
          [
            {
              bulan_num: 11,
              jk: 'L',
              nm_kab: 'KOTA SUKABUMI',
              alamat: 'Sukabumi',
              cnt: 7,
            },
            {
              bulan_num: 11,
              jk: 'P',
              nm_kab: 'KABUPATEN SUKABUMI',
              alamat: 'Cisaat',
              cnt: 5,
            },
          ],
          [],
        ];
      }
      return [[], []];
    },
  };

  const result = await pullVisitReportsFromSimrs(
    mockConn as never,
    11,
    2026,
    2026
  );

  assert.equal(executedSql.length, 4);
  assert.match(executedSql[0], /rp\.status_lanjut = 'Ralan'/);
  assert.match(executedSql[1], /MIN\(ki\.tgl_masuk\)\s+AS first_tgl_masuk/);
  assert.match(executedSql[3], /rp\.status_lanjut = 'Ralan'/);

  assert.equal(result.kunjunganBulanLabel, 'NOVEMBER 2026');
  assert.equal(result.kunjunganRows.find((r) => r.id === 'vj-15')?.bpjs, 12);
  assert.equal(result.kunjunganRows.find((r) => r.id === 'vi-1')?.bpjs, 5);
  assert.equal(result.kunjunganRows.find((r) => r.id === 'vi-2')?.tunai, 3);
  assert.equal(result.kotaLuarKotaRows[10].dalamKotaL, 7);
  assert.equal(result.kotaLuarKotaRows[10].luarKotaP, 5);
});

test('Option B RL 3.1 splits SIMRS bangsal into Non Intensif, ICU, NICU, PICU, and Intensif lainnya (HCU)', () => {
  assert.equal(mapSimrsBangsalToRl31Category('B0010', 'AISYAH 1'), 'non_intensif');
  assert.equal(mapSimrsBangsalToRl31Category('B0012', 'PERINATOLOGI'), 'non_intensif');
  assert.equal(mapSimrsBangsalToRl31Category('B0109', 'USMAN 12 (ISOLASI)'), 'non_intensif');
  assert.equal(mapSimrsBangsalToRl31Category('B0098', 'USMAN 1'), 'non_intensif');
  assert.equal(mapSimrsBangsalToRl31Category('B0093', 'ICU Tanpa Ventilator'), 'icu');
  assert.equal(mapSimrsBangsalToRl31Category('B0092', 'ICU Dengan Ventilator'), 'icu');
  assert.equal(mapSimrsBangsalToRl31Category('B0999', 'NICU LEVEL 3'), 'nicu');
  assert.equal(mapSimrsBangsalToRl31Category('B0094', 'PICU Dengan Ventilator'), 'picu');
  assert.equal(mapSimrsBangsalToRl31Category('B0095', 'HCU Tanpa Ventilator'), 'intensif_lainnya');
  assert.equal(mapSimrsBangsalToRl31Category('B0103', 'USMAN 6 (HCU)'), 'intensif_lainnya');
  assert.equal(mapSimrsBangsalToRl31Category('B0001', 'RUANG LAMA TIDAK AKTIF'), null);

  const report = buildRl31ReportFromSimrsRows(
    [
      // Non Intensif stay: 2026-11-01 to 2026-11-04 (pulang sehat, lama 3)
      {
        no_rawat: '2026/11/01/000001',
        kd_kamar: 'K1',
        kd_bangsal: 'B0098',
        nm_bangsal: 'USMAN 1',
        tgl_masuk: '2026-11-01',
        jam_masuk: '08:00:00',
        tgl_keluar: '2026-11-04',
        jam_keluar: '10:00:00',
        lama: 3,
        stts_pulang: 'Sehat',
        first_masuk_dt: '2026-11-01 08:00:00',
        is_pindahan: 0,
        has_rujuk: 0,
        has_mati: 0,
      },
      // Intensif lainnya (USMAN 6 HCU): 2026-11-02 to 2026-11-05 (meninggal >= 48j)
      {
        no_rawat: '2026/11/02/000002',
        kd_kamar: 'K6',
        kd_bangsal: 'B0103',
        nm_bangsal: 'USMAN 6 (HCU)',
        tgl_masuk: '2026-11-02',
        jam_masuk: '08:00:00',
        tgl_keluar: '2026-11-05',
        jam_keluar: '12:00:00',
        lama: 3,
        stts_pulang: 'Meninggal',
        first_masuk_dt: '2026-11-02 08:00:00',
        is_pindahan: 0,
        has_rujuk: 0,
        has_mati: 1,
      },
      // PICU same-day admit & discharge: 2026-11-03 to 2026-11-03 (same day HP=1, lama=1)
      {
        no_rawat: '2026/11/03/000003',
        kd_kamar: 'KP1',
        kd_bangsal: 'B0094',
        nm_bangsal: 'PICU Dengan Ventilator',
        tgl_masuk: '2026-11-03',
        jam_masuk: '09:00:00',
        tgl_keluar: '2026-11-03',
        jam_keluar: '18:00:00',
        lama: 1,
        stts_pulang: 'Membaik',
        first_masuk_dt: '2026-11-03 09:00:00',
        is_pindahan: 0,
        has_rujuk: 0,
        has_mati: 0,
      },
    ],
    [
      { kd_bangsal: 'B0098', nm_bangsal: 'USMAN 1', total_tt: 10 },
      { kd_bangsal: 'B0012', nm_bangsal: 'PERINATOLOGI', total_tt: 1 },
      { kd_bangsal: 'B0120', nm_bangsal: 'PERINATALOGI II', total_tt: 1 },
      { kd_bangsal: 'B0093', nm_bangsal: 'ICU Tanpa Ventilator', total_tt: 3 },
      { kd_bangsal: 'B0094', nm_bangsal: 'PICU Dengan Ventilator', total_tt: 1 },
      { kd_bangsal: 'B0103', nm_bangsal: 'USMAN 6 (HCU)', total_tt: 2 },
    ],
    { type: 'bulanan', year: 2026, month: 11, quarter: 4, semester: 2 },
    '2026-11-30'
  );

  // Perinatologi + Perinatologi II is capped to official SK 1 TT -> 10 + 1 + 3 + 1 + 2 = 17 TT
  assert.equal(report.totalTT, 17);
  const nonInt = report.rows.find((r) => r.category === 'non_intensif')!;
  const icu = report.rows.find((r) => r.category === 'icu')!;
  const nicu = report.rows.find((r) => r.category === 'nicu')!;
  const picu = report.rows.find((r) => r.category === 'picu')!;
  const hcu = report.rows.find((r) => r.category === 'intensif_lainnya')!;

  // Standar sensus harian (SHRI / RL 3.2): Nov 1, 2, 3 (malam) = 3 HP, LD = 4 - 1 = 3
  assert.equal(nonInt.hariPerawatan, 3);
  assert.equal(nonInt.lamaDirawat, 3);
  assert.equal(nonInt.keluarHidupDanMati, 1);
  assert.equal(nonInt.ndr, 0);

  assert.equal(icu.jumlahTT, 3);
  assert.equal(icu.bor, null); // No stays in ICU in this test

  assert.equal(nicu.jumlahTT, 0);
  assert.equal(nicu.bor, null);

  assert.equal(picu.jumlahTT, 1);
  assert.equal(picu.hariPerawatan, 1); // Same-day admit+discharge: counted once as 1 HP
  assert.equal(picu.keluarHidupDanMati, 1);
  assert.equal(picu.lamaDirawat, 0); // Juknis RL 3.2 no. 14: tgl keluar - tgl masuk = 0
  assert.equal(picu.alos, 0);

  assert.equal(hcu.jumlahTT, 2);
  assert.equal(hcu.hariPerawatan, 3); // Nov 2, 3, 4 (malam) = 3 HP
  assert.equal(hcu.lamaDirawat, 3); // 5 - 2 = 3
  assert.equal(hcu.matiLebih48, 1);
  assert.equal(hcu.ndr, 1000); // 1/1 * 1000‰
  assert.equal(hcu.gdr, 1000); // 1/1 * 1000‰

  // Only 3 categories had activity (Non Intensif, PICU, Intensif lainnya)
  assert.equal(report.average.filledCounts.bor, 3);
  assert.equal(report.average.filledCounts.ndr, 3);
  assert.equal(report.average.ndr, 333.33); // (0 + 0 + 1000) / 3
});

test('SMF census mapping and buildSmfReportFromSimrsRows aggregate Penyakit Dalam, Bedah, Saraf, Anak, Obgyn, and Umum', () => {
  assert.equal(mapSimrsSpecialistToSmfId('S0004', 'Dokter Spesialis Penyakit Dala', 'dr. Hijrah'), 'penyakit_dalam');
  assert.equal(mapSimrsSpecialistToSmfId('S0012', 'Dokter Spesialis Bedah', 'dr. Ferry'), 'bedah');
  assert.equal(mapSimrsSpecialistToSmfId('S0015', 'Dokter Spesialis Saraf', 'dr. Haris'), 'saraf');
  assert.equal(mapSimrsSpecialistToSmfId('S0003', 'Dokter Spesialis Anak', 'dr. Dhyniek'), 'anak');
  assert.equal(mapSimrsSpecialistToSmfId('S0005', 'Dokter Spesialis Obgyn', 'dr. Billy'), 'obgyn');
  assert.equal(mapSimrsSpecialistToSmfId('S0001', 'Dokter Umum', 'dr. Nurul Iman'), 'umum_lainnya');

  const dpjpMap = new Map([
    ['2026/11/01/000001', { smfId: 'penyakit_dalam' as const, doctorName: 'dr. Hijrah Saputra WR Sp.PD' }],
    ['2026/11/02/000002', { smfId: 'bedah' as const, doctorName: 'dr. Ferry Sudarsono Sp.B' }],
    ['2026/11/03/000003', { smfId: 'anak' as const, doctorName: 'dr. Dhyniek Nurul F.L.A.Sp.A' }],
  ]);

  const smfReport = buildSmfReportFromSimrsRows(
    [
      // Multi-room episode (Fatimah -> ICU) under Penyakit Dalam: 2 days + 2 days = 4 LD, died >=48h
      {
        no_rawat: '2026/11/01/000001',
        kd_kamar: 'K1',
        kd_bangsal: 'B0005',
        nm_bangsal: 'FATIMAH 1',
        tgl_masuk: '2026-11-01',
        jam_masuk: '08:00:00',
        tgl_keluar: '2026-11-03',
        jam_keluar: '09:00:00',
        lama: 2,
        stts_pulang: 'Pindah Kamar',
        first_masuk_dt: '2026-11-01 08:00:00',
        is_pindahan: 0,
        has_rujuk: 0,
        has_mati: 0,
      },
      {
        no_rawat: '2026/11/01/000001',
        kd_kamar: 'KICU',
        kd_bangsal: 'B0092',
        nm_bangsal: 'ICU Dengan Ventilator',
        tgl_masuk: '2026-11-03',
        jam_masuk: '09:10:00',
        tgl_keluar: '2026-11-05',
        jam_keluar: '11:00:00',
        lama: 2,
        stts_pulang: 'Meninggal',
        first_masuk_dt: '2026-11-01 08:00:00',
        is_pindahan: 1,
        has_rujuk: 0,
        has_mati: 1,
      },
      // Bedah alive discharge (3 days)
      {
        no_rawat: '2026/11/02/000002',
        kd_kamar: 'K2',
        kd_bangsal: 'B0080',
        nm_bangsal: 'FATIMAH 2',
        tgl_masuk: '2026-11-02',
        jam_masuk: '10:00:00',
        tgl_keluar: '2026-11-05',
        jam_keluar: '10:00:00',
        lama: 3,
        stts_pulang: 'Sehat',
        first_masuk_dt: '2026-11-02 10:00:00',
        is_pindahan: 0,
        has_rujuk: 0,
        has_mati: 0,
      },
      // Anak still admitted through Nov 30 (started Nov 29 -> 2 HP, sisa = 1)
      {
        no_rawat: '2026/11/03/000003',
        kd_kamar: 'KA1',
        kd_bangsal: 'B0010',
        nm_bangsal: 'AISYAH 1',
        tgl_masuk: '2026-11-29',
        jam_masuk: '10:00:00',
        tgl_keluar: '0000-00-00',
        jam_keluar: '00:00:00',
        lama: 0,
        stts_pulang: '-',
        first_masuk_dt: '2026-11-29 10:00:00',
        is_pindahan: 0,
        has_rujuk: 0,
        has_mati: 0,
      },
    ],
    dpjpMap,
    { type: 'bulanan', year: 2026, month: 11, quarter: 4, semester: 2 },
    '2026-11-30'
  );

  assert.equal(smfReport.rows.length, 6);
  const pd = smfReport.rows.find((r) => r.smfId === 'penyakit_dalam')!;
  const bedah = smfReport.rows.find((r) => r.smfId === 'bedah')!;
  const anak = smfReport.rows.find((r) => r.smfId === 'anak')!;

  assert.equal(pd.pasienMasuk, 1);
  assert.equal(pd.matiLebih48, 1);
  // Multi-room Fatimah (Nov 1..3 transfer) + ICU (Nov 3..5 death): nights Nov 1, 2, 3, 4 = 4 HP
  assert.equal(pd.hariPerawatan, 4);
  assert.equal(pd.lamaDirawat, 4); // 2026-11-05 - 2026-11-01 = 4 hari
  assert.equal(pd.alos, 4);
  assert.equal(pd.ndr, 1000);
  assert.equal(pd.gdr, 1000);

  assert.equal(bedah.keluarHidup, 1);
  // Nov 2, 3, 4 (malam) = 3 HP, LD = 5 - 2 = 3
  assert.equal(bedah.hariPerawatan, 3);
  assert.equal(bedah.lamaDirawat, 3);
  assert.equal(bedah.alos, 3);
  assert.equal(bedah.ndr, 0);

  assert.equal(anak.pasienMasuk, 1);
  assert.equal(anak.pasienSisa, 1);
  assert.equal(anak.hariPerawatan, 2); // Nov 29, 30
  assert.equal(anak.alos, null);

  assert.equal(smfReport.totals.pasienMasuk, 3);
  assert.equal(smfReport.totals.keluarHidupDanMati, 2);
  assert.equal(smfReport.totals.pasienSisa, 1);
  assert.equal(smfReport.totals.hariPerawatan, 9); // 4 + 3 + 2
  assert.equal(smfReport.totals.ndr, 500); // 1 / 2 * 1000‰
  assert.equal(smfReport.totals.gdr, 500);
});

test('buildLiveBedOccupancyFromSimrsRows deduplicates no_rawat, merges reporting wards, and enforces 53 TT', () => {
  const payload = buildLiveBedOccupancyFromSimrsRows(
    [
      {
        no_rawat: '2026/12/21/000001',
        kd_kamar: 'A1',
        kd_bangsal: 'B0010',
        nm_bangsal: 'AISYAH 1',
        umurdaftar: 5,
        sttsumur: 'Th',
        tgl_lahir: null,
        tgl_masuk: '2026-12-20',
      },
      // Duplicate active row for the same no_rawat should not double count
      {
        no_rawat: '2026/12/21/000001',
        kd_kamar: 'A2',
        kd_bangsal: 'B0078',
        nm_bangsal: 'AISYAH 2',
        umurdaftar: 5,
        sttsumur: 'Th',
        tgl_lahir: null,
        tgl_masuk: '2026-12-19',
      },
      {
        no_rawat: '2026/12/21/000002',
        kd_kamar: 'U1',
        kd_bangsal: 'B0104',
        nm_bangsal: 'USMAN 7',
        umurdaftar: 40,
        sttsumur: 'Th',
        tgl_lahir: null,
        tgl_masuk: '2026-12-20',
      },
      {
        no_rawat: '2026/12/21/000003',
        kd_kamar: 'UI1',
        kd_bangsal: 'B0109',
        nm_bangsal: 'USMAN 12 (ISOLASI)',
        umurdaftar: 55,
        sttsumur: 'Th',
        tgl_lahir: null,
        tgl_masuk: '2026-12-20',
      },
      {
        no_rawat: '2026/12/21/000004',
        kd_kamar: 'ICU1',
        kd_bangsal: 'B0092',
        nm_bangsal: 'ICU Dengan Ventilator',
        umurdaftar: 62,
        sttsumur: 'Th',
        tgl_lahir: null,
        tgl_masuk: '2026-12-21',
      },
      {
        no_rawat: '2026/12/21/000005',
        kd_kamar: 'PERI1',
        kd_bangsal: 'B0012',
        nm_bangsal: 'PERINATOLOGI',
        umurdaftar: 2,
        sttsumur: 'Hr',
        tgl_lahir: null,
        tgl_masuk: '2026-12-21',
      },
      // Legacy ignored ward should not affect count
      {
        no_rawat: '2026/12/21/000006',
        kd_kamar: 'H1',
        kd_bangsal: 'B0001',
        nm_bangsal: 'HAFSAH',
        umurdaftar: 30,
        sttsumur: 'Th',
        tgl_lahir: null,
        tgl_masuk: '2026-12-21',
      },
    ],
    RSUD_WARDS_MASTER,
    '2026-12-21T10:00:00.000Z',
    { kamarStatusIsiTotal: 5, todayIso: '2026-12-21' }
  );

  assert.equal(payload.totalTT, 53);
  assert.equal(payload.totalTerisi, 5);
  assert.equal(payload.source, 'simrs');
  assert.equal(payload.kamarStatusIsiTotal, 5);

  const aisyah = payload.rows.find((r) => r.wardId === 'ranap-aisyah')!;
  const usman = payload.rows.find((r) => r.wardId === 'ranap-usman')!;
  const peri = payload.rows.find((r) => r.wardId === 'ranap-khadijah-bayi')!;
  const icu = payload.rows.find((r) => r.wardId === 'ranap-icu')!;

  assert.equal(aisyah.terisi, 1);
  assert.equal(aisyah.kapasitasTT, 14);
  assert.equal(usman.terisi, 2); // Usman non-isolasi + Usman isolasi merged
  assert.equal(usman.kapasitasTT, 16);
  assert.equal(peri.kapasitasTT, 1);
  assert.equal(peri.terisi, 1);
  assert.equal(peri.occupancyPct, 100);
  assert.equal(icu.terisi, 1);
  assert.equal(icu.kapasitasTT, 6);
});

test('reconcileSyncedCensusSheets clears stale SIMRS sheets, keeps manual rows, and keeps zeroed today sheet', () => {
  const makeEntry = (sheet: DailyCensusSheet) =>
    syncSheetToDailyCensusEntry(sheet, 'SIMRS Test');

  const staleHistorical: DailyCensusSheet = {
    id: 'sheet-stale-hist',
    tanggal: '2026-12-18',
    ruangId: 'ranap-khadijah-dewasa',
    pasienSebelumnyaL: 0,
    pasienSebelumnyaP: 1,
    tempatTidurTersedia: 4,
    simrsSyncedAt: '2026-12-18T05:00:00.000Z',
    masuk: [],
    keluar: [],
    pindahan: [],
    dipindahkan: [],
    meninggalKurang48: [],
    meninggalLebih48: [],
  };
  const staleToday: DailyCensusSheet = {
    id: 'sheet-stale-today',
    tanggal: '2026-12-21',
    ruangId: 'ranap-khadijah-dewasa',
    pasienSebelumnyaL: 0,
    pasienSebelumnyaP: 1,
    tempatTidurTersedia: 4,
    simrsSyncedAt: '2026-12-21T00:39:28.466Z',
    masuk: [],
    keluar: [],
    pindahan: [],
    dipindahkan: [],
    meninggalKurang48: [],
    meninggalLebih48: [],
  };
  const mixedManualAndSimrs: DailyCensusSheet = {
    id: 'sheet-mixed',
    tanggal: '2026-12-19',
    ruangId: 'ranap-fatimah',
    pasienSebelumnyaL: 0,
    pasienSebelumnyaP: 0,
    tempatTidurTersedia: 12,
    simrsSyncedAt: '2026-12-19T05:00:00.000Z',
    masuk: [
      {
        id: 'manual-1',
        noRM: '999999',
        namaPasien: 'PASIEN MANUAL',
        kelas: '1',
        jenisKelamin: 'P',
        umur: 30,
      },
      {
        id: 'simrs-1',
        noRM: '111111',
        namaPasien: 'PASIEN SIMRS BATAL',
        kelas: '1',
        jenisKelamin: 'P',
        umur: 25,
        simrsNoRawat: '2026/12/19/000999',
        simrsSynced: true,
      },
    ],
    keluar: [],
    pindahan: [],
    dipindahkan: [],
    meninggalKurang48: [],
    meninggalLebih48: [],
  };
  const pureManualSheet: DailyCensusSheet = {
    id: 'sheet-pure-manual',
    tanggal: '2026-12-17',
    ruangId: 'ranap-aisyah',
    pasienSebelumnyaL: 1,
    pasienSebelumnyaP: 0,
    tempatTidurTersedia: 14,
    masuk: [
      {
        id: 'pure-m-1',
        noRM: '888888',
        namaPasien: 'MURNI MANUAL',
        kelas: '2',
        jenisKelamin: 'L',
        umur: 10,
      },
    ],
    keluar: [],
    pindahan: [],
    dipindahkan: [],
    meninggalKurang48: [],
    meninggalLebih48: [],
  };

  const result = reconcileSyncedCensusSheets({
    existingSheets: [
      staleHistorical,
      staleToday,
      mixedManualAndSimrs,
      pureManualSheet,
    ],
    existingCensus: [
      makeEntry(staleHistorical),
      makeEntry(staleToday),
      makeEntry(mixedManualAndSimrs),
      makeEntry(pureManualSheet),
    ],
    incomingSheets: [],
    coveredRanges: [{ startDate: '2026-12-01', endDate: '2026-12-21' }],
    todayIso: '2026-12-21',
    syncedAtIso: '2026-12-21T12:00:00.000Z',
    buildEntry: makeEntry,
  });

  // Historical stale SIMRS-only sheet is removed
  assert.ok(result.clearedKeys.includes('ranap-khadijah-dewasa::2026-12-18'));
  assert.ok(
    !result.censusSheets.some(
      (s) => s.ruangId === 'ranap-khadijah-dewasa' && s.tanggal === '2026-12-18'
    )
  );
  // Today stale sheet is kept zeroed so Dashboard displays 0 instead of falling back
  const keptToday = result.censusSheets.find(
    (s) => s.ruangId === 'ranap-khadijah-dewasa' && s.tanggal === '2026-12-21'
  )!;
  assert.equal(keptToday.pasienSebelumnyaP, 0);
  assert.equal(keptToday.simrsSyncedAt, '2026-12-21T12:00:00.000Z');
  // Mixed sheet drops cancelled SIMRS row while preserving manual row
  const keptMixed = result.censusSheets.find(
    (s) => s.ruangId === 'ranap-fatimah' && s.tanggal === '2026-12-19'
  )!;
  assert.equal(keptMixed.masuk.length, 1);
  assert.equal(keptMixed.masuk[0].id, 'manual-1');
  // Purely manual sheet is untouched
  const keptPureManual = result.censusSheets.find(
    (s) => s.ruangId === 'ranap-aisyah' && s.tanggal === '2026-12-17'
  )!;
  assert.equal(keptPureManual.pasienSebelumnyaL, 1);
  assert.equal(keptPureManual.masuk.length, 1);
});

test('pullDailyCensusSheetsFromSimrs emits keluar when tgl_keluar is set with blank/dash stts_pulang so continuity holds', async () => {
  const mockConn = {
    query: async () => [
      [
        {
          no_rawat: '2026/12/19/000002',
          kd_kamar: 'K202',
          tgl_masuk: '2026-12-19',
          jam_masuk: '08:00:00',
          tgl_keluar: '2026-12-20',
          jam_keluar: '11:00:00',
          lama: 1,
          stts_pulang: '-',
          diagnosa_awal: 'OBS FEBRIS',
          diagnosa_akhir: '',
          no_rkm_medis: '173675',
          kd_pj: 'BPJ',
          umurdaftar: 28,
          sttsumur: 'Th',
          nm_pasien: 'ADITA MARGARETA HARYANI',
          jk: 'P',
          tgl_lahir: '1998-01-01',
          kd_bangsal: 'B0070',
          kamar_kelas: 'Kelas 1',
          nm_bangsal: 'KHADIJAH 1',
          png_jawab: 'BPJS',
          sep_klsrawat: '1',
          icd_diag: '',
          first_masuk_dt: '2026-12-19 08:00:00',
          is_pindahan: 0,
          has_rujuk: 0,
          has_mati: 0,
        },
      ],
    ],
  } as unknown as Parameters<typeof pullDailyCensusSheetsFromSimrs>[0];

  const dec20 = await pullDailyCensusSheetsFromSimrs(mockConn, '2026-12-20');
  const khadijah20 = dec20.find((s) => s.ruangId === 'ranap-khadijah-dewasa')!;
  assert.equal(khadijah20.pasienSebelumnyaP, 1);
  assert.equal(khadijah20.keluar.length, 1);
  assert.equal(khadijah20.keluar[0].los, 1);
  assert.equal(khadijah20.keluar[0].caraPulang, '');

  const dec21 = await pullDailyCensusSheetsFromSimrs(mockConn, '2026-12-21');
  const khadijah21 = dec21.find((s) => s.ruangId === 'ranap-khadijah-dewasa')!;
  assert.equal(khadijah21.pasienSebelumnyaP, 0);
});
