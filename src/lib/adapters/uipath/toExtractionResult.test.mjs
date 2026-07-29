import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTsModule } from '../../../../scripts/load-ts-module.mjs';

let sdkNormalizeModule;
let extractionOutputModule;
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

function loadExtractionOutputModule() {
  extractionOutputModule ??= loadTsModule(
    new URL('./toExtractionResult.ts', import.meta.url),
    {
      require: {
        '@uipath/uipath-typescript/document-understanding': {
          DuFramework: {
            ResultsDataSource: { Manual: 'Manual', ManuallyChanged: 'ManuallyChanged' },
          },
        },
        '@/lib/fieldGroups': loadFieldGroupsModule(),
      },
    }
  );
  return extractionOutputModule;
}

/** Converts VM-realm values to ordinary JSON values before comparing them. */
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function camelKeys(value) {
  if (Array.isArray(value)) return value.map(camelKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    `${key[0].toLowerCase()}${key.slice(1)}`,
    camelKeys(entry),
  ]));
}

function loadFixture() {
  return JSON.parse(readFileSync(
    new URL('./fixtures/api-v2-field-groups/input_results.json', import.meta.url),
    'utf8'
  ));
}

function normalize(raw = loadFixture(), sourceCasing = 'pascal') {
  const { normalizeSdkExtractionResult, sdkExtractionResultFromRaw } = loadSdkNormalizeModule();
  const sdk = sdkExtractionResultFromRaw(raw);
  assert.ok(sdk, 'the production-shaped fixture must normalize before output is tested');
  return plain(normalizeSdkExtractionResult(sdk, {
    sourceExtractionResult: raw,
    sourceCasing,
  }));
}

function output(source, document, options) {
  const { toValidatedExtractionResult } = loadExtractionOutputModule();
  return plain(toValidatedExtractionResult(source, document, options));
}

function component(document, groupIndex, occurrenceIndex, fieldId) {
  const child = document.fieldGroups[groupIndex].occurrences[occurrenceIndex].children
    .find((entry) => entry.kind === 'component' && entry.fieldId === fieldId);
  assert.ok(child, `${fieldId} must be represented in the fixture`);
  return child;
}

function camelScalarAndTableFixture() {
  return {
    documentId: 'scalar-table-output',
    rootExtension: 'keep-root',
    resultsDocument: {
      documentTypeId: 'invoice',
      documentTypeName: 'Invoice',
      fields: [{
        fieldId: 'invoice_number', fieldName: 'Invoice number', fieldType: 'Text',
        fieldExtension: 'keep-field',
        values: [
          { value: 'INV-7', unformattedValue: 'Invoice 7', confidence: 0.8, valueExtension: 'keep-primary' },
          { value: 'INV-7-secondary', unformattedValue: 'Secondary', confidence: 0.6, valueExtension: 'keep-secondary' },
        ],
      }],
      tables: [{
        fieldId: 'lines', fieldName: 'Lines', tableExtension: 'keep-table', values: [{
          columnInfo: [{ fieldId: 'amount', fieldName: 'Amount', fieldType: 'Number' }],
          cells: [{
            rowIndex: 0, columnIndex: 0, isHeader: false, cellExtension: 'keep-cell',
            values: [
              { value: '12.50', unformattedValue: '12.50', confidence: 0.6 },
              { value: '12.50-secondary', unformattedValue: 'Secondary', confidence: 0.4 },
            ],
          }],
        }, {
          tableValueExtension: 'keep-secondary-table-value',
          cells: [],
        }],
      }],
    },
  };
}

test('output makes a semantic no-edit bare PascalCase round trip and retains unknown properties', () => {
  const raw = loadFixture();

  const result = output(raw, normalize(raw), { casing: 'pascal' });

  assert.deepEqual(result, raw);
  assert.ok(result.ResultsDocument);
  assert.equal(result.resultsDocument, undefined);
  assert.equal(result.RootExtension, 'retain-root-property');
  assert.equal(result.ResultsDocument.Fields[0].GroupExtension, 'retain-documents-group');
  assert.equal(result.ResultsDocument.Fields[0].Values[0].OccurrenceExtension, 'first-document');
  assert.equal(result.ResultsDocument.Fields[1].Values[0].Components[0].LeafExtension, 'retain-policy-leaf');
});

test('output preserves a camelCase artifact profile without recasing unknown properties', () => {
  const raw = camelKeys(loadFixture());
  const document = normalize(raw, 'camel');

  const result = output(raw, document, { casing: 'camel' });

  assert.ok(result.resultsDocument);
  assert.equal(result.ResultsDocument, undefined);
  assert.deepEqual(result, raw);
  assert.equal(result.rootExtension, 'retain-root-property');
  assert.equal(result.resultsDocument.fields[0].groupExtension, 'retain-documents-group');
});

test('editing one duplicate-ID group leaf patches only that occurrence and preserves its secondary value', () => {
  const raw = loadFixture();
  raw.ResultsDocument.Fields[0].Values[0].Components[1].Values.push({
    Value: 'Application-secondary', UnformattedValue: 'Secondary', SecondaryExtension: 'keep-secondary',
  });
  const document = normalize(raw);
  const edited = component(document, 0, 0, 'document_type');
  edited.value = 'Amended application';
  edited.displayValue = 'Amended application';
  edited.isMissing = false;
  edited.mutation = 'value';

  const result = output(raw, document, { casing: 'pascal' });
  const first = result.ResultsDocument.Fields[0].Values[0].Components[1];
  const second = result.ResultsDocument.Fields[0].Values[1].Components[1];

  assert.equal(first.Values[0].Value, 'Amended application');
  assert.deepEqual(first.Values[0].Reference, raw.ResultsDocument.Fields[0].Values[0].Components[1].Values[0].Reference);
  assert.equal(first.Values[0].DerivedFields, undefined);
  assert.deepEqual(first.Values.slice(1), raw.ResultsDocument.Fields[0].Values[0].Components[1].Values.slice(1));
  assert.deepEqual(second, raw.ResultsDocument.Fields[0].Values[1].Components[1]);
});

test('missing a group leaf clears only its primary reference and derived fields', () => {
  const raw = loadFixture();
  const leaf = raw.ResultsDocument.Fields[0].Values[0].Components[1];
  leaf.Values.push({ Value: 'secondary', UnformattedValue: 'secondary', SecondaryExtension: true });
  const document = normalize(raw);
  const missing = component(document, 0, 0, 'document_type');
  missing.value = null;
  missing.displayValue = null;
  missing.isMissing = true;
  missing.mutation = 'missing';

  const result = output(raw, document, { casing: 'pascal' });
  const patched = result.ResultsDocument.Fields[0].Values[0].Components[1];

  assert.equal(patched.IsMissing, true);
  assert.equal(patched.Values[0].Value, null);
  assert.equal(patched.Values[0].Reference, undefined);
  assert.equal(patched.Values[0].DerivedFields, undefined);
  assert.deepEqual(patched.Values.slice(1), leaf.Values.slice(1));
});

test('group re-attribution followed by text edit retains the replacement token reference and edited text', () => {
  const raw = loadFixture();
  const document = normalize(raw);
  const attributed = component(document, 0, 0, 'document_type');
  attributed.value = 'Selected application';
  attributed.displayValue = 'Selected application';
  attributed.isMissing = false;
  attributed.mutation = 'attribution';
  attributed.attribution = [{
    page: 1, pageWidth: 500, pageHeight: 800, textStartIndex: 42, textLength: 10,
    boxes: [[40, 30, 100, 20]],
  }];
  attributed.value = 'Edited application';
  attributed.displayValue = 'Edited application';
  attributed.mutation = 'attribution';

  const result = output(raw, document, { casing: 'pascal' });
  const value = result.ResultsDocument.Fields[0].Values[0].Components[1].Values[0];

  assert.equal(value.Value, 'Edited application');
  assert.equal(value.DerivedFields, undefined);
  assert.deepEqual(value.Reference, { Tokens: [{
    Page: 1, PageWidth: 500, PageHeight: 800, TextStartIndex: 42, TextLength: 10,
    Boxes: [[40, 30, 100, 20]],
  }] });
});

