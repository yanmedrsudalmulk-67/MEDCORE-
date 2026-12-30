import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OPTIMUS_CATEGORY_ID,
  OPTIMUS_INDICATOR_ID,
  OPTIMUS_REVIEW_PULANG_FIELDS,
  OPTIMUS_REVIEW_RM_FIELDS,
  OPTIMUS_TARGET,
  OPTIMUS_UNIT_ID,
  buildOptimusIndicatorInputPayload,
  buildSimrsOptimusBundleFromSnapshots,
  computeOptimusAchievement,
  computeOptimusKelengkapan24Total,
  computeOptimusQuantitativeRecap,
  countOptimusColumnStats,
  createEmptyKelengkapan24Row,
  createEmptyOptimusBundle,
  createEmptyReviewPulangRow,
  createEmptyReviewRmRow,
  createStarterOptimusBundle,
  generateOptimusQuantNarrative,
  mapKlpcmRecordsToOptimus24Rows,
  mapSimrsUnitToOptimusRoom,
  mergeKlpcmIntoOptimusBundle,
  mergeSimrsOptimusBundle,
  resolveOptimus24RoomName,
  type SimrsModuleAdoptionFlags,
  type SimrsRanapOptimusSnapshot,
} from './optimus-rm';
import { createKlpcmChecklist } from './rm-seed';
import type { MedicalRecordFile } from './rm-types';

test('computeOptimusKelengkapan24Total enforces C1-C5 === "1" and C6 !== "1"', () => {
  const row = createEmptyKelengkapan24Row('2026-12-06');
  row.c1_identitas = '1';
  row.c2_riwayat = '1';
  row.c3_resume = '1';
  row.c4_instruksi = '1';
  row.c5_kembali_24j = '1';
  row.c6_kembali_lebih_24j = '0';
  assert.equal(computeOptimusKelengkapan24Total(row), 1);

  row.c6_kembali_lebih_24j = '1';
  assert.equal(computeOptimusKelengkapan24Total(row), 0);
});

test('createStarterOptimusBundle initializes 1 empty editable row per tab with zero filled counts', () => {
  const starter = createStarterOptimusBundle('2026-12', '2026-12-07');
  assert.equal(starter.review_pulang.length, 1);
  assert.equal(starter.review_rm.length, 1);
  assert.equal(starter.kelengkapan_24jam.length, 1);
  assert.equal(starter.kelengkapan_24jam[0]?.tanggal, '2026-12-07');

  const ach = computeOptimusAchievement(starter);
  assert.equal(ach.filledPulangCount, 0);
  assert.equal(ach.filledRmCount, 0);
  assert.equal(ach.filled24Count, 0);
  assert.equal(ach.numerator, 0);
  assert.equal(ach.denominator, 0);
});

test('countOptimusColumnStats aggregates ADA, TIDAK ADA, TIDAK DIPERLUKAN, and JUMLAH', () => {
  const r1 = createEmptyReviewPulangRow();
  r1.no_rm = '1001';
  r1.tgl_masuk = '1';
  const r2 = createEmptyReviewPulangRow();
  r2.no_rm = '1002';
  r2.tgl_masuk = '0';
  const r3 = createEmptyReviewPulangRow();
  r3.no_rm = '1003';
  r3.tgl_masuk = 'TD';
  const r4 = createEmptyReviewPulangRow();
  r4.no_rm = '1004';
  r4.tgl_masuk = '';

  assert.deepEqual(countOptimusColumnStats([r1, r2, r3, r4], 'tgl_masuk'), {
    ada: 1,
    tidakAda: 1,
    tidakDiperlukan: 1,
    jumlah: 3,
  });
});

