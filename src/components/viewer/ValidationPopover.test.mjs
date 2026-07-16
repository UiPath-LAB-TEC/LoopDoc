import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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
