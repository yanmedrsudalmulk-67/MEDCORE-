import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateCensusReport,
  aggregateKlpcmByDoctor,
  aggregateKlpcmByTupoksi,
  aggregateKlpcmByUnit,
  aggregateTopDiagnoses,
  aggregateWardQuality,
  buildCsvContent,
  calculateAssemblingKPIs,
  calculateCensusRowMetrics,
  calculateCensusSheetSummary,
  calculateChecklistSummary,
  calculateCityVisitRowTotal,
  calculateCityVisitTotals,
  calculateDashboardMonthlyTrend,
  calculateDashboardPeriodServiceSnapshot,
  calculateDashboardPeriodicTrend,
  calculateHospitalIndicators,
  calculateLOS,
  calculateMonthlyTimelinessTrend,
  calculateOutpatientExpeditionRecap,
  calculateRajalTotals,
  calculateReturnDays,
  calculateReturnSpeedSeries,
  calculateTodayHospitalSnapshot,
  calculateTopDiseasesFromLocalRecords,
  calculateVisitReportRowTotal,
  calculateWardOccupancySnapshot,
  clampKlpcmDateRange,
  computeKlpcmCardsStats,
  deriveRecordStatus,
  evaluateBarberJohnsonEfficiency,
  filterCensusByDateRange,
  filterCensusByPeriod,
  filterRecordsByDateRange,
  filterRecordsByPeriod,
  formatIdDecimal,
  formatPeriodKey,
  formatPeriodLabel,
  formatRealtimeIndonesianDateTime,
  getAvailablePeriodKeys,
  getCensusReportPeriodMeta,
  getLocalCurrentMonthYear,
  getLocalDateTimeSql,
  getLocalTodayIso,
  isReturnOnTime,
  isSirsRlExcludedIcd3,
  normalizeSirsIcd3Code,
  summarizeRmeServiceOption1,
} from './rm-calculations';
import { normalizeCachedRmePayload } from './simrs-cache';
import {
  INITIAL_MEDIKA_STATE,
  RSUD_DOCTORS_MASTER,
  RSUD_WARDS_MASTER,
  createDefaultChecklist,
  createKlpcmChecklist,
} from './rm-seed';
import { TEST_MEDIKA_FIXTURE } from './rm-test-fixtures';
import type { MedicalRecordFile, RmePatientAuditRow } from './rm-types';

test('return timeliness checks <= 2 days (2x24 jam) accurately', () => {
  assert.equal(calculateReturnDays('2026-11-29', '2026-12-01'), 2);
  assert.equal(isReturnOnTime('2026-11-29', '2026-12-01'), true);
  assert.equal(calculateReturnDays('2026-11-28', '2026-12-01'), 3);
  assert.equal(isReturnOnTime('2026-11-28', '2026-12-01'), false);
});

test('inpatient LOS enforces minimum 1 day', () => {
  assert.equal(calculateLOS('2026-12-01', '2026-12-01'), 1);
  assert.equal(calculateLOS('2026-11-24', '2026-11-29'), 5);
});

test('checklist summary and derived status update accurately when items toggle', () => {
  const partial = createDefaultChecklist({
    resume_medis: true,
    asesmen_awal: true,
    cppt_ttd: false,
    informed_consent: false,
    ringkasan_masuk: true,
    asuhan_keperawatan: true,
  });
  const s1 = calculateChecklistSummary(partial);
  assert.equal(s1.completed, 4);
  assert.equal(s1.total, 6);
  assert.equal(s1.percentage, 67);
  assert.equal(s1.isAllComplete, false);
  assert.equal(deriveRecordStatus(partial, 'belum_lengkap'), 'belum_lengkap');
  assert.equal(deriveRecordStatus(partial, 'ke_dpjp'), 'ke_dpjp');

  const full = partial.map((i) => ({ ...i, completed: true }));
  const s2 = calculateChecklistSummary(full);
  assert.equal(s2.isAllComplete, true);
  assert.equal(s2.percentage, 100);
  assert.equal(deriveRecordStatus(full, 'belum_lengkap'), 'lengkap');
});

test('assembling KPIs aggregate seed dataset consistently', () => {
  const kpis = calculateAssemblingKPIs(TEST_MEDIKA_FIXTURE.records);
  assert.equal(kpis.totalRecords, 12);
  assert.equal(kpis.incompleteCount, 3);
  assert.equal(kpis.dpjpCount, 2);
  assert.equal(kpis.completeCount, 7);
  assert.equal(kpis.completenessRate, 58.3);
  assert.equal(kpis.klpcmRate, 41.7);
  assert.ok(kpis.onTimeRate > 80);
});

test('SHRI daily census row computes pasienAkhir, totalKeluar, and hariPerawatan', () => {
  const row = calculateCensusRowMetrics({
    id: 'test-1',
    tanggal: '2026-12-01',
    ruangId: 'ranap-aisyah-dewasa',
    pasienAwal: 20,
    pasienMasuk: 4,
    pasienPindahan: 1,
    pasienDipindahkan: 1,
    keluarHidup: 3,
    meninggalKurang48: 1,
    meninggalLebih48: 1,
    lamaDirawat: 30,
    petugasInput: 'Tester',
  });
  assert.equal(row.totalKeluar, 5);
  assert.equal(row.pasienAkhir, 19);
  assert.equal(row.hariPerawatan, 19);
});

test('Excel Sensus Harian Rawat Inap sheet summary matches exact REKAPITULASI formulas', () => {
  const sheet = TEST_MEDIKA_FIXTURE.censusSheets[0];
  const summary = calculateCensusSheetSummary(sheet);

  // PASIEN MASUK 24 JAM TERAKHIR totals
  assert.equal(summary.masukTotals.kelas1, 1);
  assert.equal(summary.masukTotals.kelas2, 1);
  assert.equal(summary.masukTotals.kelas3, 0);
  assert.equal(summary.masukTotals.nonKelas, 0);
  assert.equal(summary.masukTotals.umurL, 1);
  assert.equal(summary.masukTotals.umurP, 1);

  // PASIEN KELUAR 24 JAM TERAKHIR totals
  assert.equal(summary.keluarTotals.kelas1, 1);
  assert.equal(summary.keluarTotals.kelas2, 1);
  assert.equal(summary.keluarTotals.umurL, 1);
  assert.equal(summary.keluarTotals.umurP, 1);
  assert.equal(summary.keluarTotals.payB, 2);
  assert.equal(summary.keluarTotals.totalLos, 6);
  assert.equal(summary.keluarTotals.sembuh, 2);

  // REKAPITULASI 1..15
  assert.equal(summary.recap.sebelumnyaL, -4);
  assert.equal(summary.recap.sebelumnyaP, 3);
  assert.equal(summary.recap.masukL, 1);
  assert.equal(summary.recap.masukP, 1);
  assert.equal(summary.recap.jumlah123L, -3);
  assert.equal(summary.recap.jumlah123P, 4);
  assert.equal(summary.recap.totalLos, 6);
  assert.equal(summary.recap.jumlah678L, 1);
  assert.equal(summary.recap.jumlah678P, 1);
  assert.equal(summary.recap.jumlah678B, 2);
  assert.equal(summary.recap.sisaL, -4);
  assert.equal(summary.recap.sisaP, 3);
  assert.equal(summary.recap.kelas1, 2);
  assert.equal(summary.recap.kelas2, 2);
  assert.equal(summary.recap.kelas3, 0);
  assert.equal(summary.recap.nonKelas, 0);
  assert.equal(summary.recap.pulangSembuh, 2);
  assert.equal(summary.recap.ttTersedia, 4);
  assert.equal(summary.recap.ttTerisi, -1);
  assert.equal(summary.recap.ttKosong, 5);
});

