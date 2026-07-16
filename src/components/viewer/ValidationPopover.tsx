'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction,
} from 'react';
import { AlertTriangle, Ban, Check, CheckCheck, ShieldCheck, X } from 'lucide-react';
import type { CanonicalDocument, FieldType, NormalizedBBox } from '@/types/canonical';
import { useDocumentStore } from '@/store/useDocumentStore';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import {
  bboxesShareVisualLine,
  displayBboxesForPage,
  focusBboxForPage,
  unionBboxes,
} from '@/lib/bboxes';
import { fieldReviewReasons, cellReviewReasons, reasonColorClass } from '@/lib/reviewReasons';
import { businessRuleTableSummaries } from '@/lib/businessRules';
import { originalDraftValue } from '@/lib/originalValues';
import { isReviewableTableCell, rowContextLabel } from '@/lib/reviewProfile';
import { cn, confidenceLevel, type ConfidenceThresholds } from '@/lib/utils';
import FieldTypeBadge from '@/components/common/FieldTypeBadge';
import ConfidenceBadge from '@/components/panel/ConfidenceBadge';
import {
  BusinessRuleBadges,
  businessRuleIdsForCellTarget,
  businessRuleIdsForFieldId,
  businessRuleIdsForRowTarget,
  businessRuleBadgesForCellTarget,
  businessRuleBadgesForFieldId,
  type BusinessRuleBadgeItem,
} from '@/components/businessRules/BusinessRuleBadges';

interface ValidationPopoverProps {
  document: CanonicalDocument;
  currentPage: number;
}

interface ActiveCell {
  tableId: string;
  rowIndex: number;
  colIndex: number;
}

interface RowCellTarget {
  key: string;
  label: string;
  type: FieldType;
  value: string;
  displayValue: string | null;
  confidence: number;
  verified: boolean;
  autoVerifiedByBusinessRule?: boolean;
  autoVerifiedRuleIds?: string[];
  isMissing: boolean;
  originalValue?: string | null;
  originalDisplayValue?: string | null;
  bbox: NormalizedBBox;
  tableId: string;
  rowIndex: number;
  colIndex: number;
}

interface PopoverPosition {
  left: number;
  top: number;
}

interface PopoverDragState {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startLeft: number;
  startTop: number;
  parentWidth: number;
  parentHeight: number;
  popoverWidth: number;
  popoverHeight: number;
  allowHorizontalOverflow?: boolean;
}

interface DraftState {
  scope: string | null;
  values: Record<string, string>;
}

type ActiveTarget =
  | {
      kind: 'field';
      key: string;
      label: string;
      type: FieldType;
      value: string;
      displayValue: string | null;
      confidence: number;
      verified: boolean;
      autoVerifiedByBusinessRule?: boolean;
      autoVerifiedRuleIds?: string[];
      isMissing: boolean;
      originalValue?: string | null;
      originalDisplayValue?: string | null;
      bbox: NormalizedBBox;
      fieldId: string;
    }
  | {
      kind: 'cell';
      key: string;
      label: string;
      type: FieldType;
      value: string;
      displayValue: string | null;
      confidence: number;
      verified: boolean;
      autoVerifiedByBusinessRule?: boolean;
      autoVerifiedRuleIds?: string[];
      isMissing: boolean;
      originalValue?: string | null;
      originalDisplayValue?: string | null;
      bbox: NormalizedBBox;
      tableId: string;
      rowIndex: number;
      colIndex: number;
    }
  | {
      kind: 'row';
      key: string;
      label: string;
      bbox: NormalizedBBox;
      tableId: string;
      rowIndex: number;
      contextCells: RowCellTarget[];
      cells: RowCellTarget[];
    };

const MIN_SINGLE_CARD_WIDTH = 300;
const MAX_CARD_WIDTH = 820;
const MIN_ROW_VALUE_TEXT_WIDTH = 180;
const SINGLE_TEXTAREA_CHROME_WIDTH = 110;
const FIELD_ATTACHED_GAP = 2;
const FIELD_ATTACHED_MIN_WIDTH = 360;
const FIELD_LABEL_CHIP_HEIGHT_ESTIMATE = 24;
const ROW_STRIP_MIN_WIDTH = 560;
const ROW_LABEL_CHIP_HEIGHT_ESTIMATE = 30;
const ROW_STRIP_HEIGHT_ESTIMATE = 96;
const ROW_CONTEXT_HEIGHT_ESTIMATE = 42;
const ROW_STRIP_VALUE_MIN_CARD_WIDTH = 150;
const ROW_STRIP_VALUE_MAX_CARD_WIDTH = 760;
const ROW_STRIP_VALUE_CARD_CHROME_WIDTH = 76;
const ROW_STRIP_VALUE_TRAILING_SPACE_CHARS = 3;
const ROW_STRIP_MISSING_TEXT_WIDTH = 88;
const ROW_ACTIVE_EDITOR_X_OFFSET = 14;
const RULE_SUMMARY_ROW_HEIGHT = 28;
const RULE_SUMMARY_HEADER_HEIGHT = 24;
const PAGE_EDGE = 8;
const MONO_CHAR_WIDTH = 7.6;
const TEXTAREA_LINE_HEIGHT = 20;
const SINGLE_TEXTAREA_MIN_HEIGHT = 32;
const ROW_TEXTAREA_MIN_HEIGHT = 28;
const SINGLE_MAX_TEXTAREA_ROWS = 6;
const ROW_MAX_TEXTAREA_ROWS = 4;
const MIN_TEXTAREA_MEASURE_WIDTH = 96;
const TEXTAREA_HORIZONTAL_CHROME = 18;
const MISSING_VALUE_BBOX_SIZE = 0.012;

function fallbackPopoverBbox(currentPage: number): NormalizedBBox {
  return {
    page: currentPage,
    x: 0.06,
    y: 0.06,
    w: MISSING_VALUE_BBOX_SIZE,
    h: MISSING_VALUE_BBOX_SIZE,
  };
}

interface PopoverRuleSummary {
  ruleId: string;
  ruleLabel: string;
  status: 'passed' | 'failed' | 'blocked';
  severity: 'info' | 'warning' | 'error';
  reviewed: boolean;
  formula?: string;
  message: string;
  role: string;
  amount?: string | null;
  rowCount?: number;
}

function ruleSummaryClasses(summary: PopoverRuleSummary): {
  chip: string;
  icon: string;
  status: string;
} {
  if (summary.status === 'failed') {
    return {
      chip: 'review-tone-danger',
      icon: 'text-[var(--workspace-danger-text)]',
      status: 'Failed',
    };
  }

  if (summary.status === 'blocked') {
    return {
      chip: 'review-tone-warning',
      icon: 'text-[var(--workspace-warning-text)]',
      status: 'Blocked',
    };
  }

  return {
    chip: 'review-tone-success',
    icon: 'text-[var(--workspace-success-text)]',
    status: 'Passed',
  };
}

function RuleSummaryIcon({ summary }: { summary: PopoverRuleSummary }) {
  if (summary.status === 'passed') return <Check size={11} />;
  if (summary.status === 'failed') return <X size={11} />;
  return <AlertTriangle size={11} />;
}

function contributionLabel(summary: PopoverRuleSummary): string {
  if (!summary.amount && summary.role === summary.ruleLabel) return summary.ruleLabel;

  const label = (summary.rowCount ?? 0) > 1 ? `${summary.role} sum` : summary.role;
  return summary.amount ? `${label}: ${summary.amount}` : `${label}: not parsed`;
}

