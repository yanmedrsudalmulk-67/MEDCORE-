import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  normalizeStoreState,
  readStoreFromFile,
  resolveAppRoot,
  writeStoreToFile,
} from './rm-file-store';
import { INITIAL_MEDIKA_STATE } from './rm-seed';
import { summarizeRmeServiceOption1 } from './rm-calculations';
import {
  findPatientInSimrsRmeCache,
  readSimrsRmeCache,
  readSimrsRmeTrendCache,
  readSimrsTopDiseasesCache,
  writeSimrsRmeCache,
  writeSimrsRmeTrendCache,
  writeSimrsTopDiseasesCache,
} from './simrs-cache';
import type { RmePatientAuditRow, TopDiseasesReportPayload } from './rm-types';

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
  });
  assert.ok(normalized);
  assert.equal(normalized.records.length, INITIAL_MEDIKA_STATE.records.length);
  assert.equal(normalized.doctors.length, INITIAL_MEDIKA_STATE.doctors.length);
  assert.equal(normalized.activeStaffId, INITIAL_MEDIKA_STATE.activeStaffId);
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
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
