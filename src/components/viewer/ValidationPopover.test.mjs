import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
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

test('field validation popover attaches a label chip and editor bar to the document bounding box', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /target\.kind === 'field'[\s\S]+data-validation-popover-field-label-chip/);
  assert.match(source, /fieldLabelChipPosition\(target\.bbox/);
  assert.match(source, /attachedEvidenceWidth\(target\.bbox/);
  assert.match(source, /const FIELD_ATTACHED_MIN_WIDTH = 360;/);
  assert.match(source, /max\(\$\{FIELD_ATTACHED_MIN_WIDTH\}px, \$\{bbox\.w \* 100\}%\)/);
  assert.match(source, /left: `\$\{bbox\.x \* 100\}%`/);
  assert.match(source, /fieldEditorBarPosition\(target\.bbox/);
  assert.match(source, /manualPosition[\s\S]+data-validation-popover-field-label-chip/);
  assert.match(source, /data-validation-popover-field-label-chip[\s\S]+onPointerDown=\{handlePopoverDragStart\}/);
  assert.match(source, /data-validation-popover-field-editor-bar[\s\S]+onPointerDown=\{handlePopoverDragStart\}/);
  assert.match(
    source,
    /data-validation-popover-field-label-chip[\s\S]+data-validation-popover-field-editor-bar[\s\S]+<textarea/
  );
  assert.doesNotMatch(source, /data-validation-popover-field-split-header/);
  assert.doesNotMatch(source, /data-validation-source-value/);
});

test('single table-cell validation popover uses attached evidence layout like fields', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /target\.kind === 'field' \|\| target\.kind === 'cell'/);
  assert.match(source, /target\.kind === 'cell'[\s\S]+cellReviewReasons\(/);
  assert.match(source, /data-validation-popover-cell-label-chip/);
  assert.match(source, /data-validation-popover-cell-editor-bar/);
  assert.match(source, /fieldLabelChipPosition\(target\.bbox/);
  assert.match(source, /fieldEditorBarPosition\(target\.bbox/);
  assert.match(source, /attachedEvidenceWidth\(target\.bbox/);
  assert.match(
    source,
    /data-validation-popover-cell-label-chip[\s\S]+data-validation-popover-cell-editor-bar[\s\S]+<textarea/
  );
});

test('validation popovers show field type symbols', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /import FieldTypeBadge from '@\/components\/common\/FieldTypeBadge';/);
  assert.match(source, /type: field\.type,/);
  assert.match(source, /type: column\?\.type \?\? 'unknown',/);
  assert.match(source, /type: table\.columnDefs\[colIndex\]\?\.type \?\? 'unknown',/);
  assert.match(
    source,
    /data-validation-popover-field-label-chip[\s\S]+<FieldTypeBadge type=\{target\.type\}/
  );
  assert.match(
    source,
    /data-validation-popover-cell-label-chip[\s\S]+<FieldTypeBadge type=\{target\.type\}/
  );
  assert.match(
    source,
    /rowStripCells\.map[\s\S]+<FieldTypeBadge type=\{cell\.type\}/
  );
  assert.match(
    source,
    /target\.contextCells\.map[\s\S]+<FieldTypeBadge type=\{cell\.type\}/
  );
});

test('document-attached validation popovers use a high-contrast document popover surface', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /bg-\[color:var\(--workspace-document-popover-bg\)\]/);
  assert.match(source, /border-\[color:var\(--workspace-document-popover-border\)\]/);
  assert.match(source, /shadow-\[var\(--workspace-document-popover-shadow\)\]/);
  assert.doesNotMatch(
    source,
    /data-validation-popover[\s\S]{0,220}bg-\[color:var\(--workspace-toolbar\)\]/
  );
});