test('verification-only changes confirmation without changing leaf metadata', () => {
  const raw = loadFixture();
  const document = normalize(raw);
  component(document, 0, 0, 'document_type').verified = true;

  const result = output(raw, document, { casing: 'pascal' });
  const before = raw.ResultsDocument.Fields[0].Values[0].Components[1];
  const after = result.ResultsDocument.Fields[0].Values[0].Components[1];

  assert.equal(after.OperatorConfirmed, true);
  assert.equal(after.Values[0].OperatorConfirmed, true);
  const { OperatorConfirmed: ignoredComponentConfirmation, Values: ignoredValues, ...beforeMetadata } = before;
  const { OperatorConfirmed: ignoredOutputConfirmation, Values: outputValues, ...afterMetadata } = after;
  assert.deepEqual(afterMetadata, beforeMetadata);
  const { OperatorConfirmed: ignoredValueConfirmation, ...beforeValueMetadata } = before.Values[0];
  const { OperatorConfirmed: ignoredOutputValueConfirmation, ...afterValueMetadata } = outputValues[0];
  assert.deepEqual(afterValueMetadata, beforeValueMetadata);
});

test('output derives occurrence and group confirmation from retained group descendants', () => {
  const raw = loadFixture();
  const document = normalize(raw);
  const group = document.fieldGroups[0];
  for (const occurrence of group.occurrences) {
    for (const child of occurrence.children) if (child.kind === 'component') child.verified = true;
    occurrence.verified = true;
  }
  group.verified = true;

  const result = output(raw, document, { casing: 'pascal' });

  assert.equal(result.ResultsDocument.Fields[0].OperatorConfirmed, true);
  assert.equal(result.ResultsDocument.Fields[0].Values[0].OperatorConfirmed, true);
  assert.equal(result.ResultsDocument.Fields[0].Values[1].OperatorConfirmed, true);
});

test('output removes only a deleted source occurrence and clears cloned added occurrence state', () => {
  const raw = loadFixture();
  raw.ResultsDocument.Fields[0].Values[0].SourceIdentity = 'source-occurrence-identity';
  raw.ResultsDocument.Fields[0].Values[0].ReviewInstanceId = 'source-review-instance';
  raw.ResultsDocument.Fields[0].Values[0].OccurrenceInstanceExtension = 'source-occurrence-instance';
  const clonedSourceComponent = raw.ResultsDocument.Fields[0].Values[1].Components[0];
  clonedSourceComponent.DataSource = 'Extracted';
  clonedSourceComponent.Values[0].DataSource = 'Extracted';
  const document = normalize(raw);
  const group = document.fieldGroups[0];
  group.deletedOccurrenceIds = [group.occurrences[0].id];
  const added = plain(group.occurrences[1]);
  added.id = 'new:added-occurrence';
  added.origin = 'added';
  added.provenance = null;
  for (const child of added.children) {
    if (child.kind === 'component') {
      child.id = `new:added-occurrence/${child.fieldId}`;
      child.provenance = null;
      child.value = null;
      child.displayValue = null;
      child.values = [];
      child.isMissing = true;
      child.verified = false;
      child.mutation = 'missing';
    }
  }
  group.occurrences = [group.occurrences[1], added];

  const result = output(raw, document, { casing: 'pascal' });
  const values = result.ResultsDocument.Fields[0].Values;

  assert.equal(values.length, 2);
  assertDataSource(result.ResultsDocument.Fields[0], 'pascal', 'ManuallyChanged');
  assert.equal(values[0].OccurrenceExtension, 'second-document');
  assert.equal(values[1].OccurrenceExtension, 'first-document');
  values.forEach(assertNoDataSource);
  assert.equal(values[1].SourceIdentity, undefined);
  assert.equal(values[1].ReviewInstanceId, undefined);
  assert.equal(values[1].OccurrenceInstanceExtension, undefined);
  const blankComponent = values[1].Components[0];
  assertDataSource(blankComponent, 'pascal', 'Manual');
  assert.equal(blankComponent.IsMissing, true);
  assert.deepEqual(blankComponent.Values, []);
  assert.equal(blankComponent.Value, undefined);
  assert.equal(blankComponent.Reference, undefined);
  assert.equal(blankComponent.DerivedFields, undefined);
  assert.equal(blankComponent.Confidence, undefined);
});

test('group structural changes derive IsMissing while an untouched source group remains unchanged', () => {
  const missingSource = loadFixture();
  missingSource.ResultsDocument.Fields[0].IsMissing = true;
  assert.deepEqual(output(missingSource, normalize(missingSource), { casing: 'pascal' }), missingSource);

  const addedDocument = normalize(missingSource);
  const addedGroup = addedDocument.fieldGroups[0];
  const added = plain(addedGroup.occurrences[0]);
  added.id = 'new:source-group-addition';
  added.origin = 'added';
  added.provenance = null;
  for (const child of added.children) if (child.kind === 'component') {
    child.id = `new:source-group-addition/${child.fieldId}`;
    child.origin = 'added';
    child.provenance = null;
  }
  addedGroup.occurrences.push(added);
  assert.equal(output(missingSource, addedDocument, { casing: 'pascal' }).ResultsDocument.Fields[0].IsMissing, false);

  const presentSource = loadFixture();
  presentSource.ResultsDocument.Fields[0].IsMissing = false;
  const deletedDocument = normalize(presentSource);
  const deletedGroup = deletedDocument.fieldGroups[0];
  deletedGroup.deletedOccurrenceIds = [deletedGroup.occurrences[0].id, deletedGroup.occurrences[1].id];
  assert.equal(output(presentSource, deletedDocument, { casing: 'pascal' }).ResultsDocument.Fields[0].IsMissing, true);
});

test('malformed group fragments remain untouched while projected siblings can still normalize', () => {
  const raw = loadFixture();
  raw.ResultsDocument.Fields[0].Values[0].Components.splice(1, 0, null);

  const result = output(raw, normalize(raw), { casing: 'pascal' });

  assert.deepEqual(result.ResultsDocument.Fields[0].Values[0].Components[1], null);
  assert.deepEqual(result, raw);
});

test('unchanged scalar, group leaf, table, and cell values preserve every source value', () => {
  const raw = camelScalarAndTableFixture();
  const { normalizeSdkExtractionResult } = loadSdkNormalizeModule();
  const document = plain(normalizeSdkExtractionResult(raw));

  const result = output(raw, document, { casing: 'camel' });

  assert.deepEqual(result, raw);
  assert.deepEqual(result.resultsDocument.fields[0].values, raw.resultsDocument.fields[0].values);
  assert.deepEqual(result.resultsDocument.tables[0].values[0].cells[0].values,
    raw.resultsDocument.tables[0].values[0].cells[0].values);
  assert.deepEqual(result.resultsDocument.tables[0].values[1], raw.resultsDocument.tables[0].values[1]);
});

function profileKeys(value, casing) {
  if (Array.isArray(value)) return value.map((entry) => profileKeys(entry, casing));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    casing === 'pascal' ? `${key[0].toUpperCase()}${key.slice(1)}` : key,
    profileKeys(entry, casing),
  ]));
}

