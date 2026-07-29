import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function createStoreHarness(reviewPreferenceOverrides = {}, { readOnly = false } = {}) {
  const fieldGroups = loadTsModule(new URL('../lib/fieldGroups.ts', import.meta.url), {
    globals: { crypto: globalThis.crypto },
  });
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
        isUiPathReadOnly: () => readOnly,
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
      '@/lib/fieldGroups': fieldGroups,
      '@/lib/indexing/state': {
        addManualIndexEntry(indexing, parent, child) {
          return {
            ...indexing,
            entries: [...indexing.entries, { id: `${parent}-${child ?? ''}`, code: child ? `${parent} > ${child}` : parent, verified: true, source: 'manual' }],
          };
        },
        confirmIndexEntries(indexing) {
          return { ...indexing, entries: indexing.entries.map((entry) => ({ ...entry, verified: true })) };
        },
        emptyIndexingState() {
          return { entries: [], warnings: [] };
        },
        ensureIndexingState(indexing) {
          return indexing ?? { entries: [], warnings: [] };
        },
        indexWarningCount(indexing) {
          return (indexing?.warnings?.length ?? 0) + (indexing?.entries?.filter((entry) => entry.warning).length ?? 0);
        },
        parsePredictedIndexCodes(input) {
          return Array.isArray(input)
            ? { entries: input.filter((item) => typeof item === 'string').map((code, index) => ({ id: `index-${index}`, code, verified: false, source: 'predicted' })), warnings: [] }
            : { entries: [], warnings: input === undefined ? [] : ['bad input'] };
        },
        removeIndexEntry(indexing, entryId) {
          return { ...indexing, entries: indexing.entries.filter((entry) => entry.id !== entryId) };
        },
        sortedFinalIndexCodes(indexing) {
          return [...new Set((indexing?.entries ?? []).map((entry) => entry.code))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
        },
        sortIndexEntriesForUi(entries) {
          return [...entries].sort((a, b) => (a.verified === b.verified ? a.code.localeCompare(b.code) : a.verified ? -1 : 1));
        },
        verifyIndexEntry(indexing, entryId) {
          return { ...indexing, entries: indexing.entries.map((entry) => entry.id === entryId ? { ...entry, verified: true } : entry) };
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

function groupLeaf(id, value, overrides = {}) {
  return {
    kind: 'component',
    id,
    fieldId: 'duplicate-line-id',
    name: 'Line code',
    type: 'text',
    value,
    displayValue: value,
    values: [{ value, displayValue: value, confidence: 0.4, verified: false, bboxes: [] }],
    confidence: 0.4,
    verified: false,
    isMissing: false,
    bboxes: [],
    notes: '',
    mutation: 'unchanged',
    provenance: { sourceId: `src:doc-1:/${id}`, sourcePath: ['ResultsDocument', id] },
    originalGroupState: {
      values: [{ value, displayValue: value, confidence: 0.4, verified: false, bboxes: [] }],
      value,
      displayValue: value,
      confidence: 0.4,
      verified: false,
      isMissing: false,
      bboxes: [],
    },
    ...overrides,
  };
}

function groupDocument() {
  const document = sampleDocument();
  document.fields = [];
  document.tables = [];
  document.fieldGroups = [{
    kind: 'group', id: 'documents-group', fieldId: 'documents', name: 'Documents', type: 'fieldGroup',
    repeatable: true, deletedOccurrenceIds: [], verified: false,
    provenance: { sourceId: 'src:doc-1:/ResultsDocument/Fields/0', sourcePath: ['ResultsDocument', 'Fields', 0] },
    schema: [{ fieldId: 'duplicate-line-id', name: 'Line code', type: 'text', kind: 'component' }],
    occurrences: [
      { kind: 'occurrence', id: 'occurrence-a', groupId: 'documents-group', origin: 'source', verified: false,
        provenance: { sourceId: 'src:doc-1:/ResultsDocument/Fields/0/Values/0', sourcePath: [] },
        children: [groupLeaf('component-a', 'A')] },
      { kind: 'occurrence', id: 'occurrence-b', groupId: 'documents-group', origin: 'source', verified: false,
        provenance: { sourceId: 'src:doc-1:/ResultsDocument/Fields/0/Values/1', sourcePath: [] },
        children: [groupLeaf('component-b', 'B')] },
    ],
  }];
  return document;
}

test('spatial queue ordering applies to reviewable table-cell targets', () => {
  const source = readFileSync(new URL('./useDocumentStore.ts', import.meta.url), 'utf8');

  assert.match(source, /interface OrderedTableCellTarget/);
  assert.match(source, /function tableCellOrder\(document: CanonicalDocument\): OrderedTableCellTarget\[\]/);
  assert.match(source, /function spatialTableCellOrder\(document: CanonicalDocument\): OrderedTableCellTarget\[\]/);
  assert.match(source, /isReviewableTableCell\(document, table\.id, colIndex\)/);
  assert.match(source, /const orderedCells = spatialOrder \? spatialTableCellOrder\(document\) : tableCellOrder\(document\);/);
  assert.match(source, /orderedCells\.forEach\(\(\{ tableId, rowIndex, colIndex, cell \}, index\) =>/);
  assert.match(source, /order: ruleCount \+ indexEntries\.length \+ orderedFields\.length \+ allGroupTargets\.length \+ index/);
});

function groupState(store) {
  return store.getState().document.fieldGroups[0];
}

function testOccurrence(id, groupId, children) {
  return { kind: 'occurrence', id, groupId, origin: 'source', provenance: null, verified: false, children };
}

function testGroup(id, occurrences) {
  return {
    kind: 'group', id, fieldId: id, name: id, type: 'fieldGroup', repeatable: true,
    deletedOccurrenceIds: [], verified: false, schema: [], provenance: null, occurrences,
  };
}

test('active table-cell order uses the same spatial ordering as the queue', () => {
  const source = readFileSync(new URL('./useDocumentStore.ts', import.meta.url), 'utf8');

  assert.match(source, /function activeTargetOrder\(/);
  assert.match(source, /const activeTarget = reviewTargetCatalog\(document, spatialOrder\)\.find/);
  assert.match(source, /target\.kind === 'cell' && activeCell !== null/);
  assert.match(source, /return activeTarget\?\.order \?\? null;/);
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

test('verifying an index entry advances in its original review queue order', () => {
  const useDocumentStore = createStoreHarness();
  const document = sampleDocument();
  document.fields[0].verified = false;
  document.indexing = {
    entries: [
      { id: 'index-alpha', code: 'Alpha', verified: false, source: 'predicted' },
      { id: 'index-zulu', code: 'Zulu', verified: false, source: 'predicted' },
    ],
    warnings: [],
  };
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().setActiveIndexEntry('index-zulu');

  useDocumentStore.getState().verifyIndexEntry('index-zulu');
  useDocumentStore.getState().advanceToNextReviewTarget();

  assert.equal(useDocumentStore.getState().activeFieldId, 'invoice-number');
  assert.equal(useDocumentStore.getState().activeIndexEntryId, null);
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

test('validated output includes clean index codes and index summary counts', () => {
  const useDocumentStore = createStoreHarness();
  const document = {
    ...sampleDocument(),
    indexing: {
      warnings: ['ignored invalid input'],
      entries: [
        { id: 'idx-1', code: 'Replacement', verified: true, source: 'manual' },
        { id: 'idx-2', code: 'FullSurrender > ACH Surrenders', verified: false, source: 'predicted', warning: 'Not in catalog' },
      ],
    },
  };

  useDocumentStore.getState().loadCanonicalDocument(document);

  const output = JSON.parse(useDocumentStore.getState().buildValidatedOutput());

  assert.deepEqual(output.indexCodes, ['FullSurrender > ACH Surrenders', 'Replacement']);
  assert.equal(output.summary.totalIndexCodes, 2);
  assert.equal(output.summary.verifiedIndexCodes, 1);
  assert.equal(output.summary.unverifiedIndexCodes, 1);
  assert.equal(output.summary.indexCodeWarnings, 2);
});

test('nested opening stores each entered frame return target, and index selection commits drafts without focusing', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  document.indexing = {
    entries: [{ id: 'index-1', code: 'Replacement', verified: false, source: 'predicted' }],
    warnings: [],
  };
  const nestedLeaf = groupLeaf('nested-component', 'nested');
  const deepGroup = {
    kind: 'group', id: 'deep-group', fieldId: 'deep', name: 'Deep', type: 'fieldGroup', repeatable: false,
    deletedOccurrenceIds: [], verified: false, schema: [], provenance: null,
    occurrences: [{ kind: 'occurrence', id: 'deep-occurrence', groupId: 'deep-group', origin: 'source',
      provenance: null, verified: false, children: [groupLeaf('deep-component', 'deep')] }],
  };
  const nestedGroup = {
    kind: 'group', id: 'nested-group', fieldId: 'nested', name: 'Nested', type: 'fieldGroup', repeatable: false,
    deletedOccurrenceIds: [], verified: false, schema: [], provenance: null,
    occurrences: [{ kind: 'occurrence', id: 'nested-occurrence', groupId: 'nested-group', origin: 'source',
      provenance: null, verified: false, children: [nestedLeaf, deepGroup, groupLeaf('nested-after', 'after')] }],
  };
  document.fieldGroups[0].occurrences[0].children.push(nestedGroup, groupLeaf('root-after', 'after'));
  useDocumentStore.getState().loadCanonicalDocument(document);

  useDocumentStore.getState().openGroupOccurrence('documents-group', 'occurrence-a');
  useDocumentStore.getState().setActiveGroupComponent('root-after');
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'root-after');
  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
  ]);
  useDocumentStore.getState().openNestedGroup('nested-group', 'nested-occurrence');
  useDocumentStore.getState().setActiveGroupComponent('nested-after');
  useDocumentStore.getState().openNestedGroup('deep-group', 'deep-occurrence');

  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
    { groupId: 'nested-group', occurrenceId: 'nested-occurrence', returnComponentId: 'root-after' },
    { groupId: 'deep-group', occurrenceId: 'deep-occurrence', returnComponentId: 'nested-after' },
  ]);
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'deep-component');

  useDocumentStore.getState().exitGroupContext();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'nested-after');
  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
    { groupId: 'nested-group', occurrenceId: 'nested-occurrence', returnComponentId: 'root-after' },
  ]);
  useDocumentStore.getState().exitGroupContext();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'root-after');
  useDocumentStore.getState().setActiveGroupComponent(null);
  useDocumentStore.getState().openNestedGroup('nested-group', 'nested-occurrence');
  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
    { groupId: 'nested-group', occurrenceId: 'nested-occurrence', returnComponentId: 'component-a' },
  ]);
  useDocumentStore.getState().exitGroupContext();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'component-a');

  useDocumentStore.getState().setGroupComponentDraft('component-a', 'draft value');
  const { currentPage, focusRequestId } = useDocumentStore.getState();
  useDocumentStore.getState().setActiveIndexEntry('index-1');

  assert.equal(groupState(useDocumentStore).occurrences[0].children[0].value, 'draft value');
  assert.deepEqual(plain(useDocumentStore.getState().groupComponentDrafts), {});
  assert.equal(useDocumentStore.getState().activeIndexEntryId, 'index-1');
  assert.equal(useDocumentStore.getState().activeGroupComponentId, null);
  assert.deepEqual(plain(useDocumentStore.getState().groupContext), []);
  assert.equal(useDocumentStore.getState().currentPage, currentPage);
  assert.equal(useDocumentStore.getState().focusRequestId, focusRequestId);
});

