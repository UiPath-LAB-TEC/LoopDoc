import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';

test('ContentValidationData guard requires UiPath bucket context', () => {
  const source = readFileSync(new URL('./contentValidationData.ts', import.meta.url), 'utf8');

  assert.match(source, /export type ContentValidationData = DuFramework\.ContentValidationData;/);
  assert.match(source, /const REQUIRED_NUMBER_FIELDS = \['bucketId', 'folderId'\] as const;/);
  assert.match(source, /typeof candidate\[field\] === 'number'/);
  assert.match(source, /throw new Error\('UiPath action input is missing a valid contentValidationData object\.'\)/);
  assert.match(source, /contentValidationPath\(path: string \| null \| undefined\): string \| null/);
});

test('ContentValidationData accepts production PascalCase Action Center payloads', () => {
  const { assertContentValidationData, isContentValidationData } = loadTsModule(
    new URL('./contentValidationData.ts', import.meta.url)
  );
  const data = {
    BucketName: 'du_storage_bucket',
    BucketId: 83288,
    FolderId: 767173,
    FolderKey: '429e3259-6df0-4a35-ac24-d7a470f6522d',
    DocumentId: '4170ac97-8f61-4d55-a6f7-25dda6a3104f',
    EncodedDocumentPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/encoded.zip',
    TextPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/text.zip',
    DocumentObjectModelPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/dom.zip',
    TaxonomyPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/taxonomy.zip',
    AutomaticExtractionResultsPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/input_results.zip',
    ValidatedExtractionResultsPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/output_results.zip',
    CustomizationInfoPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/customization_info.zip',
  };

  assert.equal(isContentValidationData(data), true);
  assert.deepEqual(JSON.parse(JSON.stringify(assertContentValidationData(data))), {
    bucketName: 'du_storage_bucket',
    bucketId: 83288,
    folderId: 767173,
    folderKey: '429e3259-6df0-4a35-ac24-d7a470f6522d',
    documentId: '4170ac97-8f61-4d55-a6f7-25dda6a3104f',
    encodedDocumentPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/encoded.zip',
    textPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/text.zip',
    documentObjectModelPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/dom.zip',
    taxonomyPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/taxonomy.zip',
    automaticExtractionResultsPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/input_results.zip',
    validatedExtractionResultsPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/output_results.zip',
    customizationInfoPath: '4170ac97-8f61-4d55-a6f7-25dda6a3104f/customization_info.zip',
  });
});
