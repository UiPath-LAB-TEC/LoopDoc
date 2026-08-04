import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';
import { act, fireEvent, renderReact, textContent } from '../../test/renderReact.mjs';
import { createPanelHarness, normalizedFieldGroupFixture } from './fieldGroupRenderHarness.mjs';

function normalizedProductionFieldGroupFixture() {
  const fieldGroups = loadTsModule(new URL('../../lib/fieldGroups.ts', import.meta.url));
  const raw = JSON.parse(readFileSync(new URL('../../lib/adapters/uipath/fixtures/api-v2-field-groups/input_results.json', import.meta.url), 'utf8'));
  const { normalizeSdkExtractionResult, sdkExtractionResultFromRaw } = loadTsModule(
    new URL('../../lib/adapters/uipath/sdkNormalize.ts', import.meta.url),
    { require: { '@/lib/fieldGroups': fieldGroups } }
  );
  const sdk = sdkExtractionResultFromRaw(raw);
  assert.ok(sdk);
  return JSON.parse(JSON.stringify(normalizeSdkExtractionResult(sdk, {
    sourceExtractionResult: raw,
    sourceCasing: 'pascal',
  })));
}

test('panel renders normalized scalar, table-backed document state, group name, and one overview row per occurrence', () => {
  const { ExtractionPanel, store } = createPanelHarness();
  const fixture = normalizedFieldGroupFixture();
  store.getState().loadCanonicalDocument(fixture);
  const view = renderReact(React.createElement(ExtractionPanel));

  try {
    assert.equal(store.getState().document.tables[0].name, 'Coverage');
    assert.ok(view.getByRole('textbox', { name: 'Policy number' }));
    assert.ok(view.getByRole('button', { name: 'Open Documents occurrence 1' }));
    assert.equal(view.getAllByRole('button', { name: /^Open Documents occurrence/ }).length, 2);
  } finally {
    view.unmount();
  }
});

test('panel needs-review mode hides high-confidence group leaves while show-all restores them', () => {
  const { ExtractionPanel, store } = createPanelHarness();
  store.getState().loadCanonicalDocument(normalizedFieldGroupFixture());
  store.getState().openGroupOccurrence('documents', 'document-one');
  const view = renderReact(React.createElement(ExtractionPanel));
  const reviewTextboxes = () => view.getAllByRole('textbox').filter((node) => node.props.id);

  try {
    assert.equal(reviewTextboxes().length, 2);
    fireEvent(view.getByRole('button', { name: 'Show only needs-review' }), 'onClick');
    assert.equal(store.getState().showOnlyLowConfidence, true);
    assert.equal(reviewTextboxes().length, 1);
    fireEvent(view.getByRole('button', { name: 'Show all fields' }), 'onClick');
    assert.equal(reviewTextboxes().length, 2);
  } finally {
    view.unmount();
  }
});

test('active index entry scrolls its row into view and focuses it', () => {
  const { IndexingPanel, store } = createPanelHarness();
  const document = normalizedFieldGroupFixture();
  document.indexing = {
    entries: [
      { id: 'index-a', code: 'Alpha', verified: false, source: 'predicted' },
      { id: 'index-b', code: 'Beta', verified: false, source: 'predicted' },
    ],
    warnings: [],
  };
  store.getState().loadCanonicalDocument(document);
  const rowCalls = [];
  const view = renderReact(React.createElement(IndexingPanel), {
    createNodeMock() {
      return {
        focus() { rowCalls.push('focus'); },
        scrollIntoView() { rowCalls.push('scroll'); },
      };
    },
  });

  try {
    rowCalls.length = 0;
    act(() => store.getState().setActiveIndexEntry('index-b'));
    assert.deepEqual(rowCalls, ['scroll', 'focus']);
  } finally {
    view.unmount();
  }
});

test('disabled editable and read-only panels omit indexing while enabled-empty indexing retains its controls', () => {
  const editable = createPanelHarness();
  editable.store.getState().loadCanonicalDocument(normalizedFieldGroupFixture());
  const editableView = renderReact(React.createElement(editable.ExtractionPanel));

  try {
    assert.equal(textContent(editableView.root).includes('Indexing'), false);
    assert.equal(editableView.queryByRole('button', { name: /Add index code/ }), null);
    assert.equal(editableView.getAllByRole('textbox').length, 1);
    editable.store.getState().loadCanonicalDocument(normalizedFieldGroupFixture(), undefined, { indexCodes: [] });
    editableView.update(React.createElement(editable.ExtractionPanel));
    assert.match(textContent(editableView.root), /Indexing/);
    assert.ok(editableView.getByRole('button', { name: /Add index code/ }));
    assert.equal(editableView.getAllByRole('textbox').length, 3);
    assert.match(textContent(editableView.root), /0 selected/);
  } finally {
    editableView.unmount();
  }

  const readOnly = createPanelHarness({}, { readOnly: true });
  readOnly.store.getState().loadCanonicalDocument(normalizedFieldGroupFixture());
  const readOnlyView = renderReact(React.createElement(readOnly.ExtractionPanel));
  try {
    assert.equal(textContent(readOnlyView.root).includes('Indexing'), false);
    assert.equal(readOnlyView.queryByRole('button', { name: /Add index code/ }), null);
    assert.equal(readOnlyView.getAllByRole('textbox').length, 1);
  } finally {
    readOnlyView.unmount();
  }
});