function known(object, casing, camel, pascal) {
  return object[casing === 'pascal' ? pascal : camel];
}

function assertDataSource(object, casing, value) {
  assert.equal(known(object, casing, 'dataSource', 'DataSource'), value);
  assert.equal(object[casing === 'pascal' ? 'dataSource' : 'DataSource'], undefined);
}

function assertNoDataSource(object) {
  assert.equal(object.dataSource, undefined);
  assert.equal(object.DataSource, undefined);
}

function scalarTableProfile(casing) {
  const raw = {
    documentId: 'c3-scalar-table', rootExtension: 'root', resultsDocument: {
      fields: ['value', 'verified', 'missing', 'attributed', 'missing_single'].map((fieldId) => ({
        fieldId, fieldName: fieldId, fieldType: 'Text', fieldExtension: `${fieldId}-field`,
        values: [{
          value: `${fieldId}-old`, unformattedValue: `${fieldId}-old`, confidence: 0.5,
          reference: { tokens: [{ page: 0, pageWidth: 100, pageHeight: 200, textStartIndex: 1, textLength: 3, boxes: [[10, 20, 30, 40]] }] },
          derivedFields: [{ name: 'stale' }], valueExtension: `${fieldId}-primary`,
        }, { value: `${fieldId}-secondary`, secondaryExtension: `${fieldId}-secondary-extension` }],
      })),
      tables: [{ fieldId: 'lines', fieldName: 'Lines', tableExtension: 'table', values: [{
        numberOfRows: 2, tableValueExtension: 'primary-table',
        columnInfo: [{ fieldId: 'amount', fieldName: 'Amount', fieldType: 'Number', columnExtension: 'column' }],
        cells: [
          { rowIndex: 0, columnIndex: 0, isHeader: true, values: [{ value: 'Amount' }], headerExtension: 'header' },
          { rowIndex: 1, columnIndex: 0, isHeader: false, cellExtension: 'first-cell', values: [{ value: '10', unformattedValue: '10', derivedFields: [{ name: 'stale' }], cellValueExtension: 'primary' }, { value: '10-secondary', cellValueExtension: 'secondary' }] },
          { rowIndex: 2, columnIndex: 0, isHeader: false, cellExtension: 'second-cell', values: [{ value: '20' }] },
        ],
      }, { tableValueExtension: 'secondary-table', cells: [] }] }],
    },
  };
  raw.resultsDocument.fields[4].values = raw.resultsDocument.fields[4].values.slice(0, 1);
  return profileKeys(raw, casing);
}

function normalizedProfile(raw, casing) {
  const { normalizeSdkExtractionResult, sdkExtractionResultFromRaw } = loadSdkNormalizeModule();
  return plain(normalizeSdkExtractionResult(sdkExtractionResultFromRaw(raw), { sourceExtractionResult: raw, sourceCasing: casing }));
}

for (const casing of ['pascal', 'camel']) test(`C3 patches ${casing} scalar value, verification, missing, and attribution without losing secondary values`, () => {
  const raw = scalarTableProfile(casing);
  const document = normalizedProfile(raw, casing);
  const [value, verified, missing, attributed, missingSingle] = document.fields;
  value.value = value.displayValue = 'value-new';
  value.sourceState = { mutation: 'value' };
  verified.verified = true;
  missing.value = missing.displayValue = null;
  missing.isMissing = true;
  missing.sourceState = { mutation: 'missing' };
  missingSingle.value = missingSingle.displayValue = null;
  missingSingle.isMissing = true;
  missingSingle.sourceState = { mutation: 'missing' };
  attributed.value = attributed.displayValue = 'attributed-new';
  attributed.sourceState = { mutation: 'attribution', attribution: [{ page: 2, pageWidth: 300, pageHeight: 400, textStartIndex: 7, textLength: 9, boxes: [[8, 9, 10, 11]] }] };

  const result = output(raw, document, { casing });
  const fields = known(known(result, casing, 'resultsDocument', 'ResultsDocument'), casing, 'fields', 'Fields');
  const values = (index) => known(fields[index], casing, 'values', 'Values');
  assert.equal(known(values(0)[0], casing, 'value', 'Value'), 'value-new');
  assertDataSource(fields[0], casing, 'ManuallyChanged');
  assertNoDataSource(values(0)[0]);
  assert.equal(known(values(0)[0], casing, 'valueExtension', 'ValueExtension'), 'value-primary');
  assert.deepEqual(values(0).slice(1), known(known(raw, casing, 'resultsDocument', 'ResultsDocument'), casing, 'fields', 'Fields')[0][casing === 'pascal' ? 'Values' : 'values'].slice(1));
  assert.equal(known(fields[1], casing, 'operatorConfirmed', 'OperatorConfirmed'), true);
  assert.equal(known(values(1)[0], casing, 'operatorConfirmed', 'OperatorConfirmed'), true);
  assert.equal(known(fields[2], casing, 'isMissing', 'IsMissing'), true);
  const missingSourceValues = known(known(raw, casing, 'resultsDocument', 'ResultsDocument'), casing, 'fields', 'Fields')[2][casing === 'pascal' ? 'Values' : 'values'];
  assert.equal(values(2).length, missingSourceValues.length);
  assert.equal(known(values(2)[0], casing, 'value', 'Value'), null);
  assert.equal(known(values(2)[0], casing, 'reference', 'Reference'), undefined);
  assert.equal(known(values(2)[0], casing, 'derivedFields', 'DerivedFields'), undefined);
  assert.equal(known(values(2)[0], casing, 'operatorConfirmed', 'OperatorConfirmed'), false);
  assert.deepEqual(values(2).slice(1), missingSourceValues.slice(1));
  assert.equal(known(fields[4], casing, 'isMissing', 'IsMissing'), true);
  assert.equal(values(4).length, 1);
  assert.equal(known(values(4)[0], casing, 'value', 'Value'), null);
  assert.equal(known(values(4)[0], casing, 'reference', 'Reference'), undefined);
  assert.equal(known(values(4)[0], casing, 'derivedFields', 'DerivedFields'), undefined);
  assert.deepEqual(known(values(3)[0], casing, 'reference', 'Reference'), known(known(raw, casing, 'resultsDocument', 'ResultsDocument'), casing, 'fields', 'Fields')[3][casing === 'pascal' ? 'Values' : 'values'][0][casing === 'pascal' ? 'Reference' : 'reference']);
  assert.deepEqual(known(values(3)[0], casing, 'derivedFields', 'DerivedFields'), known(known(raw, casing, 'resultsDocument', 'ResultsDocument'), casing, 'fields', 'Fields')[3][casing === 'pascal' ? 'Values' : 'values'][0][casing === 'pascal' ? 'DerivedFields' : 'derivedFields']);
});

