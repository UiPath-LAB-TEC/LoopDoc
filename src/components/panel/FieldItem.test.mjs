import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('field rows render canonical field type symbols', () => {
  const source = readFileSync(new URL('./FieldItem.tsx', import.meta.url), 'utf8');

  assert.match(source, /import FieldTypeBadge from '@\/components\/common\/FieldTypeBadge';/);
  assert.match(source, /<FieldTypeBadge type=\{field\.type\} \/>/);
});
