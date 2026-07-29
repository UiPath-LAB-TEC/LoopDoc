import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

function slicer() {
  return loadTsModule(new URL('./rawOcrText.ts', import.meta.url));
}

test('raw OCR slicer preserves exact source slices rather than DOM word text', () => {
  const text = 'prefix <tag>  first\npage  \n--SECOND--\ntrailing';
  const result = slicer().sliceRawOcrTextByPage(text, {
    Pages: [{
      PageIndex: 0,
      Sections: [{ WordGroups: [{ Words: [{ IndexInText: 7, Text: 'tag first page' }] }] }],
    }, {
      pageIndex: 1,
      sections: [{ wordGroups: [{ words: [{ indexInText: 29, text: 'SECOND' }] }] }],
    }],
  }, 2);

  assert.deepEqual(JSON.parse(JSON.stringify(result.pages)), [
    { status: 'available', page: 0, text: '<tag>  first\npage  \n--' },
    { status: 'available', page: 1, text: 'SECOND--\ntrailing' },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.warnings)), []);
});

test('raw OCR slicer rejects every page in a non-monotonic cross-page overlap', () => {
  const result = slicer().sliceRawOcrTextByPage('0123456789abcdefghijABCDEFGHIJisolated', {
    pages: [{
      pageIndex: 0,
      sections: [{ wordGroups: [{ words: [{ indexInText: 10 }] }] }],
    }, {
      PageIndex: 1,
      Sections: [{ WordGroups: [{ Words: [{ IndexInText: 20 }] }] }],
    }, {
      pageIndex: 2,
      sections: [{ wordGroups: [{ words: [{ indexInText: 0 }] }] }],
    }, {
      pageIndex: 3,
      sections: [{ wordGroups: [{ words: [{ indexInText: 30 }] }] }],
    }],
  }, 4);

  assert.deepEqual(JSON.parse(JSON.stringify(result.pages.map(({ warning, ...page }) => page))), [
    { status: 'unavailable', page: 0, text: null },
    { status: 'unavailable', page: 1, text: null },
    { status: 'unavailable', page: 2, text: null },
    { status: 'available', page: 3, text: 'isolated' },
  ]);
  assert.equal(result.pages[0].warning.code, 'cross-page-word-index-conflict');
  assert.equal(result.pages[1].warning.code, 'invalid-page-boundary');
  assert.equal(result.pages[2].warning.code, 'cross-page-word-index-conflict');
});
