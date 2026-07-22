import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';

const fieldGroupFixtureUrl = new URL('../adapters/uipath/fixtures/api-v2-field-groups/input_results.json', import.meta.url);

function readFieldGroupFixture() {
  return JSON.parse(readFileSync(fieldGroupFixtureUrl, 'utf8'));
}

function camelCaseKeys(value) {
  if (Array.isArray(value)) return value.map(camelCaseKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    `${key.charAt(0).toLowerCase()}${key.slice(1)}`,
    camelCaseKeys(entry),
  ]));
}

function loadValidationArtifactsModule(fetch) {
  return loadTsModule(new URL('./validationArtifacts.ts', import.meta.url), {
    globals: { fetch },
    require: {
      fflate: { strFromU8, strToU8, unzipSync, zipSync },
      '@uipath/uipath-typescript/core': { UiPath: class UiPath {} },
      '@uipath/uipath-typescript/buckets': { Buckets: class Buckets {} },
      './contentValidationData': {
        contentValidationPath: (path) => path || null,
        hasBucketContext: () => true,
      },
      './localProxy': {
        getLocalUiPathArtifactBaseUrl: () => null,
        getLocalUiPathProxyUrl: () => null,
      },
      '../adapters/uipath/sdkNormalize': {
        sdkExtractionResultFromRaw: (value) => {
          if (value?.ResultsDocument) return camelCaseKeys(value);
          if (value?.extractionResult) return camelCaseKeys(value.extractionResult);
          if (value?.ExtractionResult) return camelCaseKeys(value.ExtractionResult);
          return null;
        },
      },
    },
  });
}

