import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

function loadFieldTypeSymbolsModule() {
  return loadTsModule(new URL('./fieldTypeSymbols.ts', import.meta.url));
}

test('returns compact symbols for UiPath field types', () => {
  const { fieldTypeSymbol } = loadFieldTypeSymbolsModule();

  assert.equal(fieldTypeSymbol('text'), 'Aa');
  assert.equal(fieldTypeSymbol('name'), 'Nm');
  assert.equal(fieldTypeSymbol('address'), 'Ad');
  assert.equal(fieldTypeSymbol('keyword'), 'Kw');
  assert.equal(fieldTypeSymbol('set'), 'Set');
  assert.equal(fieldTypeSymbol('number'), '01');
  assert.equal(fieldTypeSymbol('monetaryQuantity'), '$');
  assert.equal(fieldTypeSymbol('date'), 'Dt');
  assert.equal(fieldTypeSymbol('boolean'), 'Yn');
  assert.equal(fieldTypeSymbol('unknown'), '?');
});

test('returns readable labels for field type badges', () => {
  const { fieldTypeLabel } = loadFieldTypeSymbolsModule();

  assert.equal(fieldTypeLabel('monetaryQuantity'), 'Monetary quantity');
  assert.equal(fieldTypeLabel('fieldGroup'), 'Field group');
});
