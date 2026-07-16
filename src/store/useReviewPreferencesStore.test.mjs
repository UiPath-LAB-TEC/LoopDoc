import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('review preferences persist validation pane orientation', () => {
  const source = readFileSync(new URL('./useReviewPreferencesStore.ts', import.meta.url), 'utf8');

  assert.match(source, /export type ValidationPaneSide = 'left' \| 'right';/);
  assert.match(source, /validationPaneSide: ValidationPaneSide;/);
  assert.match(source, /setValidationPaneSide\(side: ValidationPaneSide\): void;/);
  assert.match(source, /validationPaneSide: 'right'/);
  assert.match(source, /setValidationPaneSide\(side\) \{\s*set\(\{ validationPaneSide: side \}\);\s*\}/);
  assert.match(source, /\{ name: 'loopdoc-review-preferences' \}/);
});
