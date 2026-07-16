import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('token selection overlay keeps token highlights visible when a drawn region exists', () => {
  const source = readFileSync(new URL('./TokenSelectionOverlay.tsx', import.meta.url), 'utf8');

  assert.match(source, /\{selectedRegion && \(/);
  assert.match(source, /\{selectedTokens\.map\(\(token\) => \(/);
  assert.doesNotMatch(source, /selectedRegion\s*\?\s*\([\s\S]+selectedTokens\.map/);
});