test('hospital efficiency indicators follow Kemenkes RI formulas (BOR, AvLOS, TOI, BTO, NDR, GDR)', () => {
  const indicators = calculateHospitalIndicators(
    TEST_MEDIKA_FIXTURE.census,
    TEST_MEDIKA_FIXTURE.wards
  );
  assert.equal(indicators.totalTT, 126);
  assert.equal(indicators.periodDays, 2);
  // Seed census is balanced within Depkes RI ideal efficiency zone
  assert.ok(indicators.bor >= 70 && indicators.bor <= 80, `Expected BOR ~75%, got ${indicators.bor}`);
  assert.ok(indicators.avlos >= 6 && indicators.avlos <= 7, `Expected AvLOS ~6.5, got ${indicators.avlos}`);
  assert.ok(indicators.toi >= 1.5 && indicators.toi <= 3, `Expected TOI ~2.2, got ${indicators.toi}`);
  assert.equal(indicators.isIdealBarberJohnson, true);
  assert.ok(indicators.ndr >= 0 && indicators.gdr >= indicators.ndr);

  // Partial-day entry for 1 ward on a new date should NOT artificially halve hospital BOR
  const withPartialDay = calculateHospitalIndicators(
    [
      ...TEST_MEDIKA_FIXTURE.census,
      {
        id: 'shri-partial',
        tanggal: '2026-12-03',
        ruangId: 'ranap-aisyah-dewasa',
        pasienAwal: 19,
        pasienMasuk: 3,
        pasienPindahan: 0,
        pasienDipindahkan: 0,
        keluarHidup: 3,
        meninggalKurang48: 0,
        meninggalLebih48: 0,
        lamaDirawat: 19,
        petugasInput: 'Tester',
      },
    ],
    TEST_MEDIKA_FIXTURE.wards
  );
  assert.ok(
    withPartialDay.bor >= 72 && withPartialDay.bor <= 82,
    `Partial day should keep BOR ~76%, got ${withPartialDay.bor}`
  );
  assert.equal(withPartialDay.isIdealBarberJohnson, true);
});

test('Barber-Johnson efficiency evaluator flags out-of-range indicators', () => {
  const ideal = evaluateBarberJohnsonEfficiency({
    bor: 75,
    avlos: 6.5,
    toi: 2.1,
    btoAnnual: 44,
  });
  assert.equal(ideal.overallIdeal, true);

  const lowBor = evaluateBarberJohnsonEfficiency({
    bor: 48,
    avlos: 4.5,
    toi: 4.8,
    btoAnnual: 30,
  });
  assert.equal(lowBor.overallIdeal, false);
  assert.equal(lowBor.borIdeal, false);
  assert.equal(lowBor.toiIdeal, false);
});

test('top diagnoses and ward quality aggregate correctly', () => {
  const top = aggregateTopDiagnoses(TEST_MEDIKA_FIXTURE.records, 5);
  assert.ok(top.length > 0 && top.length <= 5);
  assert.equal(top[0].count, 2);

  const wardRows = aggregateWardQuality(
    TEST_MEDIKA_FIXTURE.records,
    TEST_MEDIKA_FIXTURE.wards
  );
  assert.equal(wardRows.length, TEST_MEDIKA_FIXTURE.wards.length);
});

test('CSV export includes UTF-8 BOM and safely quotes commas and quotes', () => {
  const csv = buildCsvContent(
    ['No. RM', 'Catatan'],
    [['RM-100', 'Kurang "TTD", harap lengkapi']]
  );
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"Kurang ""TTD"", harap lengkapi"'));
});

test('outpatient expedition recap groups by poli, counts returns, and computes totals accurately', () => {
  const sampleRows = [
    { id: '1', tanggal: '2026-12-01', namaPoli: 'Poli Penyakit Dalam' as const, noRM: '01', namaPasien: 'A', jaminan: 'BPJS' as const, jamPenyediaanRM: '08:00', keterangan: '', pengembalian: true, petugasInput: 'Siti Hindun' },
    { id: '2', tanggal: '2026-12-01', namaPoli: 'Poli Penyakit Dalam' as const, noRM: '02', namaPasien: 'B', jaminan: 'BPJS' as const, jamPenyediaanRM: '08:05', keterangan: '', pengembalian: true, petugasInput: 'Siti Hindun' },
    { id: '3', tanggal: '2026-12-01', namaPoli: 'Poli Penyakit Dalam' as const, noRM: '03', namaPasien: 'C', jaminan: 'BPJS' as const, jamPenyediaanRM: '08:10', keterangan: 'DIRAWAT', pengembalian: false, petugasInput: 'Siti Hindun' },
    { id: '4', tanggal: '2026-12-01', namaPoli: 'Poli Anak' as const, noRM: '04', namaPasien: 'D', jaminan: 'Tunai' as const, jamPenyediaanRM: '08:15', keterangan: '', pengembalian: true, petugasInput: 'Siti Hindun' },
    { id: '5', tanggal: '2026-12-01', namaPoli: 'Poli Anak' as const, noRM: '05', namaPasien: 'E', jaminan: 'Tunai' as const, jamPenyediaanRM: '08:20', keterangan: '', pengembalian: true, petugasInput: 'Siti Hindun' },
    { id: '6', tanggal: '2026-12-01', namaPoli: 'Poli Umum' as const, noRM: '06', namaPasien: 'F', jaminan: 'KTP/KK' as const, jamPenyediaanRM: '08:25', keterangan: '', pengembalian: false, petugasInput: 'Siti Hindun' },
    { id: '7', tanggal: '2026-12-01', namaPoli: 'IGD' as const, noRM: '07', namaPasien: 'G', jaminan: 'Tunai' as const, jamPenyediaanRM: '04:15', keterangan: '', pengembalian: true, petugasInput: 'Siti Hindun' },
  ];

  const recap = calculateOutpatientExpeditionRecap(sampleRows);
  assert.equal(recap.items.length, 4);
  assert.deepEqual(recap.items[0], {
    namaPoli: 'Poli Penyakit Dalam',
    jumlah: 3,
    kembali: 2,
    belumKembali: 1,
  });
  assert.deepEqual(recap.items[1], {
    namaPoli: 'Poli Anak',
    jumlah: 2,
    kembali: 2,
    belumKembali: 0,
  });
  assert.deepEqual(recap.items[2], {
    namaPoli: 'Poli Umum',
    jumlah: 1,
    kembali: 0,
    belumKembali: 1,
  });
  assert.deepEqual(recap.items[3], {
    namaPoli: 'IGD',
    jumlah: 1,
    kembali: 1,
    belumKembali: 0,
  });
  assert.equal(recap.totalJumlah, 7);
  assert.equal(recap.totalKembali, 5);
  assert.equal(recap.totalBelumKembali, 2);

  // Also verify against seed expeditionRows
  const seedRecap = calculateOutpatientExpeditionRecap(TEST_MEDIKA_FIXTURE.expeditionRows);
  assert.equal(seedRecap.totalJumlah, TEST_MEDIKA_FIXTURE.expeditionRows.length);
  assert.equal(
    seedRecap.totalKembali + seedRecap.totalBelumKembali,
    seedRecap.totalJumlah
  );
});

test('dashboard period formatting and month-year filtering work accurately', () => {
  assert.equal(formatPeriodKey(2026, 11), '2026-11');
  assert.equal(formatPeriodKey(2026, 3), '2026-03');
  assert.equal(formatPeriodLabel(2026, 11), 'November 2026');
  assert.equal(formatPeriodLabel(2026, 12), 'Desember 2026');

  const novRecords = filterRecordsByPeriod(TEST_MEDIKA_FIXTURE.records, '2026-11');
  const decRecords = filterRecordsByPeriod(TEST_MEDIKA_FIXTURE.records, '2026-12');
  const emptyRecords = filterRecordsByPeriod(TEST_MEDIKA_FIXTURE.records, '2025-01');
  assert.equal(novRecords.length, 12);
  assert.equal(decRecords.length, 3);
  assert.equal(emptyRecords.length, 0);

  const decCensus = filterCensusByPeriod(TEST_MEDIKA_FIXTURE.census, '2026-12');
  const emptyCensus = filterCensusByPeriod(TEST_MEDIKA_FIXTURE.census, '2026-11');
  assert.equal(decCensus.length, TEST_MEDIKA_FIXTURE.census.length);
  assert.equal(emptyCensus.length, 0);

  const keys = getAvailablePeriodKeys(
    TEST_MEDIKA_FIXTURE.records,
    TEST_MEDIKA_FIXTURE.census
  );
  assert.ok(keys.includes('2026-12'));
  assert.ok(keys.includes('2026-11'));
});