test('computeOptimusAchievement follows exact priority: kelengkapan_24jam > review_rm > review_pulang', () => {
  const bundle = createEmptyOptimusBundle('2026-12');

  const rp = createEmptyReviewPulangRow();
  rp.no_rm = '001122';
  for (const f of OPTIMUS_REVIEW_PULANG_FIELDS) {
    rp[f.key] = '1';
  }
  bundle.review_pulang = [rp];

  const achPulang = computeOptimusAchievement(bundle);
  assert.equal(achPulang.source, 'review_pulang');
  assert.equal(achPulang.numerator, 1);
  assert.equal(achPulang.denominator, 1);
  assert.equal(achPulang.percentage, 100);

  const rm1 = createEmptyReviewRmRow();
  rm1.no_rm = '001122';
  rm1.pengembalian_24_jam = '1';
  const rm2 = createEmptyReviewRmRow();
  rm2.no_rm = '001123';
  rm2.pengembalian_24_jam = '0';
  bundle.review_rm = [rm1, rm2];

  const achRm = computeOptimusAchievement(bundle);
  assert.equal(achRm.source, 'review_rm');
  assert.equal(achRm.numerator, 1);
  assert.equal(achRm.denominator, 2);
  assert.equal(achRm.percentage, 50);

  const k1 = createEmptyKelengkapan24Row('2026-12-06');
  k1.no_rm = '001122';
  k1.c1_identitas = '1';
  k1.c2_riwayat = '1';
  k1.c3_resume = '1';
  k1.c4_instruksi = '1';
  k1.c5_kembali_24j = '1';
  k1.c6_kembali_lebih_24j = '0';
  const k2 = createEmptyKelengkapan24Row('2026-12-06');
  k2.no_rm = '001123';
  k2.c1_identitas = '1';
  k2.c2_riwayat = '1';
  k2.c3_resume = '1';
  k2.c4_instruksi = '1';
  k2.c5_kembali_24j = '1';
  k2.c6_kembali_lebih_24j = '0';
  const k3 = createEmptyKelengkapan24Row('2026-12-06');
  k3.no_rm = '001124';
  k3.c1_identitas = '1';
  k3.c2_riwayat = '0';
  bundle.kelengkapan_24jam = [k1, k2, k3];

  const ach24 = computeOptimusAchievement(bundle);
  assert.equal(ach24.source, 'kelengkapan_24jam');
  assert.equal(ach24.numerator, 2);
  assert.equal(ach24.denominator, 3);
  assert.equal(ach24.percentage, 66.67);
});

test('computeOptimusQuantitativeRecap produces exact 53-row structure and OPTIMUS summary averages', () => {
  const bundle = createEmptyOptimusBundle('2026-12');
  const rm = createEmptyReviewRmRow();
  rm.no_rm = '009901';
  for (const f of OPTIMUS_REVIEW_RM_FIELDS) {
    rm[f.key] = f.key === 'pengembalian_lebih_24_jam' ? '0' : '1';
  }
  rm.ic_ttd_penerima = '0'; // IC average = (100 + 0) / 2 = 50%
  bundle.review_rm = [rm];

  const recap = computeOptimusQuantitativeRecap(bundle);
  assert.equal(recap.sections.length, 5);
  assert.equal(recap.totalTableRows, 53);
  assert.equal(recap.summaryRows[0]?.pctOk, 100);
  assert.equal(recap.summaryRows[1]?.pctOk, 50);
  assert.equal(recap.summaryRows[2]?.pctOk, 100);
  assert.equal(Number(recap.overallAvg.toFixed(2)), 83.33);
});