test('row validation popover uses a compact line-item strip attached to the active row', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /target\.kind === 'row'[\s\S]+data-validation-popover-row-label-chip/);
  assert.match(source, /rowLabelChipPosition\(target\.bbox/);
  assert.match(source, /rowActiveEditorPosition\(activeRowCell\?\.bbox \?\? target\.bbox/);
  assert.match(source, /data-validation-popover-row-strip[\s\S]+rowStripCells\.map/);
  assert.match(source, /data-validation-popover-row-strip[\s\S]+overflow-x-auto/);
  assert.match(source, /data-validation-popover-row-strip[\s\S]+data-validation-popover-row-context[\s\S]+data-validation-popover-row-rule-chips/);
  assert.match(source, /target\.contextCells\.map\(\(cell\)/);
  assert.match(source, /data-validation-popover-row-label-chip[\s\S]+onPointerDown=\{handlePopoverDragStart\}/);
  assert.match(source, /data-validation-popover-row-strip[\s\S]+onPointerDown=\{handlePopoverDragStart\}/);
  assert.doesNotMatch(source, /data-validation-popover-row-active-editor/);
});

test('row validation label chip sits above source text with room for action buttons', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /const ROW_LABEL_CHIP_HEIGHT_ESTIMATE = 30;/);
  assert.match(source, /rowLabelChipPosition\(target\.bbox, ROW_LABEL_CHIP_HEIGHT_ESTIMATE\)/);
  assert.match(source, /manualPosition\.top - ROW_LABEL_CHIP_HEIGHT_ESTIMATE - FIELD_ATTACHED_GAP/);
});

test('row validation strip stays within the page and scrolls the active cell into view', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /function rowStripAvailableWidth\(bbox: NormalizedBBox\)/);
  assert.match(source, /maxWidth: rowStripAvailableWidth\(rowStripAnchorBbox\)/);
  assert.match(source, /width: 'max-content'/);
  assert.doesNotMatch(source, /minWidth: rowAttachedWidth/);
  assert.doesNotMatch(source, /width: rowAttachedWidth/);
  assert.match(source, /activeRowCellCardRef/);
  assert.match(source, /activeRowCellCardRef\.current\?\.scrollIntoView\(\{/);
  assert.match(source, /inline: 'center'/);
});

test('row validation strip aligns the active editor card with the active document bbox', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /const rowScrollRef = useRef<HTMLDivElement>\(null\);/);
  assert.match(source, /function alignActiveRowCellToDocumentBBox\(rowTarget: Extract<ActiveTarget, \{ kind: 'row' \}>\)/);
  assert.match(source, /if \(manualPosition\) return;/);
  assert.match(source, /const activeCellBboxLeft = parentRect\.left \+ activeCellTarget\.bbox\.x \* parentRect\.width;/);
  assert.match(source, /rowScroll\.scrollLeft = clampNumber\(/);
  assert.match(source, /rowScroll\.scrollLeft \+ initialActiveEditorRect\.left - activeCellBboxLeft/);
  assert.match(source, /alignActiveRowCellToDocumentBBox\(target\);/);
});

test('row validation strip shifts when scrolling cannot align the active editor value', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /const \[rowAutoOffsetX, setRowAutoOffsetX\] = useState\(0\);/);
  assert.match(source, /setRowAutoOffsetX\(0\);/);
  assert.match(
    source,
    /transform: rowValidationFollowsActiveCell && rowAutoOffsetX \? `translateX\(\$\{rowAutoOffsetX\}px\)` : undefined/
  );
  assert.match(source, /const activeInput = rowInputRefs\.current\[activeCellTarget\.key\];/);
  assert.match(source, /const activeEditorRect = activeInput\?\.getBoundingClientRect\(\) \?\? activeCard\.getBoundingClientRect\(\);/);
  assert.match(source, /const remainingDelta = activeCellBboxLeft - activeEditorRect\.left;/);
  assert.match(source, /setRowAutoOffsetX\(\(current\) => current \+ remainingDelta\);/);
});

test('row validation strip uses the active cell bbox as its primary horizontal anchor', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /const ROW_ACTIVE_EDITOR_X_OFFSET = 14;/);
  assert.match(source, /function rowActiveEditorPosition\(bbox: NormalizedBBox, panelHeight: number\): CSSProperties/);
  assert.match(source, /left: `calc\(\$\{bbox\.x \* 100\}% - \$\{ROW_ACTIVE_EDITOR_X_OFFSET\}px\)`/);
  assert.match(source, /const activeRowCell = target\.cells\.find\(\(cell\) => cell\.colIndex === activeCell\?\.colIndex\) \?\? target\.cells\[0\];/);
  assert.match(source, /const rowStripCells = target\.cells\.map\(\(cell, cellIndex\) => \(\{ cell, cellIndex \}\)\);/);
  assert.match(source, /rowActiveEditorPosition\(activeRowCell\?\.bbox \?\? target\.bbox, rowStripPanelHeight\)/);
  assert.match(source, /rowStripCells\.map\(\(\{ cell, cellIndex \}\)/);
});

