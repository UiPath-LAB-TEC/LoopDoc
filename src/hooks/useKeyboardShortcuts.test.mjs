import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { loadTsModule } from '../../scripts/load-ts-module.mjs';
import { renderReact } from '../test/renderReact.mjs';

function createHarness(overrides = {}) {
  const calls = [];
  const listeners = new Map();
  const state = {
    document: { pageCount: 2 },
    activeRuleId: null,
    activeFieldId: null,
    activeCell: null,
    activeGroupComponentId: null,
    groupContext: [],
    currentPage: 0,
    tokenSelection: { tokenIds: [] },
    showOnlyLowConfidence: false,
    ...overrides,
  };
  const actions = [
    'setActiveRule', 'setActiveField', 'setActiveCell', 'setActiveIndexEntry', 'setCurrentPage', 'setShowOnlyLowConfidence',
    'acknowledgeBusinessRule', 'verifyIndexEntry', 'removeIndexEntry', 'verifyField', 'markFieldMissing', 'restoreFieldOriginal',
    'verifyTableCell', 'verifyTableRow', 'markTableCellMissing', 'restoreTableCellOriginal',
    'verifyGroupComponent', 'verifyGroupOccurrence', 'markGroupComponentMissing',
    'restoreGroupComponentOriginal', 'exitGroupContext', 'advanceToNextReviewTarget',
    'advanceToPrevReviewTarget', 'clearTokenSelection', 'applyTokenSelectionToActiveTarget',
  ];
  for (const action of actions) state[action] = (...args) => calls.push([action, ...args]);

  const useDocumentStore = (selector) => selector(state);
  const window = {
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type, listener) { if (listeners.get(type) === listener) listeners.delete(type); },
  };
  const { useKeyboardShortcuts } = loadTsModule(new URL('./useKeyboardShortcuts.ts', import.meta.url), {
    globals: { window },
    require: {
      react: React,
      '@/store/useDocumentStore': { useDocumentStore },
      '@/lib/groupKeyboard': loadTsModule(new URL('../lib/groupKeyboard.ts', import.meta.url)),
    },
  });
  function Shortcuts() {
    useKeyboardShortcuts();
    return null;
  }
  const view = renderReact(React.createElement(Shortcuts));

  return {
    calls,
    state,
    rerender: () => view.update(React.createElement(Shortcuts)),
    dispose: () => view.unmount(),
    press(key, options = {}) {
      let prevented = 0;
      let stopped = 0;
      const target = options.target ?? { tagName: 'DIV', isContentEditable: false };
      delete options.target;
      listeners.get('keydown')({
        key,
        target,
        preventDefault() { prevented += 1; },
        stopPropagation() { stopped += 1; },
        ...options,
      });
      return { prevented, stopped };
    },
  };
}

test('group keyboard routing verifies one component or occurrence and advances once', () => {
  const component = createHarness({
    activeGroupComponentId: 'line-description',
    groupContext: [{ groupId: 'lines', occurrenceId: 'line-2', returnComponentId: null }],
  });
  assert.deepEqual(component.press('Enter'), { prevented: 1, stopped: 1 });
  assert.deepEqual(component.calls, [
    ['verifyGroupComponent', 'line-description'],
    ['advanceToNextReviewTarget'],
  ]);
  component.dispose();

  const occurrence = createHarness({
    activeGroupComponentId: 'line-description',
    groupContext: [{ groupId: 'lines', occurrenceId: 'line-2', returnComponentId: null }],
  });
  assert.deepEqual(occurrence.press('Enter', { shiftKey: true }), { prevented: 1, stopped: 1 });
  assert.deepEqual(occurrence.calls, [
    ['verifyGroupOccurrence', 'line-2'],
    ['advanceToNextReviewTarget'],
  ]);
  occurrence.dispose();
});

