import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

function loadBboxesModule() {
  return loadTsModule(new URL('./bboxes.ts', import.meta.url));
}

test('display bboxes avoid overlapping adjacent OCR rows with outlier token heights', () => {
  const { displayBboxes } = loadBboxesModule();
  const pageWidth = 612;
  const pageHeight = 792;
  const bbox = ([top, left, width, height]) => ({
    page: 0,
    x: left / pageWidth,
    y: top / pageHeight,
    w: width / pageWidth,
    h: height / pageHeight,
  });

  const displayLines = displayBboxes([
    bbox([110.35, 371.72, 30.26, 16.67]),
    bbox([113.9368, 405.6845, 22.9239, 7.6421]),
    bbox([125.33, 371.2, 15.2, 9.6]),
    bbox([126.4421, 390.4018, 27.092, 8.3368]),
    bbox([122.35, 421.32, 13.75, 16.67]),
  ]);
  const [nameLine, addressLine] = displayLines;

  assert.equal(displayLines.length, 2);
  assert.ok(nameLine.y + nameLine.h <= addressLine.y);
});