test('row validation keeps the active table cell inside the single anchored strip', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.doesNotMatch(source, /data-validation-popover-row-active-editor/);
  assert.doesNotMatch(source, /data-validation-popover-row-active-cell/);
  assert.match(source, /const rowStripCells = target\.cells\.map\(\(cell, cellIndex\) => \(\{ cell, cellIndex \}\)\);/);
  assert.match(source, /rowActiveEditorPosition\(activeRowCell\?\.bbox \?\? target\.bbox, rowStripPanelHeight\)/);
  assert.match(source, /data-validation-popover-row-strip[\s\S]+ref=\{isActive \? activeRowCellCardRef : undefined\}/);
  assert.match(source, /data-validation-popover-row-strip[\s\S]+rowStripCells\.map/);
});

test('row validation horizontal scroll area does not start popover dragging', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /source\?\.closest\('\[data-validation-popover-row-scroll\]'\)/);
  assert.match(
    source,
    /if \(source\?\.closest\('\[data-validation-popover-row-scroll\]'\)\) return;/
  );
  assert.match(
    source,
    /ref=\{rowScrollRef\}[\s\S]+data-validation-popover-row-scroll[\s\S]+overflow-x-auto/
  );
});

test('business-rule row validation only edits cells directly targeted by the active rule', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(
    source,
    /const activeBusinessRuleValidation = useDocumentStore\(\(s\) => s\.activeBusinessRuleValidation\);/
  );
  assert.match(source, /const activeBusinessRule = activeBusinessRuleValidation/);
  assert.match(source, /document\.businessRules\?\.find\(\(rule\) => rule\.id === activeBusinessRuleValidation\.ruleId\)/);
  assert.match(source, /const activeBusinessRuleCellColumns = new Set(?:<number>)?\(/);
  assert.match(source, /target\.kind === 'cell'/);
  assert.match(source, /target\.tableId === activeCell\.tableId/);
  assert.match(source, /target\.rowIndex === activeCell\.rowIndex/);
  assert.match(source, /activeBusinessRuleCellColumns\.add\(target\.colIndex\)/);
  assert.match(
    source,
    /activeBusinessRuleCellColumns\.size > 0\s*\?\s*activeBusinessRuleCellColumns\.has\(rowCell\.colIndex\)\s*:\s*isReviewableTableCell/
  );
  assert.match(source, /const contextCells = allRowCells\.filter\(\s*\(rowCell\) => !rowCells\.some/);
  assert.match(source, /target\.kind === 'row' && activeBusinessRuleValidation\s*\?\s*\[activeBusinessRuleValidation\.ruleId\]/);
  assert.doesNotMatch(
    source,
    /target\.contextCells\.forEach\(\(cell\) => \{\s*const nextValue = rowInputRefs\.current\[cell\.key\]\?\.value[\s\S]{0,220}verifyTableCell\(cell\.tableId/
  );
});

test('row validation can either follow the active cell or stay anchored under the row', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(
    source,
    /const rowValidationFollowsActiveCell = useReviewPreferencesStore\(\(s\) => s\.rowValidationFollowsActiveCell\);/
  );
  assert.match(source, /const rowStripAnchorBbox = rowValidationFollowsActiveCell \? rowAnchorBbox : target\.bbox;/);
  assert.match(
    source,
    /rowValidationFollowsActiveCell\s*\?\s*rowActiveEditorPosition\(activeRowCell\?\.bbox \?\? target\.bbox, rowStripPanelHeight\)\s*:\s*rowStripPosition\(target\.bbox, rowStripPanelHeight\)/
  );
  assert.match(source, /maxWidth: rowStripAvailableWidth\(rowStripAnchorBbox\)/);
  assert.match(
    source,
    /transform: rowValidationFollowsActiveCell && rowAutoOffsetX \? `translateX\(\$\{rowAutoOffsetX\}px\)` : undefined/
  );
  assert.match(source, /if \(!rowValidationFollowsActiveCell\) return;/);
});

test('row validation strip gives compact space to inactive missing cells and keeps medium values on one line', () => {
  const source = readFileSync(new URL('./ValidationPopover.tsx', import.meta.url), 'utf8');

  assert.match(source, /const ROW_STRIP_VALUE_MIN_CARD_WIDTH = 150;/);
  assert.match(source, /const ROW_STRIP_VALUE_MAX_CARD_WIDTH = 760;/);
  assert.match(source, /const ROW_STRIP_VALUE_CARD_CHROME_WIDTH = 76;/);
  assert.match(source, /const ROW_STRIP_VALUE_TRAILING_SPACE_CHARS = 3;/);
  assert.match(source, /const ROW_STRIP_MISSING_TEXT_WIDTH = 88;/);
  assert.match(source, /function rowValueTextContentWidth\(value: string\): number/);
  assert.match(source, /longestLineLength\(value\) \+ ROW_STRIP_VALUE_TRAILING_SPACE_CHARS/);
  assert.match(source, /function rowValueTextareaWidth\(value: string\): number/);
  assert.match(source, /function rowValueCardWidth\(value: string\): number/);
  assert.match(source, /function rowValueCardStyle\(value: string\): CSSProperties/);
  assert.match(source, /flex: `0 0 \$\{width\}px`/);
  assert.match(source, /function rowValueTextareaStyle\(value: string\): CSSProperties/);
  assert.match(source, /const useCompactMissing = cell\.isMissing && !draft\.trim\(\) && !isActive;/);
  assert.match(source, /useCompactMissing[\s\S]+flex-\[0_0_148px\]/);
  assert.match(source, /useCompactMissing[\s\S]+flex-none/);
  assert.match(source, /style=\{useCompactMissing \? undefined : rowValueCardStyle\(draft\)\}/);
  assert.match(
    source,
    /useCompactMissing\s*\?\s*\{\}\s*:\s*rowValueTextareaStyle\(draft\)/
  );
  assert.match(
    source,
    /useCompactMissing\s*\?\s*ROW_STRIP_MISSING_TEXT_WIDTH\s*:\s*rowValueTextContentWidth\(draft\)/
  );
  assert.doesNotMatch(source, /ROW_STRIP_WIDE_VALUE/);
  assert.doesNotMatch(source, /useWideValue/);
});

test('review preferences default row validation to follow the active cell and expose a settings toggle', () => {
  const storeSource = readFileSync(new URL('../../store/useReviewPreferencesStore.ts', import.meta.url), 'utf8');
  const settingsSource = readFileSync(new URL('../settings/SettingsPanel.tsx', import.meta.url), 'utf8');

  assert.match(storeSource, /rowValidationFollowsActiveCell: boolean;/);
  assert.match(storeSource, /setRowValidationFollowsActiveCell\(enabled: boolean\): void;/);
  assert.match(storeSource, /rowValidationFollowsActiveCell: true,/);
  assert.match(storeSource, /setRowValidationFollowsActiveCell\(enabled\) \{\s*set\(\{ rowValidationFollowsActiveCell: enabled \}\);/);

  assert.match(
    settingsSource,
    /const rowValidationFollowsActiveCell = useReviewPreferencesStore\(\(s\) => s\.rowValidationFollowsActiveCell\);/
  );
  assert.match(
    settingsSource,
    /const setRowValidationFollowsActiveCell = useReviewPreferencesStore\(\(s\) => s\.setRowValidationFollowsActiveCell\);/
  );
  assert.match(settingsSource, /checked=\{rowValidationFollowsActiveCell\}/);
  assert.match(settingsSource, /onChange=\{\(e\) => setRowValidationFollowsActiveCell\(e\.target\.checked\)\}/);
  assert.match(settingsSource, /Follow active table cell/);
});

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
