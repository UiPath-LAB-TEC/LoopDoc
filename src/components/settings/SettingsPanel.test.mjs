import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('settings panel exposes Apollo mode and density but not custom brand controls', () => {
  const source = readFileSync(new URL('./SettingsPanel.tsx', import.meta.url), 'utf8');

  assert.match(source, /REVIEW_COLOR_MODES/);
  assert.match(source, /REVIEW_DENSITIES/);
  assert.match(source, /title="Apollo theme"/);
  assert.match(source, /title="Density"/);
  assert.doesNotMatch(source, /REVIEW_FONT_PAIRINGS/);
  assert.doesNotMatch(source, /REVIEW_ACCENTS/);
  assert.doesNotMatch(source, /setFontPairing/);
  assert.doesNotMatch(source, /setAccent/);
  assert.doesNotMatch(source, /Font Pairing/);
  assert.doesNotMatch(source, /title="Accent"/);
});

test('settings panel exposes persisted validation pane orientation controls', () => {
  const source = readFileSync(new URL('./SettingsPanel.tsx', import.meta.url), 'utf8');

  assert.match(source, /PanelLeft/);
  assert.match(source, /PanelRight/);
  assert.match(source, /const validationPaneSide = useReviewPreferencesStore\(\(s\) => s\.validationPaneSide\);/);
  assert.match(source, /const setValidationPaneSide = useReviewPreferencesStore\(\(s\) => s\.setValidationPaneSide\);/);
  assert.match(source, /title="Validation Pane"/);
  assert.match(source, /data-active=\{validationPaneSide === 'left'\}/);
  assert.match(source, /onClick=\{\(\) => setValidationPaneSide\('left'\)\}/);
  assert.match(source, /data-active=\{validationPaneSide === 'right'\}/);
  assert.match(source, /onClick=\{\(\) => setValidationPaneSide\('right'\)\}/);
});
