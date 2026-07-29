import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';

import { fireEvent, renderReact } from '../../test/renderReact.mjs';
import { createPanelHarness, normalizedFieldGroupFixture } from './fieldGroupRenderHarness.mjs';

test('group component item associates persistent label, status, and warning with its concise unique-leaf controls', () => {
  const { FieldGroupComponentItem, store } = createPanelHarness();
  const fixture = normalizedFieldGroupFixture();
  store.getState().loadCanonicalDocument(fixture);
  const city = fixture.fieldGroups[0].occurrences[0].children[2].occurrences[0].children[0];
  const view = renderReact(React.createElement(FieldGroupComponentItem, { component: city, isActive: false, hasWarning: true }));

  try {
    const input = view.getByRole('textbox', { name: 'City' });
    assert.equal(
      input.props['aria-describedby'],
      'panel-group-component-status-city panel-group-component-warning-city'
    );
    assert.equal(
      view.root.findAll((node) => node.props.id === 'panel-group-component-warning-city')[0].children.join(''),
      'Warning'
    );
    assert.equal(view.getByRole('button', { name: 'Restore City to its original state' }).props.disabled, true);
    assert.equal(view.getByRole('button', { name: 'Apply selected tokens to City' }).props.disabled, true);
    fireEvent(view.getByRole('button', { name: 'Verify City' }), 'onClick');
    assert.equal(store.getState().document.fieldGroups[0].occurrences[0].children[2].occurrences[0].children[0].verified, true);
  } finally {
    view.unmount();
  }
});

function renderFocusedCity(beforeRender) {
  const { FieldGroupComponentItem, store } = createPanelHarness();
  const fixture = normalizedFieldGroupFixture();
  const city = fixture.fieldGroups[0].occurrences[0].children[2].occurrences[0].children[0];
  const duplicateCity = structuredClone(city);
  duplicateCity.id = 'other-city';
  fixture.fieldGroups[0].occurrences[0].children.push(duplicateCity);
  city.originalGroupState = {
    values: city.values, value: 'Boston', displayValue: 'Boston', confidence: city.confidence,
    verified: false, isMissing: false, bboxes: [],
  };
  store.getState().loadCanonicalDocument(fixture);
  store.getState().openGroupOccurrence('documents', 'document-one');
  store.getState().openNestedGroup('address-group', 'address-one');
  store.getState().setActiveGroupComponent(city.id);
  store.getState().loadDocumentTokens([{
    id: 'city-token', page: 0, text: 'Cambridge', bbox: { page: 0, x: 0.1, y: 0.1, w: 0.2, h: 0.03 },
    indexInText: 0, textLength: 9, sourcePageWidth: 612, sourcePageHeight: 792, sourceBoxes: [[61, 79, 122, 24]],
  }]);
  store.getState().setTokenSelection({ tokenIds: ['city-token'], page: 0 });
  beforeRender?.(store);
  const view = renderReact(React.createElement(FieldGroupComponentItem, { component: city, isActive: true, hasWarning: false }));
  try {
    const input = view.getByRole('textbox', { name: 'Documents 1 · Address 1 · City' });
    return { city, input, store, view };
  } catch (error) {
    view.unmount();
    throw error;
  }
}

function cityLeaf(store) {
  return store.getState().document.fieldGroups[0].occurrences[0].children[2].occurrences[0].children[0];
}

test('focused group panel input links selected document tokens', () => {
  const { input, store, view } = renderFocusedCity();

  try {
    fireEvent(input, 'onKeyDown', { key: 'l', altKey: true, preventDefault() {}, stopPropagation() {} });
    const leaf = cityLeaf(store);
    assert.equal(leaf.value, 'Cambridge');
    assert.equal(leaf.mutation, 'attribution');
  } finally {
    view.unmount();
  }
});

test('focused group panel input marks its component missing', () => {
  const { input, store, view } = renderFocusedCity();

  try {
    fireEvent(input, 'onKeyDown', { key: 'm', altKey: true, preventDefault() {}, stopPropagation() {} });
    const leaf = cityLeaf(store);
    assert.equal(leaf.isMissing, true);
  } finally {
    view.unmount();
  }
});

test('focused group panel input restores original group state exactly once', () => {
  let restores = 0;
  const { input, store, view } = renderFocusedCity((documentStore) => {
    const restore = documentStore.getState().restoreGroupComponentOriginal;
    documentStore.setState({ restoreGroupComponentOriginal(id) { restores += 1; restore(id); } });
  });
  try {
    fireEvent(input, 'onChange', { currentTarget: { value: 'Edited city' }, target: { value: 'Edited city' } });
    fireEvent(input, 'onKeyDown', { key: 'z', ctrlKey: true, preventDefault() {}, stopPropagation() {} });
    const leaf = cityLeaf(store);
    assert.equal(restores, 1);
    assert.equal(leaf.value, 'Boston');
    assert.equal(input.props.value, 'Boston');
  } finally {
    view.unmount();
  }
});

test('focused group panel Restore and Apply selected tokens controls invoke their enabled actions', () => {
  const calls = [];
  const { store, view } = renderFocusedCity((documentStore) => {
    documentStore.setState({
      restoreGroupComponentOriginal(id) { calls.push(['restoreGroupComponentOriginal', id]); },
      setActiveGroupComponent(id) { calls.push(['setActiveGroupComponent', id]); },
      applyTokenSelectionToActiveTarget() { calls.push(['applyTokenSelectionToActiveTarget']); },
    });
  });

  try {
    const restore = view.getByRole('button', { name: 'Restore Documents 1 · Address 1 · City to its original state' });
    const apply = view.getByRole('button', { name: 'Apply selected tokens to Documents 1 · Address 1 · City' });
    assert.equal(restore.props.disabled, false);
    assert.equal(apply.props.disabled, false);
    fireEvent(restore, 'onClick');
    fireEvent(apply, 'onClick');
    assert.deepEqual(calls, [
      ['restoreGroupComponentOriginal', 'city'],
      ['setActiveGroupComponent', 'city'],
      ['applyTokenSelectionToActiveTarget'],
    ]);
  } finally {
    view.unmount();
  }
});

test('read-only group component item disables editing and every mutation control', () => {
  const source = readFileSync(new URL('./FieldGroupComponentItem.tsx', import.meta.url), 'utf8');
  assert.match(source, /const readOnly = isUiPathReadOnly\(\);/);
  assert.match(source, /import \{ groupComponentLabel, groupComponentMutationBlockReason \} from '@\/lib\/fieldGroups';/);
  assert.match(source, /const mutationBlockReason = useDocumentStore\([\s\S]+groupComponentMutationBlockReason\(state\.document, component\.id\)[\s\S]+\);/);
  assert.match(source, /const mutationDisabled = readOnly \|\| mutationBlockReason !== null;/);
  for (const control of ['Verify', 'Missing', 'Restore', 'Apply selected tokens', 'Attribute from document']) {
    assert.match(source, new RegExp(control));
  }
  assert.match(source, /readOnly=\{mutationDisabled\}/);
  assert.match(source, /disabled=\{mutationDisabled(?: \|\| [^}]*)?\}/);
  assert.match(source, /if \(mutationDisabled\) return;/);
});
