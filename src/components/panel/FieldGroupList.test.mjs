import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';

import { fireEvent, renderReact, textContent } from '../../test/renderReact.mjs';
import { createPanelHarness, normalizedFieldGroupFixture } from './fieldGroupRenderHarness.mjs';

test('field-group list renders each normalized occurrence and opens the selected occurrence in the real store', () => {
  const { FieldGroupList, store } = createPanelHarness();
  const document = normalizedFieldGroupFixture();
  const documents = document.fieldGroups[0];
  document.fieldGroups[0].schema = [
    { kind: 'component', slotId: 'first-line', fieldId: 'document-index', name: 'First line', type: 'text' },
    { kind: 'component', slotId: 'second-line', fieldId: 'document-index', name: 'Second line', type: 'number' },
  ];
  documents.occurrences.forEach((occurrence, index) => {
    const first = occurrence.children.find((child) => child.kind === 'component' && child.name === 'Document index');
    first.fieldId = 'document-index';
    first.schemaSlotId = 'first-line';
    first.value = first.displayValue = `first-${index + 1}`;
    const second = { ...first, id: `${first.id}/second-line`, schemaSlotId: 'second-line', name: 'Second line', type: 'number', value: `second-${index + 1}`, displayValue: `second-${index + 1}` };
    occurrence.children.splice(occurrence.children.indexOf(first) + 1, 0, second);
  });
  store.getState().loadCanonicalDocument(document);
  const errors = [];
  const originalConsoleError = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  const view = renderReact(React.createElement(FieldGroupList, { groups: store.getState().document.fieldGroups }));

  try {
    assert.ok(view.getByRole('table', { name: 'Documents occurrences' }));
    assert.deepEqual(view.getAllByRole('columnheader').map((heading) => textContent(heading)), [
      'Occurrence', 'Status', 'First line', 'Second line', 'Actions',
    ]);
    assert.equal(view.getAllByRole('cell', { name: 'Needs review' }).length, 2);
    assert.deepEqual(view.getAllByRole('cell').map(textContent).filter((value) => /^(first|second)-/.test(value)), [
      'first-1', 'second-1', 'first-2', 'second-2',
    ]);
    assert.equal(errors.some((message) => message.includes('unique "key" prop')), false);
    const open = view.getByRole('button', { name: 'Open Documents occurrence 2' });
    assert.equal(textContent(open), 'Open');
    fireEvent(open, 'onClick');
    assert.equal(store.getState().groupContext.map((frame) => frame.occurrenceId).join(','), 'document-two');
  } finally {
    view.unmount();
    console.error = originalConsoleError;
  }
});

test('field-group list gives Add and Delete controls unique group and occurrence accessible names and confirms only guarded deletes', () => {
  const { FieldGroupList, store, window } = createPanelHarness();
  store.getState().loadCanonicalDocument(normalizedFieldGroupFixture());
  let confirmations = 0;
  window.confirm = () => { confirmations += 1; return false; };
  const view = renderReact(React.createElement(FieldGroupList, { groups: store.getState().document.fieldGroups }));

  try {
    fireEvent(view.getByRole('button', { name: 'Add Documents occurrence' }), 'onClick');
    assert.equal(store.getState().document.fieldGroups[0].occurrences.length, 3);
    view.update(React.createElement(FieldGroupList, { groups: store.getState().document.fieldGroups }));
    fireEvent(view.getByRole('button', { name: 'Delete Documents occurrence 3' }), 'onClick');
    assert.equal(confirmations, 0);
    assert.equal(store.getState().document.fieldGroups[0].occurrences.length, 2);
    view.update(React.createElement(FieldGroupList, { groups: store.getState().document.fieldGroups }));
    fireEvent(view.getByRole('button', { name: 'Delete Documents occurrence 1' }), 'onClick');
    assert.equal(confirmations, 1);
    assert.equal(store.getState().document.fieldGroups[0].occurrences.length, 2);
    assert.ok(view.getByRole('button', { name: 'Delete Documents occurrence 1' }));
    assert.ok(view.getByRole('button', { name: 'Add Documents occurrence' }));
  } finally {
    view.unmount();
  }
});

test('field-group list disables occurrence Add and Delete in read-only mode', () => {
  const { FieldGroupList, store } = createPanelHarness({}, { readOnly: true });
  store.getState().loadCanonicalDocument(normalizedFieldGroupFixture());
  const view = renderReact(React.createElement(FieldGroupList, { groups: store.getState().document.fieldGroups }));

  try {
    assert.equal(view.getByRole('button', { name: 'Add Documents occurrence' }).props.disabled, true);
    assert.equal(view.getByRole('button', { name: 'Delete Documents occurrence 1' }).props.disabled, true);
  } finally {
    view.unmount();
  }
});

test('field-group cards use the configured needs-review threshold', () => {
  const { FieldGroupList, store } = createPanelHarness({ confidenceThresholds: { high: 0.5 } });
  const document = normalizedFieldGroupFixture();
  const highOnly = structuredClone(document.fieldGroups[0]);
  highOnly.id = 'high-only';
  highOnly.name = 'High only';
  highOnly.occurrences = [highOnly.occurrences[1]];
  highOnly.occurrences[0].id = 'high-only-one';
  highOnly.occurrences[0].groupId = 'high-only';
  highOnly.occurrences[0].children[0].confidence = 0.6;
  document.fieldGroups.push(highOnly);
  store.getState().loadCanonicalDocument(document);
  store.getState().setShowOnlyLowConfidence(true);
  const view = renderReact(React.createElement(FieldGroupList, { groups: store.getState().document.fieldGroups }));

  try {
    assert.equal(view.queryByRole('button', { name: 'Open High only occurrence 1' }), null);
  } finally {
    view.unmount();
  }
});
