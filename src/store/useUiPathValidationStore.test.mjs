import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

const fieldGroupFixtureUrl = new URL('../lib/adapters/uipath/fixtures/api-v2-field-groups/input_results.json', import.meta.url);

function lifecycleFixture() {
  const raw = JSON.parse(readFileSync(fieldGroupFixtureUrl, 'utf8'));
  const documents = raw.ResultsDocument.Fields[0];
  for (const [index, occurrence] of documents.Values.entries()) {
    occurrence.Components.push({
      FieldId: 'nested_checks', FieldName: 'Nested checks', FieldType: 'FieldGroup', Values: [
        { Components: [{ FieldId: 'nested_status', FieldName: 'Nested status', FieldType: 'Text', Values: [{ Value: `nested-${index}-one` }] }] },
        { Components: [{ FieldId: 'nested_status', FieldName: 'Nested status', FieldType: 'Text', Values: [{ Value: `nested-${index}-two` }] }] },
      ],
    });
  }
  documents.Values[1].Components[1].Values.push({ Value: 'Policy-secondary', SecondaryExtension: 'keep-group-secondary' });
  documents.Values[1].Components.splice(2, 0,
    null,
    { FieldId: 'malformed_unknown', FieldName: 'Malformed unknown', FieldType: 'Text', Values: 'not-an-array', UnknownSibling: { retain: true } }
  );
  raw.ResultsDocument.Fields.push({
    FieldId: 'claim_reference', FieldName: 'Claim reference', FieldType: 'Text', FieldExtension: 'keep-scalar', Values: [
      { Value: 'CLM-1', UnformattedValue: 'CLM-1', ScalarExtension: 'keep-primary' },
      { Value: 'CLM-secondary', SecondaryExtension: 'keep-scalar-secondary' },
    ],
  });
  raw.ResultsDocument.Tables.push({
    FieldId: 'charges', FieldName: 'Charges', TableExtension: 'keep-table', Values: [{
      ColumnInfo: [{ FieldId: 'amount', FieldName: 'Amount', FieldType: 'Number' }],
      Cells: [
        { RowIndex: 0, ColumnIndex: 0, IsHeader: true, Values: [{ Value: 'Amount' }] },
        { RowIndex: 1, ColumnIndex: 0, IsHeader: false, CellExtension: 'keep-cell', Values: [{ Value: '10', CellValueExtension: 'keep-primary-cell' }, { Value: '10-secondary', SecondaryExtension: 'keep-cell-secondary' }] },
      ],
    }, { SecondaryTableValue: 'keep-secondary-table', Cells: [] }],
  });
  return raw;
}

function loadDocumentStore() {
  const fieldGroups = loadTsModule(new URL('../lib/fieldGroups.ts', import.meta.url), { globals: { crypto: globalThis.crypto } });
  return loadTsModule(new URL('./useDocumentStore.ts', import.meta.url), {
    require: {
      zustand: createZustandStub(),
      '@/lib/adapters/registry': { detectAndNormalize: () => { throw new Error('not used'); } },
      '@/lib/tableColumnPreferences': { applyTableColumnNameOverrides: (document) => document },
      '@/lib/documentPreparation': { prepareDocumentForReview: (document) => document },
      '@/lib/reviewProfile': { isReviewableTableCell: () => true },
      '@/lib/businessRules': { businessRuleNeedsReview: () => false },
      '@/lib/uipath/readOnly': { isUiPathReadOnly: () => false },
      './useReviewPreferencesStore': { useReviewPreferencesStore: { getState: () => ({ tableColumnNames: {}, spatialQueueOrder: false, autoConfirmPassedRuleValues: false }) } },
      '@/lib/documentTokens': {
        assembleTokenSelectionText: (tokens) => tokens.map((token) => token.text).join(' '),
        selectedTokensById: (tokens, ids) => tokens.filter((token) => ids.includes(token.id)),
        createDocumentTokenWarningCollector: () => ({ warnings: [], add() {} }),
      },
      '@/lib/fieldGroups': fieldGroups,
      '@/lib/indexing/state': {
        addManualIndexEntry: (indexing) => indexing,
        confirmIndexEntries: (indexing) => indexing,
        ensureIndexingState: (indexing) => indexing ?? { entries: [], warnings: [] },
        indexWarningCount: () => 0,
        parsePredictedIndexCodes: () => ({ entries: [], warnings: [] }),
        removeIndexEntry: (indexing) => indexing,
        sortedFinalIndexCodes: () => [],
        verifyIndexEntry: (indexing) => indexing,
      },
    },
  }).useDocumentStore;
}