test('group actions edit only the selected repeated duplicate-ID child and derive confirmation', () => {
  const useDocumentStore = createStoreHarness();
  useDocumentStore.getState().loadCanonicalDocument(groupDocument());

  useDocumentStore.getState().updateGroupComponentValue('component-a', 'changed');
  let group = groupState(useDocumentStore);
  assert.equal(group.occurrences[0].children[0].value, 'changed');
  assert.equal(group.occurrences[0].children[0].mutation, 'value');
  assert.equal(group.occurrences[1].children[0].value, 'B');
  assert.equal(group.occurrences[1].children[0].mutation, 'unchanged');
  assert.equal(group.occurrences[0].verified, false);
  assert.equal(group.verified, false);

  useDocumentStore.getState().verifyGroupComponent('component-b');
  group = groupState(useDocumentStore);
  assert.equal(group.occurrences[1].children[0].verified, true);
  assert.equal(group.occurrences[1].verified, true);

  useDocumentStore.getState().verifyGroupOccurrence('occurrence-a');
  group = groupState(useDocumentStore);
  assert.equal(group.occurrences[0].children[0].verified, false, 'edited descendants stay unverified');
  assert.equal(group.occurrences[0].verified, false);
});

test('group value edits retain selected attribution but clear it after missing', () => {
  const useDocumentStore = createStoreHarness();
  const selectedBboxes = [{ page: 0, x: 0.08, y: 0.12, w: 0.1, h: 0.02 }];
  const selectedAttribution = [{
    page: 0, pageWidth: 612, pageHeight: 792, textStartIndex: 91, textLength: 5,
    boxes: [[95, 49, 61, 16]],
  }];
  useDocumentStore.getState().loadCanonicalDocument(groupDocument());

  useDocumentStore.getState().updateGroupComponentAttribution(
    'component-a', 'PO-42', selectedBboxes, selectedAttribution
  );
  useDocumentStore.getState().updateGroupComponentValue('component-a', 'Edited PO-42');
  let leaf = groupState(useDocumentStore).occurrences[0].children[0];
  assert.equal(leaf.mutation, 'attribution');
  assert.deepEqual(plain(leaf.attribution), selectedAttribution);
  assert.equal(leaf.value, 'Edited PO-42');

  useDocumentStore.getState().markGroupComponentMissing('component-a');
  useDocumentStore.getState().updateGroupComponentValue('component-a', 'Restored manually');
  leaf = groupState(useDocumentStore).occurrences[0].children[0];
  assert.equal(leaf.mutation, 'value');
  assert.equal(leaf.attribution, undefined);
  assert.equal(leaf.value, 'Restored manually');
});

