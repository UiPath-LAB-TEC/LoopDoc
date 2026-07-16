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
  assert.match(source, /w: width \/ pageWidth/);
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

test('SDK UiPath normalizer expands singleton field group components into fields', () => {
  const { normalizeSdkExtractionResult } = loadSdkNormalizeModule();

  const document = normalizeSdkExtractionResult({
    documentId: 'doc-1',
    resultsDocument: {
      documentTypeId: 'paystub',
      documentTypeName: 'Paystub',
      bounds: { pageCount: 1 },
      fields: [
        {
          fieldId: 'Default.Paystub',
          fieldName: 'Paystub',
          fieldType: 'FieldGroup',
          isMissing: false,
          values: [
            {
              components: [
                {
                  fieldId: 'Default.Paystub.Paydate',
                  fieldName: 'Pay date',
                  fieldType: 'Date',
                  isMissing: false,
                  operatorConfirmed: false,
                  values: [
                    {
                      value: '2024-02-15',
                      unformattedValue: '02/15/2024',
                      confidence: 0.91,
                      operatorConfirmed: false,
                      reference: { tokens: [] },
                    },
                  ],
                },
                {
                  fieldId: 'Default.Paystub.Netpayytd',
                  fieldName: 'Net pay ytd',
                  fieldType: 'MonetaryQuantity',
                  isMissing: true,
                  values: [],
                },
              ],
            },
          ],
        },
      ],
      tables: [],
    },
  });

  assert.deepEqual(
    [...document.fields.map((field) => field.id)],
    ['Default.Paystub.Paydate', 'Default.Paystub.Netpayytd']
  );
  assert.equal(document.fields[0].value, '2024-02-15');
  assert.equal(document.fields[0].displayValue, '02/15/2024');
  assert.equal(document.fields[0].type, 'date');
  assert.equal(document.fields[1].isMissing, true);
  assert.equal(document.tables.length, 0);
});

