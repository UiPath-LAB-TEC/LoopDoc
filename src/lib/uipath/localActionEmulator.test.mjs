import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';

test('local Action emulator extracts ContentValidationData from validation action payloads', () => {
  const source = readFileSync(new URL('./localActionEmulator.ts', import.meta.url), 'utf8');

  assert.match(source, /export function contentValidationDataFromLocalPayload/);
  assert.match(source, /payloadRecord\.validation_action/);
  assert.match(source, /actionDataRecord\.data/);
  assert.match(source, /automaticExtractionResultsPath/);
  assert.match(source, /validatedExtractionResultsPath/);
});

test('local Action emulator can derive bucket and folder ids from a UiPath bucket URL', () => {
  const source = readFileSync(new URL('./localActionEmulator.ts', import.meta.url), 'utf8');

  assert.match(source, /export function bucketContextFromUrl/);
  assert.match(source, /url\.pathname\.match/);
  assert.match(source, /match\?\.\[1\]/);
  assert.match(source, /searchParams\.get\('fid'\)/);
  assert.match(source, /bucketId: Number/);
  assert.match(source, /folderId: Number/);
});

test('local Action emulator installs a LoopDoc host and captures completion output', () => {
  const source = readFileSync(new URL('./localActionEmulator.ts', import.meta.url), 'utf8');

  assert.match(source, /LOCAL_ACTION_STORAGE_KEY/);
  assert.match(source, /sessionStorage\.setItem/);
  assert.match(source, /sessionStorage\.getItem/);
  assert.match(source, /setLocalUiPathProxyUrl/);
  assert.match(source, /params\.proxyUrl/);
  assert.match(source, /window\.__LOOPDOC_ACTION_TASK__/);
  assert.match(source, /window\.__LOOPDOC_ACTION_HOST__/);
  assert.match(source, /window\.__LOOPDOC_ACTION_COMPLETION__/);
  assert.match(source, /completeTask\(outcome: unknown, outputs: unknown\)/);
});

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