test('census report period metadata computes exact days across bulanan, triwulan, semester, and tahunan', () => {
  const sep2026 = getCensusReportPeriodMeta({
    type: 'bulanan',
    year: 2026,
    month: 9,
    quarter: 3,
    semester: 2,
  });
  assert.equal(sep2026.startDate, '2026-09-01');
  assert.equal(sep2026.endDate, '2026-09-30');
  assert.equal(sep2026.periodDays, 30);
  assert.equal(sep2026.bannerLabel, 'BULAN : SEPTEMBER 2026');

  const febLeap = getCensusReportPeriodMeta({
    type: 'bulanan',
    year: 2028,
    month: 2,
    quarter: 1,
    semester: 1,
  });
  assert.equal(febLeap.periodDays, 29);

  const q4 = getCensusReportPeriodMeta({
    type: 'triwulan',
    year: 2026,
    month: 12,
    quarter: 4,
    semester: 2,
  });
  assert.equal(q4.startDate, '2026-10-01');
  assert.equal(q4.endDate, '2026-12-31');
  assert.equal(q4.periodDays, 92);
  assert.equal(q4.shortLabel, 'Triwulan IV 2026');

  const sem2 = getCensusReportPeriodMeta({
    type: 'semester',
    year: 2026,
    month: 12,
    quarter: 4,
    semester: 2,
  });
  assert.equal(sem2.startDate, '2026-07-01');
  assert.equal(sem2.endDate, '2026-12-31');
  assert.equal(sem2.periodDays, 184);

  const yr2026 = getCensusReportPeriodMeta({
    type: 'tahunan',
    year: 2026,
    month: 12,
    quarter: 4,
    semester: 2,
  });
  assert.equal(yr2026.periodDays, 365);
  assert.equal(yr2026.bannerLabel, 'TAHUN : 2026');
});

test('aggregateCensusReport matches exact 21-column hospital recap logic and BOR/LOS/TOI/BTO/NDR/GDR formulas', () => {
  // Synthetic 1-ward + ICU fixture mirroring the official September 2026 reference totals:
  // TT = 53, t = 30, HP = 1396, LD = 999, D = 448 (445 alive + 2 <48h + 1 >=48h)
  const wards = [
    { id: 'w-anak', nama: 'Ranap Aisyah Anak', kelas: 'Kelas III', jumlahTT: 48 },
    { id: 'w-icu', nama: 'ICU', kelas: 'Intensif', jumlahTT: 5 },
  ];
  const entries = [
    {
      id: 'e-1',
      tanggal: '2026-09-01',
      ruangId: 'w-anak',
      pasienAwal: 6,
      pasienMasuk: 1357 + 444 - 6, // leaves 1357 remaining -> HP = 1357
      pasienPindahan: 9,
      pasienDipindahkan: 9,
      keluarHidup: 444,
      meninggalKurang48: 0,
      meninggalLebih48: 0,
      lamaDirawat: 971,
      petugasInput: 'Tester',
    },
    {
      id: 'e-2',
      tanggal: '2026-09-01',
      ruangId: 'w-icu',
      pasienAwal: 0,
      pasienMasuk: 43, // 43 - 4 = 39 remaining -> HP = 39
      pasienPindahan: 3,
      pasienDipindahkan: 3,
      keluarHidup: 1,
      meninggalKurang48: 2,
      meninggalLebih48: 1,
      lamaDirawat: 28,
      petugasInput: 'Tester',
    },
  ];

  const report = aggregateCensusReport(entries, [], wards, {
    type: 'bulanan',
    year: 2026,
    month: 9,
    quarter: 3,
    semester: 2,
  });

  assert.equal(report.totalTT, 53);
  assert.equal(report.totals.hariPerawatan, 1396);
  assert.equal(report.totals.lamaDirawat, 999);
  assert.equal(report.totals.keluarHidupDanMati, 448);
  assert.equal(report.totals.pasienMati, 3);
  // Hospital total row MUST zero out internal inter-ward transfers
  assert.equal(report.totals.pasienPindahan, 0);
  assert.equal(report.totals.pasienDipindahkan, 0);
  // Col 15 === Col 16 + 17 + 18 + 19 + 20 invariant
  for (const row of report.rows) {
    assert.equal(
      row.hariPerawatan,
      row.kelasVip + row.kelas1 + row.kelas2 + row.kelas3 + row.nonKelas
    );
  }
  assert.equal(
    report.totals.hariPerawatan,
    report.totals.kelasVip +
      report.totals.kelas1 +
      report.totals.kelas2 +
      report.totals.kelas3 +
      report.totals.nonKelas
  );

  // Exact official hospital indicators for TT=53, t=30, HP=1396, LD=999, D=448, M48=1, MTotal=3
  assert.equal(report.indicators.bor, 87.8);
  assert.equal(report.indicators.los, 2.23);
  assert.equal(report.indicators.toi, 0.43);
  assert.equal(report.indicators.bto, 8.5);
  assert.equal(report.indicators.ndr, 0.22);
  assert.equal(report.indicators.gdr, 0.67);
  assert.equal(formatIdDecimal(report.indicators.bor, 1), '87,8');
  assert.equal(formatIdDecimal(report.indicators.los, 2), '2,23');
});

test('aggregateCensusReport automatically integrates detailed DailyCensusSheet gender deaths & same-day discharges', () => {
  const wards = [
    { id: 'ranap-icu', nama: 'ICU', kelas: 'Intensif', jumlahTT: 5 },
  ];
  const sheet = {
    id: 'sheet-ranap-icu-2026-12-05',
    tanggal: '2026-12-05',
    ruangId: 'ranap-icu',
    pasienSebelumnyaL: 2,
    pasienSebelumnyaP: 1,
    tempatTidurTersedia: 5,
    masuk: [
      { id: 'm1', noRM: 'RM-901', namaPasien: 'Tn. Budi', kelas: '1' as const, jenisKelamin: 'L' as const, umur: 50 },
      { id: 'm2', noRM: 'RM-902', namaPasien: 'Ny. Sari', kelas: '3' as const, jenisKelamin: 'P' as const, umur: 45 },
    ],
    keluar: [
      { id: 'k1', noRM: 'RM-901', namaPasien: 'Tn. Budi', kelas: '1' as const, jenisKelamin: 'L' as const, umur: 50, pembayaran: 'B' as const, los: 0, diagnosaKeluar: 'Observasi', caraPulang: 'SEMBUH' as const },
    ],
    pindahan: [],
    dipindahkan: [],
    meninggalKurang48: [
      { id: 'd1', noRM: 'RM-800', namaPasien: 'Ny. Ani', kelas: 'NON_KELAS' as const, jenisKelamin: 'P' as const, umur: 62, pembayaran: 'B' as const, diagnosaKeluar: 'Syok' },
    ],
    meninggalLebih48: [
      { id: 'd2', noRM: 'RM-799', namaPasien: 'Tn. Dedi', kelas: 'NON_KELAS' as const, jenisKelamin: 'L' as const, umur: 70, pembayaran: 'B' as const, diagnosaKeluar: 'Gagal Napas' },
    ],
  };

  const report = aggregateCensusReport([], [sheet], wards, {
    type: 'bulanan',
    year: 2026,
    month: 12,
    quarter: 4,
    semester: 2,
  });

  const icu = report.rows[0];
  assert.equal(icu.pasienAwal, 3);
  assert.equal(icu.pasienMasuk, 2);
  assert.equal(icu.pasienKeluarHidup, 1);
  assert.equal(icu.matiKurang48L, 0);
  assert.equal(icu.matiKurang48P, 1);
  assert.equal(icu.matiLebih48L, 1);
  assert.equal(icu.matiLebih48P, 0);
  assert.equal(icu.pasienMati, 2);
  assert.equal(icu.keluarHidupDanMati, 3);
  assert.equal(icu.masukKeluarHariSama, 1);
  // Sisa = 3 + 2 - 3 = 2; HP = sisa (2) + sameDay (1) = 3
  assert.equal(icu.pasienSisa, 2);
  assert.equal(icu.hariPerawatan, 3);
  assert.equal(
    icu.hariPerawatan,
    icu.kelasVip + icu.kelas1 + icu.kelas2 + icu.kelas3 + icu.nonKelas
  );
});