function loadArtifactModule(fetch, sdkExtractionResultFromRaw) {
  return loadTsModule(new URL('../lib/uipath/validationArtifacts.ts', import.meta.url), {
    globals: { fetch },
    require: {
      fflate: { strFromU8, strToU8, unzipSync, zipSync },
      '@uipath/uipath-typescript/core': { UiPath: class UiPath {} },
      '@uipath/uipath-typescript/buckets': { Buckets: class Buckets {} },
      './contentValidationData': { contentValidationPath: (path) => path || null, hasBucketContext: () => true },
      './localProxy': { getLocalUiPathArtifactBaseUrl: () => null, getLocalUiPathProxyUrl: () => null },
      '../adapters/uipath/sdkNormalize': { sdkExtractionResultFromRaw },
    },
  });
}

function createZustandStub() {
  return {
    create(initializer) {
      let state;
      const setState = (partial) => {
        const next = typeof partial === 'function' ? partial(state) : partial;
        state = { ...state, ...next };
      };
      const getState = () => state;
      const store = (selector = (value) => value) => selector(state);
      store.getState = getState;
      store.setState = setState;
      state = initializer(setState, getState);
      return store;
    },
  };
}

function loadStore({
  document,
  order = [],
  upload = async () => '/validated/output.zip',
  complete = async () => undefined,
  validatedOutput = { indexCodes: null, summary: { fieldsReviewed: 1 } },
  sourceExtractionResult = { ResultsDocument: { source: 'raw' } },
  extractionResultCasing = 'pascal',
} = {}) {
  const extractionArtifact = { zipped: true, jsonFileName: 'input.json' };
  const documentStore = {
    getState: () => ({
      document,
      commitAllGroupComponentDrafts: () => order.push('commit-drafts'),
      buildValidatedOutput: () => JSON.stringify(validatedOutput),
      clearMedia: () => undefined,
      loadCanonicalDocument: () => undefined,
      setMedia: () => undefined,
    }),
  };
  const module = loadTsModule(new URL('./useUiPathValidationStore.ts', import.meta.url), {
    require: {
      zustand: createZustandStub(),
      '@/lib/adapters/uipath/sdkNormalize': {
        normalizeSdkExtractionResult: () => document,
      },
        '@/lib/documentTokens': {
          normalizeDocumentTokens: () => [],
          createDocumentTokenWarningCollector: () => ({ warnings: [], add() {} }),
        },
      '@/lib/adapters/uipath': {
        toValidatedExtractionResult: (source, canonicalDocument, options) => {
          order.push('patch');
          assert.equal(source, sourceExtractionResult);
          assert.equal(canonicalDocument, document);
          assert.deepEqual(plain(options), { casing: extractionResultCasing });
          return { ResultsDocument: { validated: true } };
        },
      },
      '@/lib/uipath/actionRuntime': {
        completeActionTask: async (outcome, outputs, host, context) => {
          order.push('complete');
          await complete(outcome, outputs, context);
        },
        detectActionRuntime: () => false,
        loadActionTask: async () => null,
      },
      '@/lib/uipath/contentValidationData': {
        assertContentValidationData: (value) => value,
      },
      '@/lib/uipath/readOnly': {
        setUiPathReadOnly: () => undefined,
      },
      '@/lib/uipath/validationArtifacts': {
        getBucketClient: async () => {
          order.push('bucket');
          return { bucket: true };
        },
        loadValidationArtifacts: async () => null,
        uploadValidatedExtractionResult: async (contentValidationData, buckets, extractionResult, template) => {
          order.push('upload');
          assert.equal(buckets.bucket, true);
          assert.deepEqual(contentValidationData, { bucketId: 1, folderId: 2 });
          assert.deepEqual(extractionResult, { ResultsDocument: { validated: true } });
          assert.equal(template, extractionArtifact);
          return upload();
        },
      },
      '@/lib/rawOcrText': {
        sliceRawOcrTextByPage: () => ({ pages: [], warnings: [] }),
      },
      './useDocumentStore': {
        useDocumentStore: documentStore,
      },
    },
  });

  module.useUiPathValidationStore.setState({
    actionTask: { id: 10698153 },
    artifacts: { extractionArtifact },
    contentValidationData: { bucketId: 1, folderId: 2 },
    sourceExtractionResult,
    extractionResultCasing,
    readOnly: false,
    reviewStartedAt: Date.now() - 3000,
  });

  return module.useUiPathValidationStore;
}