test('computeOptimusQuantitativeRecap computes Identitas Pasien, Total Core Average, and regulation-aligned narrative', () => {
  const bundle = createEmptyOptimusBundle('2026-11');
  const k1 = createEmptyKelengkapan24Row('2026-11-10');
  k1.nama_pasien = 'PASIEN A';
  k1.no_rm = '100001';
  const k2 = createEmptyKelengkapan24Row('2026-11-11');
  k2.nama_pasien = 'PASIEN B';
  k2.no_rm = '100002';
  bundle.kelengkapan_24jam = [k1, k2];

  const rp1 = createEmptyReviewPulangRow();
  rp1.no_rm = '100001';
  rp1.tgl_masuk = '1';
  rp1.alergi_obat = '0';
  const rp2 = createEmptyReviewPulangRow();
  rp2.no_rm = '100002';
  rp2.tgl_masuk = '1';
  rp2.alergi_obat = '1';
  bundle.review_pulang = [rp1, rp2];

  const rm1 = createEmptyReviewRmRow();
  rm1.no_rm = '100001';
  rm1.pengembalian_24_jam = '1';
  rm1.unsur_cppt = '1';
  rm1.unsur_nyeri_ulang = '0';
  rm1.unsur_rekonsiliasi_obat = '0';
  const rm2 = createEmptyReviewRmRow();
  rm2.no_rm = '100002';
  rm2.pengembalian_24_jam = '0';
  rm2.unsur_cppt = '1';
  rm2.unsur_nyeri_ulang = '1';
  rm2.unsur_rekonsiliasi_obat = '1';
  bundle.review_rm = [rm1, rm2];

  const recap = computeOptimusQuantitativeRecap(bundle);
  assert.equal(recap.hasIdentitasData, true);
  assert.equal(recap.identitasItems.length, 2);
  assert.equal(recap.identitasItems[0]?.stat.ada, 2);
  assert.equal(recap.identitasItems[1]?.stat.ada, 2);
  assert.equal(recap.avgIdentitas, 100);
  // Core average: rm1x24 (50%) + identitas (100%) + anamnesis ((100+50)/2 = 75%) + rencana (100%) = 325 / 4 = 81.25%
  assert.equal(recap.hasTotalCoreAvg, true);
  assert.equal(Number(recap.totalCoreAvg.toFixed(2)), 81.25);
  assert.equal(Number(recap.totalCoreNoAvg.toFixed(2)), 18.75);

  const narrative = generateOptimusQuantNarrative(recap, 'November 2026');
  assert.match(narrative.hasilAnalisis, /November 2026/);
  assert.match(narrative.hasilAnalisis, /Permenkes RI No\. 24 Tahun 2022/);
  assert.match(narrative.hasilAnalisis, /Kepmenkes RI No\. 129\/Menkes\/SK\/II\/2008/);
  assert.match(narrative.hasilAnalisis, /Alergi \(Reaksi Obat\)/);
  assert.match(narrative.hasilAnalisis, /Rekonsiliasi Obat/);
  assert.match(narrative.rekomendasi, /1x24 jam/);
  assert.match(narrative.rekomendasi, /nyeri/i);
  assert.match(narrative.tindakLanjut, /STARKES MRMIK/);
});

