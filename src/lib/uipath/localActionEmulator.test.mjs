import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';

test('local Action emulator accepts direct production ContentValidationData payloads', () => {
  const { contentValidationDataFromLocalPayload } = loadTsModule(
    new URL('./localActionEmulator.ts', import.meta.url),
    {
      require: {
        './contentValidationData': {
          normalizeContentValidationData(value) {
            return Object.fromEntries(
              Object.entries(value).map(([key, entry]) => [
                key.charAt(0).toLowerCase() + key.slice(1),
                entry,
              ])
            );
          },
        },
        './localProxy': {
          DEFAULT_LOCAL_UIPATH_PROXY_URL: 'http://127.0.0.1:3100',
          clearLocalUiPathArtifactBaseUrl: () => undefined,
          clearLocalUiPathProxyUrl: () => undefined,
          setLocalUiPathArtifactBaseUrl: () => undefined,
          setLocalUiPathProxyUrl: () => undefined,
        },
      },
    }
  );
  const contentValidationData = contentValidationDataFromLocalPayload({
    BucketId: 83288,
    FolderId: 767173,
    DocumentId: '99f2b3b3-2b05-40f3-9558-c21544106444',
    EncodedDocumentPath: '99f2b3b3-2b05-40f3-9558-c21544106444/encoded.zip',
    AutomaticExtractionResultsPath: '99f2b3b3-2b05-40f3-9558-c21544106444/input_results.zip',
    ValidatedExtractionResultsPath: '99f2b3b3-2b05-40f3-9558-c21544106444/output_results.zip',
  });

  assert.equal(contentValidationData.bucketId, 83288);
  assert.equal(contentValidationData.folderId, 767173);
  assert.equal(contentValidationData.documentId, '99f2b3b3-2b05-40f3-9558-c21544106444');
  assert.equal(
    contentValidationData.automaticExtractionResultsPath,
    '99f2b3b3-2b05-40f3-9558-c21544106444/input_results.zip'
  );
});

test('local Action emulator accepts full App Task payloads with nested contentValidationData', () => {
  const { contentValidationDataFromLocalPayload } = loadTsModule(
    new URL('./localActionEmulator.ts', import.meta.url),
    {
      require: {
        './contentValidationData': {
          normalizeContentValidationData(value) {
            return Object.fromEntries(
              Object.entries(value).map(([key, entry]) => [
                key.charAt(0).toLowerCase() + key.slice(1),
                entry,
              ])
            );
          },
        },
        './localProxy': {
          DEFAULT_LOCAL_UIPATH_ARTIFACT_BASE_URL: '/local/',
          DEFAULT_LOCAL_UIPATH_PROXY_URL: 'http://127.0.0.1:3100',
          clearLocalUiPathArtifactBaseUrl: () => undefined,
          clearLocalUiPathProxyUrl: () => undefined,
          setLocalUiPathArtifactBaseUrl: () => undefined,
          setLocalUiPathProxyUrl: () => undefined,
        },
      },
    }
  );
  const contentValidationData = contentValidationDataFromLocalPayload({
    data: {
      contentValidationData: {
        BucketId: 83288,
        FolderId: 767173,
        DocumentId: '6bd8fc81-3fe1-409e-96f6-03d9c2c826c8',
        AutomaticExtractionResultsPath: '/local/input_results.zip',
        ValidatedExtractionResultsPath: '/local/output_results.zip',
      },
    },
  });

  assert.equal(contentValidationData.bucketId, 83288);
  assert.equal(contentValidationData.folderId, 767173);
  assert.equal(contentValidationData.documentId, '6bd8fc81-3fe1-409e-96f6-03d9c2c826c8');
  assert.equal(contentValidationData.automaticExtractionResultsPath, '/local/input_results.zip');
});