test('Ranap Usman group keeps 2 Sensus Harian sheets while reporting views merge Aisyah & Usman', async () => {
  const { CENSUS_WARD_GROUPS, getCensusSheetLabel } = await import('./rm-types');
  const usmanGroup = CENSUS_WARD_GROUPS.find((g) => g.id === 'group-usman');
  assert.ok(usmanGroup);
  assert.equal(usmanGroup.sheets.length, 2);
  assert.deepEqual(
    usmanGroup.sheets.map((s) => ({ id: s.id, label: s.label })),
    [
      { id: 'ranap-usman', label: 'Ranap Usman' },
      { id: 'ranap-usman-isolasi', label: 'Ranap Usman Isolasi' },
    ]
  );
  assert.equal(getCensusSheetLabel('ranap-usman'), 'Ranap Usman');
  assert.equal(getCensusSheetLabel('ranap-usman-isolasi'), 'Ranap Usman Isolasi');

  assert.equal(
    INITIAL_MEDIKA_STATE.wards.some((w) => w.id === 'ranap-usman-isolasi' && w.nama === 'Ranap Usman Isolasi'),
    true
  );

  const decReport = aggregateCensusReport(
    TEST_MEDIKA_FIXTURE.census,
    TEST_MEDIKA_FIXTURE.censusSheets,
    TEST_MEDIKA_FIXTURE.wards,
    {
      type: 'bulanan',
      year: 2026,
      month: 12,
      quarter: 4,
      semester: 2,
    }
  );
  assert.equal(decReport.rows.length, 6);
  const aisyahRow = decReport.rows.find((r) => r.wardId === 'ranap-aisyah');
  assert.ok(aisyahRow);
  assert.equal(aisyahRow.wardName, 'Ranap Aisyah');
  const usmanRow = decReport.rows.find((r) => r.wardId === 'ranap-usman');
  assert.ok(usmanRow);
  assert.equal(usmanRow.wardName, 'Ranap Usman');
  assert.ok(usmanRow.hariPerawatan > 0);
  // Isolasi nonKelas allocation is preserved inside merged Ranap Usman totals
  assert.ok(usmanRow.nonKelas > 0);
});

test('Sheet 1 (Kunjungan Rajal & Ranap Juni 2026) and Sheet 2 (Pasien Kota & Luar Kota 2025) match exact reference totals', () => {
  const { visitReports } = TEST_MEDIKA_FIXTURE;
  assert.equal(visitReports.kunjunganBulanLabel, 'JUNI 2026');
  assert.equal(visitReports.kunjunganRows.length, 17); // 15 Rajal + 2 Ranap

  const rajalTotals = calculateRajalTotals(visitReports.kunjunganRows);
  assert.equal(rajalTotals.ktpKk, 80);
  assert.equal(rajalTotals.tunai, 658);
  assert.equal(rajalTotals.bpjs, 1161);
  assert.equal(rajalTotals.bankesos, 0);
  assert.equal(rajalTotals.prognasTcm, 58);
  assert.equal(rajalTotals.jaminan, 83);
  assert.equal(rajalTotals.ketenagaKerjaan, 9);
  assert.equal(rajalTotals.jaminanThl, 0);
  assert.equal(rajalTotals.jasaRaharja, 0);
  assert.equal(rajalTotals.mcuHaji, 0);
  assert.equal(rajalTotals.jumlah, 2049);
  assert.equal(rajalTotals.lakiLaki, 839);
  assert.equal(rajalTotals.perempuan, 1210);
  assert.equal(rajalTotals.lama, 1422);
  assert.equal(rajalTotals.baru, 653);

  const ranapMasuk = visitReports.kunjunganRows.find((r) => r.id === 'vi-1');
  const ranapKeluar = visitReports.kunjunganRows.find((r) => r.id === 'vi-2');
  assert.ok(ranapMasuk && ranapKeluar);
  assert.equal(calculateVisitReportRowTotal(ranapMasuk), 327);
  assert.equal(calculateVisitReportRowTotal(ranapKeluar), 328);

  assert.equal(visitReports.kotaLuarKotaYear, 2025);
  assert.equal(visitReports.kotaLuarKotaRows.length, 12);
  assert.equal(calculateCityVisitRowTotal(visitReports.kotaLuarKotaRows[0]), 2007); // Januari
  assert.equal(calculateCityVisitRowTotal(visitReports.kotaLuarKotaRows[11]), 2023); // Desember

  const cityTotals = calculateCityVisitTotals(visitReports.kotaLuarKotaRows);
  assert.equal(cityTotals.dalamKotaL, 2598);
  assert.equal(cityTotals.dalamKotaP, 3231);
  assert.equal(cityTotals.luarKotaL, 7347);
  assert.equal(cityTotals.luarKotaP, 9093);
  assert.equal(cityTotals.total, 22269);
});

test('INITIAL_MEDIKA_STATE starts clean without dummy patient or transaction data', async () => {
  const { CENSUS_WARD_GROUPS } = await import('./rm-types');
  assert.equal(INITIAL_MEDIKA_STATE.records.length, 0);
  assert.equal(INITIAL_MEDIKA_STATE.census.length, 0);
  assert.equal(INITIAL_MEDIKA_STATE.censusSheets.length, 0);
  assert.equal(INITIAL_MEDIKA_STATE.expeditionRows.length, 0);
  assert.equal(INITIAL_MEDIKA_STATE.activityLog.length, 0);
  assert.equal(INITIAL_MEDIKA_STATE.wards.length, 8);
  assert.equal(INITIAL_MEDIKA_STATE.doctors.length, 8);
  assert.equal(INITIAL_MEDIKA_STATE.staff.length, 1);
  assert.equal(INITIAL_MEDIKA_STATE.staff[0].nama, 'Siti Hindun, S.Tr');
  assert.equal(INITIAL_MEDIKA_STATE.staff[0].role, 'Ka. Unit RM');

  const totalMasterBeds = INITIAL_MEDIKA_STATE.wards.reduce(
    (sum, w) => sum + w.jumlahTT,
    0
  );
  assert.equal(totalMasterBeds, 53);

  const totalDefaultGroupBeds = CENSUS_WARD_GROUPS.flatMap((g) => g.sheets).reduce(
    (sum, s) => sum + s.defaultTT,
    0
  );
  assert.equal(totalDefaultGroupBeds, 53);

  const rajalTotals = calculateRajalTotals(INITIAL_MEDIKA_STATE.visitReports.kunjunganRows);
  assert.equal(rajalTotals.jumlah, 0);
  const cityTotals = calculateCityVisitTotals(INITIAL_MEDIKA_STATE.visitReports.kotaLuarKotaRows);
  assert.equal(cityTotals.total, 0);
});

test('real-time date helpers and assembling trends compute from real records without static series', () => {
  const sampleDate = new Date(2026, 11, 6, 9, 15, 0);
  assert.equal(getLocalTodayIso(sampleDate), '2026-12-06');
  assert.deepEqual(getLocalCurrentMonthYear(sampleDate), {
    year: 2026,
    month: 12,
    monthLabel: 'Desember',
    upperMonthYearLabel: 'DESEMBER 2026',
  });

  const emptyTrend = calculateMonthlyTimelinessTrend([], 7, sampleDate);
  assert.equal(emptyTrend.length, 7);
  assert.equal(emptyTrend.every((p) => p.rate === 0 && p.total === 0), true);
  assert.deepEqual(calculateReturnSpeedSeries([], 11), []);

  const populatedTrend = calculateMonthlyTimelinessTrend(
    TEST_MEDIKA_FIXTURE.records,
    7,
    sampleDate
  );
  assert.equal(populatedTrend.length, 7);
  assert.equal(populatedTrend[6].month, 'Des');
  assert.equal(populatedTrend[6].total, 3);
  assert.equal(populatedTrend[6].rate, 67);

  const series = calculateReturnSpeedSeries(TEST_MEDIKA_FIXTURE.records, 11);
  assert.equal(series.length, 11);
  assert.equal(series.every((n) => Number.isFinite(n) && n >= 0), true);

  const formattedClock = formatRealtimeIndonesianDateTime(
    new Date(2026, 11, 6, 9, 42, 15)
  );
  assert.deepEqual(formattedClock, {
    dayName: 'Minggu',
    dateLabel: 'Minggu, 06 Desember 2026',
    timeLabel: '09:42:15 WIB',
    fullLabel: 'Minggu, 06 Desember 2026 · 09:42:15 WIB',
  });
});