test('group missing and attribution invalidate ancestors, preserve exact token source, and restore all original state', () => {
  const useDocumentStore = createStoreHarness();
  const bbox = { page: 0, x: 0.08, y: 0.12, w: 0.1, h: 0.02 };
  useDocumentStore.getState().loadCanonicalDocument(groupDocument());
  useDocumentStore.getState().setActiveGroupComponent('component-a');
  useDocumentStore.getState().loadDocumentTokens([{
    id: 'word', page: 0, text: 'PO-42', bbox, indexInText: 91, textLength: 5,
    sourcePageWidth: 612, sourcePageHeight: 792, sourceBoxes: [[95, 49, 61, 16]],
  }]);
  useDocumentStore.getState().setTokenSelection({ tokenIds: ['word'], page: 0 });

  assert.equal(useDocumentStore.getState().applyTokenSelectionToActiveTarget(), true);
  let leaf = groupState(useDocumentStore).occurrences[0].children[0];
  assert.equal(leaf.mutation, 'attribution');
  assert.equal(leaf.verified, false);
  assert.deepEqual(plain(leaf.attribution), [{
    page: 0, pageWidth: 612, pageHeight: 792, textStartIndex: 91, textLength: 5,
    boxes: [[95, 49, 61, 16]],
  }]);
  assert.deepEqual(plain(useDocumentStore.getState().tokenSelection), { tokenIds: [], page: null });
  assert.equal(groupState(useDocumentStore).occurrences[0].verified, false);
  assert.equal(groupState(useDocumentStore).verified, false);

  useDocumentStore.getState().markGroupComponentMissing('component-a');
  leaf = groupState(useDocumentStore).occurrences[0].children[0];
  assert.equal(leaf.mutation, 'missing');
  assert.equal(leaf.value, null);
  assert.deepEqual(plain(leaf.bboxes), []);
  assert.equal(Object.hasOwn(leaf, 'attribution'), false);
  const outputLeaf = JSON.parse(useDocumentStore.getState().exportCanonicalJson())
    .fieldGroups[0].occurrences[0].children[0];
  assert.equal(Object.hasOwn(outputLeaf, 'attribution'), false);
  assert.equal(leaf.verified, false);
  assert.equal(groupState(useDocumentStore).occurrences[0].verified, false);
  assert.equal(groupState(useDocumentStore).verified, false);

  useDocumentStore.getState().restoreGroupComponentOriginal('component-a');
  leaf = groupState(useDocumentStore).occurrences[0].children[0];
  assert.equal(leaf.attribution, undefined);
  assert.deepEqual(plain({
    value: leaf.value, displayValue: leaf.displayValue, values: leaf.values, confidence: leaf.confidence,
    verified: leaf.verified, isMissing: leaf.isMissing, bboxes: leaf.bboxes, mutation: leaf.mutation,
  }), {
    value: 'A', displayValue: 'A', values: [{ value: 'A', displayValue: 'A', confidence: 0.4, verified: false, bboxes: [] }],
    confidence: 0.4, verified: false, isMissing: false, bboxes: [], mutation: 'unchanged',
  });
});