test('local Action emulator preserves nested and top-level indexCodes mode values', async () => {
  const install = async (payload) => {
    const storage = new Map();
    const window = {
      location: { search: '?uipathValidationPayload=/local/payload.json' },
      __LOOPDOC_ACTION_TASK__: undefined,
      __LOOPDOC_ACTION_HOST__: undefined,
    };
    const { installLocalActionEmulator } = loadTsModule(new URL('./localActionEmulator.ts', import.meta.url), {
      globals: {
        fetch: async () => ({ ok: true, json: async () => payload, status: 200 }),
        process: { env: { NODE_ENV: 'development' } },
        sessionStorage: {
          getItem: (key) => storage.get(key) ?? null,
          removeItem: (key) => storage.delete(key),
          setItem: (key, value) => storage.set(key, value),
        },
        URLSearchParams,
        window,
      },
      require: {
        './contentValidationData': { normalizeContentValidationData: (value) => value },
        './localProxy': {
          DEFAULT_LOCAL_UIPATH_ARTIFACT_BASE_URL: '/local/',
          DEFAULT_LOCAL_UIPATH_PROXY_URL: 'http://127.0.0.1:3100',
          clearLocalUiPathArtifactBaseUrl: () => undefined,
          clearLocalUiPathProxyUrl: () => undefined,
          setLocalUiPathArtifactBaseUrl: () => undefined,
          setLocalUiPathProxyUrl: () => undefined,
        },
      },
    });

    assert.equal(await installLocalActionEmulator(), true);
    return window.__LOOPDOC_ACTION_TASK__.data;
  };
  const contentValidationData = { bucketId: 1, folderId: 2 };

  assert.equal((await install({ indexCodes: ['top'], data: { contentValidationData, indexCodes: null } })).indexCodes, null);
  assert.deepEqual((await install({ indexCodes: ['top'], data: { contentValidationData, indexCodes: [] } })).indexCodes, []);
  assert.deepEqual((await install({ indexCodes: ['top'], data: { contentValidationData } })).indexCodes, ['top']);
  assert.equal(Object.hasOwn(await install({ data: { contentValidationData } }), 'indexCodes'), false);

  assert.deepEqual(
    (
      await install({
        validation_action: { actionData: { data: { contentValidationData, indexCodes: [] } } },
      })
    ).indexCodes,
    []
  );
  const malformedIndexCodes = await install({
    validation_action: { actionData: { data: { contentValidationData, indexCodes: 'not-an-array' } } },
  });
  assert.equal(Object.hasOwn(malformedIndexCodes, 'indexCodes'), true);
  assert.equal(malformedIndexCodes.indexCodes, 'not-an-array');
  assert.equal(
    (
      await install({
        indexCodes: ['outer'],
        validation_action: { actionData: { data: { contentValidationData, indexCodes: null } } },
      })
    ).indexCodes,
    null
  );
});

test('local Action emulator installs from direct payload URL without separate bucket params', async () => {
  const storage = new Map();
  const window = {
    location: {
      search: '?uipathValidationPayload=/local/production-cvd.json',
    },
    __LOOPDOC_ACTION_TASK__: undefined,
    __LOOPDOC_ACTION_HOST__: undefined,
  };
  const sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    removeItem: (key) => storage.delete(key),
    setItem: (key, value) => storage.set(key, value),
  };
  const { installLocalActionEmulator } = loadTsModule(
    new URL('./localActionEmulator.ts', import.meta.url),
    {
      globals: {
        fetch: async (url) => ({
          ok: true,
          json: async () => ({
            BucketId: 83288,
            FolderId: 767173,
            AutomaticExtractionResultsPath: 'doc/input_results.zip',
            ValidatedExtractionResultsPath: 'doc/output_results.zip',
          }),
          status: 200,
          url,
        }),
        process: { env: { NODE_ENV: 'development' } },
        sessionStorage,
        URLSearchParams,
        window,
      },
      require: {
        './contentValidationData': {
          normalizeContentValidationData(value) {
            return Object.fromEntries(
              Object.entries(value).map(([key, entry]) => [
                key.charAt(0).toLowerCase() + key.slice(1),
                entry,
              ])
            );
          },
        },
        './localProxy': {
          DEFAULT_LOCAL_UIPATH_ARTIFACT_BASE_URL: '/local/',
          DEFAULT_LOCAL_UIPATH_PROXY_URL: 'http://127.0.0.1:3100',
          clearLocalUiPathArtifactBaseUrl: () => undefined,
          clearLocalUiPathProxyUrl: () => undefined,
          setLocalUiPathArtifactBaseUrl: () => undefined,
          setLocalUiPathProxyUrl: () => undefined,
        },
      },
    }
  );

  assert.equal(await installLocalActionEmulator(), true);
  assert.equal(window.__LOOPDOC_ACTION_TASK__.data.contentValidationData.bucketId, 83288);
});

