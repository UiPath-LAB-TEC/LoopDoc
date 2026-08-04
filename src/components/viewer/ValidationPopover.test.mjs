import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import React from 'react';
import { loadTsModule } from '../../../scripts/load-ts-module.mjs';
import { fireEvent, renderReact } from '../../test/renderReact.mjs';

const require = createRequire(import.meta.url);

function createGroupPopoverHarness(stateOverrides = {}, componentOverrides = {}, { readOnly = false } = {}) {
  const calls = [];
  const inputNode = {
    style: {}, value: 'Widget', scrollHeight: 32,
    focus() {}, setSelectionRange() {}, scrollIntoView() {},
    getBoundingClientRect() { return { bottom: 0, height: 32, left: 0, right: 0, top: 0, width: 240 }; },
  };
  const component = {
    id: 'line-description', name: 'Description', type: 'text', value: 'Widget', displayValue: 'Widget',
    confidence: 0.5, verified: false, isMissing: false, originalValue: 'Widget', originalDisplayValue: 'Widget',
    mutation: 'unchanged', provenance: { sourceId: 'source:line-description', sourcePath: ['ResultsDocument', 'Description'] },
    bboxes: [{ page: 0, x: 0.1, y: 0.1, w: 0.2, h: 0.03 }],
    ...componentOverrides,
  };
  const document = {
    documentId: 'doc-1', fields: [], tables: [], businessRules: [],
    fieldGroups: [{ occurrences: [{ children: [component] }] }],
  };
  const state = {
    document,
    activeFieldId: null, activeCell: null, activeGroupComponentId: component.id,
    activeBusinessRuleValidation: null, focusRequestId: 0,
    groupContext: [{ groupId: 'lines', occurrenceId: 'line-2', returnComponentId: null }],
    groupComponentDrafts: {},
    tokenSelection: { tokenIds: [] },
    ...stateOverrides,
  };
  const actionNames = [
    'setActiveRule', 'setActiveBusinessRuleTarget', 'setActiveField', 'setActiveCell', 'verifyField',
    'updateFieldValue', 'markFieldMissing', 'restoreFieldOriginal', 'advanceToNextReviewTarget',
    'advanceToPrevReviewTarget', 'verifyTableCell', 'updateTableCellValue', 'markTableCellMissing',
    'restoreTableCellOriginal', 'verifyGroupComponent', 'verifyGroupOccurrence', 'updateGroupComponentValue',
    'markGroupComponentMissing', 'restoreGroupComponentOriginal', 'exitGroupContext', 'clearTokenSelection',
    'applyTokenSelectionToActiveTarget',
  ];
  for (const name of actionNames) state[name] = (...args) => calls.push([name, ...args]);
  state.setGroupComponentDraft = (componentId, value) => {
    calls.push(['setGroupComponentDraft', componentId, value]);
    state.groupComponentDrafts = { ...state.groupComponentDrafts, [componentId]: value };
  };
  state.clearGroupComponentDraft = (componentId) => {
    calls.push(['clearGroupComponentDraft', componentId]);
    const { [componentId]: _draft, ...drafts } = state.groupComponentDrafts;
    state.groupComponentDrafts = drafts;
  };
  state.commitGroupComponentDraft = (componentId) => {
    const draft = state.groupComponentDrafts[componentId];
    if (draft === undefined) return;
    calls.push(['commitGroupComponentDraft', componentId]);
    state.clearGroupComponentDraft(componentId);
    if (draft !== (component.value ?? '')) {
      state.updateGroupComponentValue(componentId, draft);
      component.value = component.displayValue = draft;
    }
  };
  state.commitAllGroupComponentDrafts = () => {
    calls.push(['commitAllGroupComponentDrafts']);
    Object.keys(state.groupComponentDrafts).forEach(state.commitGroupComponentDraft);
  };
  state.verifyGroupComponent = (componentId) => {
    state.commitAllGroupComponentDrafts();
    calls.push(['verifyGroupComponent', componentId]);
  };
  state.verifyGroupOccurrence = (occurrenceId) => {
    state.commitAllGroupComponentDrafts();
    calls.push(['verifyGroupOccurrence', occurrenceId]);
  };
  state.advanceToNextReviewTarget = () => {
    state.commitAllGroupComponentDrafts();
    calls.push(['advanceToNextReviewTarget']);
  };
  state.advanceToPrevReviewTarget = () => {
    state.commitAllGroupComponentDrafts();
    calls.push(['advanceToPrevReviewTarget']);
  };
  state.restoreGroupComponentOriginal = (componentId) => {
    state.clearGroupComponentDraft(componentId);
    calls.push(['restoreGroupComponentOriginal', componentId]);
  };
  state.applyTokenSelectionToActiveTarget = () => {
    state.clearGroupComponentDraft(component.id);
    calls.push(['applyTokenSelectionToActiveTarget']);
  };
  const useDocumentStore = (selector) => selector(state);
  const window = {
    requestAnimationFrame(callback) { callback(); return 1; }, cancelAnimationFrame() {},
    addEventListener() {}, removeEventListener() {}, document: { body: { style: {} } },
  };
  const jsxRuntime = require('react/jsx-runtime');
  const icon = () => null;
  const { default: ValidationPopover } = loadTsModule(new URL('./ValidationPopover.tsx', import.meta.url), {
    globals: {
      window,
      ResizeObserver: class { observe() {} disconnect() {} },
      Element: class {},
    },
    require: {
      react: React,
      'react/jsx-runtime': jsxRuntime,
      'lucide-react': { AlertTriangle: icon, Ban: icon, Check: icon, CheckCheck: icon, ShieldCheck: icon, X: icon },
      '@/store/useDocumentStore': { useDocumentStore },
      '@/lib/uipath/readOnly': { isUiPathReadOnly: () => readOnly },
      '@/store/useReviewPreferencesStore': { useReviewPreferencesStore: (selector) => selector({ rowGroupPopupMode: 'single', rowValidationFollowsActiveCell: true, confidenceThresholds: {} }) },
      '@/lib/bboxes': { bboxesShareVisualLine: () => false, displayBboxesForPage: () => [], focusBboxForPage: (bboxes) => bboxes[0], unionBboxes: () => null },
      '@/lib/reviewReasons': { fieldReviewReasons: () => [], cellReviewReasons: () => [], reasonColorClass: () => '' },
      '@/lib/businessRules': { businessRuleTableSummaries: () => [] },
      '@/lib/originalValues': { originalDraftValue: (target) => target.originalValue ?? '' },
      '@/lib/reviewProfile': { isReviewableTableCell: () => true, rowContextLabel: () => '' },
       '@/lib/fieldGroups': {
         findGroupComponent: (_, id) => id === component.id ? component : null,
         groupComponentLabel: (_, id) => id === component.id ? 'Description' : null,
         groupComponentMutationBlockReason: (_, id) => id === component.id && component.valuesCollection?.canMutate === false
           ? 'Source collection cannot be changed'
           : null,
       },
      '@/lib/groupKeyboard': loadTsModule(new URL('../../lib/groupKeyboard.ts', import.meta.url)),
      '@/lib/utils': { cn: (...values) => values.filter(Boolean).join(' '), confidenceLevel: () => 'low' },
      '@/components/common/FieldTypeBadge': { __esModule: true, default: icon },
      '@/components/panel/ConfidenceBadge': { __esModule: true, default: icon },
      '@/components/businessRules/BusinessRuleBadges': {
        BusinessRuleBadges: icon, businessRuleIdsForCellTarget: () => [], businessRuleIdsForFieldId: () => [],
        businessRuleIdsForRowTarget: () => [], businessRuleBadgesForCellTarget: () => [], businessRuleBadgesForFieldId: () => [],
      },
    },
  });
  const view = renderReact(React.createElement(ValidationPopover, { currentPage: 0 }), {
    createNodeMock() {
      return inputNode;
    },
  });
  return { calls, component, inputNode, state, view };
}

