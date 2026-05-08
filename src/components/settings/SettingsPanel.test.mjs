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
