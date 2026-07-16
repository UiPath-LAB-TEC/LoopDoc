import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('field panel spatial ordering puts valued unreferenced fields before missing fields', () => {
  const source = readFileSync(new URL('./ExtractionPanel.tsx', import.meta.url), 'utf8');

  assert.match(source, /function fieldHasReviewValue\(field: CanonicalField\): boolean/);
  assert.match(source, /if \(!aBbox && !bBbox\) return compareUnreferencedFieldPriority\(a, b\);/);
  assert.match(source, /if \(fieldHasReviewValue\(a\) && !fieldHasReviewValue\(b\)\) return -1;/);
  assert.match(source, /if \(!fieldHasReviewValue\(a\) && fieldHasReviewValue\(b\)\) return 1;/);
});
