import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

function loadDocumentTokensModule() {
  return loadTsModule(new URL('./documentTokens.ts', import.meta.url));
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

test('normalizes PascalCase UiPath DOM word boxes into document tokens', () => {
  const { normalizeDocumentTokens } = loadDocumentTokensModule();

  const tokens = normalizeDocumentTokens({
    Pages: [
      {
        PageIndex: 0,
        Size: [800, 1000],
        Sections: [
          {
            WordGroups: [
              {
                Words: [
                  {
                    Text: 'Invoice',
                    Box: [100, 80, 160, 20],
                    IndexInText: 5,
                    VisualLineNumber: 2,
                    OcrConfidence: 0.98,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  assert.deepEqual(plain(tokens), [
    {
      id: 'p0-w0',
      page: 0,
      text: 'Invoice',
      bbox: { page: 0, x: 0.1, y: 0.1, w: 0.2, h: 0.02 },
      indexInText: 5,
      textLength: 7,
      sourcePageWidth: 800,
      sourcePageHeight: 1000,
      sourceBoxes: [[100, 80, 160, 20]],
      visualLineNumber: 2,
      ocrConfidence: 0.98,
    },
  ]);
});

test('retains exact UiPath source geometry needed for group re-attribution', () => {
  const { normalizeDocumentTokens } = loadDocumentTokensModule();

  const [token] = normalizeDocumentTokens({
    pages: [{
      pageIndex: 3,
      size: [612, 792],
      sections: [{ wordGroups: [{ words: [{
        text: 'PO-42',
        box: [120, 48, 80, 16],
        indexInText: 91,
      }] }]}],
    }],
  });

  assert.deepEqual(plain({
    page: token.page,
    pageWidth: token.sourcePageWidth,
    pageHeight: token.sourcePageHeight,
    textStartIndex: token.indexInText,
    textLength: token.textLength,
    boxes: token.sourceBoxes,
  }), {
    page: 3,
    pageWidth: 612,
    pageHeight: 792,
    textStartIndex: 91,
    textLength: 5,
    boxes: [[120, 48, 80, 16]],
  });
});

test('normalizes UiPath DOM page sizes stored as [x, y, width, height]', () => {
  const { normalizeDocumentTokens } = loadDocumentTokensModule();

  const tokens = normalizeDocumentTokens({
    Pages: [
      {
        PageIndex: 0,
        Size: [0, 0, 800, 1000],
        Sections: [
          {
            WordGroups: [
              {
                Words: [
                  {
                    Text: 'Florida',
                    Box: [100, 80, 160, 20],
                    IndexInText: 0,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  assert.equal(tokens.length, 1);
  assert.deepEqual(plain(tokens[0].bbox), { page: 0, x: 0.1, y: 0.1, w: 0.2, h: 0.02 });
});

test('normalizes SDK/camelCase DOM shape and ignores unusable pages and boxes', () => {
  const { normalizeDocumentTokens } = loadDocumentTokensModule();

  const tokens = normalizeDocumentTokens({
    pages: [
      {
        pageIndex: 1,
        size: [200, 400],
        sections: [
          {
            wordGroups: [
              {
                words: [
                  { text: 'Alpha', box: [40, 20, 30, 10], indexInText: 10 },
                  { text: '', box: [40, 60, 30, 10], indexInText: 16 },
                  { text: 'Bad', box: [40, 60, 0, 10], indexInText: 20 },
                ],
              },
            ],
          },
        ],
      },
      {
        pageIndex: 2,
        size: [0, 100],
        sections: [
          { wordGroups: [{ words: [{ text: 'Ignored', box: [1, 1, 1, 1] }] }] },
        ],
      },
    ],
  });

  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].text, 'Alpha');
  assert.deepEqual(plain(tokens[0].bbox), { page: 1, x: 0.1, y: 0.1, w: 0.15, h: 0.025 });
});

test('rejects invalid DOM page indexes, origins, and extents without discarding valid sibling tokens', () => {
  const { normalizeDocumentTokens } = loadDocumentTokensModule();
  const tokens = normalizeDocumentTokens({ pages: [{ pageIndex: -1, size: [100, 100], sections: [{ wordGroups: [{ words: [{ text: 'bad-page', box: [1, 1, 2, 2] }] }] }] }, {
    pageIndex: 0, size: [100, 100], sections: [{ wordGroups: [{ words: [
      { text: 'negative-origin', box: [-1, 1, 2, 2] },
      { text: 'outside', box: [90, 90, 20, 20] },
      { text: 'valid', box: [10, 20, 30, 10] },
    ] }] }],
  }] });

  assert.deepEqual(plain(tokens.map((token) => token.text)), ['valid']);
});

test('selects only current-page tokens whose boxes intersect the drag rectangle', () => {
  const { selectTokensInRect } = loadDocumentTokensModule();
  const tokens = [
    { id: 'a', page: 0, text: 'A', bbox: { page: 0, x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, indexInText: 0 },
    { id: 'b', page: 0, text: 'B', bbox: { page: 0, x: 0.3, y: 0.3, w: 0.1, h: 0.1 }, indexInText: 2 },
    { id: 'c', page: 1, text: 'C', bbox: { page: 1, x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, indexInText: 4 },
  ];

  const selected = selectTokensInRect(tokens, 0, { page: 0, x: 0.19, y: 0.19, w: 0.2, h: 0.2 });

  assert.deepEqual(selected.map((token) => token.id), ['a', 'b']);
});

test('assembles selected token text in visual-line order with line breaks', () => {
  const { assembleTokenSelectionText } = loadDocumentTokensModule();
  const tokens = [
    { id: 'b', page: 0, text: 'World', bbox: { page: 0, x: 0.25, y: 0.1, w: 0.1, h: 0.02 }, indexInText: 6, visualLineNumber: 1 },
    { id: 'c', page: 0, text: 'Total', bbox: { page: 0, x: 0.1, y: 0.2, w: 0.1, h: 0.02 }, indexInText: 12, visualLineNumber: 2 },
    { id: 'a', page: 0, text: 'Hello', bbox: { page: 0, x: 0.1, y: 0.1, w: 0.1, h: 0.02 }, indexInText: 0, visualLineNumber: 1 },
  ];

  assert.equal(assembleTokenSelectionText(tokens), 'Hello World\nTotal');
});

test('assembles same-line tokens left-to-right despite OCR vertical jitter', () => {
  const { assembleTokenSelectionText } = loadDocumentTokensModule();
  const tokens = [
    { id: 'e', page: 0, text: 'E', bbox: { page: 0, x: 0.52, y: 0.3094, w: 0.02, h: 0.03 }, indexInText: 29, visualLineNumber: 2 },
    { id: 'class', page: 0, text: 'CLASS', bbox: { page: 0, x: 0.4, y: 0.3099, w: 0.1, h: 0.03 }, indexInText: 23, visualLineNumber: 2 },
  ];

  assert.equal(assembleTokenSelectionText(tokens), 'CLASS E');
});
