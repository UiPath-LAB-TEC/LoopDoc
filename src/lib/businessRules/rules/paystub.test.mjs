import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../../../scripts/load-ts-module.mjs';

function loadPaystubModule() {
  const helpers = loadTsModule(new URL('../helpers.ts', import.meta.url));
  return loadTsModule(new URL('./paystub.ts', import.meta.url), {
    require: {
      '../helpers': helpers,
    },
  });
}

function field(id, name, value) {
  return {
    id,
    name,
    type: 'monetaryQuantity',
    isMissing: value === null,
    values: [],
    value,
    displayValue: value,
    confidence: value === null ? -1 : 1,
    verified: false,
    bboxes: [],
    notes: '',
  };
}

function cell(columnId, value) {
  return {
    columnId,
    value,
    displayValue: value,
    confidence: value === null ? -1 : 1,
    verified: false,
    isMissing: value === null,
    bboxes: [],
  };
}

function table(id, name, columns, rows) {
  return {
    id,
    name,
    columnDefs: columns.map(([columnId, columnName]) => ({
      id: columnId,
      name: columnName,
      type: 'text',
    })),
    rows: rows.map((row) => ({
      confidence: 1,
      cells: row.map(([columnId, value]) => cell(columnId, value)),
    })),
  };
}

function basePaystub(fields, tables) {
  return {
    documentId: 'paystub-1',
    documentType: 'paystub',
    documentTypeName: 'Paystub',
    pageCount: 1,
    fields,
    tables,
  };
}

test('paystub gross rule uses singleton gross field when summary table is absent', () => {
  const { paystubRulePack } = loadPaystubModule();
  const grossFieldId = 'Default.Paystub.TotalGrossearningsthisperiod';
  const document = basePaystub(
    [field(grossFieldId, 'Total Gross earnings this period', '18,750.00 USD')],
    [
      table(
        'Default.Paystub>Earnings',
        'Paystub > Earnings',
        [
          ['earning-type', 'Earnings type'],
          ['earning-current', 'Earnings this period'],
        ],
        [
          [
            ['earning-type', 'Regular'],
            ['earning-current', '18,750.00'],
          ],
        ]
      ),
    ]
  );

  const grossRule = paystubRulePack.evaluate({ document })[0];

  assert.equal(grossRule.label, 'Gross earnings');
  assert.equal(grossRule.status, 'passed');
  assert.equal(grossRule.actual, '18,750.00');
  assert.equal(JSON.stringify(grossRule.relatedTargets.map((target) => target.kind)), '["cell","field"]');
  assert.equal(grossRule.relatedTargets[1].fieldId, grossFieldId);
  assert.equal(grossRule.fieldContributions?.[0]?.fieldId, grossFieldId);
});

test('paystub net rule uses singleton gross and net fields when summary table is absent', () => {
  const { paystubRulePack } = loadPaystubModule();
  const grossFieldId = 'Default.Paystub.TotalGrossearningsthisperiod';
  const netFieldId = 'Default.Paystub.Netpay';
  const document = basePaystub(
    [
      field(grossFieldId, 'Total Gross earnings this period', '1,000.00 USD'),
      field(netFieldId, 'Net pay', '900.00 USD'),
    ],
    [
      table(
        'Default.Paystub>Taxes',
        'Paystub > Taxes',
        [
          ['tax-type', 'Tax type'],
          ['tax-current', 'Tax this period'],
        ],
        [
          [
            ['tax-type', 'Federal Income Tax'],
            ['tax-current', '100.00'],
          ],
        ]
      ),
    ]
  );

  const netRule = paystubRulePack.evaluate({ document }).find((rule) => rule.label === 'Net earnings');

  assert.equal(netRule?.status, 'passed');
  assert.equal(netRule?.actual, '900.00');
  assert.equal(
    JSON.stringify(netRule?.fieldContributions?.map((contribution) => contribution.fieldId)),
    JSON.stringify([grossFieldId, netFieldId])
  );
});

test('paystub optional ytd rule does not target a missing singleton field without ytd context', () => {
  const { paystubRulePack } = loadPaystubModule();
  const grossYtdFieldId = 'Default.Paystub.TotalGrossearningsytd';
  const document = basePaystub(
    [field(grossYtdFieldId, 'Total Gross earnings ytd', null)],
    []
  );

  const grossYtdRule = paystubRulePack
    .evaluate({ document })
    .find((rule) => rule.label === 'Gross earnings YTD');

  assert.equal(grossYtdRule?.status, 'passed');
  assert.equal(grossYtdRule?.relatedTargets.length, 0);
  assert.equal(grossYtdRule?.fieldContributions?.length, 0);
});
