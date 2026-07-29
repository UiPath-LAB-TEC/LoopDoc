import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';

import { fireEvent, renderReact } from '../../test/renderReact.mjs';
import { createPanelHarness, normalizedFieldGroupFixture } from './fieldGroupRenderHarness.mjs';

test('focused editor renders a labeled missing component input alongside its occurrence components and warning status', () => {
  const { FieldGroupEditor, store } = createPanelHarness();
  const document = normalizedFieldGroupFixture();
  const malformed = document.fieldGroups[0].occurrences[0].children.find((child) => child.id === 'document-type');
  malformed.valuesCollection = { state: 'array', canMutate: false };
  document.warnings = [{
    id: 'warn-malformed-document-type', code: 'malformed-component', message: 'Document type values were malformed',
    componentId: 'document-type', sourcePath: [],
  }];
  store.getState().loadCanonicalDocument(document);
  store.getState().openGroupOccurrence('documents', 'document-one');
  const view = renderReact(React.createElement(FieldGroupEditor));

  try {
    const input = view.getByRole('textbox', { name: 'Document type' });
    assert.match(input.props['aria-describedby'], /panel-group-component-status-document-type/);
    assert.equal(
      view.root.findAll((node) => node.props.id === 'panel-group-component-status-document-type')[0].children.join(''),
      'Missing'
    );
    assert.equal(view.root.findAll((node) => node.children.join('') === 'Warning').length, 1);
    const verifyDocumentType = view.getByRole('button', { name: 'Verify Document type' });
    assert.equal(verifyDocumentType.props.disabled, true);
    assert.equal(verifyDocumentType.props.title, 'Source collection cannot be changed');
    assert.equal(input.props.readOnly, true);
    assert.equal(view.getByRole('button', { name: 'Mark Document type missing' }).props.disabled, true);
    assert.equal(view.getByRole('button', { name: 'Attribute Document type from document' }).props.disabled, true);
  } finally {
    view.unmount();
  }
});

test('nested repeatable overviews keep one table and switch it through compact group actions', () => {
  const { FieldGroupEditor, store } = createPanelHarness();
  const document = normalizedFieldGroupFixture();
  const address = document.fieldGroups[0].occurrences[0].children.find((child) => child.kind === 'group');
  address.schema = [{ kind: 'component', fieldId: 'city', name: 'City', type: 'text' }];
  const contact = structuredClone(address);
  Object.assign(contact, {
    id: 'contact-group', fieldId: 'contact-group', name: 'Contact',
    provenance: { sourceId: 'source:contact', sourcePath: [] },
  });
  Object.assign(contact.occurrences[0], {
    id: 'contact-one', groupId: 'contact-group',
    provenance: { sourceId: 'source:contact-one', sourcePath: [] },
  });
  Object.assign(contact.occurrences[0].children[0], {
    id: 'phone', fieldId: 'phone', name: 'Phone', value: '555-0100', displayValue: '555-0100',
    provenance: { sourceId: 'source:phone', sourcePath: [] },
    values: [{ value: '555-0100', displayValue: '555-0100', confidence: 0.6, verified: false, bboxes: [] }],
  });
  document.fieldGroups[0].occurrences[0].children.push(contact);
  const missingAddress = structuredClone(address.occurrences[0]);
  missingAddress.id = 'address-two';
  missingAddress.provenance.sourceId = 'source:address-two';
  missingAddress.children[0].value = null;
  missingAddress.children[0].displayValue = null;
  missingAddress.children[0].isMissing = true;
  missingAddress.children[0].values = [];
  address.occurrences.push(missingAddress);
  store.getState().loadCanonicalDocument(document);
  store.getState().openGroupOccurrence('documents', 'document-one');
  const view = renderReact(React.createElement(FieldGroupEditor));

  try {
    const table = view.getByRole('table', { name: 'Address occurrences' });
    assert.equal(view.getAllByRole('table').length, 1);
    assert.equal(table.findAll((node) => node.type === 'caption')[0].children.join(''), 'Address occurrences');
    assert.deepEqual(view.getAllByRole('columnheader').map((heading) => heading.children.join('')), [
      'Occurrence', 'Status', 'City', 'Actions',
    ]);
    assert.equal(view.getAllByRole('cell', { name: 'Needs review' }).length, 2);
    assert.ok(view.getByRole('cell', { name: 'Boston' }));
    assert.ok(view.getByRole('cell', { name: '(missing)' }));
    assert.ok(view.getByRole('button', { name: 'Open Address occurrence 1' }));
    assert.ok(view.getByRole('button', { name: 'Add Address occurrence' }));
    assert.ok(view.getByRole('button', { name: 'Delete Address occurrence 1' }));
    fireEvent(view.getByRole('button', { name: 'Open Address occurrence 1' }), 'onClick');
    assert.equal(store.getState().groupContext.map((frame) => frame.groupId).join(','), 'documents,address-group');
    fireEvent(view.getByRole('button', { name: 'Back from Address occurrence 1' }), 'onClick');
    assert.equal(store.getState().groupContext.map((frame) => frame.groupId).join(','), 'documents');
    const showContact = view.getByRole('button', { name: 'Show Contact occurrence overview' });
    assert.equal(showContact.children.join(''), 'Show overview');
    fireEvent(showContact, 'onClick');
    assert.equal(view.getAllByRole('table').length, 1);
    assert.equal(view.queryByRole('table', { name: 'Address occurrences' }), null);
    assert.ok(view.getByRole('table', { name: 'Contact occurrences' }));
    assert.ok(view.getByRole('cell', { name: '555-0100' }));
    assert.ok(view.getByRole('button', { name: 'Open Contact occurrence 1' }));
    assert.ok(view.getByRole('button', { name: 'Add Contact occurrence' }));
    assert.ok(view.getByRole('button', { name: 'Delete Contact occurrence 1' }));
  } finally {
    view.unmount();
  }
});