test('group add/delete retain stable source identity after a preceding occurrence is removed', () => {
  const useDocumentStore = createStoreHarness();
  useDocumentStore.getState().loadCanonicalDocument(groupDocument());
  const before = groupState(useDocumentStore).occurrences[1].children[0].provenance.sourceId;

  const addedId = useDocumentStore.getState().addGroupOccurrence('documents-group');
  assert.match(addedId, /^new:/);
  assert.equal(useDocumentStore.getState().groupContext.at(-1).occurrenceId, addedId);
  useDocumentStore.getState().deleteGroupOccurrence('documents-group', 'occurrence-a');

  const group = groupState(useDocumentStore);
  assert.deepEqual(plain(group.deletedOccurrenceIds), ['occurrence-a']);
  assert.equal(group.occurrences.find((occurrence) => occurrence.id === 'occurrence-b').children[0].provenance.sourceId, before);
  useDocumentStore.getState().deleteGroupOccurrence('documents-group', addedId);
  assert.equal(groupState(useDocumentStore).occurrences.some((occurrence) => occurrence.id === addedId), false);
});

test('next and previous table navigation use the unified queue after preceding group targets', () => {
  for (const spatialQueueOrder of [false, true]) {
    const useDocumentStore = createStoreHarness({ spatialQueueOrder });
    const document = groupDocument();
    document.fields = [groupLeaf('scalar-before', 'scalar')];
    delete document.fields[0].kind;
    delete document.fields[0].fieldId;
    delete document.fields[0].mutation;
    delete document.fields[0].provenance;
    document.tables = sampleDocument().tables;
    document.tables[0].rows[0].cells[0].verified = false;
    useDocumentStore.getState().loadCanonicalDocument(document);

    useDocumentStore.getState().setActiveCell({ tableId: 'line-items', rowIndex: 0, colIndex: 0 });
    useDocumentStore.getState().advanceToNextReviewTarget();
    assert.equal(useDocumentStore.getState().activeFieldId, 'scalar-before', `next wraps to the first target (spatial: ${spatialQueueOrder})`);

    useDocumentStore.getState().setActiveCell({ tableId: 'line-items', rowIndex: 0, colIndex: 0 });
    useDocumentStore.getState().advanceToPrevReviewTarget();
    assert.equal(useDocumentStore.getState().activeGroupComponentId, 'component-b', `previous selects the preceding group target (spatial: ${spatialQueueOrder})`);
  }
});

test('read-only state blocks every group mutation action and confirm-all includes descendants', () => {
  const readOnlyStore = createStoreHarness({}, { readOnly: true });
  readOnlyStore.getState().loadCanonicalDocument(groupDocument());
  const before = JSON.stringify(readOnlyStore.getState().document);
  readOnlyStore.getState().verifyGroupComponent('component-a');
  readOnlyStore.getState().verifyGroupOccurrence('occurrence-a');
  readOnlyStore.getState().updateGroupComponentValue('component-a', 'changed');
  readOnlyStore.getState().markGroupComponentMissing('component-a');
  readOnlyStore.getState().restoreGroupComponentOriginal('component-a');
  readOnlyStore.getState().updateGroupComponentAttribution('component-a', 'changed', [], []);
  assert.equal(readOnlyStore.getState().addGroupOccurrence('documents-group'), null);
  readOnlyStore.getState().deleteGroupOccurrence('documents-group', 'occurrence-a');
  assert.equal(JSON.stringify(readOnlyStore.getState().document), before);

  const useDocumentStore = createStoreHarness();
  useDocumentStore.getState().loadCanonicalDocument(groupDocument());
  useDocumentStore.getState().confirmUnverifiedReviewTargets();
  const group = groupState(useDocumentStore);
  assert.equal(group.occurrences[0].children[0].verified, true);
  assert.equal(group.occurrences[1].children[0].verified, true);
  assert.equal(group.verified, true);
});

test('malformed ancestor collections block group leaf store mutations', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  const outerGroup = document.fieldGroups[0];
  const leaf = outerGroup.occurrences[0].children[0];
  const nestedLeaf = groupLeaf('nested-blocked', 'nested');
  const nestedOccurrence = testOccurrence('nested-blocked-occurrence', 'nested-blocked-group', [nestedLeaf]);
  outerGroup.occurrences[0].children.push(testGroup('nested-blocked-group', [nestedOccurrence]));
  outerGroup.valuesCollection = { state: 'malformed', canMutate: false };
  useDocumentStore.getState().loadCanonicalDocument(document);
  const before = JSON.stringify(useDocumentStore.getState().document);

  useDocumentStore.getState().verifyGroupComponent(leaf.id);
  useDocumentStore.getState().updateGroupComponentValue(leaf.id, 'blocked');
  useDocumentStore.getState().markGroupComponentMissing(leaf.id);
  useDocumentStore.getState().verifyGroupOccurrence(nestedOccurrence.id);

  assert.equal(JSON.stringify(useDocumentStore.getState().document), before);
  const blockedOccurrence = groupState(useDocumentStore).occurrences[0].children[1].occurrences[0];
  assert.equal(blockedOccurrence.children[0].verified, false);
  assert.equal(blockedOccurrence.verified, false);
});

