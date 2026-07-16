import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('user prompt applies Apollo theme classes from the color mode preference', () => {
  const source = readFileSync(new URL('./UserPrompt.tsx', import.meta.url), 'utf8');

  assert.match(source, /review-shell apollo-design \$\{colorMode\}/);
  assert.doesNotMatch(source, /data-font-pairing/);
  assert.doesNotMatch(source, /data-accent/);
  assert.doesNotMatch(source, /const fontPairing = useReviewPreferencesStore/);
  assert.doesNotMatch(source, /const accent = useReviewPreferencesStore/);
});
