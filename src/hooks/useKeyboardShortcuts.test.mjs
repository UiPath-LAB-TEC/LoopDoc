import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('keyboard shortcuts link selected OCR tokens with L and clear them first on Escape', () => {
  const source = readFileSync(new URL('./useKeyboardShortcuts.ts', import.meta.url), 'utf8');

  assert.match(source, /const tokenSelection = useDocumentStore\(\(s\) => s\.tokenSelection\);/);
  assert.match(source, /const clearTokenSelection = useDocumentStore\(\(s\) => s\.clearTokenSelection\);/);
  assert.match(source, /const applyTokenSelectionToActiveTarget = useDocumentStore\(\(s\) => s\.applyTokenSelectionToActiveTarget\);/);
  assert.match(source, /const hasTokenSelection = tokenSelection\.tokenIds\.length > 0 \|\| Boolean\(tokenSelection\.bbox\);/);
  assert.match(source, /if \(hasTokenSelection\) \{\s*clearTokenSelection\(\);\s*return;\s*\}/);
  assert.match(source, /case 'l':\s*case 'L':/);
  assert.match(source, /applyTokenSelectionToActiveTarget\(\);/);
});