test('scalar and table edits record source mutation intent and restore it to unchanged', () => {
  const useDocumentStore = createStoreHarness();
  const bbox = { page: 0, x: 0.2, y: 0.3, w: 0.1, h: 0.02 };
  const document = sampleDocument();
  const field = document.fields[0];
  const cell = document.tables[0].rows[0].cells[0];
  Object.assign(field, {
    value: 'original field', displayValue: 'original field', confidence: 0.4, verified: false, isMissing: false,
    values: [{ value: 'original field', displayValue: 'original field', confidence: 0.4, verified: false, bboxes: [] }],
    originalValue: 'original field', originalDisplayValue: 'original field', originalConfidence: 0.4,
    originalVerified: false, originalIsMissing: false,
  });
  Object.assign(cell, {
    value: 'original cell', displayValue: 'original cell', confidence: 0.4, verified: false, isMissing: false,
    originalValue: 'original cell', originalDisplayValue: 'original cell', originalConfidence: 0.4,
    originalVerified: false, originalIsMissing: false,
  });
  useDocumentStore.getState().loadCanonicalDocument(document);

  useDocumentStore.getState().updateFieldValue('invoice-number', 'edited field');
  assert.deepEqual(plain(useDocumentStore.getState().document.fields[0].sourceState ?? null), { mutation: 'value' });
  useDocumentStore.getState().markFieldMissing('invoice-number');
  assert.deepEqual(plain(useDocumentStore.getState().document.fields[0].sourceState ?? null), { mutation: 'missing' });
  useDocumentStore.getState().setActiveField('invoice-number');
  useDocumentStore.getState().loadDocumentTokens([{
    id: 'field-token', page: 0, text: 'FIELD-42', bbox, indexInText: 12, textLength: 8,
    sourcePageWidth: 612, sourcePageHeight: 792, sourceBoxes: [[238, 122, 61, 16]],
  }]);
  useDocumentStore.getState().setTokenSelection({ tokenIds: ['field-token'], page: 0 });
  assert.equal(useDocumentStore.getState().applyTokenSelectionToActiveTarget(), true);
  assert.deepEqual(plain(useDocumentStore.getState().document.fields[0].sourceState ?? null), {
    mutation: 'attribution', attribution: [{ page: 0, pageWidth: 612, pageHeight: 792, textStartIndex: 12, textLength: 8, boxes: [[238, 122, 61, 16]] }],
  });
  useDocumentStore.getState().restoreFieldOriginal('invoice-number');
  assert.equal(useDocumentStore.getState().document.fields[0].value, 'original field');
  assert.deepEqual(plain(useDocumentStore.getState().document.fields[0].sourceState ?? null), { mutation: 'unchanged' });

  useDocumentStore.getState().updateTableCellValue('line-items', 0, 0, 'edited cell');
  assert.deepEqual(plain(useDocumentStore.getState().document.tables[0].rows[0].cells[0].sourceState ?? null), { mutation: 'value' });
  useDocumentStore.getState().markTableCellMissing('line-items', 0, 0);
  assert.deepEqual(plain(useDocumentStore.getState().document.tables[0].rows[0].cells[0].sourceState ?? null), { mutation: 'missing' });
  useDocumentStore.getState().setActiveCell({ tableId: 'line-items', rowIndex: 0, colIndex: 0 });
  useDocumentStore.getState().loadDocumentTokens([{
    id: 'cell-token', page: 0, text: 'CELL-42', bbox, indexInText: 31, textLength: 7,
    sourcePageWidth: 612, sourcePageHeight: 792, sourceBoxes: [[318, 244, 61, 16]],
  }]);
  useDocumentStore.getState().setTokenSelection({ tokenIds: ['cell-token'], page: 0 });
  assert.equal(useDocumentStore.getState().applyTokenSelectionToActiveTarget(), true);
  assert.deepEqual(plain(useDocumentStore.getState().document.tables[0].rows[0].cells[0].sourceState ?? null), {
    mutation: 'attribution', attribution: [{ page: 0, pageWidth: 612, pageHeight: 792, textStartIndex: 31, textLength: 7, boxes: [[318, 244, 61, 16]] }],
  });
  useDocumentStore.getState().restoreTableCellOriginal('line-items', 0, 0);
  assert.equal(useDocumentStore.getState().document.tables[0].rows[0].cells[0].value, 'original cell');
  assert.deepEqual(plain(useDocumentStore.getState().document.tables[0].rows[0].cells[0].sourceState ?? null), { mutation: 'unchanged' });
});

test('nested group add and delete use stable IDs and retain the surrounding context', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  const nested = {
    kind: 'group', id: 'nested-group', fieldId: 'nested', name: 'Nested', type: 'fieldGroup', repeatable: true,
    deletedOccurrenceIds: [], verified: false, schema: [{ fieldId: 'duplicate-line-id', name: 'Line code', type: 'text', kind: 'component' }], provenance: null,
    occurrences: [
      { kind: 'occurrence', id: 'nested-a', groupId: 'nested-group', origin: 'source', provenance: { sourceId: 'nested-a-source', sourcePath: [] }, verified: false, children: [groupLeaf('nested-a-leaf', 'A')] },
      { kind: 'occurrence', id: 'nested-b', groupId: 'nested-group', origin: 'source', provenance: { sourceId: 'nested-b-source', sourcePath: [] }, verified: false, children: [groupLeaf('nested-b-leaf', 'B')] },
    ],
  };
  document.fieldGroups[0].occurrences[0].children.push(nested);
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().openGroupOccurrence('documents-group', 'occurrence-a');
  useDocumentStore.getState().setActiveGroupComponent('component-a');
  useDocumentStore.getState().openNestedGroup('nested-group', 'nested-a');

  const addedId = useDocumentStore.getState().addGroupOccurrence('nested-group');
  assert.match(addedId, /^new:/);
  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
    { groupId: 'nested-group', occurrenceId: addedId, returnComponentId: 'component-a' },
  ]);
  useDocumentStore.getState().exitGroupContext();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'component-a');
  useDocumentStore.getState().openNestedGroup('nested-group', addedId);
  useDocumentStore.getState().deleteGroupOccurrence('nested-group', addedId);
  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
    { groupId: 'nested-group', occurrenceId: 'nested-b', returnComponentId: 'component-a' },
  ]);
  const nestedAfterDelete = groupState(useDocumentStore).occurrences[0].children.find((child) => child.kind === 'group');
  assert.equal(nestedAfterDelete.occurrences.find((occurrence) => occurrence.id === 'nested-b').children[0].id, 'nested-b-leaf');
});

test('deleting a preceding source occurrence retains the adjacent occurrence selection by stable ID', () => {
  const useDocumentStore = createStoreHarness();
  useDocumentStore.getState().loadCanonicalDocument(groupDocument());
  useDocumentStore.getState().openGroupOccurrence('documents-group', 'occurrence-b');
  useDocumentStore.getState().deleteGroupOccurrence('documents-group', 'occurrence-a');

  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-b', returnComponentId: null },
  ]);
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'component-b');
  assert.deepEqual(plain(groupState(useDocumentStore).deletedOccurrenceIds), ['occurrence-a']);
});

