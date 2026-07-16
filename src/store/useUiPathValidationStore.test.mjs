import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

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
} = {}) {
  const originalExtractionResult = { resultsDocument: {} };
  const extractionArtifact = { zipped: true, jsonFileName: 'input.json' };
  const documentStore = {
    getState: () => ({
      document,
      buildValidatedOutput: () => JSON.stringify({ summary: { fieldsReviewed: 1 } }),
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
      },
      '@/lib/adapters/uipath': {
        toValidatedExtractionResult: (source, canonicalDocument) => {
          order.push('patch');
          assert.equal(source, originalExtractionResult);
          assert.equal(canonicalDocument, document);
          return { validated: true };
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
          assert.deepEqual(extractionResult, { validated: true });
          assert.equal(template, extractionArtifact);
          return upload();
        },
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
    originalExtractionResult,
    readOnly: false,
    reviewStartedAt: Date.now() - 3000,
  });

  return module.useUiPathValidationStore;
}

test('UiPath validation store loads Action Center ContentValidationData into LoopDoc', () => {
  const source = readFileSync(new URL('./useUiPathValidationStore.ts', import.meta.url), 'utf8');

  assert.match(source, /activateUiPathTask\(\): Promise<boolean>;/);
  assert.match(source, /const actionTask = await loadActionTask\(\);/);
  assert.match(source, /assertContentValidationData\(actionTask\.contentValidationData\)/);
  assert.match(source, /loadValidationArtifacts\(contentValidationData, buckets\)/);
  assert.match(source, /normalizeSdkExtractionResult\(artifacts\.extractionResult,\s*\{\s*taxonomy: artifacts\.taxonomy,\s*\}\)/);
  assert.match(source, /loadCanonicalDocument\(canonicalDocument/);
  assert.match(source, /normalizeDocumentTokens\(artifacts\.documentObjectModel\)/);
  assert.match(source, /loadDocumentTokens\(/);
});

test('UiPath validation store passes taxonomy metadata into SDK normalization', () => {
  const source = readFileSync(new URL('./useUiPathValidationStore.ts', import.meta.url), 'utf8');

  assert.match(source, /normalizeSdkExtractionResult\(artifacts\.extractionResult,\s*\{\s*taxonomy: artifacts\.taxonomy,\s*\}\)/);
});

test('UiPath validation store source wires validated output upload before completion', () => {
  const source = readFileSync(new URL('./useUiPathValidationStore.ts', import.meta.url), 'utf8');

  assert.match(source, /toValidatedExtractionResult\(originalExtractionResult, document\)/);
  assert.match(source, /uploadValidatedExtractionResult\(/);
  assert.match(source, /validatedExtractionResultsPath: outputPath/);
  assert.match(source, /reviewStatus: 'completed'/);
  assert.match(source, /await completeActionTask\('Submit', outputs, undefined, \{\s*taskId: actionTask\?\.id,\s*folderId: contentValidationData\.folderId,\s*\}\);/);
});

test('UiPath validation store uploads validated output before completing the action', async () => {
  const order = [];
  const document = { documentId: 'doc-1' };
  const store = loadStore({
    document,
    order,
    complete: async (outcome, outputs, context) => {
      assert.equal(outcome, 'Submit');
      assert.equal(outputs.documentId, 'doc-1');
      assert.equal(outputs.validatedExtractionResultsPath, '/validated/output.zip');
      assert.equal(outputs.reviewStatus, 'completed');
      assert.equal(outputs.reviewSummary.documentId, 'doc-1');
      assert.equal(outputs.reviewSummary.fieldsReviewed, 1);
      assert.equal(context.taskId, 10698153);
      assert.equal(context.folderId, 2);
    },
  });

  await store.getState().submitUiPathReview();

  assert.deepEqual(order, ['bucket', 'patch', 'upload', 'complete']);
  assert.equal(store.getState().submitting, false);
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

  assert.deepEqual(order, ['bucket', 'patch', 'upload']);
  assert.equal(store.getState().submitting, false);
  assert.equal(store.getState().submitError, 'upload failed');
});
