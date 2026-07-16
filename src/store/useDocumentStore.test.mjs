import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function createStoreHarness(reviewPreferenceOverrides = {}) {
  const reviewPreferencesState = {
    tableColumnNames: {},
    spatialQueueOrder: false,
    autoConfirmPassedRuleValues: false,
    ...reviewPreferenceOverrides,
  };

  const module = loadTsModule(new URL('./useDocumentStore.ts', import.meta.url), {
    require: {
      zustand: {
        create(initializer) {
          let state;
          const set = (partial) => {
            const next = typeof partial === 'function' ? partial(state) : partial;
            if (next && typeof next === 'object') state = { ...state, ...next };
          };
          const get = () => state;
          state = initializer(set, get);
          const store = (selector) => (selector ? selector(state) : state);
          store.getState = get;
          return store;
        },
      },
      '@/lib/adapters/registry': {
        detectAndNormalize() {
          throw new Error('not needed for this test');
        },
      },
      '@/lib/tableColumnPreferences': {
        applyTableColumnNameOverrides: (document) => document,
      },
      '@/lib/documentPreparation': {
        prepareDocumentForReview: (document) => document,
      },
      '@/lib/reviewProfile': {
        isReviewableTableCell: () => true,
      },
      '@/lib/businessRules': {
        businessRuleNeedsReview: () => false,
      },
      '@/lib/uipath/readOnly': {
        isUiPathReadOnly: () => false,
      },
      './useReviewPreferencesStore': {
        useReviewPreferencesStore: {
          getState: () => reviewPreferencesState,
        },
      },
      '@/lib/documentTokens': {
        assembleTokenSelectionText(tokens) {
          return tokens.map((token) => token.text).join(' ');
        },
        selectedTokensById(tokens, tokenIds) {
          const tokenById = new Map(tokens.map((token) => [token.id, token]));
          return tokenIds.map((id) => tokenById.get(id)).filter(Boolean);
        },
      },
    },
  });

  return module.useDocumentStore;
}

function sampleDocument() {
  return {
    documentId: 'doc-1',
    documentType: 'invoice',
    documentTypeName: 'Invoice',
    pageCount: 1,
    fields: [
      {
        id: 'invoice-number',
        name: 'Invoice number',
        type: 'text',
        isMissing: true,
        values: [],
        value: null,
        displayValue: null,
        confidence: -1,
        verified: true,
        autoVerifiedByBusinessRule: true,
        autoVerifiedRuleIds: ['rule-1'],
        bboxes: [],
        notes: '',
      },
    ],
    tables: [
      {
        id: 'line-items',
        name: 'Line items',
        columnDefs: [{ id: 'description', name: 'Description', type: 'text' }],
        rows: [
          {
            confidence: -1,
            cells: [
              {
                columnId: 'description',
                value: null,
                displayValue: null,
                confidence: -1,
                verified: true,
                autoVerifiedByBusinessRule: true,
                autoVerifiedRuleIds: ['rule-2'],
                isMissing: true,
                bboxes: [],
              },
            ],
          },
        ],
      },
    ],
  };
}