test('SDK UiPath normalizer ignores stray text tokens on derived date components', () => {
  const { normalizeSdkExtractionResult } = loadSdkNormalizeModule();

  const document = normalizeSdkExtractionResult({
    documentId: 'doc-1',
    resultsDocument: {
      documentTypeId: 'paystub',
      documentTypeName: 'Paystub',
      bounds: { pageCount: 1 },
      fields: [
        {
          fieldId: 'Default.Paystub',
          fieldName: 'Paystub',
          fieldType: 'FieldGroup',
          isMissing: false,
          values: [
            {
              components: [
                {
                  fieldId: 'Default.Paystub.PeriodBeginningDate',
                  fieldName: 'Period Beginning Date',
                  fieldType: 'Date',
                  isMissing: false,
                  values: [
                    {
                      value: '2024-02-01',
                      unformattedValue: '02/01/2024 00:00:00',
                      confidence: 0.99,
                      operatorConfirmed: false,
                      reference: {
                        tokens: [
                          {
                            textStartIndex: 0,
                            textLength: 0,
                            page: 0,
                            pageWidth: 612,
                            pageHeight: 792,
                            boxes: [[49.3263, 454.311, 45.8479, 9.0316]],
                          },
                          {
                            textStartIndex: 313,
                            textLength: 3,
                            page: 0,
                            pageWidth: 612,
                            pageHeight: 792,
                            boxes: [[55.2, 91.47, 14.93, 6.93]],
                          },
                        ],
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
      tables: [],
    },
  });

  assert.equal(document.fields[0].bboxes.length, 1);
  assert.equal(document.fields[0].bboxes[0].x, 454.311 / 612);
  assert.equal(document.fields[0].bboxes[0].w, 45.8479 / 612);
});

test('SDK UiPath normalizer expands truncated single-token decimal references', () => {
  const { normalizeSdkExtractionResult } = loadSdkNormalizeModule();

  const document = normalizeSdkExtractionResult({
    documentId: 'doc-1',
    resultsDocument: {
      documentTypeId: 'paystub',
      documentTypeName: 'Paystub',
      bounds: { pageCount: 1 },
      fields: [
        {
          fieldId: 'Default.Paystub>Earnings.Earningshours',
          fieldName: 'Earnings hours',
          fieldType: 'Text',
          isMissing: false,
          values: [
            {
              value: '86.67',
              unformattedValue: '86.67',
              confidence: 0.99,
              operatorConfirmed: false,
              reference: {
                tokens: [
                  {
                    textStartIndex: 193,
                    textLength: 2,
                    page: 0,
                    pageWidth: 612,
                    pageHeight: 792,
                    boxes: [[197.77, 165.1, 10.01, 8.89]],
                  },
                ],
              },
            },
          ],
        },
      ],
      tables: [],
    },
  });

  assert.equal(document.fields[0].value, '86.67');
  assert.equal(document.fields[0].bboxes[0].x, 165.1 / 612);
  assert.equal(document.fields[0].bboxes[0].w, (10.01 * (5 / 2)) / 612);
});

test('SDK UiPath normalizer converts repeated field group components into tables', () => {
  const { normalizeSdkExtractionResult } = loadSdkNormalizeModule();

  const document = normalizeSdkExtractionResult({
    documentId: 'doc-1',
    resultsDocument: {
      documentTypeId: 'paystub',
      documentTypeName: 'Paystub',
      bounds: { pageCount: 1 },
      fields: [
        {
          fieldId: 'Default.Paystub>Taxes',
          fieldName: 'Paystub > Taxes',
          fieldType: 'FieldGroup',
          isMissing: false,
          values: [
            {
              components: [
                {
                  fieldId: 'Default.Paystub>Taxes.Taxtype',
                  fieldName: 'Tax type',
                  fieldType: 'Text',
                  isMissing: false,
                  values: [
                    {
                      value: 'Federal Income Tax',
                      unformattedValue: 'Federal Income Tax',
                      confidence: 0.99,
                      operatorConfirmed: false,
                      reference: { tokens: [] },
                    },
                  ],
                },
                {
                  fieldId: 'Default.Paystub>Taxes.Taxthisperiod',
                  fieldName: 'Tax this period',
                  fieldType: 'MonetaryQuantity',
                  isMissing: false,
                  values: [
                    {
                      value: '-3916.73 USD',
                      unformattedValue: '-3916.73 USD',
                      confidence: 0.88,
                      operatorConfirmed: false,
                      reference: { tokens: [] },
                    },
                  ],
                },
              ],
            },
            {
              components: [
                {
                  fieldId: 'Default.Paystub>Taxes.Taxtype',
                  fieldName: 'Tax type',
                  fieldType: 'Text',
                  isMissing: false,
                  values: [
                    {
                      value: 'Social Security Tax',
                      unformattedValue: 'Social Security Tax',
                      confidence: 0.98,
                      operatorConfirmed: false,
                      reference: { tokens: [] },
                    },
                  ],
                },
                {
                  fieldId: 'Default.Paystub>Taxes.Taxthisperiod',
                  fieldName: 'Tax this period',
                  fieldType: 'MonetaryQuantity',
                  isMissing: false,
                  values: [
                    {
                      value: '-1149.72 USD',
                      unformattedValue: '-1149.72 USD',
                      confidence: 0.72,
                      operatorConfirmed: false,
                      reference: { tokens: [] },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
      tables: [],
    },
  });

  assert.deepEqual(document.fields, []);
  assert.equal(document.tables.length, 1);
  assert.equal(document.tables[0].id, 'Default.Paystub>Taxes');
  assert.deepEqual(
    [...document.tables[0].columnDefs.map((column) => column.id)],
    ['Default.Paystub>Taxes.Taxtype', 'Default.Paystub>Taxes.Taxthisperiod']
  );
  assert.equal(document.tables[0].rows.length, 2);
  assert.equal(document.tables[0].rows[0].cells[0].value, 'Federal Income Tax');
  assert.equal(document.tables[0].rows[0].cells[1].confidence, 0.88);
  assert.equal(document.tables[0].rows[1].cells[0].value, 'Social Security Tax');
  assert.equal(document.tables[0].rows[1].confidence, 0.72);
});
