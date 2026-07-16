import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTsModule } from '../../../../scripts/load-ts-module.mjs';

function loadToExtractionResultModule() {
  return loadTsModule(new URL('./toExtractionResult.ts', import.meta.url), {
    require: {
      '@uipath/uipath-typescript/document-understanding': {
        DuFramework: {
          ResultsDataSource: {
            Manual: 'Manual',
            ManuallyChanged: 'ManuallyChanged',
          },
        },
      },
    },
  });
}

test('validated UiPath output marks changed values with UiPath data source metadata', () => {
  const source = readFileSync(new URL('./toExtractionResult.ts', import.meta.url), 'utf8');

  assert.match(source, /DuFramework\.ResultsDataSource\.ManuallyChanged/);
  assert.match(source, /DuFramework\.ResultsDataSource\.Manual/);
  assert.match(source, /operatorConfirmed: field\.verified/);
  assert.match(source, /operatorConfirmed: cell\.verified/);
  assert.match(source, /values: field\.isMissing \? \[\] : \[valueForField/);
  assert.match(source, /values: cell\.isMissing \? \[\] : \[valueForCell/);
});

test('validated UiPath output preserves table headers and patches rows from canonical state', () => {
  const source = readFileSync(new URL('./toExtractionResult.ts', import.meta.url), 'utf8');

  assert.match(source, /const headerCells = sourceCells\.filter/);
  assert.match(source, /const dataRowOffset = headerCells\.length > 0 \? 1 : 0;/);
  assert.match(source, /const nextCells: ResultsTableCell\[\] = \[\.\.\.headerCells\.map\(clone\)\];/);
  assert.match(source, /const sdkRowIndex = rowIndex \+ dataRowOffset;/);
  assert.match(source, /numberOfRows: maxRowIndex \+ 1/);
});

test('validated UiPath output patches nested field group fields and tables in place', () => {
  const { toValidatedExtractionResult } = loadToExtractionResultModule();
  const source = {
    documentId: 'doc-1',
    resultsDocument: {
      documentTypeId: 'paystub',
      documentTypeName: 'Paystub',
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
                  values: [
                    {
                      value: '2024-02-15',
                      unformattedValue: '02/15/2024',
                      confidence: 0.91,
                      operatorConfirmed: false,
                    },
                  ],
                },
              ],
            },
          ],
        },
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
  };
  const document = {
    documentId: 'doc-1',
    documentType: 'paystub',
    documentTypeName: 'Paystub',
    pageCount: 1,
    fields: [
      {
        id: 'Default.Paystub.Paydate',
        name: 'Pay date',
        type: 'date',
        isMissing: false,
        values: [],
        value: '2024-02-16',
        displayValue: '02/16/2024',
        confidence: 0.91,
        verified: true,
        bboxes: [],
        notes: '',
        originalValue: '2024-02-15',
        originalDisplayValue: '02/15/2024',
        originalIsMissing: false,
      },
    ],
    tables: [
      {
        id: 'Default.Paystub>Taxes',
        name: 'Paystub > Taxes',
        columnDefs: [
          {
            id: 'Default.Paystub>Taxes.Taxtype',
            name: 'Tax type',
            type: 'text',
          },
          {
            id: 'Default.Paystub>Taxes.Taxthisperiod',
            name: 'Tax this period',
            type: 'monetaryQuantity',
          },
        ],
        rows: [
          {
            confidence: 0.88,
            cells: [
              {
                columnId: 'Default.Paystub>Taxes.Taxtype',
                value: 'Federal Income Tax',
                displayValue: 'Federal Income Tax',
                confidence: 0.99,
                verified: true,
                isMissing: false,
                bboxes: [],
                originalValue: 'Federal Income Tax',
                originalDisplayValue: 'Federal Income Tax',
                originalIsMissing: false,
              },
              {
                columnId: 'Default.Paystub>Taxes.Taxthisperiod',
                value: '-4000.00 USD',
                displayValue: '-4000.00 USD',
                confidence: 0.88,
                verified: true,
                isMissing: false,
                bboxes: [],
                originalValue: '-3916.73 USD',
                originalDisplayValue: '-3916.73 USD',
                originalIsMissing: false,
              },
            ],
          },
        ],
      },
    ],
  };

  const result = toValidatedExtractionResult(source, document);
  const paydate = result.resultsDocument.fields[0].values[0].components[0];
  const taxAmount = result.resultsDocument.fields[1].values[0].components[1];

  assert.equal(result.resultsDocument.fields.length, 2);
  assert.equal(paydate.values[0].value, '2024-02-16');
  assert.equal(paydate.values[0].unformattedValue, '02/16/2024');
  assert.equal(paydate.operatorConfirmed, true);
  assert.equal(paydate.dataSource, 'ManuallyChanged');
  assert.equal(taxAmount.values[0].value, '-4000.00 USD');
  assert.equal(taxAmount.operatorConfirmed, true);
  assert.equal(taxAmount.dataSource, 'ManuallyChanged');
  assert.equal(result.resultsDocument.tables.length, 0);
});
