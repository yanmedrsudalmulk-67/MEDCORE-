import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateTopDiagnoses,
  aggregateWardQuality,
  buildCsvContent,
  calculateAssemblingKPIs,
  calculateCensusRowMetrics,
  calculateCensusSheetSummary,
  calculateChecklistSummary,
  calculateHospitalIndicators,
  calculateLOS,
  calculateOutpatientExpeditionRecap,
  calculateReturnDays,
  deriveRecordStatus,
  evaluateBarberJohnsonEfficiency,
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