test('keyboard shortcuts retain group navigation, Escape precedence, and modifier ownership', () => {
  const harness = createHarness({
    activeGroupComponentId: 'line-description',
    groupContext: [{ groupId: 'lines', occurrenceId: 'line-2', returnComponentId: null }],
    tokenSelection: { tokenIds: ['token-1'] },
  });
  assert.deepEqual(harness.press('Tab'), { prevented: 1, stopped: 1 });
  assert.deepEqual(harness.press('Tab', { shiftKey: true }), { prevented: 1, stopped: 1 });
  assert.deepEqual(harness.press('Escape'), { prevented: 1, stopped: 1 });

  harness.state.tokenSelection = { tokenIds: [] };
  harness.rerender();
  assert.deepEqual(harness.press('Escape'), { prevented: 1, stopped: 1 });
  assert.deepEqual(harness.press('Enter', { ctrlKey: true }), { prevented: 0, stopped: 0 });
  assert.deepEqual(harness.press('Enter', { metaKey: true }), { prevented: 0, stopped: 0 });
  assert.deepEqual(harness.calls, [
    ['advanceToNextReviewTarget'],
    ['advanceToPrevReviewTarget'],
    ['clearTokenSelection'],
    ['exitGroupContext'],
  ]);
  harness.dispose();
});

test('global shortcuts leave focused group-editor Tab and Ctrl/Cmd+Enter to the editor while retaining Escape ownership', () => {
  const harness = createHarness({
    activeGroupComponentId: 'line-description',
    groupContext: [{ groupId: 'lines', occurrenceId: 'line-2', returnComponentId: null }],
  });
  const input = { tagName: 'TEXTAREA', isContentEditable: false };

  assert.deepEqual(harness.press('Tab', { target: input }), { prevented: 0, stopped: 0 });
  assert.deepEqual(harness.press('Enter', { ctrlKey: true, target: input }), { prevented: 0, stopped: 0 });
  assert.deepEqual(harness.press('Enter', { metaKey: true, target: input }), { prevented: 0, stopped: 0 });
  assert.deepEqual(harness.press('Escape', { target: input }), { prevented: 1, stopped: 1 });
  assert.deepEqual(harness.calls, [['exitGroupContext']]);
  harness.dispose();
});

test('existing scalar, table, link, missing, undo, and page shortcuts remain routed', () => {
  const field = createHarness({ activeFieldId: 'invoice-number', tokenSelection: { tokenIds: ['token-1'] } });
  field.press('l');
  field.press('Enter');
  field.press('m', { shiftKey: true });
  field.press('z', { ctrlKey: true });
  field.press(']');
  assert.deepEqual(field.calls, [
    ['applyTokenSelectionToActiveTarget'],
    ['verifyField', 'invoice-number'], ['advanceToNextReviewTarget'],
    ['markFieldMissing', 'invoice-number'], ['advanceToNextReviewTarget'],
    ['restoreFieldOriginal', 'invoice-number'], ['setCurrentPage', 1],
  ]);
  field.dispose();

  const cell = createHarness({ activeCell: { tableId: 'items', rowIndex: 2, colIndex: 3 }, currentPage: 1 });
  cell.press('Enter');
  cell.press('Enter', { shiftKey: true });
  cell.press('m');
  cell.press('z', { metaKey: true });
  cell.press('[');
  assert.deepEqual(cell.calls, [
    ['verifyTableCell', 'items', 2, 3], ['advanceToNextReviewTarget'],
    ['verifyTableRow', 'items', 2], ['advanceToNextReviewTarget'],
    ['markTableCellMissing', 'items', 2, 3],
    ['restoreTableCellOriginal', 'items', 2, 3], ['setCurrentPage', 0],
  ]);
  cell.dispose();
});

test('indexing shortcuts ignore stale selection when disabled and retain enabled actions', () => {
  const disabled = createHarness({ activeIndexEntryId: 'stale-index-entry' });
  assert.deepEqual(disabled.press('Enter'), { prevented: 1, stopped: 0 });
  assert.deepEqual(disabled.press('Delete'), { prevented: 0, stopped: 0 });
  assert.deepEqual(disabled.calls, []);
  disabled.dispose();

  const enabled = createHarness({
    document: { pageCount: 2, indexing: { entries: [{ id: 'index-entry' }], warnings: [] } },
    activeIndexEntryId: 'index-entry',
  });
  assert.deepEqual(enabled.press('Enter'), { prevented: 1, stopped: 0 });
  assert.deepEqual(enabled.press('Delete'), { prevented: 1, stopped: 0 });
  assert.deepEqual(enabled.calls, [
    ['verifyIndexEntry', 'index-entry'],
    ['advanceToNextReviewTarget'],
    ['removeIndexEntry', 'index-entry'],
  ]);
  enabled.dispose();
});