function groupKeyEvent(key, options = {}) {
  let prevented = 0;
  let stopped = 0;
  return {
    key,
    preventDefault() { prevented += 1; },
    stopPropagation() { stopped += 1; },
    counts: () => ({ prevented, stopped }),
    ...options,
  };
}

test('group component popover writes only a draft on change and commits it once before navigation or verification', () => {
  for (const [event, finalAction] of [
    [groupKeyEvent('Tab'), ['advanceToNextReviewTarget']],
    [groupKeyEvent('Tab', { shiftKey: true }), ['advanceToPrevReviewTarget']],
    [groupKeyEvent('Enter', { shiftKey: true }), ['advanceToNextReviewTarget']],
  ]) {
    const harness = createGroupPopoverHarness();
    try {
      const input = harness.view.getByRole('textbox');
      harness.inputNode.value = 'Amended widget';
      fireEvent(input, 'onChange', { target: { value: 'Amended widget' } });
      assert.deepEqual(harness.calls, [['setGroupComponentDraft', 'line-description', 'Amended widget']]);
      assert.deepEqual(harness.state.groupComponentDrafts, { 'line-description': 'Amended widget' });
      fireEvent(input, 'onKeyDown', event);
      assert.deepEqual(event.counts(), { prevented: 1, stopped: 1 });
      assert.equal(harness.calls.filter(([name]) => name === 'commitGroupComponentDraft').length, 1);
      assert.equal(harness.calls.filter(([name]) => name === 'updateGroupComponentValue').length, 1);
      assert.deepEqual(harness.state.groupComponentDrafts, {});
      assert.deepEqual(harness.calls.at(-1), finalAction);
    } finally {
      harness.view.unmount();
    }
  }
});

test('group component popover confirms an unchanged value without committing a draft', () => {
  const unchanged = createGroupPopoverHarness();
  try {
    const enter = groupKeyEvent('Enter');
    fireEvent(unchanged.view.getByRole('textbox'), 'onKeyDown', enter);
    assert.deepEqual(enter.counts(), { prevented: 1, stopped: 1 });
    assert.deepEqual(unchanged.calls, [
      ['commitAllGroupComponentDrafts'],
      ['verifyGroupComponent', 'line-description'],
      ['commitAllGroupComponentDrafts'],
      ['advanceToNextReviewTarget'],
    ]);
    assert.equal(unchanged.component.mutation, 'unchanged');
    assert.deepEqual(unchanged.component.provenance, {
      sourceId: 'source:line-description', sourcePath: ['ResultsDocument', 'Description'],
    });
  } finally {
    unchanged.view.unmount();
  }
});