test('KLPCM 3-tupoksi checklist, conditional informed consent, weighted unit total, and 31-day clamp work accurately', () => {
  const clamped = clampKlpcmDateRange('2026-10-01', '2026-12-06', 31);
  assert.equal(clamped.wasClamped, true);
  assert.equal(clamped.startDate, '2026-11-06');
  assert.equal(clamped.endDate, '2026-12-06');

  const notClamped = clampKlpcmDateRange('2026-12-01', '2026-12-06', 31);
  assert.equal(notClamped.wasClamped, false);

  const recRanapComplete = {
    id: 'klpcm-1',
    noRM: '100001',
    namaPasien: 'Pasien Ranap Lengkap',
    usia: 45,
    jenisKelamin: 'L' as const,
    layanan: 'ranap' as const,
    ruangId: 'ranap-fatimah',
    unitNama: 'Ranap Fatimah',
    dpjpId: 'doc-hijrah',
    namaDokter: 'dr. Hijrah Saputra WR, Sp.PD',
    tglMasuk: '2026-12-01',
    tglPulang: '2026-12-05',
    tglKembaliRM: '2026-12-06',
    diagnosaKode: 'I10',
    diagnosaNama: 'Hipertensi',
    checklist: createKlpcmChecklist(
      {
        identitas_pasien: true,
        ttv_lengkap: true,
        asesmen_awal_keperawatan: true,
        anamnesa: true,
        pemeriksaan_fisik: true,
        diagnosa_icd10: true,
        terapi_tindakan: true,
        resume_status_pulang: true,
      },
      { hasInvasiveAction: false }
    ),
    status: 'lengkap' as const,
    petugasAssembling: 'Siti Hindun, S.Tr',
    catatanTambahan: [],
    updatedAt: '2026-12-06T08:00:00Z',
  };

  // Rajal record missing ONLY Pendaftaran + Perawat TTV, while Doctor clinical items + Invasive Consent are complete
  const recRajalMissingNurseAndReg = {
    id: 'klpcm-2',
    noRM: '100002',
    namaPasien: 'Pasien Rajal Kurang TTV',
    usia: 30,
    jenisKelamin: 'P' as const,
    layanan: 'rajal' as const,
    ruangId: 'poli-umum',
    unitNama: 'Poli Umum',
    dpjpId: 'simrs-doc-dr01',
    namaDokter: 'dr. Umum Poliklinik',
    tglMasuk: '2026-12-06',
    tglPulang: '2026-12-06',
    tglKembaliRM: '2026-12-06',
    diagnosaKode: 'J00',
    diagnosaNama: 'Nasofaringitis',
    checklist: createKlpcmChecklist(
      {
        identitas_pasien: false,
        ttv_lengkap: false,
        asesmen_awal_keperawatan: true,
        anamnesa: true,
        pemeriksaan_fisik: true,
        diagnosa_icd10: true,
        terapi_tindakan: true,
        resume_status_pulang: true,
        informed_consent: true,
      },
      { hasInvasiveAction: true }
    ),
    status: 'belum_lengkap' as const,
    petugasAssembling: 'Siti Hindun, S.Tr',
    catatanTambahan: [],
    updatedAt: '2026-12-06T09:00:00Z',
  };

  const recIgdIncomplete = {
    ...recRajalMissingNurseAndReg,
    id: 'klpcm-3',
    noRM: '100003',
    layanan: 'igd' as const,
    ruangId: 'unit-igd',
    unitNama: 'IGD',
    checklist: createKlpcmChecklist(
      {
        identitas_pasien: true,
        ttv_lengkap: true,
        asesmen_awal_keperawatan: true,
        anamnesa: true,
        pemeriksaan_fisik: false,
        diagnosa_icd10: false,
        terapi_tindakan: true,
        resume_status_pulang: false,
      },
      { hasInvasiveAction: false }
    ),
    status: 'belum_lengkap' as const,
  };

  const dataset = [recRanapComplete, recRajalMissingNurseAndReg, recIgdIncomplete];
  const tupoksi = aggregateKlpcmByTupoksi(dataset);
  assert.equal(tupoksi.length, 3);
  assert.equal(tupoksi[0].tupoksi, 'pendaftaran');
  assert.equal(tupoksi[0].completeRecords, 2); // Ranap + IGD
  assert.equal(tupoksi[1].tupoksi, 'perawat_bidan');
  assert.equal(tupoksi[1].completeRecords, 2); // Ranap + IGD
  assert.equal(tupoksi[2].tupoksi, 'dokter');
  assert.equal(tupoksi[2].completeRecords, 2); // Ranap + Rajal (even though Rajal failed Pendaftaran/TTV!)
  const consentStat = tupoksi[2].indicators.find((i) => i.elementId === 'informed_consent');
  assert.equal(consentStat?.evaluatedCount, 1); // Only recRajalMissingNurseAndReg had invasive action
  assert.equal(consentStat?.percentage, 100);

  const unitRecap = aggregateKlpcmByUnit(dataset, RSUD_WARDS_MASTER);
  assert.equal(unitRecap.rows.length, 3);
  assert.equal(unitRecap.totalSemuaUnit.totalBerkas, 3);
  assert.equal(unitRecap.totalSemuaUnit.lengkapCount, 1);
  assert.equal(unitRecap.totalSemuaUnit.persenLengkap, 33.3);

  const docRecap = aggregateKlpcmByDoctor(dataset, RSUD_DOCTORS_MASTER);
  assert.equal(docRecap.rows.length, 2);
  const drUmum = docRecap.rows.find((d) => d.dpjpId === 'simrs-doc-dr01');
  assert.ok(drUmum);
  assert.equal(drUmum.totalBerkas, 2);
  assert.equal(drUmum.klinisLengkapCount, 1);
  assert.equal(drUmum.kunjunganInvasif, 1);
  assert.equal(drUmum.persenInformedConsent, 100);
});