test('UiPath validation store activation forwards indexCodes ownership and retains raw source', async () => {
  const rawSource = { ResultsDocument: { preserved: 'PascalCase source' } };
  const sdkView = { resultsDocument: { normalized: 'camelCase view' } };
  const canonicalDocument = { documentId: 'doc-activation', pageCount: 1, warnings: [] };
  const normalizationCalls = [];
  const loads = [];
  const indexCodeInputs = [
    { inputs: {}, expectedOptions: {} },
    { inputs: { indexCodes: null }, expectedOptions: { indexCodes: null } },
    { inputs: { indexCodes: [] }, expectedOptions: { indexCodes: [] } },
    { inputs: { indexCodes: 'not-an-array' }, expectedOptions: { indexCodes: 'not-an-array' } },
  ];
  let activation = 0;
  const artifacts = {
    extractionResult: sdkView,
    sourceExtractionResult: rawSource,
    extractionResultCasing: 'pascal',
    taxonomy: { id: 'taxonomy' },
    documentObjectModel: { pages: [] },
    text: 'original OCR',
    ocrArtifactIssues: ['unusable-ocr-dom'],
    extractionArtifact: { zipped: false, jsonFileName: 'input.json' },
  };
  const documentStore = {
    getState: () => ({
      loadCanonicalDocument: (...args) => loads.push(args),
      loadDocumentTokens: () => undefined,
      commitAllGroupComponentDrafts: () => undefined,
      clearMedia: () => undefined,
      setMedia: () => undefined,
    }),
  };
  const module = loadTsModule(new URL('./useUiPathValidationStore.ts', import.meta.url), {
    require: {
      zustand: createZustandStub(),
      '@/lib/adapters/uipath/sdkNormalize': {
        normalizeSdkExtractionResult: (...args) => {
          normalizationCalls.push(args);
          return canonicalDocument;
        },
      },
      '@/lib/documentTokens': {
        normalizeDocumentTokens: () => [],
        createDocumentTokenWarningCollector: () => ({ warnings: [], add() {} }),
      },
      '@/lib/rawOcrText': {
        sliceRawOcrTextByPage: (text, dom, pageCount) => {
          assert.equal(text, 'original OCR');
          assert.equal(dom, artifacts.documentObjectModel);
          assert.equal(pageCount, 1);
          return {
            pages: [{ status: 'available', page: 0, text: 'original OCR' }],
            warnings: [{ code: 'test-warning', message: 'OCR boundary warning' }],
          };
        },
      },
      '@/lib/adapters/uipath': { toValidatedExtractionResult: () => ({}) },
      '@/lib/uipath/actionRuntime': {
        detectActionRuntime: () => true,
        loadActionTask: async () => ({
          id: 7,
          readOnly: false,
          inputs: indexCodeInputs[activation++].inputs,
          contentValidationData: { bucketId: 1, folderId: 2 },
        }),
        completeActionTask: async () => undefined,
      },
      '@/lib/uipath/contentValidationData': { assertContentValidationData: (value) => value },
      '@/lib/uipath/readOnly': { setUiPathReadOnly: () => undefined },
      '@/lib/uipath/validationArtifacts': {
        getBucketClient: async () => ({ bucket: true }),
        loadValidationArtifacts: async () => artifacts,
        uploadValidatedExtractionResult: async () => '/unused',
      },
      './useDocumentStore': { useDocumentStore: documentStore },
    },
  });

  for (let index = 0; index < indexCodeInputs.length; index += 1) {
    assert.equal(await module.useUiPathValidationStore.getState().activateUiPathTask(), true);
  }
  assert.deepEqual(plain(normalizationCalls), indexCodeInputs.map(() => [sdkView, {
    taxonomy: artifacts.taxonomy,
    sourceExtractionResult: rawSource,
    sourceCasing: 'pascal',
  }]));
  assert.equal(loads[0][1].rawJson, rawSource);
  for (const [index, { expectedOptions }] of indexCodeInputs.entries()) {
    assert.equal(Object.hasOwn(loads[index][2], 'indexCodes'), Object.hasOwn(expectedOptions, 'indexCodes'));
    assert.deepEqual(plain(loads[index][2]), expectedOptions);
  }
  assert.equal(module.useUiPathValidationStore.getState().sourceExtractionResult, rawSource);
  assert.equal(module.useUiPathValidationStore.getState().extractionResultCasing, 'pascal');
  assert.deepEqual(plain(module.useUiPathValidationStore.getState().rawOcrPages), [{ status: 'available', page: 0, text: 'original OCR' }]);
  assert.deepEqual(plain(module.useUiPathValidationStore.getState().ocrWarnings), [
    'Raw OCR text is unavailable because the OCR DOM artifact could not be used.',
    'OCR boundary warning',
  ]);

  module.useUiPathValidationStore.getState().resetUiPath();
  assert.deepEqual(plain(module.useUiPathValidationStore.getState().rawOcrPages), []);
  assert.deepEqual(plain(module.useUiPathValidationStore.getState().ocrWarnings), []);
});

