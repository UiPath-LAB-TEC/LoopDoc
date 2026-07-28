import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTsModule } from '../../../../scripts/load-ts-module.mjs';

let sdkNormalizeModule;
let fieldGroupsModule;

function loadFieldGroupsModule() {
  fieldGroupsModule ??= loadTsModule(new URL('../../fieldGroups.ts', import.meta.url));
  return fieldGroupsModule;
}

function loadSdkNormalizeModule() {
  sdkNormalizeModule ??= loadTsModule(new URL('./sdkNormalize.ts', import.meta.url), {
    require: { '@/lib/fieldGroups': loadFieldGroupsModule() },
  });
  return sdkNormalizeModule;
}

function loadFieldGroupFixture() {
  return JSON.parse(
    readFileSync(
      new URL('./fixtures/api-v2-field-groups/input_results.json', import.meta.url),
      'utf8'
    )
  );
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeFixture(raw = loadFieldGroupFixture(), options = {}) {
  const { normalizeSdkExtractionResult, sdkExtractionResultFromRaw } = loadSdkNormalizeModule();
  const sdkResult = sdkExtractionResultFromRaw(raw);
  assert.ok(sdkResult, 'the production-shaped fixture must be recognized as an SDK result');
  return plain(normalizeSdkExtractionResult(sdkResult, {
    sourceExtractionResult: raw,
    sourceCasing: 'pascal',
    ...options,
  }));
}

function componentByFieldId(occurrence, fieldId) {
  return occurrence.children.find((child) => child.kind === 'component' && child.fieldId === fieldId);
}

function nestedGroupResult() {
  return {
    documentId: 'nested-group-document',
    resultsDocument: {
      documentTypeId: 'packet',
      documentTypeName: 'Packet',
      bounds: { pageCount: 1 },
      fields: [
        {
          fieldId: 'root_group',
          fieldName: 'Root group',
          fieldType: 'FieldGroup',
          values: [{
            components: [
              {
                fieldId: 'root_leaf', fieldName: 'Root leaf', fieldType: 'Text',
                values: [{ value: 'root', confidence: 0.9, operatorConfirmed: true }],
                operatorConfirmed: true,
              },
              {
                fieldId: 'nested_group', fieldName: 'Nested group', fieldType: 'FieldGroup',
                values: [{
                  components: [
                    {
                      fieldId: 'nested_leaf', fieldName: 'Nested leaf', fieldType: 'Text',
                      values: [{ value: 'nested', confidence: 0.8, operatorConfirmed: true }],
                      operatorConfirmed: true,
                    },
                    {
                      fieldId: 'deep_group', fieldName: 'Deep group', fieldType: 'FieldGroup',
                      values: [{
                        components: [{
                          fieldId: 'deep_leaf', fieldName: 'Deep leaf', fieldType: 'Text',
                          values: [{ value: 'deep', confidence: 0.7, operatorConfirmed: true }],
                          operatorConfirmed: true,
                        }],
                      }],
                    },
                  ],
                }],
              },
            ],
          }],
        },
        {
          fieldId: 'valid_sibling_group',
          fieldName: 'Valid sibling group',
          fieldType: 'FieldGroup',
          values: [{
            components: [{
              fieldId: 'sibling_leaf', fieldName: 'Sibling leaf', fieldType: 'Text',
              values: [{ value: 'sibling', confidence: 0.95 }],
            }],
          }],
        },
      ],
    },
  };
}

function normalizeRaw(raw, options = {}) {
  const { normalizeSdkExtractionResult, sdkExtractionResultFromRaw } = loadSdkNormalizeModule();
  const sdkResult = sdkExtractionResultFromRaw(raw);
  assert.ok(sdkResult);
  return plain(normalizeSdkExtractionResult(sdkResult, {
    sourceExtractionResult: raw,
    sourceCasing: 'camel',
    ...options,
  }));
}

test('SDK UiPath normalizer preserves supported UiPath field types', () => {
  const { normalizeSdkExtractionResult } = loadSdkNormalizeModule();
  const document = normalizeSdkExtractionResult({
    documentId: 'field-types',
    resultsDocument: {
      documentTypeId: 'types',
      fields: ['Address', 'Keyword', 'Set', 'MonetaryQuantity'].map((fieldType) => ({
        fieldId: fieldType, fieldName: fieldType, fieldType, values: [], isMissing: true,
      })),
    },
  });

  assert.deepEqual(document.fields.map((field) => field.type), ['address', 'keyword', 'set', 'monetaryQuantity']);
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

test('SDK UiPath normalizer projects production field groups separately in source order', () => {
  const document = normalizeFixture();

  assert.deepEqual(document.fields, []);
  assert.deepEqual(document.tables, []);
  assert.deepEqual(
    document.fieldGroups.map((group) => group.name),
    ['Documents', 'Packet Level']
  );

  const [documents, packetLevel] = document.fieldGroups;
  assert.equal(documents.fieldId, 'documents');
  assert.equal(documents.repeatable, true);
  assert.equal(documents.occurrences.length, 2);
  assert.deepEqual(
    documents.occurrences[0].children.map((child) => child.fieldId),
    ['document_index', 'document_type', 'page_range']
  );

  const firstDocumentType = componentByFieldId(documents.occurrences[0], 'document_type');
  const firstPageRange = componentByFieldId(documents.occurrences[0], 'page_range');
  assert.equal(firstDocumentType.value, 'Application');
  assert.equal(firstDocumentType.confidence, 0.88);
  assert.equal(firstDocumentType.notes, 'classified from heading');
  assert.deepEqual(firstDocumentType.bboxes, [{ page: 0, x: 0.05, y: 0.07, w: 0.16, h: 0.015 }]);
  assert.equal(firstPageRange.isMissing, true);
  assert.deepEqual(firstPageRange.values, []);
  assert.equal(firstPageRange.confidence, -1);
  assert.equal(packetLevel.occurrences[0].children[0].type, 'text');
  assert.equal(componentByFieldId(packetLevel.occurrences[0], 'customer_name').type, 'name');
});

test('SDK UiPath normalizer gives duplicate group FieldIds distinct deterministic source identities', () => {
  const first = normalizeFixture();
  const second = normalizeFixture();
  const firstDocuments = first.fieldGroups[0];
  const secondDocuments = second.fieldGroups[0];
  const firstIndexes = firstDocuments.occurrences.map((occurrence) =>
    componentByFieldId(occurrence, 'document_index')
  );
  const secondIndexes = secondDocuments.occurrences.map((occurrence) =>
    componentByFieldId(occurrence, 'document_index')
  );

  assert.notEqual(firstIndexes[0].id, firstIndexes[1].id);
  assert.notEqual(firstIndexes[0].provenance.sourceId, firstIndexes[1].provenance.sourceId);
  assert.match(firstIndexes[0].id, /Components\/0$/);
  assert.match(firstIndexes[1].id, /Values\/1\/Components\/0$/);
  assert.deepEqual(
    firstIndexes.map((component) => component.id),
    secondIndexes.map((component) => component.id)
  );
  assert.deepEqual(
    firstIndexes.map((component) => component.provenance),
    secondIndexes.map((component) => component.provenance)
  );
});

test('SDK UiPath normalizer recursively retains nested non-repeating and repeating groups', () => {
  const raw = loadFieldGroupFixture();
  const components = raw.ResultsDocument.Fields[1].Values[0].Components;
  components.push(
    {
      FieldId: 'non_repeating_nested',
      FieldName: 'Non-repeating nested',
      FieldType: 'FieldGroup',
      Values: [{ Components: [{ FieldId: 'nested_value', FieldName: 'Nested value', FieldType: 'Text', Values: [{ Value: 'one', Confidence: 0.9 }] }] }],
    },
    {
      FieldId: 'repeating_nested',
      FieldName: 'Repeating nested',
      FieldType: 'FieldGroup',
      Values: [
        { Components: [{ FieldId: 'nested_value', FieldName: 'Nested value', FieldType: 'Text', Values: [{ Value: 'two', Confidence: 0.8 }] }] },
        { Components: [{ FieldId: 'nested_value', FieldName: 'Nested value', FieldType: 'Text', Values: [{ Value: 'three', Confidence: 0.7 }] }] },
      ],
    }
  );

  const packetOccurrence = normalizeFixture(raw).fieldGroups[1].occurrences[0];
  const nested = packetOccurrence.children.filter((child) => child.kind === 'group');

  assert.deepEqual(nested.map((group) => group.fieldId), ['non_repeating_nested', 'repeating_nested']);
  assert.equal(nested[0].repeatable, false);
  assert.equal(nested[0].occurrences[0].children[0].value, 'one');
  assert.equal(nested[1].repeatable, true);
  assert.deepEqual(
    nested[1].occurrences.map((occurrence) => occurrence.children[0].value),
    ['two', 'three']
  );
});

test('SDK UiPath normalizer places taxonomy-only missing components at their schema position', () => {
  const raw = loadFieldGroupFixture();
  const secondComponents = raw.ResultsDocument.Fields[0].Values[1].Components;
  raw.ResultsDocument.Fields[0].Values[1].Components = [
    secondComponents[2], secondComponents[0], secondComponents[1],
  ];
  const taxonomy = {
    DocumentTypes: [{
      Fields: [{
        FieldId: 'documents',
        FieldType: 'FieldGroup',
        Components: [
          { FieldId: 'document_index', FieldName: 'Document index', FieldType: 'Number' },
          { FieldId: 'taxonomy_only', FieldName: 'Taxonomy only', FieldType: 'Date' },
          { FieldId: 'document_type', FieldName: 'Document type', FieldType: 'Text' },
          { FieldId: 'page_range', FieldName: 'Page range', FieldType: 'Text' },
        ],
      }],
    }],
  };

  const documents = normalizeFixture(raw, { taxonomy }).fieldGroups[0];
  const firstOccurrence = documents.occurrences[0];
  const secondOccurrence = documents.occurrences[1];
  const taxonomyOnly = componentByFieldId(firstOccurrence, 'taxonomy_only');

  assert.deepEqual(
    documents.schema.map((node) => node.fieldId),
    ['document_index', 'taxonomy_only', 'document_type', 'page_range']
  );
  assert.deepEqual(
    firstOccurrence.children.map((child) => child.fieldId),
    ['document_index', 'taxonomy_only', 'document_type', 'page_range']
  );
  assert.deepEqual(
    secondOccurrence.children.map((child) => child.fieldId),
    ['page_range', 'document_index', 'taxonomy_only', 'document_type']
  );
  assert.equal(componentByFieldId(secondOccurrence, 'taxonomy_only').provenance, null);
  assert.equal(taxonomyOnly.provenance, null);
  assert.equal(taxonomyOnly.type, 'date');
  assert.equal(taxonomyOnly.isMissing, true);
  assert.equal(taxonomyOnly.value, null);
  assert.equal(taxonomyOnly.confidence, -1);
  assert.deepEqual(taxonomyOnly.bboxes, []);
});

test('SDK UiPath normalizer scopes duplicate nested child taxonomy to its parent group', () => {
  const raw = {
    documentId: 'scoped-nested-taxonomy',
    resultsDocument: {
      fields: [{
        fieldId: 'root', fieldName: 'Root', fieldType: 'FieldGroup', values: [{ components: [
          { fieldId: 'left', fieldName: 'Left', fieldType: 'FieldGroup', values: [{ components: [
            { fieldId: 'shared', fieldName: 'Shared', fieldType: 'Text', values: [{ value: 'left' }] },
          ] }] },
          { fieldId: 'right', fieldName: 'Right', fieldType: 'FieldGroup', values: [{ components: [
            { fieldId: 'shared', fieldName: 'Shared', fieldType: 'Text', values: [{ value: 'right' }] },
          ] }] },
        ] }],
      }],
    },
  };
  const taxonomy = { DocumentTypes: [{ Fields: [{
    FieldId: 'root', FieldType: 'FieldGroup', Components: [
      { FieldId: 'left', FieldType: 'FieldGroup', Repeatable: false, Components: [
        { FieldId: 'left_missing', FieldType: 'Boolean' }, { FieldId: 'shared', FieldType: 'Date' },
      ] },
      { FieldId: 'right', FieldType: 'FieldGroup', Repeatable: true, Components: [
        { FieldId: 'shared', FieldType: 'Number' }, { FieldId: 'right_missing', FieldType: 'Text' },
      ] },
    ],
  }] }] };

  const root = normalizeRaw(raw, { taxonomy }).fieldGroups[0].occurrences[0];
  const left = root.children.find((child) => child.fieldId === 'left');
  const right = root.children.find((child) => child.fieldId === 'right');

  assert.deepEqual(left.schema.map((node) => node.fieldId), ['left_missing', 'shared']);
  assert.deepEqual(right.schema.map((node) => node.fieldId), ['shared', 'right_missing']);
  assert.equal(left.repeatable, false);
  assert.equal(right.repeatable, true);
  assert.deepEqual(left.occurrences[0].children.map((child) => child.fieldId), ['left_missing', 'shared']);
  assert.deepEqual(right.occurrences[0].children.map((child) => child.fieldId), ['shared', 'right_missing']);
  assert.equal(componentByFieldId(left.occurrences[0], 'shared').type, 'date');
  assert.equal(componentByFieldId(right.occurrences[0], 'shared').type, 'number');
  assert.equal(componentByFieldId(left.occurrences[0], 'left_missing').isMissing, true);
  assert.equal(componentByFieldId(right.occurrences[0], 'right_missing').isMissing, true);
});

test('SDK UiPath normalizer warns contextually for invalid pages without dropping valid sibling boxes', () => {
  const raw = nestedGroupResult();
  const rootComponents = raw.resultsDocument.fields[0].values[0].components;
  const nestedComponents = rootComponents[1].values[0].components;
  const deepLeaf = nestedComponents[1].values[0].components[0];
  rootComponents[0].values = [null];
  nestedComponents[0].values[0].reference = 'invalid';
   deepLeaf.values[0].reference = { tokens: [
    { page: undefined, pageWidth: 100, pageHeight: 100, boxes: [[10, 10, 10, 10]] },
    { page: null, pageWidth: 100, pageHeight: 100, boxes: [[10, 10, 10, 10]] },
    { page: -1, pageWidth: 100, pageHeight: 100, boxes: [[10, 10, 10, 10]] },
    { page: 0.5, pageWidth: 100, pageHeight: 100, boxes: [[10, 10, 10, 10]] },
    { page: 1, pageWidth: 100, pageHeight: 100, boxes: [[10, 10, 10, 10]] },
  ] };
  raw.resultsDocument.fields[1].values[0].components[0].values[0].reference = {
    tokens: [{ page: 0, pageWidth: 100, pageHeight: 100, boxes: [[10, 10, 10, 10]] }],
  };

  const document = normalizeRaw(raw);
  const root = document.fieldGroups[0];
  const rootOccurrence = root.occurrences[0];
  const nested = rootOccurrence.children.find((child) => child.kind === 'group');
  const nestedOccurrence = nested.occurrences[0];
  const deep = nestedOccurrence.children.find((child) => child.kind === 'group');
  const deepOccurrence = deep.occurrences[0];
  const contexts = [
    [document.warnings.find((warning) => warning.message.startsWith('Malformed value in Root leaf')), root, rootOccurrence, componentByFieldId(rootOccurrence, 'root_leaf')],
    [document.warnings.find((warning) => warning.message.startsWith('Malformed reference for Nested leaf')), nested, nestedOccurrence, componentByFieldId(nestedOccurrence, 'nested_leaf')],
  ];

  for (const [warning, group, occurrence, component] of contexts) {
    assert.deepEqual(
      { groupId: warning?.groupId, occurrenceId: warning?.occurrenceId, componentId: warning?.componentId },
      { groupId: group.id, occurrenceId: occurrence.id, componentId: component.id }
    );
  }
  const deepComponent = componentByFieldId(deepOccurrence, 'deep_leaf');
  const invalidPages = document.warnings.filter((warning) => warning.code === 'invalid-coordinate');
  assert.equal(invalidPages.length, 5);
  for (const warning of invalidPages) {
    assert.deepEqual(
      { groupId: warning.groupId, occurrenceId: warning.occurrenceId, componentId: warning.componentId },
      { groupId: deep.id, occurrenceId: deepOccurrence.id, componentId: deepComponent.id }
    );
  }
  assert.deepEqual(deepComponent.bboxes, []);
  assert.deepEqual(componentByFieldId(document.fieldGroups[1].occurrences[0], 'sibling_leaf').bboxes, [
    { page: 0, x: 0.1, y: 0.1, w: 0.1, h: 0.1 },
  ]);
});

test('SDK UiPath normalizer preserves scalar and classic-table normalization behavior', () => {
  const { normalizeSdkExtractionResult } = loadSdkNormalizeModule();
  const document = plain(normalizeSdkExtractionResult({
    documentId: 'scalar-table-regression',
    resultsDocument: {
      documentTypeId: 'invoice',
      documentTypeName: 'Invoice',
      bounds: { pageCount: 1 },
      fields: [{
        fieldId: 'invoice_number', fieldName: 'Invoice number', fieldType: 'Text',
        values: [{ value: 'INV-7', unformattedValue: 'Invoice 7', confidence: 0.8, reference: { tokens: [{ page: 0, pageWidth: 100, pageHeight: 200, boxes: [[20, 10, 30, 20]] }] } }],
      }],
      tables: [{
        fieldId: 'lines', fieldName: 'Lines', values: [{
          columnInfo: [{ fieldId: 'amount', fieldName: 'Amount', fieldType: 'Number' }],
          cells: [
            { rowIndex: 0, columnIndex: 0, isHeader: true, values: [] },
            { rowIndex: 1, columnIndex: 0, values: [{ value: '12.50', confidence: 0.6 }] },
          ],
        }],
      }],
    },
  }));

  assert.equal(document.fields[0].value, 'INV-7');
  assert.deepEqual(document.fields[0].bboxes, [{ page: 0, x: 0.1, y: 0.1, w: 0.3, h: 0.1 }]);
  const [row] = document.tables[0].rows;
  assert.deepEqual(
    { ...row, cells: row.cells.map(({ sourceLocation, ...cell }) => cell) },
    {
      cells: [{ columnId: 'amount', value: '12.50', displayValue: '12.50', confidence: 0.6, verified: false, isMissing: true, bboxes: [] }],
      confidence: 0.6,
    }
  );
  assert.deepEqual(row.cells.map((cell) => cell.sourceLocation), [{ rowIndex: 1, columnIndex: 0 }]);
});

test('SDK UiPath normalizer derives recursive source schemas, confirms deep descendants, and keeps IDs deterministic', () => {
  const raw = nestedGroupResult();
  const beforeNormalization = structuredClone(raw);
  const first = normalizeRaw(raw);
  const second = normalizeRaw(raw);
  const root = first.fieldGroups[0];
  const nested = root.occurrences[0].children.find((child) => child.kind === 'group');
  const deep = nested.occurrences[0].children.find((child) => child.kind === 'group');

  assert.deepEqual(root.schema.map((node) => node.fieldId), ['root_leaf', 'nested_group']);
  assert.deepEqual(root.schema[1].children.map((node) => node.fieldId), ['nested_leaf', 'deep_group']);
  assert.deepEqual(root.schema[1].children[1].children.map((node) => node.fieldId), ['deep_leaf']);
  assert.equal(deep.occurrences[0].verified, true);
  assert.equal(nested.occurrences[0].verified, true);
  assert.equal(root.occurrences[0].verified, true);
  assert.equal(root.verified, true);
  assert.deepEqual(first.fieldGroups.map((group) => group.id), second.fieldGroups.map((group) => group.id));
  assert.equal(deep.id, second.fieldGroups[0].occurrences[0].children[1].occurrences[0].children[1].id);
  assert.deepEqual(raw, beforeNormalization);
});

test('SDK UiPath normalizer honors explicit taxonomy repeatability for a single occurrence', () => {
  const raw = nestedGroupResult();
  const taxonomy = {
    DocumentTypes: [{
      Fields: [{
        FieldId: 'root_group', FieldType: 'FieldGroup', Repeatable: true,
        Components: [{ FieldId: 'root_leaf', FieldType: 'Text' }],
      }],
    }],
  };

  const document = normalizeRaw(raw, { taxonomy });

  assert.equal(document.fieldGroups[0].occurrences.length, 1);
  assert.equal(document.fieldGroups[0].repeatable, true);
});

test('SDK UiPath normalizer honors camel and Pascal IsMultiValue taxonomy for empty and populated top-level and nested groups', () => {
  for (const casing of ['camel', 'pascal']) for (const occurrenceCount of [0, 1]) {
    const key = (name) => casing === 'pascal' ? `${name[0].toUpperCase()}${name.slice(1)}` : name;
    const raw = {
      [key('documentId')]: `${casing}-${occurrenceCount}-multi-value`,
      [key('resultsDocument')]: {
        [key('fields')]: [
          {
            [key('fieldId')]: 'top', [key('fieldType')]: 'FieldGroup',
            [key('values')]: occurrenceCount ? [{ [key('components')]: [] }] : [],
          },
          {
            [key('fieldId')]: 'outer', [key('fieldType')]: 'FieldGroup', [key('values')]: [{
              [key('components')]: [{
                [key('fieldId')]: 'nested', [key('fieldType')]: 'FieldGroup',
                [key('values')]: occurrenceCount ? [{ [key('components')]: [] }] : [],
              }],
            }],
          },
        ],
      },
    };
    const taxonomy = { [key('documentTypes')]: [{ [key('fields')]: [
      { [key('fieldId')]: 'top', [key('fieldType')]: 'FieldGroup', [key('isMultiValue')]: true, [key('components')]: [] },
      { [key('fieldId')]: 'outer', [key('fieldType')]: 'FieldGroup', [key('components')]: [
        { [key('fieldId')]: 'nested', [key('fieldType')]: 'FieldGroup', [key('isMultiValue')]: true, [key('components')]: [] },
      ] },
    ] }] };

    const document = normalizeRaw(raw, { taxonomy, sourceCasing: casing });
    const top = document.fieldGroups.find((group) => group.fieldId === 'top');
    const outer = document.fieldGroups.find((group) => group.fieldId === 'outer');
    const nested = outer.occurrences[0].children.find((child) => child.fieldId === 'nested');

    assert.equal(top.repeatable, true, `${casing} top-level group is addable`);
    assert.equal(top.occurrences.length, occurrenceCount);
    assert.equal(nested.repeatable, true, `${casing} nested group is addable`);
    assert.equal(nested.occurrences.length, occurrenceCount);
  }
});

test('SDK UiPath normalizer does not invent an occurrence for an absent taxonomy nested group with unknown repeatability', () => {
  const raw = nestedGroupResult();
  raw.resultsDocument.fields[0].values[0].components = [raw.resultsDocument.fields[0].values[0].components[0]];
  const taxonomy = {
    DocumentTypes: [{
      Fields: [{
        FieldId: 'root_group', FieldType: 'FieldGroup', Components: [
          { FieldId: 'root_leaf', FieldType: 'Text' },
          {
            FieldId: 'taxonomy_nested', FieldName: 'Taxonomy nested', FieldType: 'FieldGroup', Components: [
              { FieldId: 'taxonomy_leaf', FieldType: 'Text' },
              {
                FieldId: 'taxonomy_deep', FieldName: 'Taxonomy deep', FieldType: 'FieldGroup', Components: [
                  { FieldId: 'taxonomy_deep_leaf', FieldType: 'Text' },
                ],
              },
            ],
          },
        ],
      }],
    }],
  };

  const root = normalizeRaw(raw, { taxonomy }).fieldGroups[0].occurrences[0];
  const nested = root.children.find((child) => child.fieldId === 'taxonomy_nested');

  assert.ok(nested);
  assert.equal(nested.kind, 'group');
  assert.equal(nested.provenance, null);
  assert.equal(nested.repeatabilitySource, undefined);
  assert.deepEqual(nested.occurrences, []);
});

test('SDK UiPath normalizer warns for malformed-only leaf Values while retaining valid mixed siblings for review', () => {
  const raw = nestedGroupResult();
  const components = raw.resultsDocument.fields[0].values[0].components;
  components[0].values = [null];
  components.push({
    fieldId: 'mixed_leaf', fieldName: 'Mixed leaf', fieldType: 'Text',
    values: [null, { value: 'reviewable', confidence: 0.4 }],
  });

  const document = normalizeRaw(raw);
  const occurrence = document.fieldGroups[0].occurrences[0];
  const malformed = componentByFieldId(occurrence, 'root_leaf');
  const mixed = componentByFieldId(occurrence, 'mixed_leaf');
  const { findGroupComponent, groupReviewTargets } = loadTsModule(new URL('../../fieldGroups.ts', import.meta.url));

  assert.equal(malformed.valuesCollection.canMutate, false);
  assert.ok(document.warnings.some((warning) => warning.componentId === malformed.id && warning.code === 'malformed-component'));
  assert.equal(mixed.valuesCollection.canMutate, true);
  assert.equal(mixed.value, 'reviewable');
  const reviewTargets = groupReviewTargets(document);
  assert.ok(!reviewTargets.some((target) => target.componentId === malformed.id));
  assert.deepEqual(
    reviewTargets.map((target) => findGroupComponent(document, target.componentId)?.fieldId),
    ['mixed_leaf', 'sibling_leaf']
  );
});

test('SDK UiPath normalizer gives empty non-repeating taxonomy groups one placeholder but leaves repeatable groups addable', () => {
  const raw = nestedGroupResult();
  raw.resultsDocument.fields[0].values[0].components = [];
  const taxonomy = { DocumentTypes: [{ Fields: [{
    FieldId: 'root_group', FieldType: 'FieldGroup', Components: [
      { FieldId: 'single_empty', FieldType: 'FieldGroup', Repeatable: false, Components: [{ FieldId: 'single_leaf', FieldType: 'Text' }] },
      { FieldId: 'many_empty', FieldType: 'FieldGroup', Repeatable: true, Components: [{ FieldId: 'many_leaf', FieldType: 'Text' }] },
    ],
  }] }] };

  const root = normalizeRaw(raw, { taxonomy }).fieldGroups[0].occurrences[0];
  const single = root.children.find((child) => child.fieldId === 'single_empty');
  const many = root.children.find((child) => child.fieldId === 'many_empty');

  assert.equal(single.occurrences.length, 1);
  assert.equal(single.occurrences[0].children[0].isMissing, true);
  assert.equal(many.repeatable, true);
  assert.deepEqual(many.occurrences, []);
});

test('SDK UiPath normalizer backfills later schema evidence into earlier non-repeating groups without creating repeatable occurrences', () => {
  const raw = {
    documentId: 'merged-schema-placeholders',
    resultsDocument: { fields: [{
      fieldId: 'root', fieldName: 'Root', fieldType: 'FieldGroup', values: [
        { components: [
          { fieldId: 'first', fieldType: 'Text', values: [{ value: 'first' }] },
          { fieldId: 'single', fieldType: 'FieldGroup', values: [{ components: [{ fieldId: 'existing', fieldType: 'Text', values: [{ value: 'existing' }] }] }] },
          { fieldId: 'many', fieldType: 'FieldGroup', values: [] },
        ] },
        { components: [
          { fieldId: 'first', fieldType: 'Text', values: [{ value: 'second' }] },
          { fieldId: 'single', fieldType: 'FieldGroup', values: [{ components: [{ fieldId: 'existing', fieldType: 'Text', values: [{ value: 'existing' }] }, { fieldId: 'learned', fieldType: 'Text', values: [{ value: 'learned' }] }] }] },
          { fieldId: 'many', fieldType: 'FieldGroup', values: [{ components: [{ fieldId: 'repeat-leaf', fieldType: 'Text', values: [{ value: 'one' }] }] }, { components: [{ fieldId: 'repeat-leaf', fieldType: 'Text', values: [{ value: 'two' }] }] }] },
          { fieldId: 'later', fieldType: 'Text', values: [{ value: 'later' }] },
        ] },
      ],
    }] },
  };

  const first = normalizeRaw(raw).fieldGroups[0].occurrences[0];
  const single = first.children.find((child) => child.fieldId === 'single');
  const many = first.children.find((child) => child.fieldId === 'many');

  assert.deepEqual(first.children.map((child) => child.fieldId), ['first', 'single', 'many', 'later']);
  assert.deepEqual(single.occurrences[0].children.map((child) => child.fieldId), ['existing', 'learned']);
  assert.equal(single.occurrences[0].children[1].isMissing, true);
  assert.equal(many.repeatable, true);
  assert.deepEqual(many.occurrences, []);
});

test('SDK UiPath normalizer rederives confirmation after schema reconciliation adds a missing leaf', () => {
  const raw = {
    documentId: 'reconcile-confirmation',
    resultsDocument: { fields: [{
      fieldId: 'root', fieldType: 'FieldGroup', values: [
        { components: [{ fieldId: 'known', fieldType: 'Text', operatorConfirmed: true, values: [{ value: 'one', operatorConfirmed: true }] }] },
        { components: [
          { fieldId: 'known', fieldType: 'Text', operatorConfirmed: true, values: [{ value: 'two', operatorConfirmed: true }] },
          { fieldId: 'learned', fieldType: 'Text', values: [{ value: 'later' }] },
        ] },
      ],
    }] },
  };

  const group = normalizeRaw(raw).fieldGroups[0];

  assert.equal(componentByFieldId(group.occurrences[0], 'learned').isMissing, true);
  assert.equal(group.occurrences[0].verified, false);
  assert.equal(group.verified, false);
});

test('SDK UiPath normalizer excludes a placeholder beneath malformed ancestors from rederived confirmation', () => {
  const raw = {
    documentId: 'route-aware-confirmation',
    resultsDocument: { fields: [{
      fieldId: 'root', fieldType: 'FieldGroup', values: [{ components: [
        { fieldId: 'valid', fieldType: 'Text', operatorConfirmed: true, values: [{ value: 'one', operatorConfirmed: true }] },
        { fieldId: 'blocked', fieldType: 'FieldGroup', values: [{ components: { retain: 'malformed' } }] },
      ] }],
    }] },
  };
  const taxonomy = { DocumentTypes: [{ Fields: [{
    FieldId: 'root', FieldType: 'FieldGroup', Components: [
      { FieldId: 'valid', FieldType: 'Text' },
      { FieldId: 'blocked', FieldType: 'FieldGroup', Components: [{ FieldId: 'placeholder', FieldType: 'Text' }] },
    ],
  }] }] };

  const root = normalizeRaw(raw, { taxonomy }).fieldGroups[0];
  const blocked = root.occurrences[0].children.find((child) => child.fieldId === 'blocked');

  assert.equal(root.verified, true);
  assert.equal(blocked.occurrences[0].verified, false);
  assert.equal(blocked.verified, false);
  assert.equal(componentByFieldId(blocked.occurrences[0], 'placeholder').isMissing, true);
});

test('SDK UiPath normalizer creates blocked malformed-value placeholders only for known non-repeating cardinality', () => {
  const raw = {
    documentId: 'malformed-group-values',
    resultsDocument: { fields: [
      { fieldId: 'top_false', fieldType: 'FieldGroup', values: { retain: 'malformed' } },
      { fieldId: 'top_true', fieldType: 'FieldGroup', values: { retain: 'malformed' } },
      { fieldId: 'top_unknown', fieldType: 'FieldGroup', values: { retain: 'malformed' } },
      { fieldId: 'root', fieldType: 'FieldGroup', values: [{ components: [
        { fieldId: 'nested_false', fieldType: 'FieldGroup', values: { retain: 'malformed' } },
        { fieldId: 'nested_true', fieldType: 'FieldGroup', values: { retain: 'malformed' } },
        { fieldId: 'nested_unknown', fieldType: 'FieldGroup', values: { retain: 'malformed' } },
      ] }] },
    ] },
  };
  const taxonomy = { DocumentTypes: [{ Fields: [
    { FieldId: 'top_false', FieldType: 'FieldGroup', Repeatable: false, Components: [{ FieldId: 'top_false_leaf', FieldType: 'Text' }] },
    { FieldId: 'top_true', FieldType: 'FieldGroup', Repeatable: true, Components: [{ FieldId: 'top_true_leaf', FieldType: 'Text' }] },
    { FieldId: 'top_unknown', FieldType: 'FieldGroup', Components: [{ FieldId: 'top_unknown_leaf', FieldType: 'Text' }] },
    { FieldId: 'root', FieldType: 'FieldGroup', Components: [
      { FieldId: 'nested_false', FieldType: 'FieldGroup', Repeatable: false, Components: [{ FieldId: 'nested_false_leaf', FieldType: 'Text' }] },
      { FieldId: 'nested_true', FieldType: 'FieldGroup', Repeatable: true, Components: [{ FieldId: 'nested_true_leaf', FieldType: 'Text' }] },
      { FieldId: 'nested_unknown', FieldType: 'FieldGroup', Components: [{ FieldId: 'nested_unknown_leaf', FieldType: 'Text' }] },
    ] },
  ] }] };
  const document = normalizeRaw(raw, { taxonomy });
  const topFalse = document.fieldGroups.find((group) => group.fieldId === 'top_false');
  const topTrue = document.fieldGroups.find((group) => group.fieldId === 'top_true');
  const topUnknown = document.fieldGroups.find((group) => group.fieldId === 'top_unknown');
  const root = document.fieldGroups.find((group) => group.fieldId === 'root');
  const nestedFalse = root.occurrences[0].children.find((child) => child.fieldId === 'nested_false');
  const nestedTrue = root.occurrences[0].children.find((child) => child.fieldId === 'nested_true');
  const nestedUnknown = root.occurrences[0].children.find((child) => child.fieldId === 'nested_unknown');
  const topLeaf = componentByFieldId(topFalse.occurrences[0], 'top_false_leaf');
  const nestedLeaf = componentByFieldId(nestedFalse.occurrences[0], 'nested_false_leaf');
  const { canMutateGroupComponent } = loadFieldGroupsModule();

  assert.equal(root.repeatabilitySource, 'source');
  assert.equal(topFalse.repeatabilitySource, 'taxonomy');
  assert.equal(nestedFalse.repeatabilitySource, 'taxonomy');
  assert.equal(topFalse.valuesCollection.canMutate, false);
  assert.equal(nestedFalse.valuesCollection.canMutate, false);
  assert.equal(topLeaf.isMissing, true);
  assert.equal(nestedLeaf.isMissing, true);
  assert.equal(canMutateGroupComponent(document, nestedLeaf.id), false);
  for (const group of [topTrue, nestedTrue]) {
    assert.equal(group.repeatabilitySource, 'taxonomy');
    assert.deepEqual(group.occurrences, []);
  }
  for (const group of [topUnknown, nestedUnknown]) {
    assert.equal(group.repeatabilitySource, undefined);
    assert.deepEqual(group.occurrences, []);
  }
  assert.ok(document.warnings.some((warning) => warning.groupId === topFalse.id));
  assert.ok(document.warnings.some((warning) => warning.groupId === nestedFalse.id));
});

test('SDK UiPath normalizer retains duplicate sibling schema slots and applies both to added occurrences', () => {
  const raw = {
    documentId: 'duplicate-schema-slots',
    resultsDocument: { fields: [{
      fieldId: 'root', fieldType: 'FieldGroup', values: [{ components: [{ fieldId: 'line', fieldType: 'Text', values: [{ value: 'source' }] }] }],
    }] },
  };
  const taxonomy = { DocumentTypes: [{ Fields: [{
    FieldId: 'root', FieldType: 'FieldGroup', Repeatable: true, Components: [
      { FieldId: 'line', FieldName: 'First line', FieldType: 'Text' },
      { FieldId: 'line', FieldName: 'Second line', FieldType: 'Number' },
    ],
  }] }] };
  const group = normalizeRaw(raw, { taxonomy }).fieldGroups[0];
  const { instantiateGroupOccurrence } = loadTsModule(new URL('../../fieldGroups.ts', import.meta.url));
  const added = instantiateGroupOccurrence(group, () => 'duplicate-slot-occurrence');

  assert.deepEqual(group.schema.map((node) => node.name), ['First line', 'Second line']);
  assert.deepEqual(group.schema.map((node) => node.type), ['text', 'number']);
  assert.notEqual(group.schema[0].slotId, group.schema[1].slotId);
  assert.equal(group.occurrences[0].children.length, 2);
  assert.notEqual(group.occurrences[0].children[0].id, group.occurrences[0].children[1].id);
  assert.deepEqual(group.occurrences[0].children.map((child) => child.type), ['text', 'number']);
  assert.notEqual(group.occurrences[0].children[0].schemaSlotId, group.occurrences[0].children[1].schemaSlotId);
  assert.deepEqual(added.children.map((child) => child.name), ['First line', 'Second line']);
  assert.deepEqual(added.children.map((child) => child.type), ['text', 'number']);
  assert.notEqual(added.children[0].schemaSlotId, added.children[1].schemaSlotId);
  assert.notEqual(added.children[0].id, added.children[1].id);
});

test('SDK UiPath normalizer creates a missing nested non-repeating placeholder when Values is absent and IsMissing is true', () => {
  const raw = {
    documentId: 'absent-nested-values',
    resultsDocument: { fields: [{
      fieldId: 'root', fieldType: 'FieldGroup', values: [{ components: [{
        fieldId: 'nested', fieldType: 'FieldGroup', isMissing: true,
      }] }],
    }] },
  };
  const taxonomy = { DocumentTypes: [{ Fields: [{
    FieldId: 'root', FieldType: 'FieldGroup', Components: [{
      FieldId: 'nested', FieldType: 'FieldGroup', Repeatable: false,
      Components: [{ FieldId: 'leaf', FieldType: 'Text' }],
    }],
  }] }] };
  const nested = normalizeRaw(raw, { taxonomy }).fieldGroups[0].occurrences[0].children[0];

  assert.equal(nested.kind, 'group');
  assert.equal(nested.occurrences.length, 1);
  assert.equal(componentByFieldId(nested.occurrences[0], 'leaf').isMissing, true);
});

test('SDK UiPath normalizer recognizes structural and scoped-taxonomy groups, preserves malformed value slots, and merges repeatability', () => {
  const raw = {
    documentId: 'remediation-groups',
    resultsDocument: {
      fields: [
        {
          fieldId: 'structural', fieldName: 'Structural', values: [{ components: [{
            fieldId: 'first-malformed', fieldName: 'First malformed', values: [null, { value: 'kept' }],
          }] }],
        },
        {
          fieldId: 'taxonomy-parent', fieldName: 'Taxonomy parent', values: [{ components: [{
            fieldId: 'taxonomy-child', fieldName: 'Taxonomy child', values: [{ value: 'present' }],
          }] }],
        },
        {
          fieldId: 'repeat-root', fieldName: 'Repeat root', values: [{ components: [{
            fieldId: 'nested', fieldName: 'Nested', values: [{ components: [{ fieldId: 'value', values: [{ value: 'one' }] }] }],
          }] }, { components: [{
            fieldId: 'nested', fieldName: 'Nested', values: [
              { components: [{ fieldId: 'value', values: [{ value: 'two' }] }] },
              { components: [{ fieldId: 'value', values: [{ value: 'three' }] }] },
            ],
          }] }],
        },
      ],
    },
  };
  const taxonomy = { DocumentTypes: [{ Fields: [{
    FieldId: 'taxonomy-parent', Components: [{ FieldId: 'taxonomy-child', FieldType: 'Text' }],
  }] }] };

  const document = normalizeRaw(raw, { taxonomy });
  const structural = document.fieldGroups.find((entry) => entry.fieldId === 'structural');
  const taxonomyOnly = document.fieldGroups.find((entry) => entry.fieldId === 'taxonomy-parent');
  const repeatRoot = document.fieldGroups.find((entry) => entry.fieldId === 'repeat-root');
  const malformedFirst = structural.occurrences[0].children[0];
  const nested = repeatRoot.occurrences[0].children[0];

  assert.ok(structural, 'a Components collection identifies a group without FieldType');
  assert.ok(taxonomyOnly, 'scoped taxonomy identifies a group without FieldType');
  assert.equal(malformedFirst.value, 'kept');
  assert.match(malformedFirst.primaryValueProvenance.sourceId, /Values\/1$/);
  assert.equal(malformedFirst.values.length, 1);
  assert.equal(nested.repeatable, true, 'a later multi-value occurrence upgrades the shared schema');
});

for (const casing of ['pascal', 'camel']) test(`SDK UiPath normalizer retains exact ${casing} classic-table cell coordinates`, () => {
  const profile = (key) => casing === 'pascal' ? `${key[0].toUpperCase()}${key.slice(1)}` : key;
  const raw = {
    [profile('documentId')]: 'table-coordinates',
    [profile('resultsDocument')]: {
      [profile('documentTypeId')]: 'invoice',
      [profile('tables')]: [{
        [profile('fieldId')]: 'lines', [profile('fieldName')]: 'Lines',
        [profile('values')]: [{
          [profile('columnInfo')]: [
            { [profile('fieldId')]: 'description', [profile('fieldName')]: 'Description', [profile('fieldType')]: 'Text' },
            { [profile('fieldId')]: 'amount', [profile('fieldName')]: 'Amount', [profile('fieldType')]: 'Number' },
          ],
          [profile('cells')]: [
            { [profile('rowIndex')]: 0, [profile('columnIndex')]: 0, [profile('isHeader')]: true, [profile('values')]: [{ [profile('value')]: 'Description' }] },
            { [profile('rowIndex')]: 0, [profile('columnIndex')]: 1, [profile('isHeader')]: true, [profile('values')]: [{ [profile('value')]: 'Amount' }] },
            { [profile('rowIndex')]: 1, [profile('columnIndex')]: 0, [profile('values')]: [{ [profile('value')]: 'Widget' }] },
            { [profile('rowIndex')]: 1, [profile('columnIndex')]: 1, [profile('values')]: [{ [profile('value')]: '12.50' }] },
          ],
        }],
      }],
    },
  };
  const { normalizeSdkExtractionResult, sdkExtractionResultFromRaw } = loadSdkNormalizeModule();
  const document = plain(normalizeSdkExtractionResult(sdkExtractionResultFromRaw(raw), {
    sourceExtractionResult: raw,
    sourceCasing: casing,
  }));

  assert.deepEqual(document.tables[0].rows[0].cells.map((cell) => cell.value), ['Widget', '12.50']);
  assert.deepEqual(document.tables[0].rows[0].cells.map((cell) => cell.sourceLocation), [
    { rowIndex: 1, columnIndex: 0 },
    { rowIndex: 1, columnIndex: 1 },
  ]);
});