test('mapKlpcmRecordsToOptimus24Rows and buildOptimusIndicatorInputPayload match OPTIMUS contract', () => {
  const sampleRecord: MedicalRecordFile = {
    id: 'rec-opt-1',
    noRM: '004321',
    namaPasien: 'Siti Aminah',
    usia: 34,
    jenisKelamin: 'P',
    layanan: 'ranap',
    ruangId: 'ranap-khadijah-dewasa',
    unitNama: 'Ranap Khadijah',
    dpjpId: 'doc-hijrah',
    namaDokter: 'dr. Hijrah',
    tglMasuk: '2026-12-03',
    tglPulang: '2026-12-05',
    tglKembaliRM: '2026-12-06',
    diagnosaKode: 'O80.0',
    diagnosaNama: 'Single spontaneous delivery',
    checklist: createKlpcmChecklist(undefined, { defaultCompleted: true }),
    status: 'lengkap',
    petugasAssembling: 'Siti Hindun, S.Tr',
    catatanTambahan: [],
    updatedAt: '2026-12-06T10:00:00Z',
  };

  assert.equal(
    mapSimrsUnitToOptimusRoom('ranap-khadijah-dewasa', 'Ranap Khadijah'),
    'Ranap Khadijah'
  );
  assert.equal(mapSimrsUnitToOptimusRoom('unit-igd', 'IGD'), 'IGD');

  const rows24 = mapKlpcmRecordsToOptimus24Rows([sampleRecord], '2026-12');
  assert.equal(rows24.length, 1);
  assert.equal(rows24[0].no_rm, '004321');
  assert.equal(rows24[0].c5_kembali_24j, '1');
  assert.equal(rows24[0].c6_kembali_lebih_24j, '0');
  assert.equal(rows24[0].total, 1);

  const bundle = createEmptyOptimusBundle('2026-12');
  bundle.kelengkapan_24jam = rows24;
  bundle.keterangan = 'Audit Desember';
  bundle.hasil_analisis = 'Semua berkas lengkap 100%';

  const payload = buildOptimusIndicatorInputPayload({
    year: 2026,
    month: 12,
    bundle,
    existingId: 'opt-id-123',
  });

  assert.equal(payload.id, 'opt-id-123');
  assert.equal(payload.unit_id, OPTIMUS_UNIT_ID);
  assert.equal(payload.category_id, OPTIMUS_CATEGORY_ID);
  assert.equal(payload.indicator_id, OPTIMUS_INDICATOR_ID);
  assert.equal(payload.target, OPTIMUS_TARGET);
  assert.equal(payload.input_date, '2026-12-05');
  assert.equal(payload.numerator_value, 1);
  assert.equal(payload.denominator_value, 1);
  assert.equal(payload.achievement_percentage, 100);

  const decodedNotes = JSON.parse(payload.notes) as {
    keterangan: string;
    rekam_medis_details: {
      kelengkapan_24jam: unknown[];
      penyediaan_rm_rajal: string;
      penyediaan_rm_ranap: string;
      hasil_analisis: string;
    };
  };
  assert.equal(decodedNotes.keterangan, 'Audit Desember');
  assert.equal(decodedNotes.rekam_medis_details.kelengkapan_24jam.length, 1);
  assert.equal(decodedNotes.rekam_medis_details.penyediaan_rm_rajal, '00:02:00');
  assert.equal(
    decodedNotes.rekam_medis_details.hasil_analisis,
    'Semua berkas lengkap 100%'
  );
});

test('mergeKlpcmIntoOptimusBundle automatically syncs KLPCM records and enriches rooms/DPJP', () => {
  const sampleRecord: MedicalRecordFile = {
    id: 'rec-auto-1',
    noRM: '007788',
    namaPasien: 'Budi Santoso',
    usia: 45,
    jenisKelamin: 'L',
    layanan: 'ranap',
    ruangId: 'ranap-fatimah',
    unitNama: 'Ranap Fatimah',
    dpjpId: 'doc-hijrah',
    namaDokter: 'dr. Hijrah Saputra WR, Sp.PD',
    tglMasuk: '2026-12-04',
    tglPulang: '2026-12-06',
    tglKembaliRM: '2026-12-06',
    diagnosaKode: 'A09',
    diagnosaNama: 'Gastroenteritis',
    checklist: createKlpcmChecklist(undefined, { defaultCompleted: true }),
    status: 'lengkap',
    petugasAssembling: 'Siti Hindun, S.Tr',
    catatanTambahan: [],
    updatedAt: '2026-12-06T12:00:00Z',
  };

  const starter = createStarterOptimusBundle('2026-12', '2026-12-07');
  starter.review_pulang[0].no_rm = '007788';

  const merged = mergeKlpcmIntoOptimusBundle(starter, [sampleRecord], '2026-12');
  assert.equal(merged.kelengkapan_24jam.length, 1);
  assert.equal(merged.kelengkapan_24jam[0]?.id, 'k24-klpcm-rec-auto-1');
  assert.equal(merged.kelengkapan_24jam[0]?.nama_pasien, 'Budi Santoso');
  assert.equal(merged.kelengkapan_24jam[0]?.total, 1);
  assert.equal(merged.review_pulang[0]?.ruangan, 'Ranap Fatimah');
  assert.equal(merged.review_pulang[0]?.dpjp, 'dr. Hijrah Saputra WR, Sp.PD');

  const afterDismiss = mergeKlpcmIntoOptimusBundle(
    starter,
    [sampleRecord],
    '2026-12',
    { dismissedIds: new Set(['k24-klpcm-rec-auto-1']) }
  );
  assert.equal(afterDismiss.kelengkapan_24jam[0]?.no_rm, '');
});