function RuleSummaryList({
  summaries,
  onSelectRule,
}: {
  summaries: PopoverRuleSummary[];
  onSelectRule: (ruleId: string) => void;
}) {
  if (summaries.length === 0) return null;

  return (
    <div className="mt-2 rounded border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] text-[11px]">
      <div className="flex items-center gap-1 border-b border-[color:var(--workspace-border)] px-1.5 py-1 text-[var(--workspace-text-muted)]">
        <ShieldCheck size={11} />
        <span>Rule{summaries.length !== 1 ? 's' : ''}</span>
      </div>
      <div className="max-h-36 overflow-y-auto p-1">
        {summaries.map((summary) => {
          const classes = ruleSummaryClasses(summary);
          return (
            <button
              key={`${summary.ruleId}:${summary.role}`}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onSelectRule(summary.ruleId);
              }}
              title={summary.formula ?? summary.message}
              className={cn(
                'mb-1 flex w-full items-center gap-1 rounded border px-1.5 py-1 text-left transition-colors last:mb-0 hover:brightness-105',
                classes.chip
              )}
            >
              <span className={cn('shrink-0', classes.icon)}>
                <RuleSummaryIcon summary={summary} />
              </span>
              <span className="min-w-0 flex-1 truncate">{contributionLabel(summary)}</span>
              <span className="shrink-0 text-[var(--workspace-text-dim)]">{classes.status}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ruleSummarySort(a: PopoverRuleSummary, b: PopoverRuleSummary): number {
  const statusOrder = { failed: 0, blocked: 1, passed: 2 };
  return statusOrder[a.status] - statusOrder[b.status] || a.ruleLabel.localeCompare(b.ruleLabel);
}

function targetRelatedRuleSummaries(
  document: CanonicalDocument,
  target: ActiveTarget | null
): PopoverRuleSummary[] {
  if (!target) return [];

  const matchingRules = (document.businessRules ?? []).filter((rule) =>
    rule.relatedTargets.some((relatedTarget) => {
      if (target.kind === 'field') {
        return relatedTarget.kind === 'field' && relatedTarget.fieldId === target.fieldId;
      }

      if (target.kind === 'cell') {
        return (
          relatedTarget.kind === 'cell' &&
          relatedTarget.tableId === target.tableId &&
          relatedTarget.rowIndex === target.rowIndex &&
          relatedTarget.colIndex === target.colIndex
        );
      }

      return (
        relatedTarget.kind === 'cell' &&
        relatedTarget.tableId === target.tableId &&
        relatedTarget.rowIndex === target.rowIndex
      );
    })
  );

  return matchingRules
    .map((rule) => ({
      ruleId: rule.id,
      ruleLabel: rule.label,
      status: rule.status,
      severity: rule.severity,
      reviewed: rule.reviewed,
      formula: rule.formula,
      message: rule.message,
      role: rule.label,
      amount: undefined,
      rowCount: undefined,
    }))
    .sort(ruleSummarySort);
}

function dedupeRuleSummaries(summaries: PopoverRuleSummary[]): PopoverRuleSummary[] {
  const seen = new Set<string>();
  return summaries.filter((summary) => {
    if (seen.has(summary.ruleId)) return false;
    seen.add(summary.ruleId);
    return true;
  });
}

function businessRuleIdsForPopoverTarget(
  document: CanonicalDocument,
  target: ActiveTarget
): string[] {
  if (target.kind === 'field') {
    return businessRuleIdsForFieldId(document, target.fieldId, target.autoVerifiedRuleIds);
  }

  if (target.kind === 'cell') {
    return businessRuleIdsForCellTarget(
      document,
      target.tableId,
      target.rowIndex,
      target.colIndex,
      target.autoVerifiedRuleIds
    );
  }

  return businessRuleIdsForRowTarget(document, target.tableId, target.rowIndex);
}

function bboxForPopover(bboxes: NormalizedBBox[], currentPage: number): NormalizedBBox | undefined {
  return focusBboxForPage(bboxes, currentPage) ?? bboxes[0];
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampPopoverPosition(
  left: number,
  top: number,
  bounds: Pick<PopoverDragState, 'parentWidth' | 'parentHeight' | 'popoverWidth' | 'popoverHeight'>
): PopoverPosition {
  return {
    left: clampNumber(left, PAGE_EDGE, Math.max(PAGE_EDGE, bounds.parentWidth - bounds.popoverWidth - PAGE_EDGE)),
    top: clampNumber(top, PAGE_EDGE, Math.max(PAGE_EDGE, bounds.parentHeight - bounds.popoverHeight - PAGE_EDGE)),
  };
}

function clampDraggedPopoverPosition(
  left: number,
  top: number,
  bounds: Pick<
    PopoverDragState,
    'parentWidth' | 'parentHeight' | 'popoverWidth' | 'popoverHeight' | 'allowHorizontalOverflow'
  >
): PopoverPosition {
  if (!bounds.allowHorizontalOverflow) {
    return clampPopoverPosition(left, top, bounds);
  }

  return {
    left: clampNumber(left, PAGE_EDGE, Math.max(PAGE_EDGE, bounds.parentWidth - PAGE_EDGE)),
    top: clampNumber(top, PAGE_EDGE, Math.max(PAGE_EDGE, bounds.parentHeight - bounds.popoverHeight - PAGE_EDGE)),
  };
}

function longestLineLength(value: string | null | undefined): number {
  if (!value) return 0;
  return value.split(/\r?\n/).reduce((max, line) => Math.max(max, line.length), 0);
}

function autosizedSingleCardWidth(label: string, values: Array<string | null | undefined>): number {
  const longestTextLength = Math.max(longestLineLength(label), ...values.map(longestLineLength));
  return clampNumber(
    Math.ceil(SINGLE_TEXTAREA_CHROME_WIDTH + longestTextLength * MONO_CHAR_WIDTH),
    MIN_SINGLE_CARD_WIDTH,
    MAX_CARD_WIDTH
  );
}

function rowValueTextContentWidth(value: string): number {
  const paddedCharacterCount = Math.max(
    1,
    longestLineLength(value) + ROW_STRIP_VALUE_TRAILING_SPACE_CHARS
  );
  return Math.ceil(paddedCharacterCount * MONO_CHAR_WIDTH);
}

function rowValueTextareaWidth(value: string): number {
  return rowValueTextContentWidth(value) + TEXTAREA_HORIZONTAL_CHROME;
}

function rowValueCardWidth(value: string): number {
  return clampNumber(
    rowValueTextareaWidth(value) + ROW_STRIP_VALUE_CARD_CHROME_WIDTH,
    ROW_STRIP_VALUE_MIN_CARD_WIDTH,
    ROW_STRIP_VALUE_MAX_CARD_WIDTH
  );
}

function rowValueCardStyle(value: string): CSSProperties {
  const width = rowValueCardWidth(value);
  return {
    flex: `0 0 ${width}px`,
    minWidth: `${width}px`,
    maxWidth: `${ROW_STRIP_VALUE_MAX_CARD_WIDTH}px`,
  };
}

function rowValueTextareaStyle(value: string): CSSProperties {
  const width = rowValueTextareaWidth(value);
  return {
    flex: `0 0 ${width}px`,
    width: `${width}px`,
  };
}

function rowContextValue(cell: RowCellTarget): string {
  return cell.value || cell.displayValue || (cell.isMissing ? '(missing)' : '—');
}

function estimateTextRows(value: string, availableWidth: number): number {
  const charsPerLine = Math.max(12, Math.floor(availableWidth / MONO_CHAR_WIDTH));
  return Math.max(
    1,
    value
      .split(/\r?\n/)
      .reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / charsPerLine)), 0)
  );
}

function textareaSizeStyle(
  value: string,
  availableTextWidth: number,
  minHeight = SINGLE_TEXTAREA_MIN_HEIGHT,
  maxRows = SINGLE_MAX_TEXTAREA_ROWS
): CSSProperties {
  const height = textareaHeight(value, availableTextWidth, minHeight, maxRows);
  const maxHeight = maxTextareaHeight(maxRows);
  return {
    height: `${height}px`,
    overflowY: height >= maxHeight ? 'auto' : 'hidden',
  };
}

function maxTextareaHeight(maxRows = SINGLE_MAX_TEXTAREA_ROWS): number {
  const verticalChrome = 10; // py-1 plus borders
  return Math.ceil(maxRows * TEXTAREA_LINE_HEIGHT + verticalChrome);
}

function textareaHeight(
  value: string,
  availableTextWidth: number,
  minHeight = SINGLE_TEXTAREA_MIN_HEIGHT,
  maxRows = SINGLE_MAX_TEXTAREA_ROWS
): number {
  const rows = estimateTextRows(value || ' ', availableTextWidth);
  const verticalChrome = 10; // py-1 plus borders
  const maxHeight = maxTextareaHeight(maxRows);
  const targetHeight = Math.ceil(rows * TEXTAREA_LINE_HEIGHT + verticalChrome);
  return clampNumber(targetHeight, minHeight, maxHeight);
}

function resizeTextareaToContent(
  textarea: HTMLTextAreaElement | null,
  minHeight = SINGLE_TEXTAREA_MIN_HEIGHT,
  maxRows = SINGLE_MAX_TEXTAREA_ROWS,
  fallbackTextWidth = MIN_ROW_VALUE_TEXT_WIDTH
) {
  if (!textarea) return;

  const maxHeight = maxTextareaHeight(maxRows);
  const measuredWidth = textarea.getBoundingClientRect().width;
  const availableTextWidth =
    measuredWidth >= MIN_TEXTAREA_MEASURE_WIDTH
      ? Math.max(80, measuredWidth - TEXTAREA_HORIZONTAL_CHROME)
      : fallbackTextWidth;
  const expectedHeight = textareaHeight(textarea.value, availableTextWidth, minHeight, maxRows);

  // Reset first so stale imperative heights from an earlier layout cannot survive.
  textarea.style.height = `${expectedHeight}px`;
  textarea.style.overflowY = expectedHeight >= maxHeight ? 'auto' : 'hidden';

  if (measuredWidth < MIN_TEXTAREA_MEASURE_WIDTH) return;

  textarea.style.height = 'auto';
  const measuredHeight = clampNumber(textarea.scrollHeight, minHeight, maxHeight);
  const nextHeight =
    measuredHeight > expectedHeight + TEXTAREA_LINE_HEIGHT
      ? expectedHeight
      : measuredHeight;
  textarea.style.height = `${nextHeight}px`;
  textarea.style.overflowY = textarea.scrollHeight > nextHeight ? 'auto' : 'hidden';
}

function attachedEvidenceWidth(bbox: NormalizedBBox): string {
  return `max(${FIELD_ATTACHED_MIN_WIDTH}px, ${bbox.w * 100}%)`;
}

function fieldLabelChipPosition(bbox: NormalizedBBox, panelHeight: number): CSSProperties {
  const topPct = bbox.y * 100;
  return {
    left: `${bbox.x * 100}%`,
    top: `max(${PAGE_EDGE}px, calc(${topPct}% - ${panelHeight + FIELD_ATTACHED_GAP}px))`,
    maxWidth: attachedEvidenceWidth(bbox),
  };
}

function fieldEditorBarPosition(
  bbox: NormalizedBBox,
  panelHeight: number
): CSSProperties {
  const bottomPct = (bbox.y + bbox.h) * 100;
  const maxTop = `max(${PAGE_EDGE}px, calc(100% - ${panelHeight + PAGE_EDGE}px))`;
  return {
    left: `${bbox.x * 100}%`,
    top: `clamp(${PAGE_EDGE}px, calc(${bottomPct}% + ${FIELD_ATTACHED_GAP}px), ${maxTop})`,
  };
}

function rowStripWidth(bbox: NormalizedBBox): string {
  return `max(${ROW_STRIP_MIN_WIDTH}px, ${bbox.w * 100}%)`;
}

function rowStripAvailableWidth(bbox: NormalizedBBox): string {
  return `calc(100% - ${bbox.x * 100}% - ${PAGE_EDGE}px)`;
}

function rowLabelChipPosition(bbox: NormalizedBBox, panelHeight: number): CSSProperties {
  const topPct = bbox.y * 100;
  return {
    left: `${bbox.x * 100}%`,
    top: `max(${PAGE_EDGE}px, calc(${topPct}% - ${panelHeight + FIELD_ATTACHED_GAP}px))`,
    maxWidth: rowStripWidth(bbox),
  };
}

function rowStripPosition(bbox: NormalizedBBox, panelHeight: number): CSSProperties {
  const bottomPct = (bbox.y + bbox.h) * 100;
  const maxTop = `max(${PAGE_EDGE}px, calc(100% - ${panelHeight + PAGE_EDGE}px))`;
  return {
    left: `${bbox.x * 100}%`,
    top: `clamp(${PAGE_EDGE}px, calc(${bottomPct}% + ${FIELD_ATTACHED_GAP}px), ${maxTop})`,
  };
}

function rowActiveEditorPosition(bbox: NormalizedBBox, panelHeight: number): CSSProperties {
  const bottomPct = (bbox.y + bbox.h) * 100;
  const maxTop = `max(${PAGE_EDGE}px, calc(100% - ${panelHeight + PAGE_EDGE}px))`;
  return {
    left: `calc(${bbox.x * 100}% - ${ROW_ACTIVE_EDITOR_X_OFFSET}px)`,
    top: `clamp(${PAGE_EDGE}px, calc(${bottomPct}% + ${FIELD_ATTACHED_GAP}px), ${maxTop})`,
  };
}

function getStatusColor(
  target: { verified: boolean; isMissing: boolean; confidence: number },
  thresholds: ConfidenceThresholds
): string {
  if (target.verified) return '#22c55e';
  if (target.isMissing) return '#fbbf24';
  const level = confidenceLevel(target.confidence, thresholds);
  if (level === 'very-low') return '#ef4444';
  if (level === 'low' || level === 'medium') return '#f59e0b';
  return 'var(--workspace-accent)';
}

function isTargetFailed(document: CanonicalDocument, target: ActiveTarget | RowCellTarget) {
  return (document.businessRules ?? []).some((rule) =>
    rule.status === 'failed' &&
    rule.relatedTargets.some((t) => {
      if ('fieldId' in target && target.kind === 'field') {
        return t.kind === 'field' && t.fieldId === target.fieldId;
      }
      if ('colIndex' in target) {
        return (
          t.kind === 'cell' &&
          t.tableId === target.tableId &&
          t.rowIndex === target.rowIndex &&
          t.colIndex === target.colIndex
        );
      }
      return false;
    })
  );
}

function isTargetPassed(document: CanonicalDocument, target: ActiveTarget | RowCellTarget) {
  return (document.businessRules ?? []).some((rule) =>
    rule.status === 'passed' &&
    rule.relatedTargets.some((t) => {
      if ('fieldId' in target && target.kind === 'field') {
        return t.kind === 'field' && t.fieldId === target.fieldId;
      }
      if ('colIndex' in target) {
        return (
          t.kind === 'cell' &&
          t.tableId === target.tableId &&
          t.rowIndex === target.rowIndex &&
          t.colIndex === target.colIndex
        );
      }
      return false;
    })
  );
}

function StatusBadge({
  verified,
  autoVerified,
  failed,
  passed,
  ruleBadges = [],
  size = 12,
}: {
  verified: boolean;
  autoVerified: boolean;
  failed: boolean;
  passed: boolean;
  ruleBadges?: BusinessRuleBadgeItem[];
  size?: number;
}) {
  if (ruleBadges.length > 0) {
    return <BusinessRuleBadges rules={ruleBadges} size={size} />;
  }
  if (failed) {
    return <ShieldCheck size={size} className="text-[var(--workspace-danger-text)]" />;
  }
  if (verified && autoVerified) {
    return <ShieldCheck size={size} className="text-[var(--workspace-accent-strong)]" />;
  }
  if (passed) {
    return <ShieldCheck size={size} className="text-[var(--workspace-success-text)]" />;
  }
  return <Check size={size} />;
}

export default function ValidationPopover({ document, currentPage }: ValidationPopoverProps) {
  const activeFieldId = useDocumentStore((s) => s.activeFieldId);
  const activeCell = useDocumentStore((s) => s.activeCell);
  const activeBusinessRuleValidation = useDocumentStore((s) => s.activeBusinessRuleValidation);
  const focusRequestId = useDocumentStore((s) => s.focusRequestId);
  const setActiveRule = useDocumentStore((s) => s.setActiveRule);
  const setActiveBusinessRuleTarget = useDocumentStore((s) => s.setActiveBusinessRuleTarget);
  const setActiveField = useDocumentStore((s) => s.setActiveField);
  const setActiveCell = useDocumentStore((s) => s.setActiveCell);
  const verifyField = useDocumentStore((s) => s.verifyField);
  const updateFieldValue = useDocumentStore((s) => s.updateFieldValue);
  const markFieldMissing = useDocumentStore((s) => s.markFieldMissing);
  const restoreFieldOriginal = useDocumentStore((s) => s.restoreFieldOriginal);
  const advanceToNextReviewTarget = useDocumentStore((s) => s.advanceToNextReviewTarget);
  const advanceToPrevReviewTarget = useDocumentStore((s) => s.advanceToPrevReviewTarget);
  const verifyTableCell = useDocumentStore((s) => s.verifyTableCell);
  const updateTableCellValue = useDocumentStore((s) => s.updateTableCellValue);
  const markTableCellMissing = useDocumentStore((s) => s.markTableCellMissing);
  const restoreTableCellOriginal = useDocumentStore((s) => s.restoreTableCellOriginal);

  const rowGroupPopupMode = useReviewPreferencesStore((s) => s.rowGroupPopupMode);
  const rowValidationFollowsActiveCell = useReviewPreferencesStore((s) => s.rowValidationFollowsActiveCell);
  const thresholds = useReviewPreferencesStore((s) => s.confidenceThresholds);

  const handleSelectRule = useCallback(
    (ruleId: string) => {
      const rule = document.businessRules?.find((r) => r.id === ruleId);
      if (!rule) {
        setActiveRule(ruleId);
        return;
      }
      const cellTargets = rule.relatedTargets
        .filter((t): t is Extract<typeof t, { kind: 'cell' }> => t.kind === 'cell')
        .sort((a, b) => a.rowIndex - b.rowIndex || a.colIndex - b.colIndex);
      const firstTarget =
        cellTargets[0] ?? rule.relatedTargets.find((t) => t.kind === 'field') ?? null;
      if (firstTarget) {
        setActiveBusinessRuleTarget(ruleId, firstTarget);
      } else {
        setActiveRule(ruleId);
      }
    },
    [document.businessRules, setActiveRule, setActiveBusinessRuleTarget]
  );

  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const rowScrollRef = useRef<HTMLDivElement>(null);
  const rowInputRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const activeRowCellCardRef = useRef<HTMLDivElement>(null);
  const popoverDragState = useRef<PopoverDragState | null>(null);
  const [manualPosition, setManualPosition] = useState<PopoverPosition | null>(null);
  const [rowAutoOffsetX, setRowAutoOffsetX] = useState(0);

  const target = useMemo<ActiveTarget | null>(() => {
    if (activeFieldId) {
      const field = document.fields.find((item) => item.id === activeFieldId);
      if (!field) return null;

      const bbox = bboxForPopover(field.bboxes, currentPage) ?? fallbackPopoverBbox(currentPage);

      return {
        kind: 'field',
        key: `field:${field.id}`,
        label: field.name,
        type: field.type,
        value: field.value ?? '',
        displayValue: null,
        confidence: field.confidence,
        verified: field.verified,
        autoVerifiedByBusinessRule: field.autoVerifiedByBusinessRule,
        autoVerifiedRuleIds: field.autoVerifiedRuleIds,
        isMissing: field.isMissing,
        originalValue: field.originalValue,
        originalDisplayValue: field.originalDisplayValue,
        bbox,
        fieldId: field.id,
      };
    }

    if (!activeCell) return null;

    const table = document.tables.find((item) => item.id === activeCell.tableId);
    const row = table?.rows[activeCell.rowIndex];
    const cell = row?.cells[activeCell.colIndex];
    const column = table?.columnDefs[activeCell.colIndex];
    if (!table || !row || !cell) return null;

    const rowBboxes = row.cells.flatMap((rowCell, colIndex) =>
      isReviewableTableCell(document, activeCell.tableId, colIndex)
        ? displayBboxesForPage(rowCell.bboxes, currentPage)
        : []
    );
    const rowBbox = unionBboxes(rowBboxes);
    const fallbackBbox = rowBbox ?? fallbackPopoverBbox(currentPage);
    const bbox = bboxForPopover(cell.bboxes, currentPage) ?? fallbackBbox;

    if (
      rowGroupPopupMode === 'group' &&
      (rowBbox ? bboxesShareVisualLine(rowBboxes) : cell.isMissing)
    ) {
      const allRowCells: RowCellTarget[] = row.cells.map((rowCell, colIndex) => ({
        key: `row-cell:${activeCell.tableId}:${activeCell.rowIndex}:${colIndex}`,
        label: table.columnDefs[colIndex]?.name ?? `Column ${colIndex + 1}`,
        type: table.columnDefs[colIndex]?.type ?? 'unknown',
        value: rowCell.value ?? '',
        displayValue: rowCell.displayValue,
        confidence: rowCell.confidence,
        verified: rowCell.verified,
        autoVerifiedByBusinessRule: rowCell.autoVerifiedByBusinessRule,
        autoVerifiedRuleIds: rowCell.autoVerifiedRuleIds,
        isMissing: rowCell.isMissing,
        originalValue: rowCell.originalValue,
        originalDisplayValue: rowCell.originalDisplayValue,
        bbox: bboxForPopover(rowCell.bboxes, currentPage) ?? fallbackBbox,
        tableId: activeCell.tableId,
        rowIndex: activeCell.rowIndex,
        colIndex,
      }));
      const activeBusinessRule = activeBusinessRuleValidation
        ? document.businessRules?.find((rule) => rule.id === activeBusinessRuleValidation.ruleId)
        : null;
      const activeBusinessRuleCellColumns = new Set<number>();
      (activeBusinessRule?.relatedTargets ?? []).forEach((target) => {
        if (
          target.kind === 'cell' &&
          target.tableId === activeCell.tableId &&
          target.rowIndex === activeCell.rowIndex
        ) {
          activeBusinessRuleCellColumns.add(target.colIndex);
        }
      });
      const rowCells = allRowCells.filter((rowCell) =>
        activeBusinessRuleCellColumns.size > 0
          ? activeBusinessRuleCellColumns.has(rowCell.colIndex)
          : isReviewableTableCell(document, rowCell.tableId, rowCell.colIndex)
      );
      const contextCells = allRowCells.filter(
        (rowCell) => !rowCells.some((targetCell) => targetCell.colIndex === rowCell.colIndex)
      );
      const contextLabel = rowContextLabel(document, activeCell.tableId, activeCell.rowIndex);

      return {
        kind: 'row',
        key: `row:${activeCell.tableId}:${activeCell.rowIndex}`,
        label: `${table.name} · Row ${activeCell.rowIndex + 1}${contextLabel ? ` · ${contextLabel}` : ''}`,
        bbox: fallbackBbox,
        tableId: activeCell.tableId,
        rowIndex: activeCell.rowIndex,
        contextCells,
        cells: rowCells,
      };
    }

    return {
      kind: 'cell',
      key: `cell:${activeCell.tableId}:${activeCell.rowIndex}:${activeCell.colIndex}`,
      label: `${column?.name ?? `Column ${activeCell.colIndex + 1}`} · Row ${activeCell.rowIndex + 1}`,
      type: column?.type ?? 'unknown',
      value: cell.value ?? '',
      displayValue: null,
      confidence: cell.confidence,
      verified: cell.verified,
      autoVerifiedByBusinessRule: cell.autoVerifiedByBusinessRule,
      autoVerifiedRuleIds: cell.autoVerifiedRuleIds,
      isMissing: cell.isMissing,
      originalValue: cell.originalValue,
      originalDisplayValue: cell.originalDisplayValue,
      bbox,
      tableId: activeCell.tableId,
      rowIndex: activeCell.rowIndex,
      colIndex: activeCell.colIndex,
    };
  }, [activeBusinessRuleValidation, activeCell, activeFieldId, currentPage, document, rowGroupPopupMode]);

  const draftScope = target ? `${document.documentId}:${target.key}` : null;
  const [draftState, setDraftState] = useState<DraftState>({ scope: null, values: {} });
  const drafts = draftScope && draftState.scope === draftScope ? draftState.values : {};
  const setDrafts = useCallback(
    (next: SetStateAction<Record<string, string>>) => {
      setDraftState((current) => {
        const currentValues = current.scope === draftScope ? current.values : {};
        return {
          scope: draftScope,
          values: typeof next === 'function' ? next(currentValues) : next,
        };
      });
    },
    [draftScope]
  );

  useEffect(() => {
    setManualPosition(null);
  }, [currentPage, target?.key]);

  useLayoutEffect(() => {
    setRowAutoOffsetX(0);
  }, [currentPage, target?.key, activeCell?.colIndex, rowValidationFollowsActiveCell]);

  useEffect(() => {
    if (!target) {
      setDraftState({ scope: null, values: {} });
      return;
    }

    if (target.kind === 'row') {
      setDrafts(
        Object.fromEntries(
          [...target.contextCells, ...target.cells].map((cell) => [cell.key, cell.value])
        )
      );
      return;
    }

    setDrafts({ [target.key]: target.value });
  }, [setDrafts, target]);

  useEffect(() => {
    if (!target) return;
    window.requestAnimationFrame(() => {
      if (target.kind === 'row') {
        const rowTarget = target.cells.find((cell) => cell.colIndex === activeCell?.colIndex) ?? target.cells[0];
        const input = rowInputRefs.current[rowTarget?.key];
        input?.focus();
        input?.setSelectionRange(input.value.length, input.value.length);
        activeRowCellCardRef.current?.scrollIntoView({
          block: 'nearest',
          inline: 'center',
        });
        if (rowValidationFollowsActiveCell) {
          alignActiveRowCellToDocumentBBox(target);
        }
        return;
      }

      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(inputRef.current.value.length, inputRef.current.value.length);
    });
  }, [activeCell?.colIndex, focusRequestId, rowValidationFollowsActiveCell, target]);

  const commitValue = useCallback(
    (value: string) => {
      if (!target || target.kind === 'row') return;
      if (target.kind === 'field') {
        updateFieldValue(target.fieldId, value);
      } else {
        updateTableCellValue(target.tableId, target.rowIndex, target.colIndex, value);
      }
    },
    [target, updateFieldValue, updateTableCellValue]
  );

  const commitRowCellValue = useCallback(
    (cell: RowCellTarget, value: string) => {
      updateTableCellValue(cell.tableId, cell.rowIndex, cell.colIndex, value);
    },
    [updateTableCellValue]
  );

  const commitRowContextDrafts = useCallback(() => {
    if (!target || target.kind !== 'row') return;

    target.contextCells.forEach((cell) => {
      const nextValue = rowInputRefs.current[cell.key]?.value ?? drafts[cell.key] ?? '';
      commitRowCellValue(cell, nextValue);
    });
  }, [commitRowCellValue, drafts, target]);

  const verifyAndAdvance = useCallback(() => {
    if (!target || target.kind === 'row') return;
    const nextValue = inputRef.current?.value ?? drafts[target.key] ?? '';
    commitValue(nextValue);

    if (target.kind === 'field') {
      verifyField(target.fieldId);
      advanceToNextReviewTarget();
      return;
    }

    verifyTableCell(target.tableId, target.rowIndex, target.colIndex);
    advanceToNextReviewTarget();
  }, [advanceToNextReviewTarget, commitValue, drafts, target, verifyField, verifyTableCell]);

  const markMissing = useCallback(
    (stayOnItem = false) => {
      if (!target || target.kind === 'row') return;

      setDrafts((current) => ({ ...current, [target.key]: '' }));

      if (target.kind === 'field') {
        markFieldMissing(target.fieldId);
      } else {
        markTableCellMissing(target.tableId, target.rowIndex, target.colIndex);
      }

      if (!stayOnItem) {
        advanceToNextReviewTarget();
      }
    },
    [advanceToNextReviewTarget, markFieldMissing, markTableCellMissing, target]
  );

  const restoreSingleTargetOriginal = useCallback(() => {
    if (!target || target.kind === 'row') return;

    const nextValue = originalDraftValue(target);
    setDrafts((current) => ({ ...current, [target.key]: nextValue }));

    if (target.kind === 'field') {
      restoreFieldOriginal(target.fieldId);
    } else {
      restoreTableCellOriginal(target.tableId, target.rowIndex, target.colIndex);
    }
  }, [restoreFieldOriginal, restoreTableCellOriginal, target]);

  const restoreRowCellOriginal = useCallback(
    (cell: RowCellTarget | undefined) => {
      if (!cell) return;

      const nextValue = originalDraftValue(cell);
      setDrafts((current) => ({ ...current, [cell.key]: nextValue }));
      restoreTableCellOriginal(cell.tableId, cell.rowIndex, cell.colIndex);
      window.requestAnimationFrame(() => {
        const input = rowInputRefs.current[cell.key];
        if (!input) return;
        input.value = nextValue;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      });
    },
    [restoreTableCellOriginal]
  );

  const verifyRowCellAndAdvance = useCallback(
    (cellIndex: number) => {
      if (!target || target.kind !== 'row') return;

      const cell = target.cells[cellIndex];
      if (!cell) return;

      const nextValue = rowInputRefs.current[cell.key]?.value ?? drafts[cell.key] ?? '';
      commitRowContextDrafts();
      commitRowCellValue(cell, nextValue);
      verifyTableCell(cell.tableId, cell.rowIndex, cell.colIndex);

      const nextCell = target.cells
        .slice(cellIndex + 1)
        .find((rowCell) => !rowCell.verified);
      if (nextCell) {
        setActiveCell({
          tableId: nextCell.tableId,
          rowIndex: nextCell.rowIndex,
          colIndex: nextCell.colIndex,
        });
        return;
      }

      advanceToNextReviewTarget();
    },
    [advanceToNextReviewTarget, commitRowCellValue, commitRowContextDrafts, drafts, setActiveCell, target, verifyTableCell]
  );

  const verifyRowAndAdvance = useCallback(() => {
    if (!target || target.kind !== 'row') return;

    target.cells.forEach((cell) => {
      const nextValue = rowInputRefs.current[cell.key]?.value ?? drafts[cell.key] ?? '';
      commitRowCellValue(cell, nextValue);
      verifyTableCell(cell.tableId, cell.rowIndex, cell.colIndex);
    });

    advanceToNextReviewTarget();
  }, [advanceToNextReviewTarget, commitRowCellValue, drafts, target, verifyTableCell]);

  const markRowCellMissing = useCallback(
    (cellIndex: number, stayOnItem = false) => {
      if (!target || target.kind !== 'row') return;

      const cell = target.cells[cellIndex];
      if (!cell) return;

      commitRowContextDrafts();
      setDrafts((current) => ({ ...current, [cell.key]: '' }));
      markTableCellMissing(cell.tableId, cell.rowIndex, cell.colIndex);

      if (stayOnItem) return;

      const nextCell = target.cells
        .slice(cellIndex + 1)
        .find((rowCell) => !rowCell.verified);
      if (nextCell) {
        setActiveCell({
          tableId: nextCell.tableId,
          rowIndex: nextCell.rowIndex,
          colIndex: nextCell.colIndex,
        });
        return;
      }

      advanceToNextReviewTarget();
    },
    [advanceToNextReviewTarget, commitRowContextDrafts, markTableCellMissing, setActiveCell, target]
  );

  const resizeValidationTextareas = useCallback(() => {
    if (!target) return;

    if (target.kind === 'row') {
      [...target.contextCells, ...target.cells].forEach((cell) => {
        resizeTextareaToContent(
          rowInputRefs.current[cell.key],
          ROW_TEXTAREA_MIN_HEIGHT,
          ROW_MAX_TEXTAREA_ROWS,
          MIN_ROW_VALUE_TEXT_WIDTH
        );
      });
      return;
    }

    resizeTextareaToContent(
      inputRef.current,
      SINGLE_TEXTAREA_MIN_HEIGHT,
      SINGLE_MAX_TEXTAREA_ROWS,
      Math.max(160, autosizedSingleCardWidth(target.label, [target.value]) - SINGLE_TEXTAREA_CHROME_WIDTH)
    );
  }, [target]);

  useLayoutEffect(() => {
    resizeValidationTextareas();
  }, [drafts, resizeValidationTextareas]);

  useEffect(() => {
    const popover = popoverRef.current;
    if (!popover) return;

    let frameId: number | null = null;
    const scheduleResize = () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        resizeValidationTextareas();
      });
    };

    const observer = new ResizeObserver(scheduleResize);
    observer.observe(popover);
    scheduleResize();

    return () => {
      observer.disconnect();
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, [resizeValidationTextareas]);

  useLayoutEffect(() => {
    if (!manualPosition) return;
    const popover = popoverRef.current;
    const parent = popover?.offsetParent as HTMLElement | null;
    if (!popover || !parent) return;

    const parentRect = parent.getBoundingClientRect();
    const popoverRect = popover.getBoundingClientRect();
    const nextPosition = clampDraggedPopoverPosition(manualPosition.left, manualPosition.top, {
      parentWidth: parentRect.width,
      parentHeight: parentRect.height,
      popoverWidth: popoverRect.width,
      popoverHeight: popoverRect.height,
      allowHorizontalOverflow: target?.kind === 'field' || target?.kind === 'row',
    });

    if (nextPosition.left !== manualPosition.left || nextPosition.top !== manualPosition.top) {
      setManualPosition(nextPosition);
    }
  }, [drafts, manualPosition, target]);

  useEffect(() => {
    function finishDrag() {
      if (!popoverDragState.current) return;
      popoverDragState.current = null;
      window.document.body.style.cursor = '';
      window.document.body.style.userSelect = '';
    }

    function handlePointerMove(e: PointerEvent) {
      const drag = popoverDragState.current;
      if (!drag || e.pointerId !== drag.pointerId) return;

      setManualPosition(
        clampDraggedPopoverPosition(
          drag.startLeft + e.clientX - drag.startClientX,
          drag.startTop + e.clientY - drag.startClientY,
          drag
        )
      );
    }

    function handlePointerUp(e: PointerEvent) {
      const drag = popoverDragState.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      finishDrag();
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      finishDrag();
    };
  }, []);

  if (!target || rowGroupPopupMode === 'all-off') return null;

  function closePopover() {
    if (target?.kind === 'field') {
      setActiveField(null);
    } else {
      setActiveCell(null);
    }
  }

  function handlePopoverDragStart(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;

    const source = e.target instanceof Element ? e.target : null;
    if (source?.closest('[data-validation-popover-row-scroll]')) return;
    if (source?.closest('button, input, textarea, select, a')) return;

    const popover = popoverRef.current;
    const parent = popover?.offsetParent as HTMLElement | null;
    if (!popover || !parent) return;

    const parentRect = parent.getBoundingClientRect();
    const popoverRect = popover.getBoundingClientRect();
    const allowHorizontalOverflow = target?.kind === 'field' || target?.kind === 'row';
    const startPosition = clampDraggedPopoverPosition(
      popoverRect.left - parentRect.left,
      popoverRect.top - parentRect.top,
      {
        parentWidth: parentRect.width,
        parentHeight: parentRect.height,
        popoverWidth: popoverRect.width,
        popoverHeight: popoverRect.height,
        allowHorizontalOverflow,
      }
    );

    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setManualPosition(startPosition);
    setRowAutoOffsetX(0);
    popoverDragState.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLeft: startPosition.left,
      startTop: startPosition.top,
      parentWidth: parentRect.width,
      parentHeight: parentRect.height,
      popoverWidth: popoverRect.width,
      popoverHeight: popoverRect.height,
      allowHorizontalOverflow,
    };
    window.document.body.style.cursor = 'grabbing';
    window.document.body.style.userSelect = 'none';
  }

  function alignActiveRowCellToDocumentBBox(rowTarget: Extract<ActiveTarget, { kind: 'row' }>) {
    if (manualPosition) return;
    if (!rowValidationFollowsActiveCell) return;

    const activeCellTarget =
      rowTarget.cells.find((cell) => cell.colIndex === activeCell?.colIndex) ?? rowTarget.cells[0];
    const popover = popoverRef.current;
    const rowScroll = rowScrollRef.current;
    const activeCard = activeRowCellCardRef.current;
    const activeInput = rowInputRefs.current[activeCellTarget.key];
    const parent = popover?.offsetParent as HTMLElement | null;
    if (!activeCellTarget || !popover || !activeCard || !parent) return;

    const parentRect = parent.getBoundingClientRect();
    const initialActiveEditorRect = activeInput?.getBoundingClientRect() ?? activeCard.getBoundingClientRect();
    const activeCellBboxLeft = parentRect.left + activeCellTarget.bbox.x * parentRect.width;

    if (rowScroll?.contains(activeCard)) {
      const maxScrollLeft = Math.max(0, rowScroll.scrollWidth - rowScroll.clientWidth);

      rowScroll.scrollLeft = clampNumber(
        rowScroll.scrollLeft + initialActiveEditorRect.left - activeCellBboxLeft,
        0,
        maxScrollLeft
      );
    }

    const activeEditorRect = activeInput?.getBoundingClientRect() ?? activeCard.getBoundingClientRect();
    const remainingDelta = activeCellBboxLeft - activeEditorRect.left;
    if (Math.abs(remainingDelta) < 1) return;

    setRowAutoOffsetX((current) => current + remainingDelta);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      restoreSingleTargetOriginal();
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      verifyAndAdvance();
    }

    if (e.key.toLowerCase() === 'm' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      markMissing(!e.shiftKey);
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        advanceToPrevReviewTarget();
      } else {
        advanceToNextReviewTarget();
      }
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      closePopover();
    }
  }

  function handleRowKeyDown(e: KeyboardEvent<HTMLTextAreaElement>, cellIndex: number) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      if (target?.kind === 'row') restoreRowCellOriginal(target.cells[cellIndex]);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) {
        verifyRowAndAdvance();
      } else {
        verifyRowCellAndAdvance(cellIndex);
      }
    }

    if (e.key.toLowerCase() === 'm' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      markRowCellMissing(cellIndex, !e.shiftKey);
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        advanceToPrevReviewTarget();
      } else {
        advanceToNextReviewTarget();
      }
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      closePopover();
    }
  }

  const singleDraft = target.kind !== 'row' ? drafts[target.key] ?? target.value : '';
  const cardWidth = autosizedSingleCardWidth(target.label, [singleDraft]);
  const singleTextareaTextWidth = Math.max(80, cardWidth - SINGLE_TEXTAREA_CHROME_WIDTH);
  const targetTableId =
    target.kind === 'row' || target.kind === 'cell' ? target.tableId : null;
  const targetTableRuleSummaries = targetTableId
    ? businessRuleTableSummaries(document, targetTableId)
    : [];
  const associatedRuleIds = new Set(
    target.kind === 'row' && activeBusinessRuleValidation
      ? [activeBusinessRuleValidation.ruleId]
      : businessRuleIdsForPopoverTarget(document, target)
  );
  const displayedRuleSummaries = dedupeRuleSummaries([
    ...targetRelatedRuleSummaries(document, target),
    ...targetTableRuleSummaries.sort(ruleSummarySort),
  ]).filter((summary) => associatedRuleIds.has(summary.ruleId));
  const targetRuleBadges =
    target.kind === 'field'
      ? businessRuleBadgesForFieldId(document, target.fieldId, target.autoVerifiedRuleIds)
      : target.kind === 'cell'
      ? businessRuleBadgesForCellTarget(
          document,
          target.tableId,
          target.rowIndex,
          target.colIndex,
          target.autoVerifiedRuleIds
        )
      : [];
  const ruleSummaryHeight =
    displayedRuleSummaries.length > 0
      ? RULE_SUMMARY_HEADER_HEIGHT +
        Math.min(displayedRuleSummaries.length, 5) * RULE_SUMMARY_ROW_HEIGHT
      : 0;

  if (target.kind === 'field' || target.kind === 'cell') {
    const reasons =
      target.kind === 'field'
        ? (() => {
            const field = document.fields.find((f) => f.id === target.fieldId);
            return field ? fieldReviewReasons(field, document, target.fieldId, thresholds) : [];
          })()
        : target.kind === 'cell'
        ? (() => {
            const table = document.tables.find((t) => t.id === target.tableId);
            const cell = table?.rows[target.rowIndex]?.cells[target.colIndex];
            const colType = table?.columnDefs[target.colIndex]?.type ?? 'unknown';
            return cell
              ? cellReviewReasons(
                  cell,
                  colType,
                  document,
                  target.tableId,
                  target.rowIndex,
                  target.colIndex,
                  thresholds
                )
              : [];
          })()
        : [];
    const primaryReason = reasons[0] ?? null;
    const editorPanelHeight =
      16 + textareaHeight(singleDraft, singleTextareaTextWidth) + ruleSummaryHeight;
    const attachedWidth = attachedEvidenceWidth(target.bbox);
    const fieldLabelStyle: CSSProperties = manualPosition
      ? {
          left: `${manualPosition.left}px`,
          top: `${Math.max(
            PAGE_EDGE,
            manualPosition.top - FIELD_LABEL_CHIP_HEIGHT_ESTIMATE - FIELD_ATTACHED_GAP
          )}px`,
          maxWidth: attachedWidth,
        }
      : fieldLabelChipPosition(target.bbox, FIELD_LABEL_CHIP_HEIGHT_ESTIMATE);
    const fieldEditorStyle: CSSProperties = {
      ...(manualPosition
        ? { left: `${manualPosition.left}px`, top: `${manualPosition.top}px` }
        : fieldEditorBarPosition(target.bbox, editorPanelHeight)),
      width: attachedWidth,
      maxHeight: 'calc(100% - 16px)',
    };

    return (
      <>
        <div
          data-validation-popover-field-label-chip={target.kind === 'field' ? true : undefined}
          data-validation-popover-cell-label-chip={target.kind === 'cell' ? true : undefined}
          className="absolute z-20 flex max-w-[calc(100%-16px)] items-center gap-1.5 rounded-[var(--workspace-radius-sm)] border border-[color:var(--workspace-document-popover-border)] bg-[color:var(--workspace-document-popover-bg)] px-2 py-1 text-[11px] shadow-[var(--workspace-document-popover-shadow)]"
          style={fieldLabelStyle}
          onPointerDown={handlePopoverDragStart}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <FieldTypeBadge type={target.type} className="h-4 w-4 rounded-[3px]" />
          <span className="min-w-0 truncate font-medium text-[var(--workspace-text)]">
            {target.label}
          </span>
          {primaryReason && (
            <>
              <span className="shrink-0 text-[var(--workspace-text-dim)]">·</span>
              <span className={cn('min-w-0 truncate', reasonColorClass(primaryReason.color))}>
                {primaryReason.label}
              </span>
            </>
          )}
          <button
            type="button"
            onClick={closePopover}
            className="ml-0.5 shrink-0 text-[var(--workspace-text-dim)] transition-colors hover:text-[var(--workspace-text)]"
            title="Close"
          >
            <X size={11} />
          </button>
        </div>

        <div
          ref={popoverRef}
          data-validation-popover
          data-validation-popover-field-editor-bar={target.kind === 'field' ? true : undefined}
          data-validation-popover-cell-editor-bar={target.kind === 'cell' ? true : undefined}
          className="absolute z-20 max-w-[calc(100%-16px)] rounded-[var(--workspace-radius-md)] border border-[color:var(--workspace-document-popover-border)] bg-[color:var(--workspace-document-popover-bg)] p-2 shadow-[var(--workspace-document-popover-shadow)]"
          style={fieldEditorStyle}
          onPointerDown={handlePopoverDragStart}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5">
            <textarea
              key={`${document.documentId}:${target.key}`}
              ref={inputRef}
              rows={1}
              value={singleDraft}
              onChange={(e) => {
                const nextValue = e.target.value;
                setDrafts((current) => ({ ...current, [target.key]: nextValue }));
                commitValue(nextValue);
              }}
              onKeyDown={handleKeyDown}
              placeholder={target.isMissing ? '(missing)' : ''}
              style={{
                ...textareaSizeStyle(singleDraft, singleTextareaTextWidth),
                border: `2px solid ${getStatusColor(target, thresholds)}`,
              }}
              className={cn(
                'review-textarea min-h-8 min-w-0 flex-1 resize-none px-2 py-1 font-mono text-sm leading-5 whitespace-pre-wrap break-words overflow-hidden'
              )}
            />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                markMissing(e.shiftKey);
              }}
              className={cn(
                'flex h-8 w-8 shrink-0 items-center justify-center rounded border transition-colors',
                target.isMissing
                  ? 'border-[color:var(--workspace-border)] text-[var(--workspace-text-dim)]'
                  : 'border-[color:var(--workspace-warning-border)] text-[var(--workspace-warning-text)] hover:bg-[var(--workspace-warning-soft)]'
              )}
              title="Shift+M to mark missing and advance."
            >
              <Ban size={14} />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                verifyAndAdvance();
              }}
              className={cn(
                'flex h-8 shrink-0 items-center justify-center rounded border transition-colors',
                targetRuleBadges.length > 1 ? 'min-w-[32px] px-1' : 'w-8',
                target.verified && !target.autoVerifiedByBusinessRule
                  ? 'border-[color:var(--workspace-success-border)] bg-[var(--workspace-success-soft)] text-[var(--workspace-success-text)]'
                  : 'border-[color:var(--workspace-border)] text-[var(--workspace-text-dim)] hover:bg-[var(--workspace-success-soft)] hover:text-[var(--workspace-success-text)]'
              )}
              title={targetRuleBadges.length > 0 ? undefined : 'Verify and advance'}
            >
              <StatusBadge
                verified={target.verified}
                autoVerified={!!target.autoVerifiedByBusinessRule}
                failed={isTargetFailed(document, target)}
                passed={isTargetPassed(document, target)}
                ruleBadges={targetRuleBadges}
                size={14}
              />
            </button>
          </div>
          <RuleSummaryList summaries={displayedRuleSummaries} onSelectRule={handleSelectRule} />
        </div>
      </>
    );
  }

  if (target.kind === 'row') {
    const activeRowCell = target.cells.find((cell) => cell.colIndex === activeCell?.colIndex) ?? target.cells[0];
    const rowStripCells = target.cells.map((cell, cellIndex) => ({ cell, cellIndex }));
    const rowAttachedWidth = rowStripWidth(target.bbox);
    const rowAnchorBbox = activeRowCell?.bbox ?? target.bbox;
    const rowStripAnchorBbox = rowValidationFollowsActiveCell ? rowAnchorBbox : target.bbox;
    const rowStripPanelHeight =
      ROW_STRIP_HEIGHT_ESTIMATE +
      (target.contextCells.length > 0 ? ROW_CONTEXT_HEIGHT_ESTIMATE : 0) +
      (displayedRuleSummaries.length > 0 ? 28 : 0);
    const rowLabelStyle: CSSProperties = manualPosition
      ? {
          left: `${manualPosition.left}px`,
          top: `${Math.max(
            PAGE_EDGE,
            manualPosition.top - ROW_LABEL_CHIP_HEIGHT_ESTIMATE - FIELD_ATTACHED_GAP
          )}px`,
          maxWidth: rowAttachedWidth,
        }
      : rowLabelChipPosition(target.bbox, ROW_LABEL_CHIP_HEIGHT_ESTIMATE);
    const rowActiveEditorStyle: CSSProperties = {
      ...(manualPosition
        ? { left: `${manualPosition.left}px`, top: `${manualPosition.top}px` }
        : rowValidationFollowsActiveCell
        ? rowActiveEditorPosition(activeRowCell?.bbox ?? target.bbox, rowStripPanelHeight)
        : rowStripPosition(target.bbox, rowStripPanelHeight)),
      width: 'max-content',
      maxWidth: rowStripAvailableWidth(rowStripAnchorBbox),
      maxHeight: 'calc(100% - 16px)',
      transform: rowValidationFollowsActiveCell && rowAutoOffsetX ? `translateX(${rowAutoOffsetX}px)` : undefined,
    };
    const compactRuleSummaries = displayedRuleSummaries.slice(0, 3);

    return (
      <>
        <div
          data-validation-popover-row-label-chip
          className="absolute z-20 flex max-w-[calc(100%-16px)] items-center gap-1.5 rounded-[var(--workspace-radius-sm)] border border-[color:var(--workspace-document-popover-border)] bg-[color:var(--workspace-document-popover-bg)] px-2 py-1 text-[11px] shadow-[var(--workspace-document-popover-shadow)]"
          style={rowLabelStyle}
          onPointerDown={handlePopoverDragStart}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <span className="min-w-0 truncate font-medium text-[var(--workspace-text)]">
            {target.label}
          </span>
          <span className="shrink-0 text-[var(--workspace-text-dim)]">·</span>
          <span className="shrink-0 text-[var(--workspace-text-muted)]">
            {target.cells.length} field{target.cells.length !== 1 ? 's' : ''}
          </span>
          {target.contextCells.length > 0 && (
            <span className="shrink-0 rounded border border-[color:var(--workspace-border)] px-1 text-[10px] text-[var(--workspace-text-dim)]">
              +{target.contextCells.length} context
            </span>
          )}
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              verifyRowAndAdvance();
            }}
            className="ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border border-[color:var(--workspace-success-border)] text-[var(--workspace-success-text)] transition-colors hover:bg-[var(--workspace-success-soft)]"
            title="Verify entire row (Shift+Enter)"
          >
            <CheckCheck size={11} />
          </button>
          <button
            type="button"
            onClick={closePopover}
            className="shrink-0 text-[var(--workspace-text-dim)] transition-colors hover:text-[var(--workspace-text)]"
            title="Close"
          >
            <X size={11} />
          </button>
        </div>

        <div
          ref={popoverRef}
          data-validation-popover
          data-validation-popover-row-strip
          className="absolute z-20 max-w-[calc(100%-16px)] rounded-[var(--workspace-radius-md)] border border-[color:var(--workspace-document-popover-border)] bg-[color:var(--workspace-document-popover-bg)] p-2 shadow-[var(--workspace-document-popover-shadow)]"
          style={rowActiveEditorStyle}
          onPointerDown={handlePopoverDragStart}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            ref={rowScrollRef}
            data-validation-popover-row-scroll
            className="review-scroll flex max-w-full items-stretch gap-2 overflow-x-auto pb-1"
          >
            {rowStripCells.map(({ cell, cellIndex }) => {
              const isActive = cell.colIndex === activeCell?.colIndex;
              const draft = drafts[cell.key] ?? cell.value;
              const useCompactMissing = cell.isMissing && !draft.trim() && !isActive;
              const cellRuleBadges = businessRuleBadgesForCellTarget(
                document,
                cell.tableId,
                cell.rowIndex,
                cell.colIndex,
                cell.autoVerifiedRuleIds
              );

              return (
                <div
                  key={cell.key}
                  ref={isActive ? activeRowCellCardRef : undefined}
                  style={useCompactMissing ? undefined : rowValueCardStyle(draft)}
                  className={cn(
                    'flex flex-col gap-1 rounded border px-1.5 py-1.5 transition-colors',
                    useCompactMissing
                      ? 'min-w-[148px] max-w-[164px] flex-[0_0_148px]'
                      : 'flex-none',
                    isActive
                      ? 'border-[color:var(--workspace-accent-border)] bg-[var(--workspace-accent-soft)] shadow-[var(--workspace-focus-ring)]'
                      : 'border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)]'
                  )}
                >
                  <div className="flex items-center gap-1">
                    <FieldTypeBadge type={cell.type} className="h-4 w-4 rounded-[3px]" />
                    <span
                      className="min-w-0 flex-1 truncate text-[10px] font-medium text-[var(--workspace-text-muted)]"
                      title={cell.label}
                    >
                      {cell.label}
                    </span>
                    <ConfidenceBadge
                      confidence={cell.confidence}
                      verified={cell.verified}
                      isMissing={cell.isMissing}
                      className="shrink-0 text-[10px]"
                    />
                  </div>
                  <div className="flex items-start gap-1">
                    <textarea
                      key={`${document.documentId}:${cell.key}`}
                      ref={(el) => {
                        rowInputRefs.current[cell.key] = el;
                      }}
                      rows={1}
                      value={draft}
                      onFocus={() => {
                        if (
                          activeCell?.tableId !== cell.tableId ||
                          activeCell.rowIndex !== cell.rowIndex ||
                          activeCell.colIndex !== cell.colIndex
                        ) {
                          setActiveCell({
                            tableId: cell.tableId,
                            rowIndex: cell.rowIndex,
                            colIndex: cell.colIndex,
                          });
                        }
                      }}
                      onChange={(e) => {
                        const nextValue = e.target.value;
                        setDrafts((current) => ({ ...current, [cell.key]: nextValue }));
                        commitRowCellValue(cell, nextValue);
                      }}
                      onKeyDown={(e) => handleRowKeyDown(e, cellIndex)}
                      placeholder={cell.isMissing ? '(missing)' : ''}
                      style={{
                        ...(useCompactMissing ? {} : rowValueTextareaStyle(draft)),
                        ...textareaSizeStyle(
                          draft,
                          useCompactMissing
                            ? ROW_STRIP_MISSING_TEXT_WIDTH
                            : rowValueTextContentWidth(draft),
                          ROW_TEXTAREA_MIN_HEIGHT,
                          ROW_MAX_TEXTAREA_ROWS
                        ),
                        border: `2px solid ${getStatusColor(cell, thresholds)}`,
                      }}
                      className="review-textarea min-h-7 min-w-0 flex-1 resize-none px-2 py-1 font-mono text-xs leading-5 whitespace-pre-wrap break-words overflow-hidden"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        markRowCellMissing(cellIndex, e.shiftKey);
                      }}
                      className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded border transition-colors',
                        cell.isMissing
                          ? 'border-[color:var(--workspace-border)] text-[var(--workspace-text-dim)]'
                          : 'border-[color:var(--workspace-warning-border)] text-[var(--workspace-warning-text)] hover:bg-[var(--workspace-warning-soft)]'
                      )}
                      title="Shift+M to mark missing and advance."
                    >
                      <Ban size={12} />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        verifyRowCellAndAdvance(cellIndex);
                      }}
                      className={cn(
                        'flex h-7 shrink-0 items-center justify-center rounded border transition-colors',
                        cellRuleBadges.length > 1 ? 'min-w-[28px] px-1' : 'w-7',
                        cell.verified && !cell.autoVerifiedByBusinessRule
                          ? 'border-[color:var(--workspace-success-border)] bg-[var(--workspace-success-soft)] text-[var(--workspace-success-text)]'
                          : 'border-[color:var(--workspace-border)] text-[var(--workspace-text-dim)] hover:bg-[var(--workspace-success-soft)] hover:text-[var(--workspace-success-text)]'
                      )}
                      title={cellRuleBadges.length > 0 ? undefined : 'Verify and advance'}
                    >
                      <StatusBadge
                        verified={cell.verified}
                        autoVerified={!!cell.autoVerifiedByBusinessRule}
                        failed={isTargetFailed(document, cell)}
                        passed={isTargetPassed(document, cell)}
                        ruleBadges={cellRuleBadges}
                        size={12}
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {target.contextCells.length > 0 && (
            <div
              data-validation-popover-row-context
              className="mt-1.5 grid max-w-full grid-cols-[repeat(auto-fit,minmax(128px,1fr))] gap-1 border-t border-[color:var(--workspace-border)] pt-1.5"
            >
              {target.contextCells.map((cell) => {
                const contextValue = rowContextValue(cell);

                return (
                  <div
                    key={cell.key}
                    className="min-w-0 rounded border border-dashed border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] px-1.5 py-1"
                  >
                    <div
                      className="flex items-center gap-1 text-[10px] font-medium text-[var(--workspace-text-muted)]"
                      title={cell.label}
                    >
                      <FieldTypeBadge type={cell.type} className="h-4 w-4 rounded-[3px]" />
                      <span className="min-w-0 truncate">{cell.label}</span>
                    </div>
                    <div
                      className="truncate font-mono text-[11px] text-[var(--workspace-text)]"
                      title={contextValue}
                    >
                      {contextValue}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {compactRuleSummaries.length > 0 && (
            <div
              data-validation-popover-row-rule-chips
              className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-[color:var(--workspace-border)] pt-1.5"
            >
              {compactRuleSummaries.map((summary) => {
                const classes = ruleSummaryClasses(summary);
                return (
                  <button
                    key={`${summary.ruleId}:${summary.role}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectRule(summary.ruleId);
                    }}
                    title={summary.formula ?? summary.message}
                    className={cn(
                      'flex max-w-[180px] items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors hover:brightness-105',
                      classes.chip
                    )}
                  >
                    <span className={cn('shrink-0', classes.icon)}>
                      <RuleSummaryIcon summary={summary} />
                    </span>
                    <span className="min-w-0 truncate">{contributionLabel(summary)}</span>
                    <span className="shrink-0 text-[var(--workspace-text-dim)]">
                      {classes.status}
                    </span>
                  </button>
                );
              })}
              {displayedRuleSummaries.length > compactRuleSummaries.length && (
                <span className="rounded border border-[color:var(--workspace-border)] px-1.5 py-0.5 text-[10px] text-[var(--workspace-text-dim)]">
                  +{displayedRuleSummaries.length - compactRuleSummaries.length}
                </span>
              )}
            </div>
          )}
        </div>
      </>
    );
  }

  return null;
}