for (const casing of ['pascal', 'camel']) test(`C3 patches ${casing} classic cells, rows, and confirmation while retaining unknown secondary table data`, () => {
  const raw = scalarTableProfile(casing);
  const document = normalizedProfile(raw, casing);
  const table = document.tables[0];
  table.rows = [table.rows[0], {
    confidence: -1,
    cells: [{ columnId: 'amount', value: '30', displayValue: '30', confidence: -1, verified: true, isMissing: false, bboxes: [], sourceState: { mutation: 'value' } }],
  }];
  table.rows[0].cells[0].value = table.rows[0].cells[0].displayValue = '11';
  table.rows[0].cells[0].verified = true;
  table.rows[0].cells[0].sourceState = { mutation: 'value' };

  const result = output(raw, document, { casing });
  const tableResult = known(known(result, casing, 'resultsDocument', 'ResultsDocument'), casing, 'tables', 'Tables')[0];
  const tableValues = known(tableResult, casing, 'values', 'Values');
  const primary = tableValues[0];
  const cells = known(primary, casing, 'cells', 'Cells');
  assert.equal(known(primary, casing, 'numberOfRows', 'NumberOfRows'), 3);
  assert.equal(known(cells[1], casing, 'values', 'Values')[0][casing === 'pascal' ? 'Value' : 'value'], '11');
  assert.equal(known(cells[1], casing, 'values', 'Values')[1][casing === 'pascal' ? 'CellValueExtension' : 'cellValueExtension'], 'secondary');
  assert.equal(known(cells[2], casing, 'rowIndex', 'RowIndex'), 2);
  assert.equal(known(cells[2], casing, 'values', 'Values')[0][casing === 'pascal' ? 'Value' : 'value'], '30');
  assert.equal(known(cells[2], casing, 'cellExtension', 'CellExtension'), undefined);
  assert.equal(known(cells[1], casing, 'cellExtension', 'CellExtension'), 'first-cell');
  assertDataSource(cells[1], casing, 'ManuallyChanged');
  assertNoDataSource(known(cells[1], casing, 'values', 'Values')[0]);
  assert.equal(known(known(cells[1], casing, 'values', 'Values')[0], casing, 'cellValueExtension', 'CellValueExtension'), 'primary');
  assert.equal(known(primary, casing, 'operatorConfirmed', 'OperatorConfirmed'), true);
  assert.equal(known(tableResult, casing, 'operatorConfirmed', 'OperatorConfirmed'), true);
  assert.deepEqual(tableValues[1], known(known(raw, casing, 'resultsDocument', 'ResultsDocument'), casing, 'tables', 'Tables')[0][casing === 'pascal' ? 'Values' : 'values'][1]);
});

test('C3 omits untouched taxonomy placeholders, then materializes edited and verified placeholders', () => {
  const raw = loadFixture();
  const taxonomy = { fields: [{ fieldId: 'documents', components: [
    { fieldId: 'document_index', fieldName: 'Document index', fieldType: 'Number' },
    { fieldId: 'document_type', fieldName: 'Document type', fieldType: 'Text' },
    { fieldId: 'taxonomy_edit', fieldName: 'Taxonomy edit', fieldType: 'Text' },
    { fieldId: 'taxonomy_verify', fieldName: 'Taxonomy verify', fieldType: 'Text' },
  ] }] };
  const { normalizeSdkExtractionResult, sdkExtractionResultFromRaw } = loadSdkNormalizeModule();
  const untouched = plain(normalizeSdkExtractionResult(sdkExtractionResultFromRaw(raw), {
    taxonomy, sourceExtractionResult: raw, sourceCasing: 'pascal',
  }));
  assert.deepEqual(output(raw, untouched, { casing: 'pascal' }), raw);

  const occurrence = untouched.fieldGroups[0].occurrences[0];
  const edited = occurrence.children.find((child) => child.fieldId === 'taxonomy_edit');
  const verified = occurrence.children.find((child) => child.fieldId === 'taxonomy_verify');
  edited.value = edited.displayValue = 'written by reviewer';
  edited.isMissing = false;
  edited.mutation = 'value';
  verified.verified = true;
  const result = output(raw, untouched, { casing: 'pascal' });
  const components = result.ResultsDocument.Fields[0].Values[0].Components;
  const outputEdited = components.find((child) => child.FieldId === 'taxonomy_edit');
  const outputVerified = components.find((child) => child.FieldId === 'taxonomy_verify');
  assert.deepEqual(outputEdited.Values[0], {
    Value: 'written by reviewer', UnformattedValue: 'written by reviewer', OperatorConfirmed: false,
  });
  assert.equal(outputEdited.FieldType, 'Text');
  assertDataSource(outputEdited, 'pascal', 'Manual');
  assertNoDataSource(outputEdited.Values[0]);
  assert.equal(outputVerified.OperatorConfirmed, true);
  assert.equal(outputVerified.IsMissing, true);
  assert.deepEqual(outputVerified.Values, []);
});

test('C3 emits source-compatible additions including explicitly missing leaves', () => {
  const raw = loadFixture();
  const sourceLeaf = raw.ResultsDocument.Fields[0].Values[0].Components[1];
  sourceLeaf.ValidatorNotes = 'source validator metadata';
  sourceLeaf.PrototypeExtension = 'source leaf prototype';
  raw.ResultsDocument.Fields[0].Values[0].Components.push({
    FieldId: 'nested', FieldName: 'Nested', FieldType: 'FieldGroup', GroupPrototypeExtension: 'group-prototype', Values: [{
      OccurrencePrototypeExtension: 'occurrence-prototype', Components: [{
        FieldId: 'nested_leaf', FieldName: 'Nested leaf', FieldType: 'VendorText', LeafPrototypeExtension: 'leaf-prototype',
        Values: [{ Value: 'source nested' }],
      }],
    }],
  });
  const document = normalize(raw);
  const outer = document.fieldGroups[0];
  const flat = plain(outer.occurrences[0]);
  flat.id = 'new:flat'; flat.origin = 'added'; flat.provenance = null; flat.verified = true;
  for (const child of flat.children) {
    if (child.kind === 'component') { child.id = `new:flat/${child.fieldId}`; child.provenance = null; child.origin = 'added'; child.verified = true; child.mutation = 'value'; }
  }
  const missingLeaf = flat.children.find((child) => child.kind === 'component' && child.fieldId === 'document_type');
  assert.ok(missingLeaf);
  missingLeaf.value = missingLeaf.displayValue = null;
  missingLeaf.values = [];
  missingLeaf.isMissing = true;
  missingLeaf.verified = false;
  missingLeaf.mutation = 'missing';
  outer.occurrences.push(flat);
  const nested = outer.occurrences[0].children.find((child) => child.kind === 'group' && child.fieldId === 'nested');
  const nestedAdded = plain(nested.occurrences[0]);
  nestedAdded.id = 'new:nested'; nestedAdded.origin = 'added'; nestedAdded.provenance = null; nestedAdded.verified = true;
  nestedAdded.children[0].id = 'new:nested/nested_leaf';
  nestedAdded.children[0].provenance = null;
  nestedAdded.children[0].origin = 'added';
  nestedAdded.children[0].verified = true;
  nestedAdded.children[0].mutation = 'value';
  nested.occurrences.push(nestedAdded);

  const result = output(raw, document, { casing: 'pascal' });
  const addedFlat = result.ResultsDocument.Fields[0].Values.at(-1);
  const nestedOutput = result.ResultsDocument.Fields[0].Values[0].Components.find((child) => child.FieldId === 'nested');
  assert.equal(addedFlat.OperatorConfirmed, false);
  assert.equal(addedFlat.Components[0].FieldType, 'Number');
  const outputMissingLeaf = addedFlat.Components.find((child) => child.FieldId === 'document_type');
  assert.ok(outputMissingLeaf);
  assert.equal(outputMissingLeaf.FieldType, 'Text');
  assert.equal(outputMissingLeaf.PrototypeExtension, 'source leaf prototype');
  assert.equal(outputMissingLeaf.ValidatorNotes, 'source validator metadata');
  assert.equal(outputMissingLeaf.IsMissing, true);
  assert.equal(outputMissingLeaf.OperatorConfirmed, false);
  assert.deepEqual(outputMissingLeaf.Values, []);
  assert.equal(nestedOutput.Values.at(-1).OperatorConfirmed, true);
  assert.equal(nestedOutput.Values.at(-1).OccurrencePrototypeExtension, 'occurrence-prototype');
  assert.equal(nestedOutput.Values.at(-1).Components[0].FieldType, 'VendorText');
  assert.equal(nestedOutput.Values.at(-1).Components[0].LeafPrototypeExtension, 'leaf-prototype');
});