test('deleting a nested source occurrence keeps its parent context and records that stable source ID', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  document.fieldGroups[0].occurrences[0].children.push({
    kind: 'group', id: 'nested-group', fieldId: 'nested', name: 'Nested', type: 'fieldGroup', repeatable: true,
    deletedOccurrenceIds: [], verified: false, schema: [], provenance: null,
    occurrences: [
      { kind: 'occurrence', id: 'nested-a', groupId: 'nested-group', origin: 'source', provenance: null, verified: false, children: [groupLeaf('nested-a-leaf', 'A')] },
      { kind: 'occurrence', id: 'nested-b', groupId: 'nested-group', origin: 'source', provenance: null, verified: false, children: [groupLeaf('nested-b-leaf', 'B')] },
    ],
  });
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().openGroupOccurrence('documents-group', 'occurrence-a');
  useDocumentStore.getState().setActiveGroupComponent('component-a');
  useDocumentStore.getState().openNestedGroup('nested-group', 'nested-a');
  useDocumentStore.getState().deleteGroupOccurrence('nested-group', 'nested-a');

  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
    { groupId: 'nested-group', occurrenceId: 'nested-b', returnComponentId: 'component-a' },
  ]);
  const nested = groupState(useDocumentStore).occurrences[0].children.find((child) => child.kind === 'group');
  assert.deepEqual(plain(nested.deletedOccurrenceIds), ['nested-a']);
  assert.equal(nested.occurrences[0].id, 'nested-b');
});

test('queue entry installs a full nested route and Back restores each parent return target', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  const rootLeaf = document.fieldGroups[0].occurrences[0].children[0];
  rootLeaf.verified = true;
  document.fieldGroups[0].occurrences[1].children[0].verified = true;
  const middleLeaf = groupLeaf('middle-leaf', 'middle', { verified: true });
  const deepLeaf = groupLeaf('deep-leaf', 'deep');
  const deepGroup = {
    kind: 'group', id: 'deep-group', fieldId: 'deep', name: 'Deep', type: 'fieldGroup', repeatable: false, deletedOccurrenceIds: [], schema: [], provenance: null, verified: false,
    occurrences: [{ kind: 'occurrence', id: 'deep-occurrence', groupId: 'deep-group', origin: 'source', provenance: null, verified: false, children: [deepLeaf] }],
  };
  const middleGroup = {
    kind: 'group', id: 'middle-group', fieldId: 'middle', name: 'Middle', type: 'fieldGroup', repeatable: false, deletedOccurrenceIds: [], schema: [], provenance: null, verified: false,
    occurrences: [{ kind: 'occurrence', id: 'middle-occurrence', groupId: 'middle-group', origin: 'source', provenance: null, verified: false, children: [middleLeaf, deepGroup] }],
  };
  document.fieldGroups[0].occurrences[0].children.push(middleGroup);
  useDocumentStore.getState().loadCanonicalDocument(document);

  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'deep-leaf');
  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
    { groupId: 'middle-group', occurrenceId: 'middle-occurrence', returnComponentId: 'component-a' },
    { groupId: 'deep-group', occurrenceId: 'deep-occurrence', returnComponentId: 'middle-leaf' },
  ]);
  useDocumentStore.getState().exitGroupContext();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'middle-leaf');
  useDocumentStore.getState().exitGroupContext();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'component-a');
  useDocumentStore.getState().exitGroupContext();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, null);
});

test('occurrence verification confirms unchanged descendants in one result while preserving edits', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  const nestedLeaf = groupLeaf('nested-unchanged', 'nested');
  document.fieldGroups[0].occurrences[0].children.push({
    kind: 'group', id: 'nested-group', fieldId: 'nested', name: 'Nested', type: 'fieldGroup', repeatable: false, deletedOccurrenceIds: [], schema: [], provenance: null, verified: false,
    occurrences: [{ kind: 'occurrence', id: 'nested-occurrence', groupId: 'nested-group', origin: 'source', provenance: null, verified: false, children: [nestedLeaf] }],
  });
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().updateGroupComponentValue('component-a', 'edited');
  useDocumentStore.getState().verifyGroupOccurrence('occurrence-a');

  const occurrence = groupState(useDocumentStore).occurrences[0];
  assert.equal(occurrence.children[0].verified, false);
  assert.equal(occurrence.children[1].occurrences[0].children[0].verified, true);
  assert.equal(occurrence.children[1].occurrences[0].verified, true);
  assert.equal(occurrence.verified, false);
});

test('occurrence verification skips malformed-only leaves and derives confirmation from valid siblings', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  document.fieldGroups[0].occurrences[0].children.push(groupLeaf('malformed-only', null, {
    values: [], confidence: -1, isMissing: true, valuesCollection: { state: 'array', canMutate: false },
  }));
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().setActiveGroupComponent('malformed-only');
  assert.notEqual(useDocumentStore.getState().activeGroupComponentId, 'malformed-only');

  useDocumentStore.getState().verifyGroupOccurrence('occurrence-a');

  const occurrence = groupState(useDocumentStore).occurrences[0];
  assert.equal(occurrence.children[0].verified, true);
  assert.equal(occurrence.children[1].verified, false);
  assert.equal(occurrence.verified, true);
});

test('low-confidence group queue includes missing and low leaves but excludes high-confidence and verified leaves', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  document.fieldGroups[0].occurrences = [{
    ...document.fieldGroups[0].occurrences[0],
    children: [
      groupLeaf('high', 'high', { confidence: 0.99 }),
      groupLeaf('missing', null, { confidence: -1, isMissing: true, values: [] }),
      groupLeaf('low', 'low', { confidence: 0.4 }),
      groupLeaf('verified', 'verified', { confidence: 0.2, verified: true, values: [{ value: 'verified', displayValue: 'verified', confidence: 0.2, verified: true, bboxes: [] }] }),
    ],
  }];
  useDocumentStore.getState().setShowOnlyLowConfidence(true);
  useDocumentStore.getState().loadCanonicalDocument(document);

  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'missing');
  useDocumentStore.getState().advanceToNextReviewTarget();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'low');
  useDocumentStore.getState().advanceToNextReviewTarget();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'missing');

  useDocumentStore.getState().setShowOnlyLowConfidence(false);
  useDocumentStore.getState().advanceToPrevReviewTarget();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'high');
});

