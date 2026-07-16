import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('document viewer waits for media page dimensions before rendering bbox overlays', () => {
  const source = readFileSync(new URL('./DocumentViewer.tsx', import.meta.url), 'utf8');

  assert.match(source, /const mediaPageReady = Boolean\(mediaUrl && pageSize && scaledPageSize && rotatedPageSize\);/);
  assert.match(source, /if \(!focusMode \|\| !document \|\| !containerRef\.current \|\| \(mediaUrl && !mediaPageReady\)\) return;/);
  assert.match(source, /\{document && mediaPageReady && \(/);
  assert.match(source, /<TokenSelectionOverlay currentPage=\{currentPage\} \/>/);
  assert.match(
    source,
    /\{document && mediaPageReady && \([\s\S]+<BboxOverlay document=\{document\} currentPage=\{currentPage\} \/>[\s\S]+<ValidationPopover document=\{document\} currentPage=\{currentPage\} \/>[\s\S]+\)\}/
  );
});

test('document viewer shows a target hint when OCR tokens are selected without an active target', () => {
  const source = readFileSync(new URL('./DocumentViewer.tsx', import.meta.url), 'utf8');

  assert.match(
    source,
    /const hasTokenSelection = useDocumentStore\(\s*\(s\) => s\.tokenSelection\.tokenIds\.length > 0 \|\| Boolean\(s\.tokenSelection\.bbox\)\s*\);/
  );
  assert.match(source, /const showTokenTargetHint = hasTokenSelection && !activeFieldId && !activeCell;/);
  assert.match(source, /Select a field or cell before linking/);
});

test('document viewer pans out for missing regular fields before bbox zooming', () => {
  const source = readFileSync(new URL('./DocumentViewer.tsx', import.meta.url), 'utf8');

  assert.match(source, /function activeFieldNeedsSearchView\(/);
  assert.match(source, /field\.isMissing && field\.bboxes\.length === 0/);
  assert.match(
    source,
    /const shouldUseMissingFieldSearchView = activeFieldNeedsSearchView\(\s*document,\s*activeFieldId\s*\);/
  );
  assert.match(
    source,
    /if \(shouldUseMissingFieldSearchView\) \{\s*lastValidationZoomRequest\.current = focusRequestId;\s*setZoomMode\('fit'\);\s*setValidationZoom\('fit', 1\);\s*return;\s*\}/
  );
});