test('C3 patches a represented sibling without altering malformed or unrepresented source siblings', () => {
  const raw = loadFixture();
  const siblings = raw.ResultsDocument.Fields[0].Values[0].Components;
  siblings.splice(1, 0, null, { FieldId: 'unrepresented', FieldName: 'Unrepresented', FieldType: 'Text', UnknownSibling: { exact: true }, Values: 'malformed-values' });
  const document = normalize(raw);
  raw.ResultsDocument.Fields[0].OperatorConfirmed = false;
  raw.ResultsDocument.Fields[0].Values[0].OperatorConfirmed = false;
  for (const occurrence of document.fieldGroups[0].occurrences) {
    for (const child of occurrence.children) if (child.kind === 'component') child.verified = true;
  }
  const edited = component(document, 0, 0, 'document_type');
  edited.value = edited.displayValue = 'changed';
  edited.mutation = 'value';

  const result = output(raw, document, { casing: 'pascal' });
  const outputSiblings = result.ResultsDocument.Fields[0].Values[0].Components;
  assert.equal(outputSiblings[1], null);
  assert.deepEqual(outputSiblings[2], raw.ResultsDocument.Fields[0].Values[0].Components[2]);
  assert.equal(outputSiblings.find((child) => child?.FieldId === 'document_type').Values[0].Value, 'changed');
  assert.equal(result.ResultsDocument.Fields[0].Values[0].OperatorConfirmed, true);
  assert.equal(result.ResultsDocument.Fields[0].OperatorConfirmed, true);
});

function groupField(fieldId, values) {
  return { FieldId: fieldId, FieldName: fieldId, FieldType: 'FieldGroup', Values: values };
}

function groupComponent(fieldId, extension) {
  return {
    FieldId: fieldId, FieldName: fieldId, FieldType: 'Text',
    ...(extension ? { PrototypeExtension: extension } : {}),
    Values: [{ Value: `${fieldId}-source` }],
  };
}

test('leaves untouched null and malformed group Values and occurrence Components byte-for-byte intact', () => {
  const raw = {
    DocumentId: 'lossless-collections',
    ResultsDocument: {
      Fields: [
        groupField('null_values', null),
        groupField('malformed_values', { retain: 'not-an-array' }),
        groupField('null_components', [{ OccurrenceExtension: 'null', Components: null }]),
        groupField('malformed_components', [{ OccurrenceExtension: 'malformed', Components: { retain: true } }]),
      ],
      Tables: [],
    },
  };

  assert.deepEqual(output(raw, normalize(raw), { casing: 'pascal' }), raw);
});

test('raw malformed ancestor and leaf collections block only their routes while a valid sibling patches confirmation', () => {
  const raw = {
    DocumentId: 'immutable-malformed-ancestors',
    ResultsDocument: { Fields: [
      groupField('bad-components', [{ Components: { retain: 'ancestor' } }]),
      { ...groupField('bad-values', [{ OperatorConfirmed: false, Components: [
        { FieldId: 'leaf', FieldType: 'Text', OperatorConfirmed: false, Values: { retain: 'leaf' } },
        { FieldId: 'valid', FieldType: 'Text', OperatorConfirmed: false, Values: [{ Value: 'old' }] },
      ] }]), OperatorConfirmed: false },
    ] },
  };
  const document = normalize(raw);
  const occurrence = document.fieldGroups[1].occurrences[0];
  const leaf = occurrence.children.find((child) => child.fieldId === 'leaf');
  const valid = occurrence.children.find((child) => child.fieldId === 'valid');
  leaf.valuesCollection.canMutate = true;
  leaf.value = leaf.displayValue = 'attempted mutation'; leaf.mutation = 'value'; leaf.verified = true;
  valid.value = valid.displayValue = 'changed'; valid.mutation = 'value'; valid.verified = true;

  assert.equal(document.fieldGroups[0].occurrences[0].componentsCollection.canMutate, false);
  assert.equal(leaf.valuesCollection.canMutate, true, 'the raw resolver must still reject the malformed source Values');
  assert.equal(document.fieldGroups[1].occurrences[0].verified, false);
  assert.equal(document.fieldGroups[1].verified, false);
  const result = output(raw, document, { casing: 'pascal' });

  assert.deepEqual(result.ResultsDocument.Fields[0], raw.ResultsDocument.Fields[0]);
  const components = result.ResultsDocument.Fields[1].Values[0].Components;
  assert.deepEqual(components[0], raw.ResultsDocument.Fields[1].Values[0].Components[0]);
  assert.equal(components[1].Values[0].Value, 'changed');
  assert.equal(result.ResultsDocument.Fields[1].Values[0].OperatorConfirmed, true);
  assert.equal(result.ResultsDocument.Fields[1].OperatorConfirmed, true);
});

test('remediation output preserves absent confirmation until an explicit group review or structural edit requires false', () => {
  const raw = {
    DocumentId: 'lossless-remediation',
    ResultsDocument: {
      Fields: [
        { FieldId: 'structural', Values: [{ Components: [{ FieldId: 'leaf', Values: [null, { Value: 'old' }] }] }] },
        { FieldId: 'taxonomy-group', Values: [{ OperatorConfirmed: false, Components: [{ FieldId: 'tax-leaf', OperatorConfirmed: false, Values: [{ Value: 'source', OperatorConfirmed: true }] }] }], OperatorConfirmed: true },
      ],
    },
  };
  const taxonomy = { fields: [{ fieldId: 'taxonomy-group', components: [{ fieldId: 'tax-leaf', fieldType: 'Text' }] }] };
  const { normalizeSdkExtractionResult, sdkExtractionResultFromRaw } = loadSdkNormalizeModule();
  const document = plain(normalizeSdkExtractionResult(sdkExtractionResultFromRaw(raw), {
    taxonomy, sourceExtractionResult: raw, sourceCasing: 'pascal',
  }));

  assert.deepEqual(output(raw, document, { casing: 'pascal' }), raw, 'no edit must not repair inconsistent parent confirmation');
  const untouched = output(raw, document, { casing: 'pascal' });
  assert.equal(untouched.ResultsDocument.Fields[1].OperatorConfirmed, true);
  assert.equal(untouched.ResultsDocument.Fields[1].Values[0].OperatorConfirmed, false);
  const structural = document.fieldGroups.find((group) => group.fieldId === 'structural');
  const structuralOccurrence = structural.occurrences[0];
  structural.reviewed = true;
  structuralOccurrence.reviewed = true;
  let result = output(raw, document, { casing: 'pascal' });
  assert.equal(result.ResultsDocument.Fields[0].OperatorConfirmed, false);
  assert.equal(result.ResultsDocument.Fields[0].Values[0].OperatorConfirmed, false);

  structural.reviewed = false;
  structuralOccurrence.reviewed = false;
  structural.structurallyChanged = true;
  structuralOccurrence.structurallyChanged = true;
  result = output(raw, document, { casing: 'pascal' });

  assert.equal(result.ResultsDocument.Fields[0].OperatorConfirmed, false);
  assert.equal(result.ResultsDocument.Fields[0].Values[0].OperatorConfirmed, false);
});