test('read-only state blocks scalar and table value, missing, attribution, and restore actions', () => {
  const useDocumentStore = createStoreHarness({}, { readOnly: true });
  const document = sampleDocument();
  document.fields[0].originalValue = null;
  document.tables[0].rows[0].cells[0].originalValue = null;
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().loadDocumentTokens([{
    id: 'token', page: 0, text: 'blocked', bbox: { page: 0, x: 0, y: 0, w: 0.1, h: 0.1 }, indexInText: 0,
    textLength: 7, sourcePageWidth: 100, sourcePageHeight: 100, sourceBoxes: [[0, 0, 10, 10]],
  }]);
  const before = JSON.stringify(useDocumentStore.getState().document);
  useDocumentStore.getState().updateFieldValue('invoice-number', 'changed');
  useDocumentStore.getState().markFieldMissing('invoice-number');
  useDocumentStore.getState().restoreFieldOriginal('invoice-number');
  useDocumentStore.getState().setActiveField('invoice-number');
  useDocumentStore.getState().setTokenSelection({ tokenIds: ['token'], page: 0 });
  assert.equal(useDocumentStore.getState().applyTokenSelectionToActiveTarget(), false);
  useDocumentStore.getState().updateTableCellValue('line-items', 0, 0, 'changed');
  useDocumentStore.getState().markTableCellMissing('line-items', 0, 0);
  useDocumentStore.getState().restoreTableCellOriginal('line-items', 0, 0);
  useDocumentStore.getState().updateTableCellAttribution('line-items', 0, 0, 'changed', []);
  assert.equal(JSON.stringify(useDocumentStore.getState().document), before);
});

test('Enter verifies a group leaf then advances to the next eligible target instead of queue start', () => {
  const useDocumentStore = createStoreHarness();
  const { routeGroupKeyDown } = loadTsModule(new URL('../lib/groupKeyboard.ts', import.meta.url));
  const document = groupDocument();
  document.fields = [groupLeaf('queue-start-field', 'field')];
  delete document.fields[0].kind;
  delete document.fields[0].fieldId;
  delete document.fields[0].mutation;
  delete document.fields[0].provenance;
  document.fieldGroups[0].occurrences = [{
    ...document.fieldGroups[0].occurrences[0],
    children: [groupLeaf('just-verified', 'first'), groupLeaf('next-group-leaf', 'second')],
  }];
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().setActiveGroupComponent('just-verified');

  routeGroupKeyDown(
    { key: 'Enter', preventDefault() {}, stopPropagation() {} },
    { componentId: 'just-verified', occurrenceId: 'occurrence-a', hasTokenSelection: false, hasGroupContext: true },
    {
      verifyComponent: (id) => useDocumentStore.getState().verifyGroupComponent(id),
      verifyOccurrence() {},
      next: () => useDocumentStore.getState().advanceToNextReviewTarget(),
      previous() {},
      clearTokenSelection() {},
      exit() {},
    }
  );

  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'next-group-leaf');
  assert.equal(useDocumentStore.getState().activeFieldId, null);
});

test('filtered next and previous navigation retain the active leaf position among all group targets', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  document.fieldGroups[0].occurrences = [{
    ...document.fieldGroups[0].occurrences[0],
    children: [
      groupLeaf('first-low', 'first', { confidence: 0.4 }),
      groupLeaf('filtered-high', 'hidden', { confidence: 0.95 }),
      groupLeaf('last-low', 'last', { confidence: 0.4 }),
    ],
  }];
  useDocumentStore.getState().setShowOnlyLowConfidence(true);
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().setActiveGroupComponent('filtered-high');

  useDocumentStore.getState().advanceToNextReviewTarget();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'last-low');

  useDocumentStore.getState().setActiveGroupComponent('filtered-high');
  useDocumentStore.getState().advanceToPrevReviewTarget();
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'first-low');
});

test('bulk confirmation verifies nested primary values and every ancestor occurrence and group', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  const deepLeaf = groupLeaf('deep-leaf', 'deep', {
    values: [
      { value: 'deep', displayValue: 'deep', confidence: 0.4, verified: false, bboxes: [] },
      { value: 'alternate', displayValue: 'alternate', confidence: 0.4, verified: false, bboxes: [] },
    ],
  });
  document.fieldGroups[0].occurrences = [{
    ...document.fieldGroups[0].occurrences[0],
    children: [testGroup('nested-group', [testOccurrence('nested-occurrence', 'nested-group', [deepLeaf])]), groupLeaf('valid-sibling', 'valid')],
  }];
  document.fieldGroups[0].occurrences[0].children[0].valuesCollection = { state: 'malformed', canMutate: false };
  useDocumentStore.getState().loadCanonicalDocument(document);

  useDocumentStore.getState().confirmUnverifiedReviewTargets();

  const root = groupState(useDocumentStore);
  const nested = root.occurrences[0].children[0];
  const blockedLeaf = nested.occurrences[0].children[0];
  const validSibling = root.occurrences[0].children[1];
  assert.equal(blockedLeaf.verified, false);
  assert.equal(blockedLeaf.values[0].verified, false);
  assert.equal(nested.occurrences[0].verified, false);
  assert.equal(nested.verified, false);
  assert.equal(validSibling.verified, true);
  assert.equal(root.occurrences[0].verified, true);
  assert.equal(root.verified, true);
});