test('belum_diaudit queue records are excluded from KLPCM quality denominator and Dashboard snapshots compute accurately', () => {
  const defaultChecked = createKlpcmChecklist(undefined, {
    hasInvasiveAction: false,
    defaultCompleted: true,
  });
  assert.equal(defaultChecked.filter((i) => i.required).length, 8);
  assert.equal(
    defaultChecked.filter((i) => i.required).every((i) => i.completed),
    true
  );

  // Toggling off one item from a queue item transitions to belum_lengkap
  const uncheckedOne = defaultChecked.map((i) =>
    i.id === 'diagnosa_icd10' ? { ...i, completed: false } : i
  );
  assert.equal(deriveRecordStatus(uncheckedOne, 'belum_diaudit'), 'belum_lengkap');
  assert.equal(deriveRecordStatus(defaultChecked, 'belum_diaudit'), 'lengkap');

  const queueOnly = [
    {
      id: 'q-1',
      noRM: '200001',
      namaPasien: 'Antrean SIMRS 1',
      usia: 28,
      jenisKelamin: 'P' as const,
      layanan: 'rajal' as const,
      ruangId: 'poli-umum',
      unitNama: 'Poli Umum',
      dpjpId: 'doc-hijrah',
      tglMasuk: '2026-12-06',
      tglPulang: '2026-12-06',
      tglKembaliRM: '2026-12-06',
      diagnosaKode: '-',
      diagnosaNama: '-',
      checklist: defaultChecked,
      status: 'belum_diaudit' as const,
      petugasAssembling: 'SIMRS Khanza',
      catatanTambahan: [],
      updatedAt: '2026-12-06T08:00:00Z',
    },
    {
      id: 'aud-1',
      noRM: '200002',
      namaPasien: 'Sudah Diaudit Lengkap',
      usia: 40,
      jenisKelamin: 'L' as const,
      layanan: 'igd' as const,
      ruangId: 'unit-igd',
      unitNama: 'IGD',
      dpjpId: 'doc-hijrah',
      tglMasuk: '2026-12-06',
      tglPulang: '2026-12-06',
      tglKembaliRM: '2026-12-06',
      diagnosaKode: 'R50.9',
      diagnosaNama: 'Febris',
      checklist: defaultChecked,
      status: 'lengkap' as const,
      petugasAssembling: 'Siti Hindun, S.Tr',
      catatanTambahan: [],
      updatedAt: '2026-12-06T09:00:00Z',
    },
  ];

  const kpis = calculateAssemblingKPIs(queueOnly);
  assert.equal(kpis.unauditedCount, 1);
  assert.equal(kpis.totalRecords, 1);
  assert.equal(kpis.completeCount, 1);
  assert.equal(kpis.completenessRate, 100);
  assert.equal(kpis.klpcmRate, 0);

  const unitRecap = aggregateKlpcmByUnit(queueOnly, RSUD_WARDS_MASTER);
  assert.equal(unitRecap.rows.length, 1);
  assert.equal(unitRecap.rows[0].ruangId, 'unit-igd');

  const todaySnap = calculateTodayHospitalSnapshot({
    todayIso: '2026-12-06',
    censusSheets: [],
    wards: RSUD_WARDS_MASTER,
    expeditionRows: [
      {
        id: 'exp-igd-1',
        tanggal: '2026-12-06',
        namaPoli: 'IGD',
        noRM: '100099',
        namaPasien: 'Pasien IGD Queue',
        jaminan: 'Tunai',
        jamPenyediaanRM: '04:15',
        keterangan: '',
        pengembalian: true,
        petugasInput: 'SIMRS Khanza',
        simrsNoRawat: '2026/12/06/000099',
      },
      {
        id: 'exp-rajal-1',
        tanggal: '2026-12-06',
        namaPoli: 'Poli Umum',
        noRM: '100100',
        namaPasien: 'Pasien Poli Umum',
        jaminan: 'BPJS',
        jamPenyediaanRM: '08:00',
        keterangan: '',
        pengembalian: false,
        petugasInput: 'SIMRS Khanza',
        simrsNoRawat: '2026/12/06/000100',
      },
    ],
    records: queueOnly,
  });
  assert.equal(todaySnap.totalTT, 53);
  assert.equal(todaySnap.ttKosong, 53);
  assert.equal(todaySnap.rajalHariIni, 2);
  assert.equal(todaySnap.igdHariIni, 2);

  const trend = calculateDashboardMonthlyTrend(
    queueOnly,
    [],
    RSUD_WARDS_MASTER,
    2026,
    12,
    6
  );
  assert.equal(trend.length, 6);
  assert.equal(trend[5].periodKey, '2026-12');
  assert.equal(trend[5].completenessRate, 100);
  assert.equal(trend[5].bor, null);
  assert.equal(trend[0].completenessRate, null);

  const occ = calculateWardOccupancySnapshot(
    [],
    RSUD_WARDS_MASTER,
    '2026-12-06',
    '2026-12'
  );
  assert.equal(occ.length, 6);
  assert.equal(
    occ.find((r) => r.wardId === 'ranap-aisyah')?.kapasitasTT,
    14
  );
  assert.equal(
    occ.find((r) => r.wardId === 'ranap-usman')?.kapasitasTT,
    17
  );
  assert.equal(
    occ.reduce((sum, r) => sum + r.kapasitasTT, 0),
    53
  );
});

test('calculateDashboardPeriodicTrend supports Triwulan (3m), Semester (6m), and Tahun (12m)', () => {
  const defaultChecked = createKlpcmChecklist(undefined, {
    hasInvasiveAction: false,
    defaultCompleted: true,
  });
  const decRec: MedicalRecordFile = {
    id: 'per-1',
    noRM: '300001',
    namaPasien: 'Pasien Periode',
    usia: 29,
    jenisKelamin: 'P',
    layanan: 'igd',
    ruangId: 'unit-igd',
    unitNama: 'IGD',
    dpjpId: 'doc-hijrah',
    tglMasuk: '2026-12-06',
    tglPulang: '2026-12-06',
    tglKembaliRM: '2026-12-06',
    diagnosaKode: 'J06.9',
    diagnosaNama: 'ISPA',
    checklist: defaultChecked,
    status: 'lengkap',
    petugasAssembling: 'Siti Hindun, S.Tr',
    catatanTambahan: [],
    updatedAt: '2026-12-06T09:00:00Z',
  };

  const triwulan = calculateDashboardPeriodicTrend(
    [decRec],
    [],
    RSUD_WARDS_MASTER,
    { type: 'triwulan', year: 2026, quarter: 4, semester: 2 }
  );
  assert.equal(triwulan.points.length, 3);
  assert.deepEqual(
    triwulan.points.map((p) => p.periodKey),
    ['2026-10', '2026-11', '2026-12']
  );
  assert.equal(triwulan.points[0].completenessRate, null);
  assert.equal(triwulan.points[2].completenessRate, 100);
  assert.equal(triwulan.points[2].bor, null);

  const semester = calculateDashboardPeriodicTrend(
    [decRec],
    [],
    RSUD_WARDS_MASTER,
    { type: 'semester', year: 2026, quarter: 1, semester: 1 }
  );
  assert.equal(semester.points.length, 6);
  assert.equal(semester.points[0].periodKey, '2026-01');
  assert.equal(semester.points[5].periodKey, '2026-06');

  const tahunan = calculateDashboardPeriodicTrend(
    [decRec],
    [],
    RSUD_WARDS_MASTER,
    { type: 'tahunan', year: 2026, quarter: 4, semester: 2 }
  );
  assert.equal(tahunan.points.length, 12);
  assert.equal(tahunan.points[0].periodKey, '2026-01');
  assert.equal(tahunan.points[11].periodKey, '2026-12');
  assert.equal(tahunan.points[11].completenessRate, 100);
});

test('filterRecordsByDateRange, filterCensusByDateRange, and calculateDashboardPeriodServiceSnapshot aggregate across Triwulan/Semester/Tahun', () => {
  const defaultChecked = createKlpcmChecklist(undefined, {
    hasInvasiveAction: false,
    defaultCompleted: true,
  });
  const q1Rec: MedicalRecordFile = {
    id: 'r-q1',
    noRM: '400001',
    namaPasien: 'Pasien Q1',
    usia: 34,
    jenisKelamin: 'L',
    layanan: 'rajal',
    ruangId: 'poli-umum',
    unitNama: 'Poli Umum',
    dpjpId: 'doc-hijrah',
    tglMasuk: '2026-02-10',
    tglPulang: '2026-02-10',
    tglKembaliRM: '2026-02-10',
    diagnosaKode: 'I10',
    diagnosaNama: 'Hipertensi',
    checklist: defaultChecked,
    status: 'lengkap',
    petugasAssembling: 'Siti Hindun, S.Tr',
    catatanTambahan: [],
    updatedAt: '2026-02-10T09:00:00Z',
  };
  const q4Rec: MedicalRecordFile = {
    ...q1Rec,
    id: 'r-q4',
    noRM: '400002',
    layanan: 'igd',
    ruangId: 'unit-igd',
    unitNama: 'IGD',
    tglMasuk: '2026-11-15',
    tglPulang: '2026-11-15',
    tglKembaliRM: '2026-11-15',
  };

  const triwulan1Meta = getCensusReportPeriodMeta({
    type: 'triwulan',
    year: 2026,
    month: 1,
    quarter: 1,
    semester: 1,
  });
  const annualMeta = getCensusReportPeriodMeta({
    type: 'tahunan',
    year: 2026,
    month: 1,
    quarter: 1,
    semester: 1,
  });

  assert.equal(
    filterRecordsByDateRange([q1Rec, q4Rec], triwulan1Meta.startDate, triwulan1Meta.endDate).length,
    1
  );
  assert.equal(
    filterRecordsByDateRange([q1Rec, q4Rec], annualMeta.startDate, annualMeta.endDate).length,
    2
  );

  const censusEntries = TEST_MEDIKA_FIXTURE.census;
  assert.equal(
    filterCensusByDateRange(censusEntries, '2026-12-01', '2026-12-31').length,
    censusEntries.filter((c) => c.tanggal.startsWith('2026-12')).length
  );

  const snapSem2 = calculateDashboardPeriodServiceSnapshot({
    selection: { type: 'semester', year: 2026, month: 1, quarter: 4, semester: 2 },
    census: TEST_MEDIKA_FIXTURE.census,
    censusSheets: TEST_MEDIKA_FIXTURE.censusSheets,
    wards: RSUD_WARDS_MASTER,
    expeditionRows: [],
    records: [q1Rec, q4Rec],
  });
  assert.equal(snapSem2.totalTT, 53);
  assert.equal(snapSem2.rajalPeriode, 0);
  assert.equal(snapSem2.igdPeriode, 1);

  const snapYear = calculateDashboardPeriodServiceSnapshot({
    selection: { type: 'tahunan', year: 2026, month: 1, quarter: 1, semester: 1 },
    census: TEST_MEDIKA_FIXTURE.census,
    censusSheets: TEST_MEDIKA_FIXTURE.censusSheets,
    wards: RSUD_WARDS_MASTER,
    expeditionRows: [],
    records: [q1Rec, q4Rec],
  });
  assert.equal(snapYear.rajalPeriode, 1);
  assert.equal(snapYear.igdPeriode, 1);
});