test('group component popover leaves Ctrl/Cmd+Enter unconsumed', () => {
  const harness = createGroupPopoverHarness();
  const input = harness.view.getByRole('textbox');
  try {
    for (const event of [groupKeyEvent('Enter', { ctrlKey: true }), groupKeyEvent('Enter', { metaKey: true })]) {
      harness.calls.length = 0;
      fireEvent(input, 'onKeyDown', event);
      assert.deepEqual(event.counts(), { prevented: 0, stopped: 0 });
      assert.deepEqual(harness.calls, []);
    }
  } finally {
    harness.view.unmount();
  }
});

test('group component popover exposes Restore and Apply selected tokens only as enabled actions when available', () => {
  const unavailable = createGroupPopoverHarness();
  try {
    assert.equal(unavailable.view.getByRole('button', { name: 'Restore Description to its original state' }).props.disabled, true);
    assert.equal(unavailable.view.getByRole('button', { name: 'Apply selected tokens to Description' }).props.disabled, true);
  } finally {
    unavailable.view.unmount();
  }

  const available = createGroupPopoverHarness(
    { tokenSelection: { tokenIds: ['token-1'] } },
    { originalGroupState: { value: 'Original widget' } }
  );
  try {
    const restore = available.view.getByRole('button', { name: 'Restore Description to its original state' });
    const apply = available.view.getByRole('button', { name: 'Apply selected tokens to Description' });
    const input = available.view.getByRole('textbox');
    assert.equal(restore.props.disabled, false);
    assert.equal(apply.props.disabled, false);
    fireEvent(input, 'onChange', { target: { value: 'Edited' } });
    fireEvent(restore, 'onMouseDown', { preventDefault() {} });
    assert.deepEqual(available.state.groupComponentDrafts, {});
    fireEvent(input, 'onChange', { target: { value: 'Edited again' } });
    fireEvent(apply, 'onMouseDown', { preventDefault() {} });
    assert.deepEqual(available.state.groupComponentDrafts, {});
    assert.deepEqual(available.calls.filter(([name]) => name === 'clearGroupComponentDraft').map((call) => call[1]), [
      'line-description', 'line-description',
    ]);
    assert.deepEqual(available.calls.filter(([name]) => name === 'restoreGroupComponentOriginal' || name === 'applyTokenSelectionToActiveTarget'), [
      ['restoreGroupComponentOriginal', 'line-description'],
      ['applyTokenSelectionToActiveTarget'],
    ]);
  } finally {
    available.view.unmount();
  }
});

test('group component popover undo restores the visible draft from original group state exactly once', () => {
  const harness = createGroupPopoverHarness();
  const input = harness.view.getByRole('textbox');

  harness.inputNode.value = 'Edited';
  fireEvent(input, 'onChange', { target: { value: 'Edited' } });
  harness.calls.length = 0;

  fireEvent(input, 'onKeyDown', groupKeyEvent('z', { ctrlKey: true }));
  assert.equal(harness.view.getByRole('textbox').props.value, 'Widget');
  assert.deepEqual(harness.calls, [
    ['clearGroupComponentDraft', 'line-description'],
    ['restoreGroupComponentOriginal', 'line-description'],
  ]);
  harness.view.unmount();
});

test('group component popover is read-only and does not create local or store drafts', () => {
  const harness = createGroupPopoverHarness({}, {}, { readOnly: true });
  try {
    const input = harness.view.getByRole('textbox');
    assert.equal(input.props.readOnly, true);
    assert.ok(harness.view.root.findAll((node) => node.type === 'button' && node.props.title !== 'Close').every((node) => node.props.disabled));
    fireEvent(input, 'onChange', { target: { value: 'Blocked edit' } });
    assert.deepEqual(harness.state.groupComponentDrafts, {});
    assert.deepEqual(harness.calls, []);
  } finally {
    harness.view.unmount();
  }
});

test('group component popover disables malformed leaf actions without creating drafts or store calls', () => {
  const harness = createGroupPopoverHarness({}, {
    valuesCollection: { state: 'malformed', canMutate: false },
  });
  try {
    const input = harness.view.getByRole('textbox');
    assert.equal(input.props.readOnly, true);
    for (const name of [
       'Verify Description and advance', 'Mark Description missing', 'Restore Description to its original state',
      'Apply selected tokens to Description',
    ]) assert.equal(harness.view.getByRole('button', { name }).props.disabled, true);
    fireEvent(input, 'onChange', { target: { value: 'Blocked edit' } });
    assert.deepEqual(harness.state.groupComponentDrafts, {});
    assert.deepEqual(harness.calls, []);
  } finally {
    harness.view.unmount();
  }
});
