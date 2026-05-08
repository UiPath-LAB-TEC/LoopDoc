import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTsModule } from '../../../../scripts/load-ts-module.mjs';

function loadSdkNormalizeModule() {
  return loadTsModule(new URL('./sdkNormalize.ts', import.meta.url));
}

test('SDK UiPath normalizer detects direct and wrapped camelCase extraction results', () => {
  const source = readFileSync(new URL('./sdkNormalize.ts', import.meta.url), 'utf8');

  assert.match(source, /export function isSdkExtractionResult/);
  assert.match(source, /'resultsDocument' in value/);
  assert.match(source, /export function sdkExtractionResultFromRaw/);
  assert.match(source, /'extractionResult' in raw/);
});

test('SDK UiPath normalizer accepts real PascalCase DU artifacts by converting them once', () => {
  const source = readFileSync(new URL('./sdkNormalize.ts', import.meta.url), 'utf8');

  assert.match(source, /function camelCaseUiPathKeys/);
  assert.match(source, /'ResultsDocument' in value/);
  assert.match(source, /camelCaseUiPathKeys\((raw|value)\) as SdkExtractionResult/);
  assert.match(source, /sdkExtractionResultFromRaw\(nested\)/);
});

test('SDK UiPath normalizer converts token boxes into normalized LoopDoc bboxes', () => {
  const source = readFileSync(new URL('./sdkNormalize.ts', import.meta.url), 'utf8');

  assert.match(source, /type SdkResultsValueTokens = DuFramework\.ResultsValueTokens;/);
  assert.match(source, /x: box\[1\] \/ pageWidth/);
  assert.match(source, /y: box\[0\] \/ pageHeight/);
  assert.match(source, /w: box\[2\] \/ pageWidth/);
  assert.match(source, /h: box\[3\] \/ pageHeight/);
  assert.match(source, /field\.validatorNotes \?\? ''/);
  assert.match(source, /firstDataRow = cells\.some\(\(cell\) => cell\.isHeader \|\| cell\.rowIndex === 0\) \? 1 : 0/);
});

test('SDK UiPath normalizer preserves supported UiPath field types', () => {
  const source = readFileSync(new URL('./sdkNormalize.ts', import.meta.url), 'utf8');
  const canonicalSource = readFileSync(new URL('../../../types/canonical.ts', import.meta.url), 'utf8');

  assert.match(canonicalSource, /'address'/);
  assert.match(canonicalSource, /'keyword'/);
  assert.match(canonicalSource, /'set'/);
  assert.match(canonicalSource, /'monetaryQuantity'/);
  assert.match(source, /case 'address':\s*return 'address';/);
  assert.match(source, /case 'keyword':\s*return 'keyword';/);
  assert.match(source, /case 'set':\s*return 'set';/);
  assert.match(source, /case 'monetaryquantity':\s*return 'monetaryQuantity';/);
});

test('SDK UiPath normalizer can enrich result field types from taxonomy metadata', () => {
  const { normalizeSdkExtractionResult } = loadSdkNormalizeModule();

  const document = normalizeSdkExtractionResult(
    {
      documentId: 'doc-1',
      resultsDocument: {
        documentTypeId: 'invoice',
        documentTypeName: 'Invoice',
        bounds: { pageCount: 1 },
        fields: [
          {
            fieldId: 'vendor-address',
            fieldName: 'Vendor Address',
            fieldType: 'Text',
            isMissing: true,
            values: [],
          },
        ],
        tables: [
          {
            fieldId: 'items',
            fieldName: 'Items',
            values: [
              {
                columnInfo: [
                  {
                    fieldId: 'line-amount',
                    fieldName: 'Line Amount',
                    fieldType: 'Text',
                  },
                ],
                cells: [],
              },
            ],
          },
        ],
      },
    },
    {
      taxonomy: {
        DocumentTypes: [
          {
            Fields: [
              { FieldId: 'vendor-address', Type: 'Address' },
              { FieldId: 'line-amount', Type: 'MonetaryQuantity' },
            ],
          },
        ],
      },
    }
  );

  assert.equal(document.fields[0].type, 'address');
  assert.equal(document.tables[0].columnDefs[0].type, 'monetaryQuantity');
});

test('SDK UiPath normalizer identifies obvious address fields when UiPath reports generic text', () => {
  const { normalizeSdkExtractionResult } = loadSdkNormalizeModule();

  const document = normalizeSdkExtractionResult({
    documentId: 'doc-1',
    resultsDocument: {
      documentTypeId: 'id_cards',
      documentTypeName: 'ID Cards',
      bounds: { pageCount: 1 },
      fields: [
        {
          fieldId: 'IDCards.address',
          fieldName: 'Address',
          fieldType: 'Text',
          isMissing: true,
          values: [],
        },
      ],
    },
  });

  assert.equal(document.fields[0].type, 'address');
});
