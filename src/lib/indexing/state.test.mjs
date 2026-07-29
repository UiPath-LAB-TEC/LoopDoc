import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';

const catalog = loadTsModule(new URL('./catalog.ts', import.meta.url));
const state = loadTsModule(new URL('./state.ts', import.meta.url), {
  require: {
    './catalog': catalog,
  },
});

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

test('predicted parsing distinguishes disabled input from enabled empty, valid, and invalid predictions', () => {
  assert.equal(state.parsePredictedIndexCodes(undefined), undefined);
  assert.equal(state.parsePredictedIndexCodes(null), undefined);
  assert.deepEqual(plain(state.parsePredictedIndexCodes([])), { entries: [], warnings: [] });

  const malformed = state.parsePredictedIndexCodes('Replacement');
  assert.equal(malformed.entries.length, 0);
  assert.equal(malformed.warnings.length, 1);

  const parsed = state.parsePredictedIndexCodes([
    ' replacement ',
    'FullSurrender>ACH Surrenders',
    'fullsurrender   >   ach surrenders',
    '',
    7,
    'Unknown Code',
  ]);

  assert.deepEqual(plain(parsed.entries.map((entry) => entry.code)), [
    'Replacement',
    'FullSurrender > ACH Surrenders',
    'Unknown Code',
  ]);
  assert.equal(parsed.entries.every((entry) => entry.verified === false), true);
  assert.equal(parsed.entries[2].warning, 'Not in catalog');
  assert.equal(parsed.warnings.length, 1);
});

test('manual add is catalog-only, verified immediately, and verifies predicted duplicates', () => {
  const predicted = state.parsePredictedIndexCodes(['replacement']);
  const verifiedDuplicate = state.addManualIndexEntry(predicted, 'Replacement');

  assert.equal(verifiedDuplicate.entries.length, 1);
  assert.equal(verifiedDuplicate.entries[0].verified, true);
  assert.equal(verifiedDuplicate.entries[0].source, 'predicted');

  const manual = state.addManualIndexEntry(state.emptyIndexingState(), 'FullSurrender', 'ACH Surrenders');
  assert.equal(manual.entries.length, 1);
  assert.equal(manual.entries[0].code, 'FullSurrender > ACH Surrenders');
  assert.equal(manual.entries[0].verified, true);
  assert.equal(manual.entries[0].source, 'manual');

  assert.equal(state.addManualIndexEntry(manual, 'FullSurrender > ACH Surrenders'), manual);
  assert.equal(state.addManualIndexEntry(manual, 'FullSurrender', 'Reg 60'), manual);

  const unchanged = state.addManualIndexEntry(manual, 'Unknown');
  assert.equal(unchanged, manual);
});

test('index entry ordering groups verified first and final output alphabetizes all retained codes', () => {
  const indexing = {
    warnings: [],
    entries: [
      { id: '1', code: 'Replacement', verified: false, source: 'predicted' },
      { id: '2', code: 'FullSurrender > ACH Surrenders', verified: true, source: 'manual' },
    ],
  };

  assert.deepEqual(plain(state.sortIndexEntriesForUi(indexing.entries).map((entry) => entry.code)), [
    'FullSurrender > ACH Surrenders',
    'Replacement',
  ]);
  assert.deepEqual(plain(state.sortedFinalIndexCodes(indexing)), [
    'FullSurrender > ACH Surrenders',
    'Replacement',
  ]);
});
