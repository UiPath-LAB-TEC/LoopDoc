import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../../../scripts/load-ts-module.mjs';

function loadInvoiceModule() {
  const helpers = loadTsModule(new URL('../helpers.ts', import.meta.url));
  return loadTsModule(new URL('./invoice.ts', import.meta.url), {
    require: {
      '../helpers': helpers,
    },
  });
}

function cell(columnId, value) {
  return {
    columnId,
    value,
    displayValue: value,
    confidence: 1,
    verified: false,
    isMissing: false,
    bboxes: [],
  };
}

test('invoice rules do not apply to paystubs with amount columns', () => {
  const { invoiceRulePack } = loadInvoiceModule();
  const document = {
    documentId: 'paystub-1',
    documentType: 'paystub',
    documentTypeName: 'Paystub',
    pageCount: 1,
    fields: [],
    tables: [
      {
        id: 'Default.Paystub>DirectDeposit',
        name: 'Paystub > Direct Deposit',
        columnDefs: [
          { id: 'deposit-type', name: 'Direct deposit type', type: 'text' },
          { id: 'deposit-amount', name: 'Deposit amount', type: 'monetaryQuantity' },
        ],
        rows: [
          {
            confidence: 1,
            cells: [
              cell('deposit-type', 'CHECKING 1'),
              cell('deposit-amount', '9738.89 USD'),
            ],
          },
        ],
      },
    ],
  };

  assert.equal(invoiceRulePack.appliesTo(document), false);
});

test('invoice rules still apply to invoice line item tables with amount columns', () => {
  const { invoiceRulePack } = loadInvoiceModule();
  const document = {
    documentId: 'invoice-1',
    documentType: 'custom',
    documentTypeName: 'Vendor bill',
    pageCount: 1,
    fields: [],
    tables: [
      {
        id: 'line-items',
        name: 'Line Items',
        columnDefs: [
          { id: 'description', name: 'Description', type: 'text' },
          { id: 'line-amount', name: 'Line amount', type: 'monetaryQuantity' },
        ],
        rows: [
          {
            confidence: 1,
            cells: [
              cell('description', 'Consulting'),
              cell('line-amount', '125.00 USD'),
            ],
          },
        ],
      },
    ],
  };

  assert.equal(invoiceRulePack.appliesTo(document), true);
});