test('array-valued malformed leaf slots stay nonmutable and untouched while a valid mixed slot is patched', () => {
  const raw = {
    DocumentId: 'array-value-slots',
    ResultsDocument: { Fields: [groupField('documents', [{ Components: [
      { FieldId: 'malformed', FieldName: 'Malformed', FieldType: 'Text', Values: [[]] },
      { FieldId: 'mixed', FieldName: 'Mixed', FieldType: 'Text', Values: [[], { Value: 'old' }] },
    ] }])], Tables: [] },
  };
  const document = normalize(raw);
  const occurrence = document.fieldGroups[0].occurrences[0];
  const malformed = occurrence.children.find((child) => child.fieldId === 'malformed');
  const mixed = occurrence.children.find((child) => child.fieldId === 'mixed');

  assert.equal(malformed.valuesCollection.canMutate, false);
  assert.equal(mixed.valuesCollection.canMutate, true);
  assert.ok(document.warnings.some((warning) => warning.componentId === malformed.id));
  const { groupReviewTargets } = loadTsModule(new URL('../../fieldGroups.ts', import.meta.url));
  assert.ok(!groupReviewTargets(document).some((target) => target.componentId === malformed.id));
  assert.deepEqual(output(raw, document, { casing: 'pascal' }), raw);
  mixed.value = mixed.displayValue = 'changed';
  mixed.mutation = 'value';

  const components = output(raw, document, { casing: 'pascal' }).ResultsDocument.Fields[0].Values[0].Components;
  assert.deepEqual(components[0].Values, [[]]);
  assert.deepEqual(components[1].Values, [[], {
    Value: 'changed', UnformattedValue: 'changed', OperatorConfirmed: false,
  }]);
  assertDataSource(components[1], 'pascal', 'ManuallyChanged');
  assertNoDataSource(components[1].Values[1]);
});

test('remediation output explicitly reviews represented siblings across malformed fragments and marks added occurrences Manual', () => {
  const raw = loadFixture();
  raw.ResultsDocument.Fields[0].Values[0].Components.splice(1, 0, null);
  const document = normalize(raw);
  const group = document.fieldGroups[0];
  for (const occurrence of group.occurrences) {
    for (const child of occurrence.children) if (child.kind === 'component') child.verified = true;
  }
  const added = plain(group.occurrences[0]);
  added.id = 'new:manual'; added.origin = 'added'; added.provenance = null;
  for (const child of added.children) if (child.kind === 'component') {
    child.id = `new:manual/${child.fieldId}`; child.origin = 'added'; child.provenance = null;
    child.value = child.displayValue = 'manual'; child.isMissing = false; child.mutation = 'value';
  }
  group.occurrences.push(added);

  const result = output(raw, document, { casing: 'pascal' });
  const values = result.ResultsDocument.Fields[0].Values;
  assert.equal(values[0].OperatorConfirmed, true);
  assert.equal(result.ResultsDocument.Fields[0].OperatorConfirmed, true);
  assert.equal(values[0].Components[1], null);
  assertNoDataSource(values.at(-1));
  assertDataSource(values.at(-1).Components[0], 'pascal', 'Manual');
});

test('remediation output preserves absent legacy collections and scalar/table reference metadata through sparse additions', () => {
  const raw = { DocumentId: 'absent-collections', ResultsDocument: {} };
  const document = { documentId: 'absent-collections', documentType: '', documentTypeName: '', pageCount: 0, fields: [], tables: [], fieldGroups: [], warnings: [] };
  assert.deepEqual(output(raw, document, { casing: 'pascal' }), raw);

  const scalarTable = camelScalarAndTableFixture();
  const normalized = plain(loadSdkNormalizeModule().normalizeSdkExtractionResult(scalarTable));
  normalized.fields[0].value = normalized.fields[0].displayValue = 'restored';
  normalized.fields[0].sourceState = { mutation: 'value' };
  normalized.tables[0].rows.push({ confidence: -1, cells: [{ columnId: 'amount', value: null, displayValue: null, confidence: -1, verified: false, isMissing: true, bboxes: [], sourceState: { mutation: 'missing' } }] });

  const result = output(scalarTable, normalized, { casing: 'camel' });
  assert.deepEqual(result.resultsDocument.fields[0].values[0].reference, scalarTable.resultsDocument.fields[0].values[0].reference);
  assert.equal(result.resultsDocument.fields[0].values[0].derivedFields, undefined);
  assert.deepEqual(result.resultsDocument.tables[0].values[0].cells.at(-1).values, []);
});

test('remediation output materializes missing scalar and classic-cell collections while retaining source metadata', () => {
  const raw = { DocumentId: 'absent-collections', ResultsDocument: {} };
  const document = { documentId: 'absent-collections', documentType: '', documentTypeName: '', pageCount: 0, fields: [], tables: [], fieldGroups: [], warnings: [] };
  assert.deepEqual(output(raw, document, { casing: 'pascal' }), raw);

  const scalarTable = {
    documentId: 'missing-legacy-collections',
    resultsDocument: {
      fields: [
        { fieldId: 'absent_scalar', fieldType: 'Text' },
        { fieldId: 'null_scalar', fieldType: 'Text', values: null },
      ],
      tables: [{ fieldId: 'lines', values: [{
        columnInfo: [{ fieldId: 'amount', fieldType: 'Number' }],
        cells: [
          { rowIndex: 0, columnIndex: 0, isHeader: true, values: [{ value: 'Amount' }] },
          { rowIndex: 1, columnIndex: 0 },
          { rowIndex: 2, columnIndex: 0, values: null },
        ],
      }] }],
    },
  };
  const normalized = plain(loadSdkNormalizeModule().normalizeSdkExtractionResult(scalarTable));
  for (const field of normalized.fields) {
    field.value = field.displayValue = null;
    field.isMissing = true;
    field.sourceState = { mutation: 'missing' };
  }
  const [absentRow, nullRow] = normalized.tables[0].rows;
  for (const row of [absentRow, nullRow]) {
    row.cells[0].value = row.cells[0].displayValue = null;
    row.cells[0].isMissing = true;
    row.cells[0].sourceState = { mutation: 'missing' };
  }

  const result = output(scalarTable, normalized, { casing: 'camel' });
  const cells = result.resultsDocument.tables[0].values[0].cells;
  assert.deepEqual(cells.find((cell) => cell.rowIndex === 0), scalarTable.resultsDocument.tables[0].values[0].cells[0]);
  assert.deepEqual(cells.filter((cell) => cell.rowIndex > 0).map((cell) => cell.values), [[], []]);
  assert.deepEqual(result.resultsDocument.fields.map((field) => field.values), [[], []]);
});

test('materializes invalid group collections only for an explicit structural addition', () => {
  const raw = {
    DocumentId: 'materialize-collections',
    ResultsDocument: { Fields: [groupField('documents', null)], Tables: [] },
  };
  const document = normalize(raw);
  const group = document.fieldGroups[0];
  group.occurrences.push({
    kind: 'occurrence', id: 'new:documents', groupId: group.id, origin: 'added', provenance: null,
    verified: false, children: [{
      kind: 'component', id: 'new:documents/title', fieldId: 'title', name: 'Title', type: 'text',
      origin: 'added', provenance: null, mutation: 'value', isMissing: false, values: [],
      value: 'Added title', displayValue: 'Added title', confidence: -1, verified: false,
      bboxes: [], notes: '',
    }],
  });

  const result = output(raw, document, { casing: 'pascal' });
  assert.deepEqual(result.ResultsDocument.Fields[0].Values, [{
    Components: [{
      FieldId: 'title', FieldName: 'Title', FieldType: 'Text', DataSource: 'Manual',
      IsMissing: false, OperatorConfirmed: false,
      Values: [{ Value: 'Added title', UnformattedValue: 'Added title', OperatorConfirmed: false }],
    }],
    OperatorConfirmed: false,
  }]);
  assertNoDataSource(result.ResultsDocument.Fields[0].Values[0]);
  assertNoDataSource(result.ResultsDocument.Fields[0].Values[0].Components[0].Values[0]);
});

