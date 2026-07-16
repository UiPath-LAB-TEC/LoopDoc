import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('table column headers render canonical field type symbols', () => {
  const source = readFileSync(new URL('./TableGrid.tsx', import.meta.url), 'utf8');

  assert.match(source, /import FieldTypeBadge from '@\/components\/common\/FieldTypeBadge';/);
  assert.match(source, /<FieldTypeBadge type=\{column\.type\} \/>/);
});