test('mergeKlpcmIntoOptimusBundle samples all discharged Ranap records across Tab 1, Tab 2, and Tab 4', () => {
  const ranapUnaudit: MedicalRecordFile = {
    id: 'rec-ranap-q1',
    noRM: '112233',
    namaPasien: 'Siti Rahma',
    usia: 29,
    jenisKelamin: 'P',
    layanan: 'ranap',
    ruangId: 'ranap-khadijah-dewasa',
    unitNama: 'Ranap Khadijah',
    dpjpId: 'doc-hijrah',
    namaDokter: 'dr. Hijrah',
    tglMasuk: '2026-12-01',
    tglPulang: '2026-12-03',
    tglKembaliRM: '2026-12-03',
    diagnosaKode: 'O80.0',
    diagnosaNama: 'Partus',
    checklist: createKlpcmChecklist(undefined, { defaultCompleted: true }),
    status: 'belum_diaudit',
    petugasAssembling: 'SIMRS Khanza',
    catatanTambahan: [],
    updatedAt: '2026-12-03T10:00:00Z',
  };
  const rajalRec: MedicalRecordFile = {
    ...ranapUnaudit,
    id: 'rec-rajal-1',
    noRM: '445566',
    layanan: 'rajal',
    ruangId: 'poli-dalam',
    unitNama: 'Poli Penyakit Dalam',
  };

  const starter = createStarterOptimusBundle('2026-12', '2026-12-07');
  const merged = mergeKlpcmIntoOptimusBundle(
    starter,
    [ranapUnaudit, rajalRec],
    '2026-12'
  );
  assert.equal(merged.review_pulang.length, 1);
  assert.equal(merged.review_pulang[0]?.no_rm, '112233');
  assert.equal(merged.review_pulang[0]?.ruangan, 'Ranap Khadijah');
  assert.equal(merged.review_rm.length, 1);
  assert.equal(merged.review_rm[0]?.pengembalian_24_jam, '1');
  assert.equal(merged.kelengkapan_24jam.length, 1);
  assert.equal(merged.kelengkapan_24jam[0]?.no_rm, '112233');
});