test('validation artifact loader supports signed bucket reads and zipped JSON', () => {
  const source = readFileSync(new URL('./validationArtifacts.ts', import.meta.url), 'utf8');

  assert.match(source, /import \{ strFromU8, strToU8, unzipSync, zipSync \} from 'fflate';/);
  assert.match(source, /getReadUri\(options/);
  assert.match(source, /fetch\(signed\.uri/);
  assert.match(source, /function isZip\(bytes: Uint8Array\): boolean/);
  assert.match(source, /firstJsonEntry\(unzipSync\(bytes\)\)/);
  assert.match(source, /zipSync\(\{ \[template\.jsonFileName \|\| 'validatedExtractionResults\.json'\]: json \}\)/);
});

test('validation artifact submit preserves UiPath output path and upload failure handling', () => {
  const source = readFileSync(new URL('./validationArtifacts.ts', import.meta.url), 'utf8');

  assert.match(source, /data\.validatedExtractionResultsPath/);
  assert.match(source, /buckets\.uploadFile\(\{/);
  assert.match(source, /path: outputPath/);
  assert.match(source, /if \(!result\.success\)/);
});

test('validation artifacts use a local proxy bucket client when configured', () => {
  const source = readFileSync(new URL('./validationArtifacts.ts', import.meta.url), 'utf8');

  assert.match(source, /getLocalUiPathProxyUrl/);
  assert.match(source, /createLocalProxyBucketClient/);
  assert.match(source, /\/bucket\/read/);
  assert.match(source, /\/bucket\/upload/);
  assert.match(source, /new Buckets\(await getUiPathSdk\(\)\)/);
});

test('UiPath SDK uses the Action Center session without OAuth initialization', async () => {
  let initializeCalls = 0;
  const module = loadTsModule(new URL('./validationArtifacts.ts', import.meta.url), {
    require: {
      fflate: { strFromU8, strToU8, unzipSync, zipSync },
      '@uipath/uipath-typescript/core': {
        UiPath: class UiPath {
          async initialize() {
            initializeCalls += 1;
          }
        },
      },
      '@uipath/uipath-typescript/buckets': { Buckets: class Buckets {} },
      './contentValidationData': {
        contentValidationPath: (path) => path || null,
        hasBucketContext: () => true,
      },
      './localProxy': {
        getLocalUiPathArtifactBaseUrl: () => null,
        getLocalUiPathProxyUrl: () => null,
      },
      '../adapters/uipath/sdkNormalize': {
        sdkExtractionResultFromRaw: (value) => value,
      },
    },
  });

  const first = await module.getUiPathSdk();
  const second = await module.getUiPathSdk();

  assert.equal(first, second);
  assert.equal(initializeCalls, 0);
});

test('validation artifacts can use local public artifacts without the proxy', async () => {
  const window = {};
  const module = loadTsModule(new URL('./validationArtifacts.ts', import.meta.url), {
    globals: {
      window,
    },
    require: {
      fflate: {
        strFromU8,
        strToU8,
        unzipSync,
        zipSync,
      },
      '@uipath/uipath-typescript/core': {
        UiPath: class UiPath {
          async initialize() {}
        },
      },
      '@uipath/uipath-typescript/buckets': { Buckets: class Buckets {} },
      './contentValidationData': {
        contentValidationPath: (path) => path || null,
        hasBucketContext: () => true,
      },
      './localProxy': {
        getLocalUiPathArtifactBaseUrl: () => '/local/',
        getLocalUiPathProxyUrl: () => null,
      },
      '../adapters/uipath/sdkNormalize': {
        sdkExtractionResultFromRaw: (value) => value,
      },
    },
  });

  const buckets = await module.getBucketClient();
  const read = await buckets.getReadUri({
    bucketId: 1,
    folderId: 2,
    path: '/local/input_results.zip',
  });
  const upload = await buckets.uploadFile({
    bucketId: 1,
    folderId: 2,
    path: '/local/output_results.zip',
    content: new Uint8Array([1, 2, 3]),
  });

  assert.equal(read.uri, '/local/input_results.zip');
  assert.equal(read.requiresAuth, false);
  assert.equal(upload.success, true);
  assert.equal(window.__LOOPDOC_LOCAL_ARTIFACT_UPLOADS__['/local/output_results.zip'].content.byteLength, 3);
});

test('validation artifacts convert real UiPath DU results to SDK casing before storing them', () => {
  const source = readFileSync(new URL('./validationArtifacts.ts', import.meta.url), 'utf8');

  assert.match(source, /sdkExtractionResultFromRaw/);
  assert.match(source, /const extractionResult = sdkExtractionResultFromRaw/);
  assert.doesNotMatch(source, /'ResultsDocument' in \(result as Record<string, unknown>\)/);
  assert.match(source, /Automatic extraction artifact did not contain a UiPath extraction result/);
});

test('validation artifacts load UiPath encoded document zips when ContentValidationData omits media path', () => {
  const source = readFileSync(new URL('./validationArtifacts.ts', import.meta.url), 'utf8');

  assert.match(source, /siblingArtifactPath\(extractionPath, 'encoded\.zip'\)/);
  assert.match(source, /encodedDataUrlFromZipBlob/);
  assert.match(source, /dataUrlToBlob/);
  assert.match(source, /mediaTypeFromMime/);
  assert.match(source, /optionalFallback: !explicitDocumentPath/);
});

test('validation artifacts parse UiPath text zips with txt entries', () => {
  const module = loadTsModule(new URL('./validationArtifacts.ts', import.meta.url), {
    require: {
      fflate: {
        strFromU8,
        strToU8,
        unzipSync,
        zipSync,
      },
      '@uipath/uipath-typescript/core': { UiPath: class UiPath {} },
      '@uipath/uipath-typescript/buckets': { Buckets: class Buckets {} },
      './contentValidationData': {
        contentValidationPath: (path) => path || null,
        hasBucketContext: () => true,
      },
      './localProxy': {
        getLocalUiPathProxyUrl: () => null,
      },
      '../adapters/uipath/sdkNormalize': {
        sdkExtractionResultFromRaw: (value) => value,
      },
    },
  });
  const bytes = zipSync({ 'text.txt': strToU8('hello world') });

  assert.equal(module.parseTextArtifactBytes(bytes), 'hello world');
});

test('validation artifact loader isolates a null OCR DOM while retaining extraction and text', async () => {
  const extractionBytes = strToU8(JSON.stringify({ ResultsDocument: {} }));
  const domBytes = strToU8('null');
  const textBytes = strToU8('OCR text');
  const module = loadValidationArtifactsModule(async (uri) => {
    if (uri === 'automatic.json') return { ok: true, blob: async () => new Blob([extractionBytes]) };
    if (uri === 'dom.json') return { ok: true, blob: async () => new Blob([domBytes]) };
    if (uri === 'text.txt') return { ok: true, blob: async () => new Blob([textBytes]) };
    return { ok: false, status: 404 };
  });
  const buckets = {
    getReadUri: async ({ path }) => ({ uri: path, httpMethod: 'GET', headers: {} }),
  };

  const loaded = await module.loadValidationArtifacts({
    bucketId: 1,
    folderId: 2,
    automaticExtractionResultsPath: 'automatic.json',
    documentObjectModelPath: 'dom.json',
    textPath: 'text.txt',
  }, buckets);

  assert.ok(loaded.extractionResult.resultsDocument);
  assert.equal(loaded.documentObjectModel, null);
  assert.equal(loaded.text, 'OCR text');
  assert.deepEqual(JSON.parse(JSON.stringify(loaded.ocrArtifactIssues)), ['unusable-ocr-dom']);
});

test('field-group fixture is a bare PascalCase result with representative source evidence', () => {
  const fixture = readFieldGroupFixture();
  const fields = fixture.ResultsDocument.Fields;
  const documents = fields.find((field) => field.FieldName === 'Documents');
  const packetLevel = fields.find((field) => field.FieldName === 'Packet Level');

  assert.ok(fixture.ResultsDocument);
  assert.equal('ExtractionResult' in fixture, false);
  assert.deepEqual(fixture.ResultsDocument.Tables, []);
  assert.equal(documents.FieldType, 'FieldGroup');
  assert.equal(documents.Values.length, 2);
  assert.equal(documents.Values[0].Components[0].FieldId, documents.Values[1].Components[0].FieldId);
  assert.equal(documents.Values[0].Components[2].IsMissing, true);
  assert.equal(packetLevel.FieldType, 'FieldGroup');
  assert.equal(packetLevel.Values[0].Components.at(-1).IsMissing, true);
  assert.equal(packetLevel.Values[0].Components[0].Values[0].Reference.Tokens[0].Boxes[0].length, 4);
  assert.equal(documents.Values[0].Components[1].Values[0].DerivedFields[0].Name, 'document-category');
  assert.equal(fixture.RootExtension, 'retain-root-property');
  assert.equal(documents.GroupExtension, 'retain-documents-group');
  assert.equal(documents.Values[0].OccurrenceExtension, 'first-document');
  assert.equal(packetLevel.Values[0].Components[0].LeafExtension, 'retain-policy-leaf');
});

test('field-group fixture parses as plain JSON and ZIP with the same preserved member name', () => {
  const fixtureBytes = strToU8(readFileSync(fieldGroupFixtureUrl, 'utf8'));
  const zipBytes = zipSync({ 'input_results.json': fixtureBytes });
  const module = loadValidationArtifactsModule(async () => ({ ok: false, status: 404 }));

  const plain = module.parseJsonArtifactBytes(fixtureBytes, 'input_results.json');
  const zipped = module.parseJsonArtifactBytes(zipBytes, 'other-name.zip');

  assert.equal(plain.zipped, false);
  assert.equal(plain.jsonFileName, 'input_results.json');
  assert.equal(zipped.zipped, true);
  assert.equal(zipped.jsonFileName, 'input_results.json');
  assert.deepEqual(zipped.value, plain.value);
});

test('validation artifact loader retains a bare PascalCase source and exposes its camel SDK profile', async () => {
  const fixtureBytes = strToU8(readFileSync(fieldGroupFixtureUrl, 'utf8'));
  const module = loadValidationArtifactsModule(async (uri) => {
    if (String(uri).endsWith('input_results.json')) {
      return { ok: true, blob: async () => new Blob([fixtureBytes]) };
    }
    return { ok: false, status: 404 };
  });
  const buckets = {
    getReadUri: async ({ path }) => ({ uri: path, httpMethod: 'GET', headers: {} }),
  };

  const loaded = await module.loadValidationArtifacts({ automaticExtractionResultsPath: 'input_results.json' }, buckets);

  assert.equal(JSON.stringify(loaded.sourceExtractionResult), JSON.stringify(readFieldGroupFixture()));
  assert.equal(loaded.extractionResultCasing, 'pascal');
  assert.ok(loaded.extractionResult.resultsDocument);
  assert.equal(loaded.extractionResult.ResultsDocument, undefined);
});

test('validation artifact loader rejects wrapped results rather than retaining an output envelope', async () => {
  const wrappedBytes = strToU8(JSON.stringify({ extractionResult: camelCaseKeys(readFieldGroupFixture()) }));
  const module = loadValidationArtifactsModule(async (uri) => String(uri).endsWith('wrapped.json')
    ? { ok: true, blob: async () => new Blob([wrappedBytes]) }
    : { ok: false, status: 404 });
  const buckets = {
    getReadUri: async ({ path }) => ({ uri: path, httpMethod: 'GET', headers: {} }),
  };

  await assert.rejects(
    module.loadValidationArtifacts({ automaticExtractionResultsPath: 'wrapped.json' }, buckets)
  );
});

test('validated output preserves input packaging and ZIP JSON member names regardless of output extension', async () => {
  const fixture = readFieldGroupFixture();
  const module = loadValidationArtifactsModule(async () => ({ ok: false, status: 404 }));
  const fixtureBytes = strToU8(JSON.stringify(fixture));
  const plainTemplate = module.parseJsonArtifactBytes(fixtureBytes, 'input_results.json');
  const zipTemplate = module.parseJsonArtifactBytes(
    zipSync({ 'original-results.json': fixtureBytes }),
    'input_results.zip'
  );

  const uploads = [];
  const buckets = {
    uploadFile: async (options) => {
      uploads.push(options);
      return { success: true, statusCode: 200 };
    },
  };
  await module.uploadValidatedExtractionResult(
    { bucketId: 1, folderId: 2, validatedExtractionResultsPath: 'validated.zip' },
    buckets,
    fixture,
    plainTemplate
  );
  await module.uploadValidatedExtractionResult(
    { bucketId: 1, folderId: 2, validatedExtractionResultsPath: 'validated.json' },
    buckets,
    fixture,
    zipTemplate
  );

  const plainResult = JSON.parse(strFromU8(uploads[0].content));
  const zipEntries = unzipSync(uploads[1].content);

  assert.equal(plainTemplate.zipped, false);
  assert.ok(plainResult.ResultsDocument);
  assert.equal('ExtractionResult' in plainResult, false);
  assert.equal('extractionResult' in plainResult, false);
  assert.deepEqual(plainResult, fixture);
  assert.equal(zipTemplate.zipped, true);
  assert.deepEqual(Object.keys(zipEntries), ['original-results.json']);
  assert.deepEqual(JSON.parse(strFromU8(zipEntries['original-results.json'])), plainResult);
});
