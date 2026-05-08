import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';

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
  assert.match(source, /template\.zipped \|\| outputPath\.toLowerCase\(\)\.endsWith\('\.zip'\)/);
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