test('buildSimrsOptimusBundleFromSnapshots & mergeSimrsOptimusBundle map Khanza EHR and protect manual edits', () => {
  const snapshot: SimrsRanapOptimusSnapshot = {
    noRawat: '2026/12/05/000010',
    noRM: '170001',
    namaPasien: 'Ahmad Fauzi',
    ruangan: 'Ranap Usman',
    dpjp: 'dr. Ferry',
    tglMasuk: '2026-12-03',
    tglKeluar: '2026-12-05',
    jamKeluar: '10:00:00',
    sttsPulang: 'Atas Persetujuan Dokter',
    hasResumeRow: true,
    hasDiagnosaAwal: true,
    hasAlasanDirawat: true,
    hasKeluhanRiwayat: true,
    hasPemFisik: true,
    hasLabOrder: false,
    hasLabInResume: false,
    hasRadOrder: true,
    hasRadInResume: false,
    hasTerapiRs: true,
    hasPerkembangan: true,
    hasAlergiInfo: true,
    hasDiagnosaUtama: true,
    hasDiagnosaSekunderRecord: false,
    hasDiagnosaSekunderText: false,
    hasProsedurRecord: false,
    hasProsedurText: false,
    hasKondisiKeluar: true,
    hasPengobatanDilanjutkan: true,
    hasTanggalKontrol: true,
    hasTerapiPulangRecord: true,
    hasTerapiPulangText: true,
    hasEdukasi: true,
    hasResumeDigitalSigned: false,
    returnedWithin24h: true,
    hasKeperawatanAwal: true,
    hasMedisAwal: true,
    hasMedisTanggal: true,
    hasMedisDiagnosa: true,
    hasMedisDokter: true,
    hasNyeriAwal: true,
    hasNyeriUlang: true,
    hasNyeriTataLaksana: true,
    hasJatuhAwal: true,
    hasJatuhUlang: false,
    hasCppt: true,
    hasCpptDateAndTime: true,
    hasCpptDokterVerify: true,
    hasRekonsiliasiObat: false,
    hasInformedConsent: false,
    hasInformedConsentPhoto: false,
    hasGeneralConsent: false,
    hasGeneralConsentPhoto: false,
  };
  const adoption: SimrsModuleAdoptionFlags = {
    hasAnyResumeRanap: true,
    hasAnyKeperawatanAwal: true,
    hasAnyMedisAwal: true,
    hasAnyNyeriUlang: true,
    hasAnyJatuhUlang: true,
    hasAnyRekonsiliasi: true,
    hasAnyInformedConsent: true,
    hasAnyGeneralConsent: false,
    hasAnyMutasiKembali: true,
    hasAnyCppt: true,
    hasAnyDigitalBerkas: false,
  };

  const simrsBundle = buildSimrsOptimusBundleFromSnapshots(
    '2026-12',
    [snapshot],
    adoption
  );
  assert.equal(simrsBundle.review_pulang.length, 1);
  assert.equal(simrsBundle.review_pulang[0]?.pem_penunjang_lab, 'TD');
  assert.equal(simrsBundle.review_pulang[0]?.pem_penunjang_rad, '0');
  assert.equal(simrsBundle.review_pulang[0]?.diagnosa_sekunder, 'TD');
  assert.equal(simrsBundle.review_pulang[0]?.autentikasi_dpjp_ttd, '');

  assert.equal(simrsBundle.review_rm[0]?.pengembalian_24_jam, '1');
  assert.equal(simrsBundle.review_rm[0]?.unsur_jatuh_ulang, '0');
  assert.equal(simrsBundle.review_rm[0]?.ic_ttd_pemberi, 'TD');
  assert.equal(simrsBundle.review_rm[0]?.gc_ttd_pemberi, '');

  assert.equal(simrsBundle.kelengkapan_24jam[0]?.total, 1);
  assert.equal(simrsBundle.kelengkapan_24jam[0]?.ruangan, 'Ranap Usman');
  assert.equal(simrsBundle.kelengkapan_24jam[0]?.keterangan, 'Lengkap');
  assert.equal(
    resolveOptimus24RoomName({ ruangan: '', keterangan: 'SIMRS Ranap Aisyah' }),
    'Ranap Aisyah'
  );
  assert.equal(
    resolveOptimus24RoomName({ ruangan: '', keterangan: 'KLPCM ICU' }),
    'ICU'
  );
  assert.equal(
    resolveOptimus24RoomName({ ruangan: '', keterangan: 'Tidak Lengkap' }),
    ''
  );

  const existing = createEmptyOptimusBundle('2026-12');
  const editedPulang = {
    ...simrsBundle.review_pulang[0],
    pem_penunjang_rad: '1' as const,
  };
  existing.review_pulang = [editedPulang];
  existing.manualRowIds = [editedPulang.id];

  const merged = mergeSimrsOptimusBundle(existing, simrsBundle);
  assert.equal(merged.review_pulang[0]?.pem_penunjang_rad, '1');
});