test('getLocalDateTimeSql, monthly visitReports reconciliation, and calculateTopDiseasesFromLocalRecords', () => {
  const sampleDate = new Date(2026, 11, 6, 8, 5, 9);
  assert.equal(getLocalDateTimeSql(sampleDate), '2026-12-06 08:05:09');

  const visitReports = {
    kunjunganBulanLabel: 'DESEMBER 2026',
    kunjunganRows: [
      {
        id: 'vj-7',
        no: 7,
        label: 'UMUM',
        group: 'rajal' as const,
        ktpKk: 0,
        tunai: 10,
        bpjs: 30,
        bankesos: 0,
        prognasTcm: 0,
        jaminan: 0,
        ketenagaKerjaan: 0,
        jaminanThl: 0,
        jasaRaharja: 0,
        mcuHaji: 0,
        lakiLaki: 18,
        perempuan: 22,
        lama: 25,
        baru: 15,
      },
      {
        id: 'vj-15',
        no: 15,
        label: 'IGD',
        group: 'rajal' as const,
        ktpKk: 0,
        tunai: 2,
        bpjs: 10,
        bankesos: 0,
        prognasTcm: 0,
        jaminan: 0,
        ketenagaKerjaan: 0,
        jaminanThl: 0,
        jasaRaharja: 0,
        mcuHaji: 0,
        lakiLaki: 7,
        perempuan: 5,
        lama: 3,
        baru: 9,
      },
    ],
    kotaLuarKotaYear: 2026,
    kotaLuarKotaRows: [],
  };

  const snapMonth = calculateDashboardPeriodServiceSnapshot({
    selection: { type: 'bulanan', year: 2026, month: 12, quarter: 4, semester: 2 },
    census: [],
    censusSheets: [],
    wards: RSUD_WARDS_MASTER,
    expeditionRows: [],
    records: [],
    visitReports,
  });
  assert.equal(snapMonth.rajalPeriode, 40);
  assert.equal(snapMonth.igdPeriode, 12);

  const diagRecords: MedicalRecordFile[] = [
    {
      ...TEST_MEDIKA_FIXTURE.records[0],
      id: 'td-ranap-1',
      layanan: 'ranap',
      ruangId: 'ranap-fatimah',
      jenisKelamin: 'L',
      tglPulang: '2026-12-03',
      diagnosaKode: 'I10',
      diagnosaNama: 'Hipertensi Esensial',
    },
    {
      ...TEST_MEDIKA_FIXTURE.records[0],
      id: 'td-rajal-1',
      layanan: 'rajal',
      ruangId: 'poli-umum',
      jenisKelamin: 'P',
      tglPulang: '2026-12-04',
      diagnosaKode: 'J06.9',
      diagnosaNama: 'ISPA Akut',
    },
    {
      ...TEST_MEDIKA_FIXTURE.records[0],
      id: 'td-igd-1',
      layanan: 'igd',
      ruangId: 'unit-igd',
      jenisKelamin: 'L',
      tglPulang: '2026-12-05',
      diagnosaKode: 'S09.9',
      diagnosaNama: 'Cedera Kepala Ringan',
    },
    {
      ...TEST_MEDIKA_FIXTURE.records[0],
      id: 'td-igd-excluded-r50',
      layanan: 'igd',
      ruangId: 'unit-igd',
      jenisKelamin: 'P',
      tglPulang: '2026-12-05',
      diagnosaKode: 'R50.9',
      diagnosaNama: 'Demam Tidak Spesifik',
    },
  ];

  const deathSheet = {
    ...TEST_MEDIKA_FIXTURE.censusSheets[0],
    tanggal: '2026-12-05',
    meninggalKurang48: [
      {
        id: 'm-1',
        noRM: '009911',
        namaPasien: 'Tn. Contoh',
        kelas: '3' as const,
        jenisKelamin: 'L' as const,
        umur: 65,
        pembayaran: 'BPJS' as const,
        diagnosaKeluar: 'Gagal Jantung Kongestif (I50.0)',
      },
    ],
    meninggalLebih48: [],
  };

  const topReport = calculateTopDiseasesFromLocalRecords(
    diagRecords,
    [deathSheet],
    '2026-12-01',
    '2026-12-31',
    'Desember 2026'
  );
  assert.equal(topReport.source, 'local_cache');
  assert.equal(topReport.categories.ranap.rows[0]?.kodeIcd10, 'I10');
  // RL 5.2 & RL 5.3 combine Poli + IGD (R50 excluded), tracking Baru L / Baru P and ranking by Baru vs Kunjungan
  assert.equal(topReport.categories.rl52.totalCasesInCategory, 2);
  assert.equal(topReport.categories.rl53.totalCasesInCategory, 2);
  assert.ok(topReport.categories.rl52.rows.some((r) => r.kodeIcd10 === 'J06'));
  assert.ok(topReport.categories.rl53.rows.some((r) => r.kodeIcd10 === 'S09'));
  assert.equal(
    topReport.categories.kematian.rows[0]?.namaPenyakit,
    'Gagal Jantung Kongestif (I50.0)'
  );

  // Separate ranking check: E10 has more total visits (1 Baru + 2 Lama = 3), J06 has more new visits (2 Baru = 2)
  const rl5Compare = calculateTopDiseasesFromLocalRecords(
    [
      { ...diagRecords[1], id: 'cmp-j06-1', statusPenyakit: 'Baru', jenisKelamin: 'L' },
      { ...diagRecords[1], id: 'cmp-j06-2', statusPenyakit: 'Baru', jenisKelamin: 'P' },
      {
        ...diagRecords[2],
        id: 'cmp-e10-1',
        diagnosaKode: 'E10.9',
        diagnosaNama: 'Type 1 DM',
        statusPenyakit: 'Baru',
        jenisKelamin: 'L',
      },
      {
        ...diagRecords[2],
        id: 'cmp-e10-2',
        diagnosaKode: 'E10.9',
        diagnosaNama: 'Type 1 DM',
        statusPenyakit: 'Lama',
        jenisKelamin: 'P',
      },
      {
        ...diagRecords[2],
        id: 'cmp-e10-3',
        diagnosaKode: 'E10.9',
        diagnosaNama: 'Type 1 DM',
        statusPenyakit: 'Lama',
        jenisKelamin: 'P',
      },
    ],
    [],
    '2026-12-01',
    '2026-12-31',
    'Desember 2026'
  );
  assert.equal(rl5Compare.categories.rl52.rows[0]?.kodeIcd10, 'J06');
  assert.equal(rl5Compare.categories.rl52.rows[0]?.baruLakiLaki, 1);
  assert.equal(rl5Compare.categories.rl52.rows[0]?.baruPerempuan, 1);
  assert.equal(rl5Compare.categories.rl52.rows[0]?.kasusBaru, 2);
  assert.equal(rl5Compare.categories.rl53.rows[0]?.kodeIcd10, 'E10');
  assert.equal(rl5Compare.categories.rl53.rows[0]?.totalKasus, 3);
});

