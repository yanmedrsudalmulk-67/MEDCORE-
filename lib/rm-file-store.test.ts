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
      activeStaffId: 'staff-rina',
    };
    const finalState = {
      ...INITIAL_MEDIKA_STATE,
      activeStaffId: 'staff-dedi',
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
          petugasInput: 'Dedi Pratama, S.Tr.RMIK',
        },
      ],
    };

    await Promise.all([
      writeStoreToFile(firstState, targetFile),
      writeStoreToFile(finalState, targetFile),
    ]);

    const afterRead = await readStoreFromFile(targetFile);
    assert.equal(afterRead.fileExists, true);
    assert.equal(afterRead.state.activeStaffId, 'staff-dedi');
    assert.equal(
      afterRead.state.expeditionRows.some((r) => r.id === 'exp-test-persist'),
      true
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
