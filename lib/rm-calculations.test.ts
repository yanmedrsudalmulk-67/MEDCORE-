import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateCensusReport,
  aggregateTopDiagnoses,
  aggregateWardQuality,
  buildCsvContent,
  calculateAssemblingKPIs,
  calculateCensusRowMetrics,
  calculateCensusSheetSummary,
  calculateChecklistSummary,
  calculateCityVisitRowTotal,
  calculateCityVisitTotals,
  calculateHospitalIndicators,
  calculateLOS,
  calculateOutpatientExpeditionRecap,
  calculateRajalTotals,
  calculateReturnDays,
  calculateVisitReportRowTotal,
  deriveRecordStatus,
  evaluateBarberJohnsonEfficiency,
  filterCensusByPeriod,
  filterRecordsByPeriod,
  formatIdDecimal,
  formatPeriodKey,
  formatPeriodLabel,
  getAvailablePeriodKeys,
  getCensusReportPeriodMeta,
  isReturnOnTime,
} from './rm-calculations';
import { INITIAL_MEDIKA_STATE, createDefaultChecklist } from './rm-seed';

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
  const kpis = calculateAssemblingKPIs(INITIAL_MEDIKA_STATE.records);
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
  const sheet = INITIAL_MEDIKA_STATE.censusSheets[0];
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
    INITIAL_MEDIKA_STATE.census,
    INITIAL_MEDIKA_STATE.wards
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
      ...INITIAL_MEDIKA_STATE.census,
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
    INITIAL_MEDIKA_STATE.wards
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
  const top = aggregateTopDiagnoses(INITIAL_MEDIKA_STATE.records, 5);
  assert.ok(top.length > 0 && top.length <= 5);
  assert.equal(top[0].count, 2);

  const wardRows = aggregateWardQuality(
    INITIAL_MEDIKA_STATE.records,
    INITIAL_MEDIKA_STATE.wards
  );
  assert.equal(wardRows.length, INITIAL_MEDIKA_STATE.wards.length);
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
  ];

  const recap = calculateOutpatientExpeditionRecap(sampleRows);
  assert.equal(recap.items.length, 3);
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
  assert.equal(recap.totalJumlah, 6);
  assert.equal(recap.totalKembali, 4);
  assert.equal(recap.totalBelumKembali, 2);

  // Also verify against seed expeditionRows
  const seedRecap = calculateOutpatientExpeditionRecap(INITIAL_MEDIKA_STATE.expeditionRows);
  assert.equal(seedRecap.totalJumlah, INITIAL_MEDIKA_STATE.expeditionRows.length);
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

  const novRecords = filterRecordsByPeriod(INITIAL_MEDIKA_STATE.records, '2026-11');
  const decRecords = filterRecordsByPeriod(INITIAL_MEDIKA_STATE.records, '2026-12');
  const emptyRecords = filterRecordsByPeriod(INITIAL_MEDIKA_STATE.records, '2025-01');
  assert.equal(novRecords.length, 12);
  assert.equal(decRecords.length, 3);
  assert.equal(emptyRecords.length, 0);

  const decCensus = filterCensusByPeriod(INITIAL_MEDIKA_STATE.census, '2026-12');
  const emptyCensus = filterCensusByPeriod(INITIAL_MEDIKA_STATE.census, '2026-11');
  assert.equal(decCensus.length, INITIAL_MEDIKA_STATE.census.length);
  assert.equal(emptyCensus.length, 0);

  const keys = getAvailablePeriodKeys(
    INITIAL_MEDIKA_STATE.records,
    INITIAL_MEDIKA_STATE.census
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

test('Ranap Usman group provides 2 integrated sheets (Ranap Usman & Ranap Usman Isolasi) across all menus', async () => {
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
    INITIAL_MEDIKA_STATE.census,
    INITIAL_MEDIKA_STATE.censusSheets,
    INITIAL_MEDIKA_STATE.wards,
    {
      type: 'bulanan',
      year: 2026,
      month: 12,
      quarter: 4,
      semester: 2,
    }
  );
  const isolasiRow = decReport.rows.find((r) => r.wardId === 'ranap-usman-isolasi');
  assert.ok(isolasiRow);
  assert.equal(isolasiRow.wardName, 'Ranap Usman Isolasi');
  assert.ok(isolasiRow.hariPerawatan > 0);
  // Isolasi defaults to NON KELAS bucket when no explicit class override exists
  assert.equal(isolasiRow.nonKelas, isolasiRow.hariPerawatan);
});

test('Sheet 1 (Kunjungan Rajal & Ranap Juni 2026) and Sheet 2 (Pasien Kota & Luar Kota 2025) match exact reference totals', () => {
  const { visitReports } = INITIAL_MEDIKA_STATE;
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



