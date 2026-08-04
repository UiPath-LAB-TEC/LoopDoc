import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';

const catalog = loadTsModule(new URL('./catalog.ts', import.meta.url));

test('catalog matching is case-insensitive and returns canonical casing', () => {
  assert.equal(catalog.matchCatalogCode('replacement'), 'Replacement');
  assert.equal(catalog.matchCatalogCode('fullsurrender > ach surrenders'), 'FullSurrender > ACH Surrenders');
});

test('catalog matching normalizes whitespace around the parent-child separator', () => {
  assert.equal(catalog.matchCatalogCode('FullSurrender>ACH Surrenders'), 'FullSurrender > ACH Surrenders');
  assert.equal(catalog.matchCatalogCode('FullSurrender   >   ACH Surrenders'), 'FullSurrender > ACH Surrenders');
});