test('local Action emulator can read artifacts from public files without the proxy', async () => {
  const storage = new Map();
  const window = {
    location: {
      search: '?uipathValidationPayload=/local/production-cvd.json&uipathLocalArtifacts=1',
    },
    __LOOPDOC_ACTION_TASK__: undefined,
    __LOOPDOC_ACTION_HOST__: undefined,
  };
  const sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    removeItem: (key) => storage.delete(key),
    setItem: (key, value) => storage.set(key, value),
  };
  let proxyUrl = null;
  let artifactBaseUrl = null;
  const { installLocalActionEmulator } = loadTsModule(
    new URL('./localActionEmulator.ts', import.meta.url),
    {
      globals: {
        fetch: async (url) => ({
          ok: true,
          json: async () => ({
            BucketId: 83288,
            FolderId: 767173,
            AutomaticExtractionResultsPath: '/local/input_results.zip',
            ValidatedExtractionResultsPath: '/local/output_results.zip',
          }),
          status: 200,
          url,
        }),
        process: { env: { NODE_ENV: 'development' } },
        sessionStorage,
        URLSearchParams,
        window,
      },
      require: {
        './contentValidationData': {
          normalizeContentValidationData(value) {
            return Object.fromEntries(
              Object.entries(value).map(([key, entry]) => [
                key.charAt(0).toLowerCase() + key.slice(1),
                entry,
              ])
            );
          },
        },
        './localProxy': {
          DEFAULT_LOCAL_UIPATH_ARTIFACT_BASE_URL: '/local/',
          DEFAULT_LOCAL_UIPATH_PROXY_URL: 'http://127.0.0.1:3100',
          clearLocalUiPathArtifactBaseUrl: () => {
            artifactBaseUrl = null;
          },
          clearLocalUiPathProxyUrl: () => {
            proxyUrl = null;
          },
          setLocalUiPathArtifactBaseUrl: (value) => {
            artifactBaseUrl = value;
          },
          setLocalUiPathProxyUrl: (value) => {
            proxyUrl = value;
          },
        },
      },
    }
  );

  assert.equal(await installLocalActionEmulator(), true);
  assert.equal(proxyUrl, null);
  assert.equal(artifactBaseUrl, '/local/');
});

test('local Action emulator installs on loopback production builds with an explicit payload URL', async () => {
  const storage = new Map();
  const window = {
    location: {
      hostname: 'localhost',
      search: '?uipathValidationPayload=/local/production-cvd.json&uipathLocalArtifacts=1',
    },
    __LOOPDOC_ACTION_TASK__: undefined,
    __LOOPDOC_ACTION_HOST__: undefined,
  };
  const sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    removeItem: (key) => storage.delete(key),
    setItem: (key, value) => storage.set(key, value),
  };
  const { installLocalActionEmulator } = loadTsModule(
    new URL('./localActionEmulator.ts', import.meta.url),
    {
      globals: {
        fetch: async (url) => ({
          ok: true,
          json: async () => ({
            BucketId: 83288,
            FolderId: 767173,
            AutomaticExtractionResultsPath: '/local/input_results.zip',
            ValidatedExtractionResultsPath: '/local/output_results.zip',
          }),
          status: 200,
          url,
        }),
        process: { env: { NODE_ENV: 'production' } },
        sessionStorage,
        URLSearchParams,
        window,
      },
      require: {
        './contentValidationData': {
          normalizeContentValidationData(value) {
            return Object.fromEntries(
              Object.entries(value).map(([key, entry]) => [
                key.charAt(0).toLowerCase() + key.slice(1),
                entry,
              ])
            );
          },
        },
        './localProxy': {
          DEFAULT_LOCAL_UIPATH_ARTIFACT_BASE_URL: '/local/',
          DEFAULT_LOCAL_UIPATH_PROXY_URL: 'http://127.0.0.1:3100',
          clearLocalUiPathArtifactBaseUrl: () => undefined,
          clearLocalUiPathProxyUrl: () => undefined,
          setLocalUiPathArtifactBaseUrl: () => undefined,
          setLocalUiPathProxyUrl: () => undefined,
        },
      },
    }
  );

  assert.equal(await installLocalActionEmulator(), true);
  assert.equal(window.__LOOPDOC_ACTION_TASK__.data.contentValidationData.bucketId, 83288);
});

test('local Action emulator stays disabled on non-loopback production hosts', async () => {
  const window = {
    location: {
      hostname: 'example.uipath.host',
      search: '?uipathValidationPayload=/local/production-cvd.json&uipathLocalArtifacts=1',
    },
  };
  const { installLocalActionEmulator } = loadTsModule(
    new URL('./localActionEmulator.ts', import.meta.url),
    {
      globals: {
        process: { env: { NODE_ENV: 'production' } },
        URLSearchParams,
        window,
      },
      require: {
        './contentValidationData': {
          normalizeContentValidationData: (value) => value,
        },
        './localProxy': {
          DEFAULT_LOCAL_UIPATH_ARTIFACT_BASE_URL: '/local/',
          DEFAULT_LOCAL_UIPATH_PROXY_URL: 'http://127.0.0.1:3100',
          clearLocalUiPathArtifactBaseUrl: () => undefined,
          clearLocalUiPathProxyUrl: () => undefined,
          setLocalUiPathArtifactBaseUrl: () => undefined,
          setLocalUiPathProxyUrl: () => undefined,
        },
      },
    }
  );

  assert.equal(await installLocalActionEmulator(), false);
});
