import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./reviewAppearance.ts', import.meta.url), 'utf8');

test('review appearance exposes locked Apollo overlay accent palettes', () => {
  assert.match(source, /export function apolloAccentPalette\(colorMode: ReviewColorMode\)/);
  assert.match(source, /stroke: '#0067df'/);
  assert.match(source, /stroke: '#66adff'/);
  assert.doesNotMatch(source, /export const REVIEW_ACCENTS/);
  assert.doesNotMatch(source, /export const REVIEW_FONT_PAIRINGS/);
  assert.doesNotMatch(source, /accent === 'teal'/);
  assert.doesNotMatch(source, /accent === 'violet'/);
});