test('calculateTopDiseasesFromLocalRecords builds per-room Ranap breakdowns merging Aisyah and Usman', () => {
  const defaultChecked = createKlpcmChecklist(undefined, {
    hasInvasiveAction: false,
    defaultCompleted: true,
  });
  const mkRec = (id: string, ruangId: string, kode: string, nama: string): MedicalRecordFile => ({
    id,
    noRM: `900${id}`,
    namaPasien: `Pasien ${id}`,
    usia: 25,
    jenisKelamin: 'L',
    layanan: 'ranap',
    ruangId,
    dpjpId: 'doc-hijrah',
    tglMasuk: '2026-12-02',
    tglPulang: '2026-12-05',
    tglKembaliRM: '2026-12-06',
    diagnosaKode: kode,
    diagnosaNama: nama,
    checklist: defaultChecked,
    status: 'lengkap',
    petugasAssembling: 'Siti Hindun, S.Tr',
    catatanTambahan: [],
    updatedAt: '2026-12-06T08:00:00Z',
  });

  const payload = calculateTopDiseasesFromLocalRecords(
    [
      mkRec('1', 'ranap-aisyah-anak', 'A01.0', 'Typhoid fever'),
      mkRec('2', 'ranap-aisyah-dewasa', 'A01.0', 'Typhoid fever'),
      mkRec('3', 'ranap-usman', 'J18.9', 'Pneumonia'),
      mkRec('4', 'ranap-usman-isolasi', 'J18.9', 'Pneumonia'),
    ],
    [],
    '2026-12-01',
    '2026-12-31',
    'Desember 2026'
  );

  assert.equal(payload.categories.ranap.totalCasesInCategory, 4);
  assert.equal(payload.ranapRooms?.length, 6);
  const aisyah = payload.ranapRooms?.find((r) => r.roomId === 'ranap-aisyah');
  assert.equal(aisyah?.roomName, 'Ranap Aisyah');
  assert.equal(aisyah?.totalCases, 2);
  assert.equal(aisyah?.rows[0]?.kodeIcd10, 'A01');
  const usman = payload.ranapRooms?.find((r) => r.roomId === 'ranap-usman');
  assert.equal(usman?.roomName, 'Ranap Usman');
  assert.equal(usman?.totalCases, 2);
  assert.equal(usman?.rows[0]?.kodeIcd10, 'J18');
});

test('Option 1 KLPCM 4-card metrics integrate identically across services and filters', () => {
  const mkAudit = (
    noRawat: string,
    layanan: 'ranap' | 'rajal' | 'igd',
    filledCount: number,
    totalMandatory: number
  ): RmePatientAuditRow => ({
    noRawat,
    noRM: '100001',
    namaPasien: `Pasien ${noRawat}`,
    jenisKelamin: 'L',
    umurText: '30 Th',
    layanan,
    kdUnit: layanan === 'ranap' ? 'K01' : layanan === 'igd' ? 'IGDK' : 'P001',
    nmUnitSimrs: layanan.toUpperCase(),
    reportingUnitId: layanan,
    reportingUnitNama: layanan.toUpperCase(),
    tglMasuk: '2026-12-10',
    jamMasuk: '08:00:00',
    tglPulang: '2026-12-10',
    statusPulang: 'Membaik',
    kategori: layanan === 'ranap' ? 'Semua' : 'Baru-Baru',
    kdPj: 'BPJ',
    penjamin: 'BPJS',
    dpjp: 'dr. Budi',
    diagnosaKode: 'J18.9',
    diagnosaNama: 'Pneumonia',
    filledCount,
    totalMandatory,
    missingCount: totalMandatory - filledCount,
    completenessPct: Math.round((filledCount / totalMandatory) * 1000) / 10,
    isComplete: filledCount === totalMandatory,
    missingDocNames: [],
    filledDocNames: [],
  });

  const rows: RmePatientAuditRow[] = [
    mkAudit('2026/12/10/0001', 'ranap', 6, 13),
    mkAudit('2026/12/10/0002', 'ranap', 13, 13),
    mkAudit('2026/12/10/0003', 'rajal', 2, 4),
    mkAudit('2026/12/10/0004', 'igd', 3, 5),
  ];

  // Overall: filled = 6+13+2+3 = 24, mandatory = 13+13+4+5 = 35 -> 24/35 = 68.6%, missing = 11/35 -> 31.4%
  const allStats = computeKlpcmCardsStats(rows, rows, 'all');
  assert.equal(allStats.isFiltered, false);
  assert.equal(allStats.overall.totalBerkas, 4);
  assert.equal(allStats.overall.filledDocsTotal, 24);
  assert.equal(allStats.overall.mandatoryDocsTotal, 35);
  assert.equal(allStats.overall.missingDocsTotal, 11);
  assert.equal(allStats.overall.docsFilledPct, 68.6);
  assert.equal(allStats.overall.docsMissingPct, 31.4);
  assert.equal(
    Math.round((allStats.overall.docsFilledPct + allStats.overall.docsMissingPct) * 10) / 10,
    100
  );
  // Card 4 service partitions sum identically into Cards 1-3
  assert.equal(
    allStats.ranap.filledDocsTotal +
      allStats.rajal.filledDocsTotal +
      allStats.igd.filledDocsTotal,
    allStats.overall.filledDocsTotal
  );
  assert.equal(
    allStats.ranap.mandatoryDocsTotal +
      allStats.rajal.mandatoryDocsTotal +
      allStats.igd.mandatoryDocsTotal,
    allStats.overall.mandatoryDocsTotal
  );
  assert.equal(allStats.ranap.docsFilledPct, 73.1); // 19/26
  assert.equal(allStats.rajal.docsFilledPct, 50); // 2/4
  assert.equal(allStats.igd.docsFilledPct, 60); // 3/5

  // Filtered by Rawat Inap updates Card 1-3 and highlights Ranap in Card 4
  const ranapOnly = rows.filter((r) => r.layanan === 'ranap');
  const filteredStats = computeKlpcmCardsStats(rows, ranapOnly, 'ranap');
  assert.equal(filteredStats.isFiltered, true);
  assert.equal(filteredStats.overall.totalBerkas, 2);
  assert.equal(filteredStats.overall.docsFilledPct, 73.1);
  assert.equal(filteredStats.overall.docsMissingPct, 26.9);
  assert.equal(filteredStats.rajal.totalBerkas, 0);

  // Cache normalizer preserves strict Option 1 equality
  const summary = summarizeRmeServiceOption1(rows);
  const normalized = normalizeCachedRmePayload({
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    dateBasis: 'tgl_keluar',
    syncedAt: '2026-12-10T10:00:00Z',
    offline: false,
    kpis: {
      ...summary,
      avgCompletenessPct: 0,
      standarMutuTercapai: false,
      onTimeRate: null,
      avgReturnDays: null,
      byService: {
        ranap: summarizeRmeServiceOption1([]),
        rajal: summarizeRmeServiceOption1([]),
        igd: summarizeRmeServiceOption1([]),
      },
    },
    patients: rows,
    byUnit: [],
    byDoctor: [],
    byDocument: [],
    byPenjamin: [],
  });
  assert.equal(normalized.kpis.docsFilledPct, 68.6);
  assert.equal(normalized.kpis.avgCompletenessPct, 68.6);
  assert.equal(normalized.kpis.byService.ranap.docsFilledPct, 73.1);
});

test('SIRS RL Menu A normalization groups 3-char ICD-10 codes and matches Rl42 exclusions', () => {
  assert.equal(normalizeSirsIcd3Code(' j18.9 '), 'J18');
  assert.equal(normalizeSirsIcd3Code('i10'), 'I10');
  assert.equal(normalizeSirsIcd3Code('o80.0'), 'O80');
  assert.equal(normalizeSirsIcd3Code('-'), '');

  // Matches laporan.sirs.Rl42.excluded(kd): excludes O80, O82, and R/V/W/X/Y/Z prefixes
  assert.equal(isSirsRlExcludedIcd3('O80.0'), true);
  assert.equal(isSirsRlExcludedIcd3('O82.1'), true);
  assert.equal(isSirsRlExcludedIcd3('R50.9'), true);
  assert.equal(isSirsRlExcludedIcd3('V89.2'), true);
  assert.equal(isSirsRlExcludedIcd3('W19'), true);
  assert.equal(isSirsRlExcludedIcd3('X59'), true);
  assert.equal(isSirsRlExcludedIcd3('Y09'), true);
  assert.equal(isSirsRlExcludedIcd3('Z09.8'), true);
  assert.equal(isSirsRlExcludedIcd3('-'), true);

  assert.equal(isSirsRlExcludedIcd3('J18.9'), false);
  assert.equal(isSirsRlExcludedIcd3('I10'), false);
  assert.equal(isSirsRlExcludedIcd3('O14.1'), false);
  assert.equal(isSirsRlExcludedIcd3('S82.0'), false);
});