test('enabled read-only indexing retains existing entries and warnings with mutation controls disabled', () => {
  const { ExtractionPanel, store } = createPanelHarness({}, { readOnly: true });
  const document = normalizedFieldGroupFixture();
  document.indexing = {
    entries: [{ id: 'index-a', code: 'Alpha', verified: false, source: 'predicted', warning: 'Catalog review required' }],
    warnings: [],
  };
  store.getState().loadCanonicalDocument(document);
  const view = renderReact(React.createElement(ExtractionPanel));

  try {
    assert.match(textContent(view.root), /Indexing/);
    assert.match(textContent(view.root), /Alpha/);
    assert.match(textContent(view.root), /Needs validation/);
    assert.match(textContent(view.root), /Catalog review required/);
    assert.match(textContent(view.root), /1 warning/);
    assert.equal(view.getByRole('button', { name: /Add index code/ }).props.disabled, true);
    assert.equal(view.getByRole('button', { name: 'Verify index code' }).props.disabled, true);
    assert.equal(view.getByRole('button', { name: 'Remove index code' }).props.disabled, true);
  } finally {
    view.unmount();
  }
});

test('enabled malformed indexing input keeps its warning visible', () => {
  const { ExtractionPanel, store } = createPanelHarness();
  store.getState().loadCanonicalDocument(normalizedFieldGroupFixture(), undefined, { indexCodes: 'invalid' });
  const view = renderReact(React.createElement(ExtractionPanel));

  try {
    assert.match(textContent(view.root), /Indexing/);
    assert.match(textContent(view.root), /1 warning/);
    assert.match(textContent(view.root), /indexCodes must be a string array/);
  } finally {
    view.unmount();
  }
});

test('panel hides empty filtered group sections but retains an actionable empty repeatable group', () => {
  const { ExtractionPanel, store } = createPanelHarness();
  const document = normalizedFieldGroupFixture();
  document.fields[0].confidence = 0.99;
  const hiddenGroup = structuredClone(document.fieldGroups[0]);
  hiddenGroup.repeatable = false;
  hiddenGroup.occurrences = [hiddenGroup.occurrences[0]];
  hiddenGroup.occurrences[0].children = hiddenGroup.occurrences[0].children
    .filter((child) => child.kind === 'component')
    .map((child) => ({ ...child, confidence: 0.99, isMissing: false, value: 'reviewed-source', displayValue: 'reviewed-source' }));
  document.fieldGroups = [hiddenGroup];
  store.getState().loadCanonicalDocument(document);
  store.getState().setShowOnlyLowConfidence(true);
  const view = renderReact(React.createElement(ExtractionPanel));

  try {
    assert.equal(view.queryByRole('button', { name: 'Open Documents occurrence 1' }), null);
    assert.equal(textContent(view.root).includes('Field groups'), false);
    assert.match(textContent(view.root), /All fields reviewed/);

    const documentWithEmptyRepeatable = structuredClone(store.getState().document);
    const emptyRepeatable = structuredClone(documentWithEmptyRepeatable.fieldGroups[0]);
    emptyRepeatable.id = 'empty-repeatable';
    emptyRepeatable.name = 'Empty repeatable';
    emptyRepeatable.repeatable = true;
    emptyRepeatable.occurrences = [];
    documentWithEmptyRepeatable.fieldGroups.push(emptyRepeatable);
    store.getState().loadCanonicalDocument(documentWithEmptyRepeatable);
    view.update(React.createElement(ExtractionPanel));

    assert.match(textContent(view.root), /Field groups/);
    assert.ok(view.getByRole('button', { name: 'Add Empty repeatable occurrence' }));
  } finally {
    view.unmount();
  }
});

test('panel progress excludes blocked placeholders while retaining actionable descendant totals', () => {
  const { ExtractionPanel, store } = createPanelHarness();
  const document = normalizedFieldGroupFixture();
  document.fieldGroups[0].occurrences[0].children[0].valuesCollection = { state: 'malformed', canMutate: false };
  store.getState().loadCanonicalDocument(document);
  store.getState().openGroupOccurrence('documents', 'document-one');
  const view = renderReact(React.createElement(ExtractionPanel));
  const statTexts = () => view.root.findAll((node) => node.type === 'span').map(textContent);

  try {
    assert.ok(statTexts().includes('4 total'));
    fireEvent(view.getByRole('button', { name: 'Verify Document type' }), 'onClick');
    assert.ok(statTexts().includes('4 total'));
    assert.ok(statTexts().includes('1 human verified'));
  } finally {
    view.unmount();
  }
});

test('panel renders groups, children, and missing values normalized from the production API-v2 fixture', () => {
  const { ExtractionPanel, store } = createPanelHarness();
  store.getState().loadCanonicalDocument(normalizedProductionFieldGroupFixture());
  store.getState().setActiveGroupComponent(null);
  const view = renderReact(React.createElement(ExtractionPanel));

  try {
    assert.ok(view.getByRole('button', { name: 'Open Documents occurrence 1' }));
    assert.ok(view.getByRole('button', { name: 'Open Packet Level occurrence 1' }));
    fireEvent(view.getByRole('button', { name: 'Open Documents occurrence 1' }), 'onClick');
    assert.ok(view.getByRole('textbox', { name: /Documents 1 · Document index/ }));
    assert.ok(view.getByRole('textbox', { name: /Documents 1 · Document type/ }));
    assert.match(view.getByRole('textbox', { name: /Documents 1 · Page range/ }).props.placeholder, /missing/);
  } finally {
    view.unmount();
  }
});