test('inserts materialized taxonomy placeholders in schema order without moving unknown source siblings', () => {
  const raw = {
    DocumentId: 'schema-insertion',
    ResultsDocument: { Fields: [groupField('documents', [{ Components: [
      { FieldId: 'unknown_a', UnknownExtension: 'a', Values: [] },
      groupComponent('known_first'),
      { FieldId: 'unknown_b', UnknownExtension: 'b', Values: [] },
      groupComponent('known_second'),
      { FieldId: 'unknown_c', UnknownExtension: 'c', Values: [] },
    ] }])], Tables: [] },
  };
  const taxonomy = { fields: [{ fieldId: 'documents', components: [
    { fieldId: 'before', fieldName: 'Before', fieldType: 'Text' },
    { fieldId: 'known_first', fieldName: 'known_first', fieldType: 'Text' },
    { fieldId: 'between', fieldName: 'Between', fieldType: 'Text' },
    { fieldId: 'known_second', fieldName: 'known_second', fieldType: 'Text' },
    { fieldId: 'after', fieldName: 'After', fieldType: 'Text' },
  ] }] };
  const { normalizeSdkExtractionResult, sdkExtractionResultFromRaw } = loadSdkNormalizeModule();
  const document = plain(normalizeSdkExtractionResult(sdkExtractionResultFromRaw(raw), {
    taxonomy, sourceExtractionResult: raw, sourceCasing: 'pascal',
  }));
  for (const child of document.fieldGroups[0].occurrences[0].children) {
    if (['before', 'between', 'after'].includes(child.fieldId)) {
      child.value = child.displayValue = child.fieldId;
      child.isMissing = false;
      child.mutation = 'value';
    }
  }

  const components = output(raw, document, { casing: 'pascal' }).ResultsDocument.Fields[0].Values[0].Components;
  assert.deepEqual(components.map((child) => child.FieldId), [
    'unknown_a', 'before', 'known_first', 'unknown_b', 'between', 'known_second', 'unknown_c', 'after',
  ]);
  assert.deepEqual(components.filter((child) => child.FieldId.startsWith('unknown')).map((child) => child.UnknownExtension), ['a', 'b', 'c']);
});

test('uses the exact nested prototype for duplicate FieldIds rather than a parent-scope match', () => {
  const raw = {
    DocumentId: 'scoped-prototypes',
    ResultsDocument: { Fields: [groupField('outer', [{ Components: [
      groupComponent('duplicate', 'outer-prototype'),
      {
        FieldId: 'nested', FieldName: 'nested', FieldType: 'FieldGroup', GroupPrototypeExtension: 'nested-group', Values: [{
          NestedOccurrenceExtension: 'nested-occurrence', Components: [groupComponent('duplicate', 'nested-prototype')],
        }],
      },
    ] }])], Tables: [] },
  };
  const document = normalize(raw);
  const nested = document.fieldGroups[0].occurrences[0].children.find((child) => child.kind === 'group');
  const sourceLeaf = nested.occurrences[0].children[0];
  const addedLeaf = plain(sourceLeaf);
  addedLeaf.id = 'new:nested/duplicate';
  addedLeaf.origin = 'added';
  addedLeaf.provenance = null;
  addedLeaf.prototypeSourceId = sourceLeaf.provenance.sourceId;
  addedLeaf.value = addedLeaf.displayValue = 'nested addition';
  addedLeaf.mutation = 'value';
  nested.occurrences[0].children.push(addedLeaf);

  const components = output(raw, document, { casing: 'pascal' }).ResultsDocument.Fields[0].Values[0].Components;
  const nestedOutput = components.find((child) => child.FieldId === 'nested');
  const addedOutput = nestedOutput.Values[0].Components.at(-1);
  assert.equal(addedOutput.PrototypeExtension, 'nested-prototype');
  assert.equal(addedOutput.FieldType, 'Text');
  assert.equal(nestedOutput.GroupPrototypeExtension, 'nested-group');
  assert.equal(nestedOutput.Values[0].NestedOccurrenceExtension, 'nested-occurrence');
});

test('derives confirmation recursively from added descendants instead of stale occurrence and group flags', () => {
  const raw = loadFixture();
  const document = normalize(raw);
  const group = document.fieldGroups[0];
  const added = plain(group.occurrences[0]);
  added.id = 'new:stale-confirmation';
  added.origin = 'added';
  added.provenance = null;
  added.verified = true;
  for (const child of added.children) {
    if (child.kind === 'component') {
      child.id = `new:stale-confirmation/${child.fieldId}`;
      child.origin = 'added';
      child.provenance = null;
      child.verified = false;
      child.mutation = 'unchanged';
    }
  }
  group.occurrences = [added];
  group.verified = true;

  const result = output(raw, document, { casing: 'pascal' });
  const outputGroup = result.ResultsDocument.Fields[0];
  assert.equal(outputGroup.OperatorConfirmed, false);
  assert.equal(outputGroup.Values.at(-1).OperatorConfirmed, false);
  assert.ok(outputGroup.Values.at(-1).Components.every((child) => child.OperatorConfirmed === false));
});

function classicTableProfile(casing, { header = true } = {}) {
  const key = (name) => casing === 'pascal' ? `${name[0].toUpperCase()}${name.slice(1)}` : name;
  const cell = (rowIndex, columnIndex, value, extension, extra = {}) => ({
    [key('rowIndex')]: rowIndex, [key('columnIndex')]: columnIndex,
    [key('isHeader')]: Boolean(extra.header), [key('cellExtension')]: extension,
    [key('values')]: [{ [key('value')]: value, [key('unformattedValue')]: value, [key('confidence')]: 0.8, [key('valueExtension')]: `${extension}-value` }, ...(extra.secondary ? [{ [key('value')]: `${value}-secondary`, [key('secondaryExtension')]: extension }] : [])],
  });
  const cells = header
    ? [cell(0, 0, 'Description', 'header-description', { header: true }), cell(0, 1, 'Amount', 'header-amount', { header: true })]
    : [];
  cells.push(
    cell(header ? 1 : 0, 0, 'Widget', 'first-description'),
    cell(header ? 1 : 0, 1, '10', 'first-amount', { secondary: true }),
    cell(header ? 2 : 1, 0, 'Gadget', 'second-description'),
    cell(header ? 2 : 1, 1, '20', 'second-amount')
  );
  return {
    [key('documentId')]: 'classic-table',
    [key('resultsDocument')]: {
      [key('tables')]: [{
        [key('fieldId')]: 'lines', [key('fieldName')]: 'Lines', [key('tableExtension')]: 'table-metadata',
        [key('values')]: [{
          [key('columnInfo')]: [
            { [key('fieldId')]: 'description', [key('fieldName')]: 'Description', [key('fieldType')]: 'Text' },
            { [key('fieldId')]: 'amount', [key('fieldName')]: 'Amount', [key('fieldType')]: 'Number' },
          ],
          [key('cells')]: cells,
          [key('tableValueExtension')]: 'primary-table-value',
        }, { [key('tableValueExtension')]: 'secondary-table-value', [key('cells')]: [] }],
      }],
    },
  };
}