test('nested occurrence keeps an orphaned matching warning in its header without rendering a leaf warning', () => {
  const { FieldGroupEditor, store } = createPanelHarness();
  const document = normalizedFieldGroupFixture();
  document.warnings = [{
    id: 'warn-missing-address-component',
    code: 'malformed-component',
    message: 'Address reference was incomplete',
    groupId: 'address-group',
    occurrenceId: 'address-one',
    componentId: 'absent-address-component',
    sourcePath: [],
  }];
  store.getState().loadCanonicalDocument(document);
  store.getState().openGroupOccurrence('documents', 'document-one');
  const view = renderReact(React.createElement(FieldGroupEditor));

  try {
    fireEvent(view.getByRole('button', { name: 'Open Address occurrence 1' }), 'onClick');
    assert.equal(
      view.root.findAll((node) => node.type === 'span' && node.children.join('') === 'Warning').length,
      1
    );
    assert.equal(
      view.root.findAll((node) => typeof node.props.id === 'string' && node.props.id.startsWith('panel-group-component-warning-')).length,
      0
    );
  } finally {
    view.unmount();
  }
});

test('focused editor keeps missing leaves visible and hides high-confidence direct and nested leaves at the configured threshold', () => {
  const { FieldGroupEditor, store } = createPanelHarness({ confidenceThresholds: { high: 0.5 } });
  store.getState().loadCanonicalDocument(normalizedFieldGroupFixture());
  store.getState().setShowOnlyLowConfidence(true);
  store.getState().openGroupOccurrence('documents', 'document-one');
  const view = renderReact(React.createElement(FieldGroupEditor));

  try {
    assert.deepEqual(
      view.getAllByRole('textbox').map((input) => input.props.id),
      ['panel-group-component-input-document-type']
    );
    assert.match(
      view.getByRole('textbox', { name: 'Document type' }).props.placeholder,
      /missing/
    );
    assert.equal(view.queryByRole('button', { name: 'Open Address occurrence 1' }), null);
  } finally {
    view.unmount();
  }
});

test('focused editor disables occurrence verification and nested Add/Delete in read-only mode', () => {
  const { FieldGroupEditor, store } = createPanelHarness({}, { readOnly: true });
  store.getState().loadCanonicalDocument(normalizedFieldGroupFixture());
  store.getState().openGroupOccurrence('documents', 'document-one');
  const view = renderReact(React.createElement(FieldGroupEditor));

  try {
    assert.equal(view.getByRole('button', { name: 'Verify Documents occurrence 1' }).props.disabled, true);
    assert.equal(view.getByRole('button', { name: 'Add Address occurrence' }).props.disabled, true);
    assert.equal(view.getByRole('button', { name: 'Delete Address occurrence 1' }).props.disabled, true);
  } finally {
    view.unmount();
  }
});

test('occurrence verification explains malformed and nonreviewable collections, but permits a valid sibling', () => {
  const { FieldGroupEditor, store } = createPanelHarness();
  const document = normalizedFieldGroupFixture();
  const occurrence = document.fieldGroups[0].occurrences[0];
  occurrence.componentsCollection = { state: 'malformed', canMutate: false };
  occurrence.children = [];
  store.getState().loadCanonicalDocument(document);
  store.getState().openGroupOccurrence('documents', 'document-one');
  const view = renderReact(React.createElement(FieldGroupEditor));

  try {
    const verify = view.getByRole('button', { name: 'Verify Documents occurrence 1' });
    assert.equal(verify.children.join(''), 'Verify occurrence');
    assert.equal(verify.props.disabled, true);
    assert.equal(verify.props.title, 'Source collection cannot be changed');

    occurrence.componentsCollection = { state: 'array', canMutate: true };
    occurrence.children = [normalizedFieldGroupFixture().fieldGroups[0].occurrences[0].children[0]];
    occurrence.children[0].valuesCollection = { state: 'array', canMutate: false };
    store.getState().loadCanonicalDocument(document);
    store.getState().openGroupOccurrence('documents', 'document-one');

    const nonreviewable = view.getByRole('button', { name: 'Verify Documents occurrence 1' });
    assert.equal(nonreviewable.props.disabled, true);
    assert.equal(nonreviewable.props.title, 'No reviewable components');

    occurrence.children.push({
      ...normalizedFieldGroupFixture().fieldGroups[0].occurrences[0].children[1],
      id: 'valid-sibling', fieldId: 'valid-sibling', name: 'Valid sibling', value: 'valid', displayValue: 'valid',
      values: [{ value: 'valid', displayValue: 'valid', confidence: 0.4, verified: false, bboxes: [] }],
      isMissing: false, valuesCollection: { state: 'array', canMutate: true },
    });
    store.getState().loadCanonicalDocument(document);
    store.getState().openGroupOccurrence('documents', 'document-one');

    assert.equal(view.getByRole('button', { name: 'Verify Documents occurrence 1' }).props.disabled, false);
  } finally {
    view.unmount();
  }
});