test('UiPath validation store submits disabled indexing as null without indexing summary keys', async () => {
  const order = [];
  const document = { documentId: 'doc-1' };
  const store = loadStore({
    document,
    order,
    validatedOutput: { summary: { fieldsReviewed: 1 } },
    complete: async (outcome, outputs, context) => {
      assert.equal(outcome, 'Submit');
      assert.equal(outputs.documentId, 'doc-1');
      assert.equal(outputs.validatedExtractionResultsPath, '/validated/output.zip');
      assert.equal(outputs.indexCodes, null);
      assert.equal(outputs.reviewStatus, 'completed');
      assert.equal(outputs.reviewSummary.documentId, 'doc-1');
      assert.equal(outputs.reviewSummary.fieldsReviewed, 1);
      for (const key of ['totalIndexCodes', 'verifiedIndexCodes', 'unverifiedIndexCodes', 'indexCodeWarnings']) {
        assert.equal(Object.hasOwn(outputs.reviewSummary, key), false);
      }
      assert.equal(context.taskId, 10698153);
      assert.equal(context.folderId, 2);
    },
  });

  await store.getState().submitUiPathReview();

  assert.deepEqual(order, ['commit-drafts', 'bucket', 'patch', 'upload', 'complete']);
  assert.equal(store.getState().submitting, false);
  assert.equal(store.getState().submitError, null);
});

test('UiPath validation store submits enabled-empty indexing and retains indexing summary keys', async () => {
  const document = { documentId: 'doc-enabled', indexing: { entries: [], warnings: [] } };
  const store = loadStore({
    document,
    validatedOutput: {
      indexCodes: [],
      summary: {
        fieldsReviewed: 1,
        totalIndexCodes: 0,
        verifiedIndexCodes: 0,
        unverifiedIndexCodes: 0,
        indexCodeWarnings: 0,
      },
    },
    complete: async (_outcome, outputs) => {
      assert.deepEqual(plain(outputs.indexCodes), []);
      assert.deepEqual(plain(outputs.reviewSummary), {
        fieldsReviewed: 1,
        totalIndexCodes: 0,
        verifiedIndexCodes: 0,
        unverifiedIndexCodes: 0,
        indexCodeWarnings: 0,
        activeSeconds: outputs.reviewSummary.activeSeconds,
        submittedAt: outputs.reviewSummary.submittedAt,
        documentId: 'doc-enabled',
      });
    },
  });

  await store.getState().submitUiPathReview();
});

test('UiPath validation store submits despite projection warnings', async () => {
  const order = [];
  const store = loadStore({
    document: {
      documentId: 'doc-warning',
      warnings: [{ code: 'invalid-coordinate', message: 'Ignored invalid box' }],
    },
    order,
  });

  await store.getState().submitUiPathReview();

  assert.deepEqual(order, ['commit-drafts', 'bucket', 'patch', 'upload', 'complete']);
  assert.equal(store.getState().submitError, null);
});