test('nested add and delete derive the complete ancestor confirmation chain', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  const nested = {
    kind: 'group', id: 'nested-group', fieldId: 'nested', name: 'Nested', type: 'fieldGroup', repeatable: true,
    deletedOccurrenceIds: [], verified: true, schema: [{ fieldId: 'line', name: 'Line', type: 'text', kind: 'component' }], provenance: null,
    occurrences: [{ kind: 'occurrence', id: 'nested-source', groupId: 'nested-group', origin: 'source', provenance: null, verified: true,
      children: [groupLeaf('nested-source-leaf', 'source', { verified: true, values: [{ value: 'source', displayValue: 'source', confidence: 0.4, verified: true, bboxes: [] }] })] }],
  };
  document.fieldGroups[0].occurrences = [{
    ...document.fieldGroups[0].occurrences[0], verified: true, children: [nested],
  }];
  document.fieldGroups[0].verified = true;
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().openGroupOccurrence('documents-group', 'occurrence-a');

  const addedId = useDocumentStore.getState().addGroupOccurrence('nested-group');
  let root = groupState(useDocumentStore);
  let nestedAfterAdd = root.occurrences[0].children[0];
  assert.equal(nestedAfterAdd.verified, false);
  assert.equal(root.occurrences[0].verified, false);
  assert.equal(root.verified, false);

  useDocumentStore.getState().deleteGroupOccurrence('nested-group', addedId);
  root = groupState(useDocumentStore);
  nestedAfterAdd = root.occurrences[0].children[0];
  assert.equal(nestedAfterAdd.verified, true);
  assert.equal(root.occurrences[0].verified, true);
  assert.equal(root.verified, true);
});

test('adding a nested occurrence from its parent editor preserves the full context and return component', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  document.fieldGroups[0].occurrences[0].children.push({
    kind: 'group', id: 'nested-group', fieldId: 'nested', name: 'Nested', type: 'fieldGroup', repeatable: true,
    deletedOccurrenceIds: [], verified: false, schema: [{ fieldId: 'line', name: 'Line', type: 'text', kind: 'component' }], provenance: null, occurrences: [],
  });
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().openGroupOccurrence('documents-group', 'occurrence-a');
  useDocumentStore.getState().setActiveGroupComponent('component-a');

  const addedId = useDocumentStore.getState().addGroupOccurrence('nested-group');

  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
    { groupId: 'nested-group', occurrenceId: addedId, returnComponentId: 'component-a' },
  ]);
});

test('opening an occurrence does not activate a filtered nested leaf outside its route', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  document.fieldGroups[0].occurrences = [{
    ...document.fieldGroups[0].occurrences[0],
    children: [
      {
        kind: 'group', id: 'nested-group', fieldId: 'nested', name: 'Nested', type: 'fieldGroup', repeatable: false,
        deletedOccurrenceIds: [], verified: false, schema: [], provenance: null,
        occurrences: [testOccurrence('nested-occurrence', 'nested-group', [groupLeaf('hidden-nested', 'hidden', { confidence: 0.95 })])],
      },
      groupLeaf('visible-root-leaf', 'visible', { confidence: 0.4 }),
    ],
  }];
  useDocumentStore.getState().setShowOnlyLowConfidence(true);
  useDocumentStore.getState().loadCanonicalDocument(document);

  useDocumentStore.getState().openGroupOccurrence('documents-group', 'occurrence-a');

  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'visible-root-leaf');
  assert.deepEqual(plain(useDocumentStore.getState().groupContext), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
  ]);
});

test('nested-only add and delete install a complete eligible route, while read-only mode leaves no group drafts', () => {
  const useDocumentStore = createStoreHarness();
  const document = groupDocument();
  document.fieldGroups[0].occurrences[0].children = [{
    kind: 'group', id: 'nested-only', fieldId: 'nested-only', name: 'Nested only', type: 'fieldGroup', repeatable: true,
    deletedOccurrenceIds: [], verified: false, provenance: null,
    schema: [{ kind: 'group', fieldId: 'deep', name: 'Deep', type: 'fieldGroup', repeatable: false, children: [{ kind: 'component', fieldId: 'leaf', name: 'Leaf', type: 'text' }] }],
    occurrences: [{ kind: 'occurrence', id: 'nested-source', groupId: 'nested-only', origin: 'source', provenance: null, verified: false, children: [{
      kind: 'group', id: 'deep', fieldId: 'deep', name: 'Deep', type: 'fieldGroup', repeatable: false, deletedOccurrenceIds: [], verified: false, provenance: null, schema: [],
      occurrences: [testOccurrence('deep-source', 'deep', [groupLeaf('deep-leaf', 'value')])],
    }] }],
  }];
  useDocumentStore.getState().loadCanonicalDocument(document);
  useDocumentStore.getState().openGroupOccurrence('documents-group', 'occurrence-a');
  const addedId = useDocumentStore.getState().addGroupOccurrence('nested-only');
  const addedRoute = useDocumentStore.getState().groupContext;
  assert.equal(addedRoute.length, 3);
  assert.deepEqual(plain(addedRoute.slice(0, 2)), [
    { groupId: 'documents-group', occurrenceId: 'occurrence-a', returnComponentId: null },
    { groupId: 'nested-only', occurrenceId: addedId, returnComponentId: null },
  ]);
  assert.match(addedRoute[2].groupId, /^new:/);
  assert.equal(addedRoute[2].occurrenceId, `${addedRoute[2].groupId}/occurrence`);
  assert.equal(addedRoute[2].returnComponentId, null);
  useDocumentStore.getState().deleteGroupOccurrence('nested-only', addedId);
  assert.deepEqual(plain(useDocumentStore.getState().groupContext.map((frame) => frame.occurrenceId)), ['occurrence-a', 'nested-source', 'deep-source']);

  const readOnlyStore = createStoreHarness({}, { readOnly: true });
  readOnlyStore.getState().loadCanonicalDocument(groupDocument());
  readOnlyStore.getState().setGroupComponentDraft('component-a', 'uncommittable');
  assert.deepEqual(plain(readOnlyStore.getState().groupComponentDrafts), {});
});