test('spatial queue ordering applies to reviewable table-cell targets', () => {
  const source = readFileSync(new URL('./useDocumentStore.ts', import.meta.url), 'utf8');

  assert.match(source, /interface OrderedTableCellTarget/);
  assert.match(source, /function tableCellOrder\(document: CanonicalDocument\): OrderedTableCellTarget\[\]/);
  assert.match(source, /function spatialTableCellOrder\(document: CanonicalDocument\): OrderedTableCellTarget\[\]/);
  assert.match(source, /isReviewableTableCell\(document, table\.id, colIndex\)/);
  assert.match(source, /const orderedCells = spatialOrder \? spatialTableCellOrder\(document\) : tableCellOrder\(document\);/);
  assert.match(source, /orderedCells\.forEach\(\(\{ tableId, rowIndex, colIndex, cell \}, index\) =>/);
  assert.match(source, /order: ruleCount \+ orderedFields\.length \+ index/);
});

test('active table-cell order uses the same spatial ordering as the queue', () => {
  const source = readFileSync(new URL('./useDocumentStore.ts', import.meta.url), 'utf8');

  assert.match(source, /function activeCellOrder\(\s*document: CanonicalDocument,\s*activeCell: ActiveCell,\s*spatialOrder: boolean\s*\): number \| null/);
  assert.match(source, /const orderedCells = spatialOrder \? spatialTableCellOrder\(document\) : tableCellOrder\(document\);/);
  assert.match(source, /return cellIndex >= 0 \? document\.fields\.length \+ cellIndex : null;/);
  assert.match(source, /return ruleCount \+ cellOrder;/);
});

test('business rule cell target navigation respects spatial queue order', () => {
  const source = readFileSync(new URL('./useDocumentStore.ts', import.meta.url), 'utf8');

  assert.match(source, /function businessRuleReviewTargets\(/);
  assert.match(source, /const spatialOrder = useReviewPreferencesStore\.getState\(\)\.spatialQueueOrder;/);
  assert.match(source, /return spatialOrder \? spatialBusinessRuleTargetOrder\(document, actionableTargets\) : actionableTargets;/);
  assert.match(source, /const targets = businessRuleReviewTargets\(document, rule\.relatedTargets\);/);
  assert.match(source, /businessRuleReviewTargets\(document, rule\.relatedTargets\)\[0\]/);
});

test('spatial field queue puts valued unreferenced fields before missing fields', () => {
  const useDocumentStore = createStoreHarness({ spatialQueueOrder: true });
  const document = {
    ...sampleDocument(),
    fields: [
      {
        id: 'missing-field',
        name: 'Missing field',
        type: 'text',
        isMissing: true,
        values: [],
        value: null,
        displayValue: null,
        confidence: -1,
        verified: false,
        bboxes: [],
      },
      {
        id: 'classification',
        name: 'Classification',
        type: 'text',
        isMissing: false,
        values: [{ value: 'Invoice', displayValue: 'Invoice', confidence: 0.5, verified: false, bboxes: [] }],
        value: 'Invoice',
        displayValue: 'Invoice',
        confidence: 0.5,
        verified: false,
        bboxes: [],
      },
    ],
    tables: [],
  };

  useDocumentStore.getState().loadCanonicalDocument(document);

  assert.equal(useDocumentStore.getState().activeFieldId, 'classification');

  useDocumentStore.getState().verifyField('classification');
  useDocumentStore.getState().advanceToNextReviewTarget();

  assert.equal(useDocumentStore.getState().activeFieldId, 'missing-field');
});

test('document mutations are blocked when a UiPath action is read-only', () => {
  const source = readFileSync(new URL('./useDocumentStore.ts', import.meta.url), 'utf8');

  assert.match(source, /import \{ isUiPathReadOnly \} from '@\/lib\/uipath\/readOnly';/);
  assert.match(source, /function canMutateReviewState\(\): boolean/);
  assert.match(source, /return !isUiPathReadOnly\(\);/);
  assert.match(source, /verifyField\(fieldId\) \{\s*if \(!canMutateReviewState\(\)\) return;/);
  assert.match(source, /updateFieldValue\(fieldId, value\) \{\s*if \(!canMutateReviewState\(\)\) return;/);
  assert.match(source, /updateTableCellValue\(tableId, rowIndex, colIndex, value\) \{\s*if \(!canMutateReviewState\(\)\) return;/);
});

test('document store can confirm all current unverified review values before submit', () => {
  const source = readFileSync(new URL('./useDocumentStore.ts', import.meta.url), 'utf8');

  assert.match(source, /confirmUnverifiedReviewTargets\(\): void;/);
  assert.match(source, /function confirmFieldCurrentValue\(field: CanonicalField\): CanonicalField/);
  assert.match(source, /values: field\.values\.map\(\(value\) => \(\{ \.\.\.value, verified: true \}\)\)/);
  assert.match(source, /function confirmTableCellCurrentValue\(cell: CanonicalTableCell\): CanonicalTableCell/);
  assert.match(source, /confirmUnverifiedReviewTargets\(\) \{\s*if \(!canMutateReviewState\(\)\) return;/);
  assert.match(source, /fields: state\.document\.fields\.map\(confirmFieldCurrentValue\)/);
  assert.match(source, /cells: row\.cells\.map\(confirmTableCellCurrentValue\)/);
});

test('applying token selection to an active field replaces value and attribution', () => {
  const useDocumentStore = createStoreHarness();
  const bbox = { page: 0, x: 0.2, y: 0.3, w: 0.1, h: 0.02 };

  useDocumentStore.getState().loadCanonicalDocument(sampleDocument());
  useDocumentStore.getState().loadDocumentTokens([
    { id: 'token-1', page: 0, text: 'INV-001', bbox, indexInText: 0 },
  ]);
  useDocumentStore.getState().setTokenSelection({ tokenIds: ['token-1'], page: 0 });
  useDocumentStore.getState().setActiveField('invoice-number');

  assert.equal(useDocumentStore.getState().applyTokenSelectionToActiveTarget(), true);

  const field = useDocumentStore.getState().document.fields[0];
  assert.equal(field.value, 'INV-001');
  assert.equal(field.displayValue, 'INV-001');
  assert.equal(field.isMissing, false);
  assert.equal(field.verified, false);
  assert.equal(field.confidence, 1);
  assert.deepEqual(plain(field.bboxes), [bbox]);
  assert.equal(field.values[0].value, 'INV-001');
  assert.equal(field.values[0].confidence, 1);
  assert.equal(field.autoVerifiedByBusinessRule, undefined);
  assert.deepEqual(plain(useDocumentStore.getState().tokenSelection.tokenIds), []);
});

test('applying a drawn token region to an originally missing field preserves the typed value', () => {
  const useDocumentStore = createStoreHarness();
  const tokenBox = { page: 0, x: 0.36, y: 0.25, w: 0.02, h: 0.02 };
  const drawnBox = { page: 0, x: 0.35, y: 0.24, w: 0.12, h: 0.03 };
  const document = sampleDocument();
  document.fields[0].originalValue = null;
  document.fields[0].originalDisplayValue = null;
  document.fields[0].originalIsMissing = true;

  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().loadDocumentTokens([
    { id: 'token-1', page: 0, text: '*', bbox: tokenBox, indexInText: 0 },
  ]);
  useDocumentStore.getState().setActiveField('invoice-number');
  useDocumentStore.getState().updateFieldValue('invoice-number', '56,250.00');
  useDocumentStore
    .getState()
    .setTokenSelection({ tokenIds: ['token-1'], page: 0, bbox: drawnBox });

  assert.equal(useDocumentStore.getState().applyTokenSelectionToActiveTarget(), true);

  const field = useDocumentStore.getState().document.fields[0];
  assert.equal(field.value, '56,250.00');
  assert.equal(field.displayValue, '56,250.00');
  assert.equal(field.isMissing, false);
  assert.deepEqual(plain(field.bboxes), [drawnBox]);
  assert.deepEqual(plain(field.values[0].bboxes), [drawnBox]);
});

test('applying token selection to an active table cell replaces value and attribution', () => {
  const useDocumentStore = createStoreHarness();
  const bbox = { page: 0, x: 0.4, y: 0.5, w: 0.1, h: 0.02 };

  useDocumentStore.getState().loadCanonicalDocument(sampleDocument());
  useDocumentStore.getState().loadDocumentTokens([
    { id: 'token-1', page: 0, text: 'Consulting', bbox, indexInText: 0 },
  ]);
  useDocumentStore.getState().setTokenSelection({ tokenIds: ['token-1'], page: 0 });
  useDocumentStore.getState().setActiveCell({ tableId: 'line-items', rowIndex: 0, colIndex: 0 });

  assert.equal(useDocumentStore.getState().applyTokenSelectionToActiveTarget(), true);

  const cell = useDocumentStore.getState().document.tables[0].rows[0].cells[0];
  assert.equal(cell.value, 'Consulting');
  assert.equal(cell.displayValue, 'Consulting');
  assert.equal(cell.isMissing, false);
  assert.equal(cell.verified, false);
  assert.equal(cell.confidence, 1);
  assert.deepEqual(plain(cell.bboxes), [bbox]);
  assert.equal(cell.autoVerifiedByBusinessRule, undefined);
});

test('applying token selection with no active target does not mutate the document', () => {
  const useDocumentStore = createStoreHarness();
  const document = sampleDocument();

  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().loadDocumentTokens([
    {
      id: 'token-1',
      page: 0,
      text: 'INV-001',
      bbox: { page: 0, x: 0.2, y: 0.3, w: 0.1, h: 0.02 },
      indexInText: 0,
    },
  ]);
  useDocumentStore.getState().setTokenSelection({ tokenIds: ['token-1'], page: 0 });
  useDocumentStore.getState().setActiveField(null);
  useDocumentStore.getState().setActiveCell(null);

  const before = JSON.stringify(useDocumentStore.getState().document);
  assert.equal(useDocumentStore.getState().applyTokenSelectionToActiveTarget(), false);
  assert.equal(JSON.stringify(useDocumentStore.getState().document), before);
  assert.deepEqual(plain(useDocumentStore.getState().tokenSelection.tokenIds), ['token-1']);
});