test('UiPath validation store keeps the document open and surfaces upload failures', async () => {
  const order = [];
  const document = { documentId: 'doc-1' };
  const store = loadStore({
    document,
    order,
    upload: async () => {
      throw new Error('upload failed');
    },
  });

  await assert.rejects(() => store.getState().submitUiPathReview(), /upload failed/);

  assert.deepEqual(order, ['commit-drafts', 'bucket', 'patch', 'upload']);
  assert.equal(store.getState().submitting, false);
  assert.equal(store.getState().submitError, 'upload failed');
});

test('C8 lifecycle loads, mutates, and uploads a PascalCase ZIP field-group artifact', async () => {
    const raw = lifecycleFixture();
    const sourceBytes = strToU8(JSON.stringify(raw));
    const inputBytes = zipSync({ 'preserved-member.json': sourceBytes });
    const fieldGroups = loadTsModule(new URL('../lib/fieldGroups.ts', import.meta.url));
    const sdkNormalize = loadTsModule(new URL('../lib/adapters/uipath/sdkNormalize.ts', import.meta.url), {
      require: { '@/lib/fieldGroups': fieldGroups },
    });
    const order = [];
    let uploaded = null;
    const artifactModule = loadArtifactModule(async (uri) => {
      if (String(uri).includes('automatic.')) return { ok: true, blob: async () => new Blob([inputBytes]) };
      return { ok: false, status: 404 };
    }, sdkNormalize.sdkExtractionResultFromRaw);
    const contentValidationData = {
      bucketId: 1,
      folderId: 2,
      automaticExtractionResultsPath: 'automatic.zip',
      validatedExtractionResultsPath: 'validated.zip',
    };
    const buckets = {
      getReadUri: async ({ path }) => ({ uri: path, httpMethod: 'GET', headers: {} }),
      uploadFile: async (options) => {
        order.push('upload');
        uploaded = options;
        return { success: true, statusCode: 200 };
      },
    };
    const artifacts = await artifactModule.loadValidationArtifacts(contentValidationData, buckets);
    const documentStore = loadDocumentStore();
    const outputModule = loadTsModule(new URL('../lib/adapters/uipath/toExtractionResult.ts', import.meta.url), {
      require: {
        '@uipath/uipath-typescript/document-understanding': {
          DuFramework: { ResultsDataSource: { Manual: 'Manual', ManuallyChanged: 'ManuallyChanged' } },
        },
        '@/lib/fieldGroups': fieldGroups,
      },
    });
    const validationModule = loadTsModule(new URL('./useUiPathValidationStore.ts', import.meta.url), {
      require: {
        zustand: createZustandStub(),
        '@/lib/adapters/uipath/sdkNormalize': { normalizeSdkExtractionResult: sdkNormalize.normalizeSdkExtractionResult },
        '@/lib/documentTokens': {
          normalizeDocumentTokens: () => [],
          createDocumentTokenWarningCollector: () => ({ warnings: [], add() {} }),
        },
        '@/lib/adapters/uipath': { toValidatedExtractionResult: outputModule.toValidatedExtractionResult },
        '@/lib/uipath/actionRuntime': {
          detectActionRuntime: () => true,
          loadActionTask: async () => ({ id: 8, readOnly: false, inputs: {}, contentValidationData }),
          completeActionTask: async () => { order.push('complete'); },
        },
        '@/lib/uipath/contentValidationData': { assertContentValidationData: (value) => value },
        '@/lib/uipath/readOnly': { setUiPathReadOnly: () => undefined },
        '@/lib/uipath/validationArtifacts': {
          getBucketClient: async () => buckets,
          loadValidationArtifacts: async () => artifacts,
          uploadValidatedExtractionResult: async (data, client, result, template) => artifactModule.uploadValidatedExtractionResult(data, client, result, template),
        },
        '@/lib/rawOcrText': {
          sliceRawOcrTextByPage: () => ({ pages: [], warnings: [] }),
        },
        './useDocumentStore': { useDocumentStore: documentStore },
      },
    });

    assert.equal(await validationModule.useUiPathValidationStore.getState().activateUiPathTask(), true);
    const store = documentStore.getState();
    const document = store.document;
    assert.ok(document.warnings.length > 0, 'malformed source siblings become non-blocking projection warnings');
    store.updateFieldValue(document.fields.find((field) => field.id === 'claim_reference').id, 'CLM-2');
    store.updateTableCellValue(document.tables[0].id, 0, 0, '11');
    const documents = documentStore.getState().document.fieldGroups.find((group) => group.fieldId === 'documents');
    const retainedOccurrence = documents.occurrences[1];
    const flatLeaf = retainedOccurrence.children.find((child) => child.kind === 'component' && child.fieldId === 'document_type');
    store.updateGroupComponentValue(flatLeaf.id, 'Amended policy');
    const nested = retainedOccurrence.children.find((child) => child.kind === 'group' && child.fieldId === 'nested_checks');
    const nestedLeaf = nested.occurrences[1].children.find((child) => child.kind === 'component');
    store.updateGroupComponentValue(nestedLeaf.id, 'nested-amended');
    const addedDocumentsOccurrence = store.addGroupOccurrence(documents.id);
    assert.ok(addedDocumentsOccurrence);
    store.deleteGroupOccurrence(documents.id, documents.occurrences[0].id);
    const addedNestedOccurrence = store.addGroupOccurrence(nested.id);
    assert.ok(addedNestedOccurrence);
    store.deleteGroupOccurrence(nested.id, nested.occurrences[0].id);

    await validationModule.useUiPathValidationStore.getState().submitUiPathReview();

    assert.deepEqual(order, ['upload', 'complete']);
    assert.ok(uploaded);
    const outputBytes = uploaded.content;
    const entries = unzipSync(outputBytes);
    assert.deepEqual(Object.keys(entries), ['preserved-member.json']);
    const result = JSON.parse(strFromU8(entries['preserved-member.json']));
    const resultsDocument = result.ResultsDocument;
    const key = (_camel, pascal) => pascal;
    const fields = resultsDocument[key('fields', 'Fields')];
    const groups = fields.filter((field) => field[key('fieldType', 'FieldType')] === 'FieldGroup');
    const outputDocuments = groups.find((field) => field[key('fieldId', 'FieldId')] === 'documents');
    const outputOccurrences = outputDocuments[key('values', 'Values')];
    const retained = outputOccurrences.find((occurrence) => occurrence[key('occurrenceExtension', 'OccurrenceExtension')] === 'second-document');
    const components = retained[key('components', 'Components')];
    const outputFlatLeaf = components.find((child) => child?.[key('fieldId', 'FieldId')] === 'document_type');
    const outputNested = components.find((child) => child?.[key('fieldId', 'FieldId')] === 'nested_checks');
    const outputScalar = fields.find((field) => field[key('fieldId', 'FieldId')] === 'claim_reference');
    const outputTable = resultsDocument[key('tables', 'Tables')][0];

    assert.ok(result.ResultsDocument);
    assert.equal(result.indexCodes, undefined);
    assert.equal(result.IndexCodes, undefined);
    assert.equal(result.ExtractionResult, undefined);
    assert.equal(result.extractionResult, undefined);
    assert.equal(result.resultsDocument, undefined);
    assert.equal(result.RootExtension, 'retain-root-property');
    assert.equal(outputScalar[key('values', 'Values')][0][key('value', 'Value')], 'CLM-2');
    assert.equal(outputScalar[key('values', 'Values')][1][key('secondaryExtension', 'SecondaryExtension')], 'keep-scalar-secondary');
    assert.equal(outputTable[key('values', 'Values')][0][key('cells', 'Cells')][1][key('values', 'Values')][0][key('value', 'Value')], '11');
    assert.equal(outputTable[key('values', 'Values')][1][key('secondaryTableValue', 'SecondaryTableValue')], 'keep-secondary-table');
    assert.equal(outputFlatLeaf[key('values', 'Values')][0][key('value', 'Value')], 'Amended policy');
    assert.equal(outputFlatLeaf[key('values', 'Values')][1][key('secondaryExtension', 'SecondaryExtension')], 'keep-group-secondary');
    assert.equal(outputNested[key('values', 'Values')][0][key('components', 'Components')][0][key('values', 'Values')][0][key('value', 'Value')], 'nested-amended');
    assert.equal(components[2], null);
    assert.deepEqual(components[3][key('unknownSibling', 'UnknownSibling')], { retain: true });
    assert.equal(outputOccurrences.some((occurrence) => occurrence[key('occurrenceExtension', 'OccurrenceExtension')] === 'first-document'), true);
    assert.ok(outputOccurrences.some((occurrence) => occurrence[key('components', 'Components')][0]?.[key('dataSource', 'DataSource')] === 'Manual'));
});