for (const casing of ['pascal', 'camel']) test(`P4 patches ${casing} non-first classic-table cells at their source coordinates`, () => {
  const raw = classicTableProfile(casing);
  const document = normalizedProfile(raw, casing);
  const amount = document.tables[0].rows[0].cells[1];
  amount.verified = true;

  const result = output(raw, document, { casing });
  const primary = known(known(result, casing, 'resultsDocument', 'ResultsDocument'), casing, 'tables', 'Tables')[0][casing === 'pascal' ? 'Values' : 'values'][0];
  const cells = known(primary, casing, 'cells', 'Cells');
  const patched = cells.find((cell) => known(cell, casing, 'rowIndex', 'RowIndex') === 1 && known(cell, casing, 'columnIndex', 'ColumnIndex') === 1);

  assert.equal(known(patched, casing, 'operatorConfirmed', 'OperatorConfirmed'), true);
  assert.equal(known(known(patched, casing, 'values', 'Values')[0], casing, 'value', 'Value'), '10');
  assert.equal(known(patched, casing, 'cellExtension', 'CellExtension'), 'first-amount');
  assert.equal(known(known(patched, casing, 'values', 'Values')[1], casing, 'secondaryExtension', 'SecondaryExtension'), 'first-amount');
  assert.deepEqual(known(known(result, casing, 'resultsDocument', 'ResultsDocument'), casing, 'tables', 'Tables')[0][casing === 'pascal' ? 'Values' : 'values'][1], raw[casing === 'pascal' ? 'ResultsDocument' : 'resultsDocument'][casing === 'pascal' ? 'Tables' : 'tables'][0][casing === 'pascal' ? 'Values' : 'values'][1]);
});

for (const casing of ['pascal', 'camel']) test(`P4 writes ${casing} missing state to the exact non-first classic-table cell`, () => {
  const raw = classicTableProfile(casing);
  const document = normalizedProfile(raw, casing);
  const amount = document.tables[0].rows[0].cells[1];
  const description = document.tables[0].rows[0].cells[0];
  amount.value = amount.displayValue = null;
  amount.isMissing = true;
  amount.sourceState = { mutation: 'missing' };
  description.value = description.displayValue = null;
  description.isMissing = true;
  description.sourceState = { mutation: 'missing' };

  const result = output(raw, document, { casing });
  const cells = known(known(known(result, casing, 'resultsDocument', 'ResultsDocument'), casing, 'tables', 'Tables')[0][casing === 'pascal' ? 'Values' : 'values'][0], casing, 'cells', 'Cells');
  const patched = cells.find((cell) => known(cell, casing, 'rowIndex', 'RowIndex') === 1 && known(cell, casing, 'columnIndex', 'ColumnIndex') === 1);
  const singleValued = cells.find((cell) => known(cell, casing, 'rowIndex', 'RowIndex') === 1 && known(cell, casing, 'columnIndex', 'ColumnIndex') === 0);
  const sourceCells = known(known(known(raw, casing, 'resultsDocument', 'ResultsDocument'), casing, 'tables', 'Tables')[0][casing === 'pascal' ? 'Values' : 'values'][0], casing, 'cells', 'Cells');
  const sourceMultiValued = sourceCells.find((cell) => known(cell, casing, 'rowIndex', 'RowIndex') === 1 && known(cell, casing, 'columnIndex', 'ColumnIndex') === 1);

  assert.equal(known(patched, casing, 'isMissing', 'IsMissing'), true);
  const patchedValues = known(patched, casing, 'values', 'Values');
  const sourceValues = known(sourceMultiValued, casing, 'values', 'Values');
  assert.equal(patchedValues.length, sourceValues.length);
  assert.equal(known(patchedValues[0], casing, 'value', 'Value'), null);
  assert.equal(known(patchedValues[0], casing, 'reference', 'Reference'), undefined);
  assert.equal(known(patchedValues[0], casing, 'derivedFields', 'DerivedFields'), undefined);
  assert.equal(known(patchedValues[0], casing, 'operatorConfirmed', 'OperatorConfirmed'), false);
  assert.deepEqual(patchedValues.slice(1), sourceValues.slice(1));
  assert.equal(known(singleValued, casing, 'isMissing', 'IsMissing'), true);
  const singleValues = known(singleValued, casing, 'values', 'Values');
  assert.equal(singleValues.length, 1);
  assert.equal(known(singleValues[0], casing, 'value', 'Value'), null);
  assert.equal(known(singleValues[0], casing, 'reference', 'Reference'), undefined);
  assert.equal(known(singleValues[0], casing, 'derivedFields', 'DerivedFields'), undefined);
});

for (const casing of ['pascal', 'camel']) test(`P4 retains ${casing} metadata through classic-table row deletion and addition`, () => {
  const raw = classicTableProfile(casing);
  const document = normalizedProfile(raw, casing);
  const table = document.tables[0];
  const retained = table.rows[1];
  const added = {
    confidence: -1,
    cells: [
      { columnId: 'description', value: 'Added', displayValue: 'Added', confidence: -1, verified: false, isMissing: false, bboxes: [], sourceState: { mutation: 'value' } },
      { columnId: 'amount', value: '30', displayValue: '30', confidence: -1, verified: false, isMissing: false, bboxes: [], sourceState: { mutation: 'value' } },
    ],
  };
  table.rows = [retained, added];

  const result = output(raw, document, { casing });
  const outputTable = known(known(result, casing, 'resultsDocument', 'ResultsDocument'), casing, 'tables', 'Tables')[0];
  const primary = known(outputTable, casing, 'values', 'Values')[0];
  const cells = known(primary, casing, 'cells', 'Cells');
  const retainedAmount = cells.find((cell) => known(cell, casing, 'rowIndex', 'RowIndex') === 1 && known(cell, casing, 'columnIndex', 'ColumnIndex') === 1);
  const addedAmount = cells.find((cell) => known(cell, casing, 'rowIndex', 'RowIndex') === 2 && known(cell, casing, 'columnIndex', 'ColumnIndex') === 1);

  assert.equal(known(retainedAmount, casing, 'cellExtension', 'CellExtension'), 'second-amount');
  assert.equal(known(known(retainedAmount, casing, 'values', 'Values')[0], casing, 'value', 'Value'), '20');
  assert.equal(known(addedAmount, casing, 'cellExtension', 'CellExtension'), 'second-amount');
  assert.equal(known(known(addedAmount, casing, 'values', 'Values')[0], casing, 'value', 'Value'), '30');
  assert.equal(known(primary, casing, 'numberOfRows', 'NumberOfRows'), 3);
});

for (const casing of ['pascal', 'camel']) test(`P4 preserves ${casing} headerless sparse-table source state without structural edits`, () => {
  const raw = classicTableProfile(casing, { header: false });
  const sourcePrimary = known(known(raw, casing, 'resultsDocument', 'ResultsDocument'), casing, 'tables', 'Tables')[0][casing === 'pascal' ? 'Values' : 'values'][0];
  known(sourcePrimary, casing, 'cells', 'Cells').splice(2, 2);
  sourcePrimary[casing === 'pascal' ? 'NumberOfRows' : 'numberOfRows'] = 99;
  const document = normalizedProfile(raw, casing);
  const result = output(raw, document, { casing });
  const outputTable = known(known(result, casing, 'resultsDocument', 'ResultsDocument'), casing, 'tables', 'Tables')[0];
  const primary = known(outputTable, casing, 'values', 'Values')[0];

  assert.deepEqual(result, raw, 'no edit must retain sparse, inconsistent classic-table source state');
  assert.equal(known(primary, casing, 'numberOfRows', 'NumberOfRows'), 99);
  assert.equal(known(outputTable, casing, 'isMissing', 'IsMissing'), undefined);
  assert.equal(known(primary, casing, 'operatorConfirmed', 'OperatorConfirmed'), undefined);
  assert.equal(known(outputTable, casing, 'operatorConfirmed', 'OperatorConfirmed'), undefined);
});
