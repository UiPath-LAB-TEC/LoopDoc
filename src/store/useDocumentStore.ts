import { create } from 'zustand';
import type {
  BusinessRuleRelatedTarget,
  CanonicalDocument,
  CanonicalField,
  CanonicalFieldValue,
  CanonicalFieldGroup,
  CanonicalGroupComponent,
  CanonicalIndexingState,
  CanonicalTokenReference,
  CanonicalTableCell,
  DocumentToken,
  DocumentTokenSelection,
  NormalizedBBox,
} from '@/types/canonical';
import { detectAndNormalize } from '@/lib/adapters/registry';
import { applyTableColumnNameOverrides } from '@/lib/tableColumnPreferences';
import { prepareDocumentForReview as prepareCanonicalDocumentForReview } from '@/lib/documentPreparation';
import { isReviewableTableCell } from '@/lib/reviewProfile';
import { businessRuleNeedsReview } from '@/lib/businessRules';
import { isUiPathReadOnly } from '@/lib/uipath/readOnly';
import { assembleTokenSelectionText, selectedTokensById } from '@/lib/documentTokens';
import {
  deriveGroupConfirmation,
  findFieldGroup,
  findFieldGroupRoute,
  findGroupComponent,
  findGroupComponentRoute,
  findGroupOccurrence,
  findGroupOccurrenceReviewRoute,
  groupDescendantComponents,
  allGroupReviewTargets,
  canMutateGroupComponent,
  eligibleGroupReviewTargets,
  instantiateGroupOccurrence,
  isGroupComponentReviewTarget,
  mapGroupBranch,
  reviewableGroupDescendants,
  verifyUnchangedOccurrence,
} from '@/lib/fieldGroups';
import {
  addManualIndexEntry,
  confirmIndexEntries,
  indexWarningCount,
  parsePredictedIndexCodes,
  removeIndexEntry as removeIndexEntryFromState,
  sortedFinalIndexCodes,
  verifyIndexEntry as verifyIndexEntryInState,
} from '@/lib/indexing/state';
import { useReviewPreferencesStore } from './useReviewPreferencesStore';

interface ActiveCell {
  tableId: string;
  rowIndex: number;
  colIndex: number;
}

interface BusinessRuleValidationContext {
  ruleId: string;
  targetKey: string;
}

interface TableCellPosition {
  rowIndex: number;
  colIndex: number;
}

interface TableCellMove {
  source: TableCellPosition;
  target: TableCellPosition;
}

interface ReviewFieldTarget {
  kind: 'field';
  fieldId: string;
  order: number;
}

interface ReviewIndexTarget {
  kind: 'index';
  entryId: string;
  order: number;
}

interface ReviewRuleTarget {
  kind: 'rule';
  ruleId: string;
  order: number;
}

interface ReviewCellTarget {
  kind: 'cell';
  tableId: string;
  rowIndex: number;
  colIndex: number;
  order: number;
}

interface ReviewGroupComponentTarget {
  kind: 'group-component';
  componentId: string;
  route: import('@/types/canonical').GroupContextFrame[];
  order: number;
}

type ReviewTarget = ReviewIndexTarget | ReviewRuleTarget | ReviewFieldTarget | ReviewCellTarget | ReviewGroupComponentTarget;
type ActionableBusinessRuleTarget = Extract<BusinessRuleRelatedTarget, { kind: 'field' | 'cell' }>;

interface OrderedTableCellTarget {
  tableId: string;
  rowIndex: number;
  colIndex: number;
  cell: CanonicalTableCell;
  sourceOrder: number;
}

interface DocumentStore {
  // ── Document state ──────────────────────────────────────────────────────
  document: CanonicalDocument | null;
  vendorId: string | null;
  vendorName: string | null;
  rawJson: unknown;

  // ── Media ───────────────────────────────────────────────────────────────
  /** Object URL for an uploaded image or PDF */
  mediaUrl: string | null;
  mediaType: 'image' | 'pdf' | null;
  currentPage: number;

  // ── Selection state ─────────────────────────────────────────────────────
  activeFieldId: string | null;
  activeCell: ActiveCell | null;
  activeIndexEntryId: string | null;
  activeRuleId: string | null;
  activeGroupComponentId: string | null;
  groupContext: import('@/types/canonical').GroupContextFrame[];
  activeBusinessRuleValidation: BusinessRuleValidationContext | null;
  focusRequestId: number;
  /** UI-only OCR tokens from the document object model. */
  documentTokens: DocumentToken[];
  /** UI-only OCR token selection. */
  tokenSelection: DocumentTokenSelection;

  // ── Filter state ────────────────────────────────────────────────────────
  showOnlyLowConfidence: boolean;
  /** Fields with confidence below this threshold are "needs review" */
  confidenceThreshold: number;
  /** UI-only pending group-component values, keyed by stable component ID. */
  groupComponentDrafts: Record<string, string>;

  // ── Actions ─────────────────────────────────────────────────────────────
  loadJson(raw: unknown): void;
  /** Load a pre-normalized document from an integration path. */
  loadCanonicalDocument(
    document: CanonicalDocument,
    metadata?: { vendorId?: string; vendorName?: string; rawJson?: unknown },
    options?: { indexCodes?: unknown }
  ): void;
  /** Restore a previously saved task document state (skips re-parsing) */
  loadFromTaskState(state: CanonicalDocument): void;
  /** Re-run review metadata after preference changes. */
  refreshDocumentReviewState(): void;
  setMedia(url: string, type: 'image' | 'pdf'): void;
  clearMedia(): void;

  setActiveField(fieldId: string | null): void;
  setActiveCell(cell: ActiveCell | null): void;
  setActiveIndexEntry(entryId: string | null): void;
  setActiveRule(ruleId: string | null): void;
  openGroupOccurrence(groupId: string, occurrenceId: string): void;
  openNestedGroup(groupId: string, occurrenceId: string): void;
  exitGroupContext(): void;
  setActiveGroupComponent(componentId: string | null): void;
  setActiveBusinessRuleTarget(ruleId: string, target: BusinessRuleRelatedTarget): void;
  setCurrentPage(page: number): void;
  /** Load UI-only OCR tokens for document word selection. */
  loadDocumentTokens(tokens: DocumentToken[]): void;
  /** Replace the current UI-only OCR token selection. */
  setTokenSelection(selection: DocumentTokenSelection): void;
  /** Clear the current UI-only OCR token selection. */
  clearTokenSelection(): void;

  acknowledgeBusinessRule(ruleId: string): void;
  verifyIndexEntry(entryId: string): void;
  removeIndexEntry(entryId: string): void;
  addIndexEntry(parent: string, child?: string): void;
  confirmUnverifiedIndexEntries(): void;
  verifyField(fieldId: string): void;
  /** Confirm every current field and table-cell value before final submit. */
  confirmUnverifiedReviewTargets(): void;
  updateFieldValue(fieldId: string, value: string): void;
  markFieldMissing(fieldId: string): void;
  restoreFieldOriginal(fieldId: string): void;
  verifyGroupComponent(componentId: string): void;
  verifyGroupOccurrence(occurrenceId: string): void;
  updateGroupComponentValue(componentId: string, value: string): void;
  /** Set a UI-only pending value for one group component. */
  setGroupComponentDraft(componentId: string, value: string): void;
  /** Remove a UI-only pending value for one group component. */
  clearGroupComponentDraft(componentId: string): void;
  /** Apply one pending group-component value to canonical state when it changed. */
  commitGroupComponentDraft(componentId: string): void;
  /** Apply all pending group-component values to canonical state when they changed. */
  commitAllGroupComponentDrafts(): void;
  markGroupComponentMissing(componentId: string): void;
  restoreGroupComponentOriginal(componentId: string): void;
  updateGroupComponentAttribution(componentId: string, value: string, bboxes: NormalizedBBox[], attribution: CanonicalTokenReference[]): void;
  addGroupOccurrence(groupId: string): string | null;
  deleteGroupOccurrence(groupId: string, occurrenceId: string): void;
  renameTableColumn(tableId: string, columnId: string, name: string): void;
  verifyTableCell(tableId: string, rowIndex: number, colIndex: number): void;
  verifyTableRow(tableId: string, rowIndex: number): void;
  updateTableCellValue(tableId: string, rowIndex: number, colIndex: number, value: string): void;
  /** Replace a field value and its bbox attribution from selected document words. */
  updateFieldAttribution(
    fieldId: string,
    value: string,
    bboxes: NormalizedBBox[],
    attribution?: CanonicalTokenReference[]
  ): void;
  /** Replace a table-cell value and its bbox attribution from selected document words. */
  updateTableCellAttribution(
    tableId: string,
    rowIndex: number,
    colIndex: number,
    value: string,
    bboxes: NormalizedBBox[],
    attribution?: CanonicalTokenReference[]
  ): void;
  /** Apply the selected OCR tokens to the active field or table cell. */
  applyTokenSelectionToActiveTarget(): boolean;
  markTableCellMissing(tableId: string, rowIndex: number, colIndex: number): void;
  restoreTableCellOriginal(tableId: string, rowIndex: number, colIndex: number): void;
  moveTableCells(tableId: string, moves: TableCellMove[]): void;

  setShowOnlyLowConfidence(v: boolean): void;
  setConfidenceThreshold(v: number): void;

  addTableRow(tableId: string): void;
  deleteTableRow(tableId: string, rowIndex: number): void;

  /** Advance active selection to the next unverified field or table cell */
  advanceToNextReviewTarget(): void;
  /** Move active selection to the previous unverified field or table cell */
  advanceToPrevReviewTarget(): void;
  /** Advance activeFieldId to the next unverified / low-confidence field */
  advanceToNextField(): void;
  /** Move activeFieldId to the previous unverified / low-confidence field */
  advanceToPrevField(): void;

  /** Export the current document state back to a (vendor-neutral) JSON */
  exportCanonicalJson(): string;

  /** Build a clean validated output suitable for downstream consumption */
  buildValidatedOutput(): string;

  reset(): void;
}

function tableCellHasPayload(cell: CanonicalTableCell | undefined): boolean {
  if (!cell) return false;
  return Boolean(
    (cell.value && cell.value.trim().length > 0) ||
      (cell.displayValue && cell.displayValue.trim().length > 0) ||
      cell.bboxes.length > 0 ||
      cell.isMissing ||
      cell.verified ||
      cell.confidence >= 0
  );
}

function emptyTableCell(columnId: string): CanonicalTableCell {
  return {
    columnId,
    value: null,
    displayValue: null,
    confidence: -1,
    verified: false,
    isMissing: false,
    bboxes: [],
  };
}

function tableCellPositionKey(position: TableCellPosition): string {
  return `${position.rowIndex}:${position.colIndex}`;
}

function businessRuleTargetKey(target: BusinessRuleRelatedTarget): string {
  if (target.kind === 'field') return `field:${target.fieldId}`;
  if (target.kind === 'cell') return `cell:${target.tableId}:${target.rowIndex}:${target.colIndex}`;
  return `table:${target.tableId}`;
}

function isActionableBusinessRuleTarget(
  target: BusinessRuleRelatedTarget
): target is ActionableBusinessRuleTarget {
  return target.kind === 'field' || target.kind === 'cell';
}

function targetExists(document: CanonicalDocument, target: BusinessRuleRelatedTarget): boolean {
  if (target.kind === 'field') {
    return document.fields.some((item) => item.id === target.fieldId);
  }

  if (target.kind === 'cell') {
    return Boolean(
      document.tables
        .find((table) => table.id === target.tableId)
        ?.rows[target.rowIndex]?.cells[target.colIndex]
    );
  }

  return false;
}

function uniqueActionableBusinessRuleTargets(
  document: CanonicalDocument,
  targets: BusinessRuleRelatedTarget[]
): ActionableBusinessRuleTarget[] {
  const seen = new Set<string>();

  return targets.filter(
    (target): target is ActionableBusinessRuleTarget => {
      if (!isActionableBusinessRuleTarget(target) || !targetExists(document, target)) return false;

      const key = businessRuleTargetKey(target);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }
  );
}

function firstReviewableCellInTargetRow(
  document: CanonicalDocument,
  target: Extract<BusinessRuleRelatedTarget, { kind: 'cell' }>
): ActiveCell {
  const table = document.tables.find((item) => item.id === target.tableId);
  const row = table?.rows[target.rowIndex];
  if (!table || !row) return target;

  const targetCell = row.cells[target.colIndex];
  if (targetCell && !targetCell.verified) return target;

  const firstUnverified = row.cells.findIndex(
    (cell, colIndex) =>
      isReviewableTableCell(document, table.id, colIndex) &&
      !cell.verified &&
      tableCellHasPayload(cell)
  );
  if (firstUnverified >= 0) {
    return { tableId: target.tableId, rowIndex: target.rowIndex, colIndex: firstUnverified };
  }

  const firstReviewable = row.cells.findIndex((_, colIndex) =>
    isReviewableTableCell(document, table.id, colIndex)
  );
  return {
    tableId: target.tableId,
    rowIndex: target.rowIndex,
    colIndex: firstReviewable >= 0 ? firstReviewable : target.colIndex,
  };
}

function selectionForBusinessRuleTarget(
  document: CanonicalDocument,
  ruleId: string,
  target: BusinessRuleRelatedTarget
) {
  const context = {
    ruleId,
    targetKey: businessRuleTargetKey(target),
  };

  if (target.kind === 'field') {
    return {
      activeRuleId: null,
      activeFieldId: target.fieldId,
      activeCell: null,
      activeIndexEntryId: null,
      activeGroupComponentId: null,
      groupContext: [],
      activeBusinessRuleValidation: context,
    };
  }

  if (target.kind === 'cell') {
    const popupMode = useReviewPreferencesStore.getState().rowGroupPopupMode;
    const activeCell =
      popupMode === 'all-off' ? firstReviewableCellInTargetRow(document, target) : target;

    return {
      activeRuleId: null,
      activeFieldId: null,
      activeCell,
      activeIndexEntryId: null,
      activeGroupComponentId: null,
      groupContext: [],
      activeBusinessRuleValidation: context,
    };
  }

  return {
    activeRuleId: ruleId,
    activeFieldId: null,
    activeCell: null,
    activeIndexEntryId: null,
    activeBusinessRuleValidation: null,
  };
}

function nextBusinessRuleTarget(
  document: CanonicalDocument,
  context: BusinessRuleValidationContext,
  direction: 1 | -1
): BusinessRuleRelatedTarget | null {
  const rule = document.businessRules?.find((item) => item.id === context.ruleId);
  if (!rule) return null;

  const targets = businessRuleReviewTargets(document, rule.relatedTargets);
  if (targets.length === 0) return null;

  const currentIndex = targets.findIndex(
    (target) => businessRuleTargetKey(target) === context.targetKey
  );
  if (currentIndex < 0) {
    return direction > 0 ? targets[0] : targets[targets.length - 1];
  }

  const ordered =
    direction > 0
      ? targets.slice(currentIndex + 1)
      : targets.slice(0, currentIndex).reverse();

  return ordered[0] ?? null;
}

/** Compares optional bboxes by document reading order, placing unpositioned items last. */
function compareSpatialBboxes(
  aBbox: NormalizedBBox | undefined,
  bBbox: NormalizedBBox | undefined,
  aFallbackOrder: number,
  bFallbackOrder: number
): number {
  if (!aBbox && !bBbox) return aFallbackOrder - bFallbackOrder;
  if (!aBbox) return 1;
  if (!bBbox) return -1;
  if (aBbox.page !== bBbox.page) return aBbox.page - bBbox.page;
  if (aBbox.y !== bBbox.y) return aBbox.y - bBbox.y;
  if (aBbox.x !== bBbox.x) return aBbox.x - bBbox.x;
  return aFallbackOrder - bFallbackOrder;
}

/** Returns true when a field has a reviewer-visible value. */
function fieldHasReviewValue(field: CanonicalField): boolean {
  return Boolean(
    field.value?.trim() ||
      field.displayValue?.trim() ||
      field.values.some((value) => value.value?.trim() || value.displayValue?.trim())
  );
}

/** Orders unreferenced fields so values needing attribution come before missing fields. */
function compareUnreferencedFieldPriority(
  a: CanonicalField,
  b: CanonicalField,
  aFallbackOrder: number,
  bFallbackOrder: number
): number {
  if (fieldHasReviewValue(a) && !fieldHasReviewValue(b)) return -1;
  if (!fieldHasReviewValue(a) && fieldHasReviewValue(b)) return 1;
  return aFallbackOrder - bFallbackOrder;
}

/** Returns fields sorted by document position, then by no-reference review priority. */
function spatialFieldOrder(fields: CanonicalField[]): CanonicalField[] {
  return fields
    .map((field, index) => ({ field, index }))
    .sort((a, b) => {
      const aBbox = a.field.bboxes[0];
      const bBbox = b.field.bboxes[0];
      if (!aBbox && !bBbox) {
        return compareUnreferencedFieldPriority(a.field, b.field, a.index, b.index);
      }
      return compareSpatialBboxes(aBbox, bBbox, a.index, b.index);
    })
    .map(({ field }) => field);
}

function tableCellOrder(document: CanonicalDocument): OrderedTableCellTarget[] {
  const cells: OrderedTableCellTarget[] = [];
  let sourceOrder = 0;

  document.tables.forEach((table) => {
    table.rows.forEach((row, rowIndex) => {
      row.cells.forEach((cell, colIndex) => {
        if (isReviewableTableCell(document, table.id, colIndex)) {
          cells.push({
            tableId: table.id,
            rowIndex,
            colIndex,
            cell,
            sourceOrder,
          });
        }
        sourceOrder += 1;
      });
    });
  });

  return cells;
}

function spatialTableCellOrder(document: CanonicalDocument): OrderedTableCellTarget[] {
  return tableCellOrder(document).sort((a, b) =>
    compareSpatialBboxes(a.cell.bboxes[0], b.cell.bboxes[0], a.sourceOrder, b.sourceOrder)
  );
}

function businessRuleTargetBbox(
  document: CanonicalDocument,
  target: ActionableBusinessRuleTarget
): NormalizedBBox | undefined {
  if (target.kind === 'field') {
    return document.fields.find((field) => field.id === target.fieldId)?.bboxes[0];
  }

  return document.tables
    .find((table) => table.id === target.tableId)
    ?.rows[target.rowIndex]?.cells[target.colIndex]?.bboxes[0];
}

function spatialBusinessRuleTargetOrder(
  document: CanonicalDocument,
  targets: ActionableBusinessRuleTarget[]
): ActionableBusinessRuleTarget[] {
  return targets
    .map((target, index) => ({ target, index }))
    .sort((a, b) =>
      compareSpatialBboxes(
        businessRuleTargetBbox(document, a.target),
        businessRuleTargetBbox(document, b.target),
        a.index,
        b.index
      )
    )
    .map(({ target }) => target);
}

function businessRuleReviewTargets(
  document: CanonicalDocument,
  targets: BusinessRuleRelatedTarget[]
): ActionableBusinessRuleTarget[] {
  const actionableTargets = uniqueActionableBusinessRuleTargets(document, targets);
  const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
  return spatialOrder ? spatialBusinessRuleTargetOrder(document, actionableTargets) : actionableTargets;
}

/** Builds every scalar, group, and table review target in one stable coordinate system. */
function reviewTargetCatalog(
  document: CanonicalDocument,
  spatialOrder: boolean
): ReviewTarget[] {
  const targets: ReviewTarget[] = [];

  document.businessRules?.forEach((rule, index) => {
    targets.push({ kind: 'rule', ruleId: rule.id, order: index });
  });

  const indexEntries = [...(document.indexing?.entries ?? [])].sort((a, b) => {
    const aCode = a.code.toLowerCase();
    const bCode = b.code.toLowerCase();
    if (aCode < bCode) return -1;
    if (aCode > bCode) return 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const ruleCount = document.businessRules?.length ?? 0;
  indexEntries.forEach((entry, index) => {
    targets.push({ kind: 'index', entryId: entry.id, order: ruleCount + index });
  });
  const orderedFields = spatialOrder ? spatialFieldOrder(document.fields) : document.fields;
  orderedFields.forEach((field, index) => {
    targets.push({ kind: 'field', fieldId: field.id, order: ruleCount + indexEntries.length + index });
  });

  const allGroupTargets = allGroupReviewTargets(document, { spatialOrder });
  allGroupTargets.forEach((target) => {
    targets.push({ ...target, order: ruleCount + indexEntries.length + orderedFields.length + target.order });
  });

  const orderedCells = spatialOrder ? spatialTableCellOrder(document) : tableCellOrder(document);
  orderedCells.forEach(({ tableId, rowIndex, colIndex, cell }, index) => {
    targets.push({
      kind: 'cell',
      tableId,
      rowIndex,
      colIndex,
      order: ruleCount + indexEntries.length + orderedFields.length + allGroupTargets.length + index,
    });
  });

  return targets.sort((a, b) => a.order - b.order);
}

/** Filters the shared target catalog to the current actionable review queue. */
function buildReviewQueue(
  document: CanonicalDocument,
  spatialOrder: boolean,
  lowConfidenceOnly = useDocumentStore.getState().showOnlyLowConfidence,
  confidenceThreshold = useDocumentStore.getState().confidenceThreshold
): ReviewTarget[] {
  const eligibleGroupIds = new Set(eligibleGroupReviewTargets(
    document,
    allGroupReviewTargets(document, { spatialOrder }),
    { spatialOrder, lowConfidenceOnly, thresholds: groupThresholds(confidenceThreshold) }
  ).map((target) => target.componentId));

  return reviewTargetCatalog(document, spatialOrder).filter((target) => {
    if (target.kind === 'rule') {
      return Boolean(document.businessRules?.find((rule) => rule.id === target.ruleId && businessRuleNeedsReview(rule)));
    }
    if (target.kind === 'index') {
      return !document.indexing?.entries.find((entry) => entry.id === target.entryId)?.verified;
    }
    if (target.kind === 'field') return !document.fields.find((field) => field.id === target.fieldId)?.verified;
    if (target.kind === 'group-component') return eligibleGroupIds.has(target.componentId);
    return !document.tables.find((table) => table.id === target.tableId)
      ?.rows[target.rowIndex]?.cells[target.colIndex]?.verified;
  });
}

/** Uses persisted review preferences, retaining the legacy store value as a fallback. */
function groupThresholds(fallbackHigh: number) {
  const thresholds = useReviewPreferencesStore.getState().confidenceThresholds;
  return thresholds ?? { veryLow: 0.5, low: 0.75, high: fallbackHigh };
}

function activeTargetOrder(
  document: CanonicalDocument,
  activeRuleId: string | null,
  activeFieldId: string | null,
  activeCell: ActiveCell | null,
  activeIndexEntryId: string | null,
  activeGroupComponentId: string | null,
  spatialOrder: boolean
): number | null {
  const activeTarget = reviewTargetCatalog(document, spatialOrder).find((target) =>
    (target.kind === 'index' && target.entryId === activeIndexEntryId) ||
    (target.kind === 'rule' && target.ruleId === activeRuleId) ||
    (target.kind === 'field' && target.fieldId === activeFieldId) ||
    (target.kind === 'group-component' && target.componentId === activeGroupComponentId) ||
    (target.kind === 'cell' && activeCell !== null && target.tableId === activeCell.tableId &&
      target.rowIndex === activeCell.rowIndex && target.colIndex === activeCell.colIndex)
  );
  return activeTarget?.order ?? null;
}

function nextReviewTarget(
  document: CanonicalDocument,
  activeRuleId: string | null,
  activeFieldId: string | null,
  activeCell: ActiveCell | null,
  activeIndexEntryId: string | null,
  activeGroupComponentId: string | null,
  lowConfidenceOnly: boolean,
  confidenceThreshold: number
): ReviewTarget | null {
  const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
  const queue = buildReviewQueue(document, spatialOrder, lowConfidenceOnly, confidenceThreshold);
  if (queue.length === 0) return null;

  const currentOrder = activeTargetOrder(document, activeRuleId, activeFieldId, activeCell, activeIndexEntryId, activeGroupComponentId, spatialOrder);
  if (currentOrder === null) return queue[0];

  return queue.find((target) => target.order > currentOrder) ?? queue[0];
}

function prevReviewTarget(
  document: CanonicalDocument,
  activeRuleId: string | null,
  activeFieldId: string | null,
  activeCell: ActiveCell | null,
  activeIndexEntryId: string | null,
  activeGroupComponentId: string | null,
  lowConfidenceOnly: boolean,
  confidenceThreshold: number
): ReviewTarget | null {
  const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
  const queue = buildReviewQueue(document, spatialOrder, lowConfidenceOnly, confidenceThreshold);
  if (queue.length === 0) return null;

  const currentOrder = activeTargetOrder(document, activeRuleId, activeFieldId, activeCell, activeIndexEntryId, activeGroupComponentId, spatialOrder);
  if (currentOrder === null) return queue[queue.length - 1];

  return [...queue].reverse().find((target) => target.order < currentOrder) ?? queue[queue.length - 1];
}

function selectionForReviewTarget(document: CanonicalDocument, target: ReviewTarget | null) {
  if (!target) {
    return {
      activeRuleId: null,
      activeFieldId: null,
      activeCell: null,
      activeIndexEntryId: null,
      activeGroupComponentId: null,
      groupContext: [],
      activeBusinessRuleValidation: null,
    };
  }

  if (target.kind === 'index') {
    return {
      activeRuleId: null,
      activeFieldId: null,
      activeCell: null,
      activeIndexEntryId: target.entryId,
      activeGroupComponentId: null,
      groupContext: [],
      activeBusinessRuleValidation: null,
    };
  }

  if (target.kind === 'rule') {
    const rule = document.businessRules?.find((item) => item.id === target.ruleId);
    const firstRuleTarget = rule
      ? businessRuleReviewTargets(document, rule.relatedTargets)[0]
      : null;

    if (firstRuleTarget) {
      return selectionForBusinessRuleTarget(document, target.ruleId, firstRuleTarget);
    }

    return {
      activeRuleId: target.ruleId,
      activeFieldId: null,
      activeCell: null,
      activeIndexEntryId: null,
      activeGroupComponentId: null,
      groupContext: [],
      activeBusinessRuleValidation: null,
    };
  }

  if (target.kind === 'field') {
    return {
      activeRuleId: null,
      activeFieldId: target.fieldId,
      activeCell: null,
      activeIndexEntryId: null,
      activeGroupComponentId: null,
      groupContext: [],
      activeBusinessRuleValidation: null,
    };
  }

  if (target.kind === 'group-component') {
    return {
      activeRuleId: null,
      activeFieldId: null,
      activeCell: null,
      activeIndexEntryId: null,
      activeBusinessRuleValidation: null,
      activeGroupComponentId: target.componentId,
      groupContext: target.route,
    };
  }

  return {
    activeRuleId: null,
    activeFieldId: null,
    activeIndexEntryId: null,
    activeCell: {
      tableId: target.tableId,
      rowIndex: target.rowIndex,
      colIndex: target.colIndex,
    },
    activeBusinessRuleValidation: null,
    activeGroupComponentId: null,
    groupContext: [],
  };
}

function prepareDocumentForReview(document: CanonicalDocument): CanonicalDocument {
  return prepareCanonicalDocumentForReview(document, {
    autoConfirmPassedRuleValues:
      useReviewPreferencesStore.getState().autoConfirmPassedRuleValues,
  });
}

function documentWithIndexing(
  document: CanonicalDocument,
  options?: { indexCodes?: unknown }
): CanonicalDocument {
  if (!options || !Object.hasOwn(options, 'indexCodes')) return document;
  const indexing = parsePredictedIndexCodes(options.indexCodes);
  if (indexing) return { ...document, indexing };

  const nextDocument = { ...document };
  delete nextDocument.indexing;
  return nextDocument;
}

function canMutateReviewState(): boolean {
  return !isUiPathReadOnly();
}

function confirmFieldCurrentValue(field: CanonicalField): CanonicalField {
  const nextField: CanonicalField = {
    ...field,
    verified: true,
    values: field.values.map((value) => ({ ...value, verified: true })),
  };
  delete nextField.autoVerifiedByBusinessRule;
  delete nextField.autoVerifiedRuleIds;
  return nextField;
}

function confirmTableCellCurrentValue(cell: CanonicalTableCell): CanonicalTableCell {
  const nextCell = { ...cell, verified: true };
  delete nextCell.autoVerifiedByBusinessRule;
  delete nextCell.autoVerifiedRuleIds;
  return nextCell;
}

function nextDocumentIndexing(
  document: CanonicalDocument,
  update: (indexing: CanonicalIndexingState) => CanonicalIndexingState
): CanonicalDocument {
  if (!document.indexing) return document;
  return { ...document, indexing: update(document.indexing) };
}

function emptyTokenSelection(): DocumentTokenSelection {
  return { tokenIds: [], page: null };
}

function cloneBbox(bbox: NormalizedBBox): NormalizedBBox {
  return { ...bbox };
}

function cloneBboxes(bboxes: NormalizedBBox[]): NormalizedBBox[] {
  return bboxes.map(cloneBbox);
}

function cloneTokenSelection(selection: DocumentTokenSelection): DocumentTokenSelection {
  const nextSelection: DocumentTokenSelection = {
    tokenIds: [...selection.tokenIds],
    page: selection.page,
  };
  if (selection.bbox) nextSelection.bbox = cloneBbox(selection.bbox);
  return nextSelection;
}

function selectedRegion(selection: DocumentTokenSelection): NormalizedBBox | null {
  const bbox = selection.bbox;
  return bbox && bbox.w > 0 && bbox.h > 0 ? bbox : null;
}

function currentTargetValue(target: CanonicalField | CanonicalTableCell): string {
  return target.value ?? target.displayValue ?? '';
}

function shouldKeepCurrentTargetValue(
  target: CanonicalField | CanonicalTableCell,
  hasDrawnRegion: boolean
): boolean {
  const currentValue = currentTargetValue(target);
  if (!hasDrawnRegion || currentValue.trim().length === 0) return false;
  if (target.originalIsMissing) return true;
  if (target.originalValue === undefined) return false;
  return currentValue !== (target.originalValue ?? target.originalDisplayValue ?? '');
}

function attributionValue(
  target: CanonicalField | CanonicalTableCell,
  selectedText: string,
  hasDrawnRegion: boolean
): string {
  const currentValue = currentTargetValue(target);
  if (shouldKeepCurrentTargetValue(target, hasDrawnRegion)) return currentValue;
  return selectedText.trim() || currentValue;
}

/** Converts selected OCR tokens into the exact UiPath reference geometry. */
function tokenReferences(tokens: DocumentToken[]): CanonicalTokenReference[] | null {
  const references = tokens.map((token) => {
    if (
      token.sourcePageWidth === undefined || token.sourcePageHeight === undefined ||
      token.textLength === undefined || !token.sourceBoxes
    ) return null;
    return {
      page: token.page,
      pageWidth: token.sourcePageWidth,
      pageHeight: token.sourcePageHeight,
      textStartIndex: token.indexInText,
      textLength: token.textLength,
      boxes: token.sourceBoxes.map((box) => [...box]),
    };
  });
  return references.some((reference) => !reference) ? null : references as CanonicalTokenReference[];
}

function attributionFieldValue(
  value: string,
  bboxes: NormalizedBBox[],
  current?: CanonicalFieldValue
): CanonicalFieldValue {
  return {
    ...(current ?? {
      confidence: 1,
      verified: false,
      value,
      displayValue: value,
      bboxes: [],
    }),
    value,
    displayValue: value,
    confidence: 1,
    verified: false,
    bboxes: cloneBboxes(bboxes),
  };
}

function fieldWithAttribution(
  field: CanonicalField,
  value: string,
  bboxes: NormalizedBBox[],
  attribution?: CanonicalTokenReference[]
): CanonicalField {
  const nextField: CanonicalField = {
    ...field,
    value,
    displayValue: value,
    confidence: 1,
    verified: false,
    isMissing: false,
    bboxes: cloneBboxes(bboxes),
    sourceState: {
      mutation: 'attribution',
      ...(attribution ? {
        attribution: attribution.map((reference) => ({
          ...reference,
          boxes: reference.boxes.map((box) => [...box]),
        })),
      } : {}),
    },
    values:
      field.values.length > 0
        ? [
            attributionFieldValue(value, bboxes, field.values[0]),
            ...field.values.slice(1).map((fieldValue) => ({
              ...fieldValue,
              verified: false,
            })),
          ]
        : [attributionFieldValue(value, bboxes)],
  };
  delete nextField.autoVerifiedByBusinessRule;
  delete nextField.autoVerifiedRuleIds;
  return nextField;
}

function cellWithAttribution(
  cell: CanonicalTableCell,
  value: string,
  bboxes: NormalizedBBox[],
  attribution?: CanonicalTokenReference[]
): CanonicalTableCell {
  const nextCell: CanonicalTableCell = {
    ...cell,
    value,
    displayValue: value,
    confidence: 1,
    verified: false,
    isMissing: false,
    bboxes: cloneBboxes(bboxes),
    sourceState: {
      mutation: 'attribution',
      ...(attribution ? {
        attribution: attribution.map((reference) => ({
          ...reference,
          boxes: reference.boxes.map((box) => [...box]),
        })),
      } : {}),
    },
  };
  delete nextCell.autoVerifiedByBusinessRule;
  delete nextCell.autoVerifiedRuleIds;
  return nextCell;
}

/** Updates one group leaf and derives confirmation only for its top-level branch. */
function updateGroupLeaf(
  document: CanonicalDocument,
  componentId: string,
  update: (component: CanonicalGroupComponent) => CanonicalGroupComponent
): CanonicalDocument {
  const component = findGroupComponent(document, componentId);
  if (!component || !canMutateGroupComponent(document, componentId)) return document;
  return mapGroupBranch(document, { componentId }, (node) =>
    node.kind === 'component' ? update(node) : node
  );
}

/** Determines whether a group structure can change through every containing route frame. */
function canMutateGroupStructure(document: CanonicalDocument, groupId: string): boolean {
  const group = findFieldGroup(document, groupId);
  if (!group || group.valuesCollection?.canMutate === false) return false;
  const route = findFieldGroupRoute(document, groupId);
  if (!route) return false;
  const ancestors = route.filter((frame) => frame.groupId !== groupId);
  return ancestors.every((frame) => {
    const ancestorGroup = findFieldGroup(document, frame.groupId);
    const ancestorOccurrence = findGroupOccurrence(document, frame.occurrenceId);
    return ancestorGroup?.valuesCollection?.canMutate !== false &&
      ancestorOccurrence?.componentsCollection?.canMutate !== false;
  });
}

function groupComponentWithValue(component: CanonicalGroupComponent, value: string): CanonicalGroupComponent {
  const retainsAttribution = component.mutation === 'attribution';
  const nextComponent: CanonicalGroupComponent = {
    ...component,
    value,
    displayValue: value,
    verified: false,
    isMissing: value.trim().length === 0 ? component.isMissing : false,
    mutation: retainsAttribution ? 'attribution' : 'value',
    values: component.values.length
      ? [{ ...component.values[0], value, displayValue: value, verified: false }, ...component.values.slice(1)]
      : [{ value, displayValue: value, confidence: 1, verified: false, bboxes: [] }],
  };
  if (!retainsAttribution) delete nextComponent.attribution;
  return nextComponent;
}

/** Chooses an occurrence's visible immediate leaf or a complete route to an eligible descendant. */
function occurrenceOpening(
  document: CanonicalDocument,
  groupId: string,
  occurrence: import('@/types/canonical').CanonicalGroupOccurrence,
  lowConfidenceOnly: boolean,
  confidenceThreshold: number,
) {
  const group = findFieldGroup(document, groupId);
  if (!group) return null;
  const filter = { lowConfidenceOnly, thresholds: groupThresholds(confidenceThreshold) };
  const immediate = occurrence.children.find((child): child is CanonicalGroupComponent =>
    child.kind === 'component' &&
      canMutateGroupComponent(document, child.id) &&
      isGroupComponentReviewTarget(child, filter)
  );
  if (immediate) return {
    componentId: immediate.id,
    route: findGroupComponentRoute(document, immediate.id) ?? [{ groupId, occurrenceId: occurrence.id, returnComponentId: null }],
  };
  const descendant = reviewableGroupDescendants(group, occurrence).find((component) =>
    canMutateGroupComponent(document, component.id) && isGroupComponentReviewTarget(component, filter)
  );
  return descendant ? {
    componentId: descendant.id,
    route: findGroupComponentRoute(document, descendant.id) ?? [{ groupId, occurrenceId: occurrence.id, returnComponentId: null }],
  } : null;
}

/** Retains explicit nested-group return targets when an inferred route is refreshed. */
function mergeGroupContextRoute(
  route: import('@/types/canonical').GroupContextFrame[],
  groupContext: import('@/types/canonical').GroupContextFrame[]
) {
  return route.map((frame) => {
    const existingFrame = groupContext.find((current) =>
      current.groupId === frame.groupId && current.occurrenceId === frame.occurrenceId
    );
    return existingFrame ? { ...frame, returnComponentId: existingFrame.returnComponentId } : { ...frame };
  });
}

/** Confirms every route-mutable group leaf recursively for the final submit path. */
function confirmGroupDescendants(
  document: CanonicalDocument,
  group: CanonicalFieldGroup
): CanonicalFieldGroup {
  return deriveGroupConfirmation({
    ...group,
    occurrences: group.occurrences.map((occurrence) => ({
      ...occurrence,
      children: occurrence.children.map((child) => child.kind === 'component'
        ? !canMutateGroupComponent(document, child.id) ? child : {
            ...child,
            verified: true,
            values: child.values.map((value, index) => index === 0 ? { ...value, verified: true } : value),
          }
        : confirmGroupDescendants(document, child)),
    })),
  });
}

export const useDocumentStore = create<DocumentStore>((set, get) => {
  /** Commits draft values directly to their group branches without dispatching store actions. */
  function commitGroupComponentDrafts(componentIds?: string[]) {
    if (!canMutateReviewState()) {
      set((state) => {
        if (Object.keys(state.groupComponentDrafts).length === 0) return state;
        return { groupComponentDrafts: {} };
      });
      return;
    }

    set((state) => {
      const draftIds = componentIds ?? Object.keys(state.groupComponentDrafts);
      if (draftIds.length === 0) return state;

      let document = state.document;
      const groupComponentDrafts = { ...state.groupComponentDrafts };

      draftIds.forEach((componentId) => {
        const draft = groupComponentDrafts[componentId];
        if (draft === undefined) return;
        delete groupComponentDrafts[componentId];

        const component = document && findGroupComponent(document, componentId);
        if (document && component && canMutateGroupComponent(document, componentId) && draft !== (component.value ?? '')) {
          document = updateGroupLeaf(document, componentId, (current) =>
            groupComponentWithValue(current, draft)
          );
        }
      });

      return { document, groupComponentDrafts };
    });
  }

  return {
  document: null,
  vendorId: null,
  vendorName: null,
  rawJson: null,
  mediaUrl: null,
  mediaType: null,
  currentPage: 0,
  activeFieldId: null,
  activeCell: null,
  activeIndexEntryId: null,
  activeRuleId: null,
  activeGroupComponentId: null,
  groupContext: [],
  activeBusinessRuleValidation: null,
  focusRequestId: 0,
  documentTokens: [],
  tokenSelection: emptyTokenSelection(),
  showOnlyLowConfidence: false,
  confidenceThreshold: 0.9,
  groupComponentDrafts: {},

  loadJson(raw) {
    const { vendorId, vendorName, document } = detectAndNormalize(raw);
    const options = raw !== null && typeof raw === 'object' && Object.hasOwn(raw, 'indexCodes')
      ? { indexCodes: (raw as { indexCodes?: unknown }).indexCodes }
      : undefined;
    get().loadCanonicalDocument(document, { vendorId, vendorName, rawJson: raw }, options);
  },

  loadCanonicalDocument(document, metadata, options) {
    commitGroupComponentDrafts();
    const columnNames = useReviewPreferencesStore.getState().tableColumnNames;
    const nextDocument = prepareDocumentForReview(
      documentWithIndexing(applyTableColumnNameOverrides(document, columnNames), options)
    );
    const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
    const firstTarget = buildReviewQueue(nextDocument, spatialOrder)[0] ?? null;
    set((state) => ({
      rawJson: metadata?.rawJson ?? null,
      vendorId: metadata?.vendorId ?? null,
      vendorName: metadata?.vendorName ?? null,
      document: nextDocument,
      ...selectionForReviewTarget(nextDocument, firstTarget),
      focusRequestId: firstTarget && firstTarget.kind !== 'index' ? state.focusRequestId + 1 : state.focusRequestId,
      currentPage: 0,
      documentTokens: [],
      tokenSelection: emptyTokenSelection(),
      groupComponentDrafts: {},
    }));
  },

  loadFromTaskState(state) {
    commitGroupComponentDrafts();
    const columnNames = useReviewPreferencesStore.getState().tableColumnNames;
    const nextDocument = prepareDocumentForReview(
      documentWithIndexing(applyTableColumnNameOverrides(state, columnNames))
    );
    const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
    const firstTarget = buildReviewQueue(nextDocument, spatialOrder)[0] ?? null;
    set((currentState) => ({
      document: nextDocument,
      ...selectionForReviewTarget(nextDocument, firstTarget),
      focusRequestId: firstTarget && firstTarget.kind !== 'index'
        ? currentState.focusRequestId + 1
        : currentState.focusRequestId,
      currentPage: 0,
      documentTokens: [],
      tokenSelection: emptyTokenSelection(),
      groupComponentDrafts: {},
    }));
  },

  refreshDocumentReviewState() {
    set((state) => {
      if (!state.document) return state;
      const columnNames = useReviewPreferencesStore.getState().tableColumnNames;
      return {
        document: prepareDocumentForReview(
          applyTableColumnNameOverrides(state.document, columnNames)
        ),
      };
    });
  },

  setMedia(url, type) {
    set({ mediaUrl: url, mediaType: type });
  },

  clearMedia() {
    const { mediaUrl } = get();
    if (mediaUrl?.startsWith('blob:')) URL.revokeObjectURL(mediaUrl);
    set({ mediaUrl: null, mediaType: null });
  },

  setActiveField(fieldId) {
    commitGroupComponentDrafts();
    set((state) => ({
      activeFieldId: fieldId,
      activeCell: null,
      activeIndexEntryId: null,
      activeRuleId: null,
      activeBusinessRuleValidation: null,
      activeGroupComponentId: null,
      groupContext: [],
      focusRequestId: fieldId ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  setActiveCell(cell) {
    commitGroupComponentDrafts();
    set((state) => ({
      activeCell: cell,
      activeFieldId: null,
      activeIndexEntryId: null,
      activeRuleId: null,
      activeBusinessRuleValidation: null,
      activeGroupComponentId: null,
      groupContext: [],
      focusRequestId: cell ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  setActiveIndexEntry(entryId) {
    commitGroupComponentDrafts();
    if (entryId && !get().document?.indexing?.entries.some((entry) => entry.id === entryId)) return;
    set({
      activeIndexEntryId: entryId,
      activeFieldId: null,
      activeCell: null,
      activeRuleId: null,
      activeGroupComponentId: null,
      groupContext: [],
      activeBusinessRuleValidation: null,
    });
  },

  setActiveRule(ruleId) {
    commitGroupComponentDrafts();
    set((state) => ({
      activeRuleId: ruleId,
      activeFieldId: null,
      activeCell: null,
      activeIndexEntryId: null,
      activeBusinessRuleValidation: null,
      activeGroupComponentId: null,
      groupContext: [],
      focusRequestId: ruleId ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  openGroupOccurrence(groupId, occurrenceId) {
    commitGroupComponentDrafts();
    const document = get().document;
    const group = document && findFieldGroup(document, groupId);
    const occurrence = document && findGroupOccurrence(document, occurrenceId);
    if (!group || !occurrence || occurrence.groupId !== groupId) return;
    const opening = occurrenceOpening(document, groupId, occurrence, get().showOnlyLowConfidence, get().confidenceThreshold);
    set((state) => ({
      activeFieldId: null, activeCell: null, activeIndexEntryId: null, activeRuleId: null, activeBusinessRuleValidation: null,
      activeGroupComponentId: opening?.componentId ?? null,
      groupContext: opening?.route ?? [{ groupId, occurrenceId, returnComponentId: null }],
      focusRequestId: state.focusRequestId + 1,
    }));
  },

  openNestedGroup(groupId, occurrenceId) {
    commitGroupComponentDrafts();
    const document = get().document;
    const group = document && findFieldGroup(document, groupId);
    const occurrence = document && findGroupOccurrence(document, occurrenceId);
    if (!group || !occurrence || occurrence.groupId !== groupId) return;
    const opening = occurrenceOpening(document, groupId, occurrence, get().showOnlyLowConfidence, get().confidenceThreshold);
    set((state) => {
      const activeGroupComponentId = state.activeGroupComponentId &&
        findGroupComponent(document, state.activeGroupComponentId)
        ? state.activeGroupComponentId
        : null;
      const currentFrame = state.groupContext.at(-1);
      const currentOccurrence = currentFrame && findGroupOccurrence(document, currentFrame.occurrenceId);
      const returnComponentId = activeGroupComponentId && currentOccurrence?.children.some(
        (child) => child.kind === 'group' && child.id === groupId
      )
        ? activeGroupComponentId
        : null;
      const route = mergeGroupContextRoute(opening?.route ?? [
        ...state.groupContext,
        { groupId, occurrenceId, returnComponentId: null },
      ], state.groupContext);
      const targetIndex = route.findIndex((frame) =>
        frame.groupId === groupId && frame.occurrenceId === occurrenceId
      );
      if (returnComponentId && targetIndex >= 0) {
        route[targetIndex] = { ...route[targetIndex], returnComponentId };
      }
      return {
        activeFieldId: null, activeCell: null, activeIndexEntryId: null, activeRuleId: null, activeBusinessRuleValidation: null,
        activeGroupComponentId: opening?.componentId ?? null,
        groupContext: route,
        focusRequestId: state.focusRequestId + 1,
      };
    });
  },

  exitGroupContext() {
    commitGroupComponentDrafts();
    set((state) => {
      const frame = state.groupContext.at(-1);
      if (!frame) return state;
      const groupContext = state.groupContext.slice(0, -1);
      const parentFrame = groupContext.at(-1);
      const parentOccurrence = parentFrame && state.document
        ? findGroupOccurrence(state.document, parentFrame.occurrenceId)
        : null;
      const returnComponentId = parentOccurrence?.children.some(
        (child) => child.kind === 'component' && child.id === frame.returnComponentId
      ) ? frame.returnComponentId : null;
      return {
        groupContext,
        activeGroupComponentId: returnComponentId,
        focusRequestId: state.focusRequestId + 1,
      };
    });
  },

  setActiveGroupComponent(componentId) {
    commitGroupComponentDrafts();
    const document = get().document;
    if (componentId && (!document || !canMutateGroupComponent(document, componentId))) return;
    set((state) => ({
      activeGroupComponentId: componentId,
      activeFieldId: null, activeCell: null, activeIndexEntryId: null, activeRuleId: null, activeBusinessRuleValidation: null,
      groupContext: componentId && document
        ? mergeGroupContextRoute(findGroupComponentRoute(document, componentId) ?? state.groupContext, state.groupContext)
        : [],
      focusRequestId: componentId ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  setActiveBusinessRuleTarget(ruleId, target) {
    commitGroupComponentDrafts();
    const { document } = get();
    if (!document) return;

    set((state) => ({
      ...selectionForBusinessRuleTarget(document, ruleId, target),
      focusRequestId: state.focusRequestId + 1,
    }));
  },

  setCurrentPage(page) {
    set({ currentPage: page });
  },

  loadDocumentTokens(tokens) {
    set({
      documentTokens: tokens,
      tokenSelection: emptyTokenSelection(),
    });
  },

  setTokenSelection(selection) {
    set({
      tokenSelection: cloneTokenSelection(selection),
    });
  },

  clearTokenSelection() {
    set({ tokenSelection: emptyTokenSelection() });
  },

  acknowledgeBusinessRule(ruleId) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: {
          ...state.document,
          businessRules: (state.document.businessRules ?? []).map((rule) =>
            rule.id === ruleId ? { ...rule, reviewed: true } : rule
          ),
        },
      };
    });
  },

  verifyIndexEntry(entryId) {
    if (!canMutateReviewState()) return;
    set((state) => !state.document ? state : {
      document: nextDocumentIndexing(state.document, (indexing) =>
        verifyIndexEntryInState(indexing, entryId)
      ),
    });
  },

  removeIndexEntry(entryId) {
    if (!canMutateReviewState()) return;
    set((state) => !state.document ? state : {
      document: nextDocumentIndexing(state.document, (indexing) =>
        removeIndexEntryFromState(indexing, entryId)
      ),
      activeIndexEntryId: state.activeIndexEntryId === entryId ? null : state.activeIndexEntryId,
    });
  },

  addIndexEntry(parent, child) {
    if (!canMutateReviewState()) return;
    set((state) => !state.document ? state : {
      document: nextDocumentIndexing(state.document, (indexing) =>
        addManualIndexEntry(indexing, parent, child)
      ),
    });
  },

  confirmUnverifiedIndexEntries() {
    if (!canMutateReviewState()) return;
    set((state) => !state.document ? state : {
      document: nextDocumentIndexing(state.document, confirmIndexEntries),
    });
  },

  verifyField(fieldId) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: {
          ...state.document,
          fields: state.document.fields.map((f) =>
            f.id === fieldId
              ? (() => {
                  const nextField = {
                    ...f,
                    verified: true,
                    values: f.values.map((v) => ({ ...v, verified: true })),
                  };
                  delete nextField.autoVerifiedByBusinessRule;
                  delete nextField.autoVerifiedRuleIds;
                  return nextField;
                })()
              : f
          ),
        },
      };
    });
  },

  confirmUnverifiedReviewTargets() {
    if (!canMutateReviewState()) return;
    commitGroupComponentDrafts();
    set((state) => {
      if (!state.document) return state;
      return {
        document: {
          ...state.document,
          fields: state.document.fields.map(confirmFieldCurrentValue),
          tables: state.document.tables.map((table) => ({
            ...table,
            rows: table.rows.map((row) => ({
              ...row,
              cells: row.cells.map(confirmTableCellCurrentValue),
            })),
          })),
          fieldGroups: (state.document.fieldGroups ?? []).map((group) =>
            confirmGroupDescendants(state.document!, group)
          ),
          ...(state.document.indexing
            ? { indexing: confirmIndexEntries(state.document.indexing) }
            : {}),
        },
      };
    });
  },

  updateFieldValue(fieldId, value) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: prepareDocumentForReview({
          ...state.document,
          fields: state.document.fields.map((f) =>
            f.id === fieldId
              ? (() => {
                  const nextField = {
                    ...f,
                    value,
                    displayValue: value,
                    verified: false,
                    isMissing: value.trim().length === 0 ? f.isMissing : false,
                    sourceState: { mutation: 'value' as const },
                    values:
                      f.values.length > 0
                        ? [
                            { ...f.values[0], value, displayValue: value, verified: false },
                            ...f.values.slice(1).map((fieldValue) => ({
                              ...fieldValue,
                              verified: false,
                            })),
                          ]
                        : [
                            {
                              value,
                              displayValue: value,
                              confidence: 1,
                              verified: false,
                              bboxes: [],
                            },
                          ],
                  };
                  delete nextField.autoVerifiedByBusinessRule;
                  delete nextField.autoVerifiedRuleIds;
                  return nextField;
                })()
              : f
          ),
        }),
      };
    });
  },

  markFieldMissing(fieldId) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: prepareDocumentForReview({
          ...state.document,
          fields: state.document.fields.map((f) =>
            f.id === fieldId
              ? {
                  ...f,
                  value: null,
                  displayValue: null,
                  isMissing: true,
                  verified: true,
                  sourceState: { mutation: 'missing' as const },
                  values:
                    f.values.length > 0
                      ? f.values.map((value, index) =>
                          index === 0
                            ? { ...value, value: null, displayValue: null, verified: true }
                            : value
                        )
                      : [
                          {
                            value: null,
                            displayValue: null,
                            confidence: -1,
                            verified: true,
                            bboxes: [],
                          },
                        ],
                }
              : f
          ),
        }),
      };
    });
  },

  restoreFieldOriginal(fieldId) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: prepareDocumentForReview({
          ...state.document,
          fields: state.document.fields.map((f) => {
            if (f.id !== fieldId) return f;

            const value = f.originalValue ?? null;
            const displayValue = f.originalDisplayValue ?? value;
            const verified = f.originalVerified ?? false;
            const confidence = f.originalConfidence ?? f.confidence;

            return {
              ...f,
              value,
              displayValue,
              confidence,
              verified,
                isMissing: f.originalIsMissing ?? false,
                sourceState: { mutation: 'unchanged' as const },
              values:
                f.values.length > 0
                  ? f.values.map((fieldValue, index) =>
                      index === 0
                        ? {
                            ...fieldValue,
                            value,
                            displayValue,
                            confidence,
                            verified,
                          }
                        : fieldValue
                    )
                  : [
                      {
                        value,
                        displayValue,
                        confidence,
                        verified,
                        bboxes: f.bboxes,
                      },
                    ],
            };
          }),
        }),
      };
    });
  },

  verifyGroupComponent(componentId) {
    if (!canMutateReviewState()) return;
    commitGroupComponentDrafts();
    set((state) => {
      if (!state.document || !canMutateGroupComponent(state.document, componentId)) return state;
      const updatedDocument = updateGroupLeaf(state.document, componentId, (component) => ({
        ...component, verified: true,
        values: component.values.map((value, index) => index === 0 ? { ...value, verified: true } : value),
      }));
      const occurrenceId = findGroupComponentRoute(updatedDocument, componentId)?.at(-1)?.occurrenceId;
      return {
        document: occurrenceId
          ? mapGroupBranch(updatedDocument, { occurrenceId }, (node) =>
              node.kind === 'occurrence' ? { ...node, reviewed: true } : node
            )
          : updatedDocument,
      };
    });
  },

  verifyGroupOccurrence(occurrenceId) {
    if (!canMutateReviewState()) return;
    commitGroupComponentDrafts();
    set((state) => {
      if (!state.document) return state;
      const route = findGroupOccurrenceReviewRoute(state.document, occurrenceId);
      if (!route || reviewableGroupDescendants(route.group, route.occurrence, {
        ancestorFrames: route.ancestorFrames,
      }).length === 0) return state;
      return {
        document: mapGroupBranch(state.document, { occurrenceId }, (node) =>
          node.kind === 'occurrence' ? {
            ...verifyUnchangedOccurrence(node, route.group, route.ancestorFrames),
            reviewed: true,
          } : node
        ),
      };
    });
  },

  updateGroupComponentValue(componentId, value) {
    if (!canMutateReviewState()) return;
    set((state) => !state.document ? state : { document: updateGroupLeaf(state.document, componentId, (component) => groupComponentWithValue(component, value)) });
  },

  setGroupComponentDraft(componentId, value) {
    if (!canMutateReviewState()) {
      set((state) => {
        if (!(componentId in state.groupComponentDrafts)) return state;
        const groupComponentDrafts = { ...state.groupComponentDrafts };
        delete groupComponentDrafts[componentId];
        return { groupComponentDrafts };
      });
      return;
    }
    const document = get().document;
    const component = document && findGroupComponent(document, componentId);
    if (!component || !canMutateGroupComponent(document, componentId)) return;

    set((state) => state.groupComponentDrafts[componentId] === value ? state : {
      groupComponentDrafts: { ...state.groupComponentDrafts, [componentId]: value },
    });
  },

  clearGroupComponentDraft(componentId) {
    set((state) => {
      if (!(componentId in state.groupComponentDrafts)) return state;
      const groupComponentDrafts = { ...state.groupComponentDrafts };
      delete groupComponentDrafts[componentId];
      return { groupComponentDrafts };
    });
  },

  commitGroupComponentDraft(componentId) {
    commitGroupComponentDrafts([componentId]);
  },

  commitAllGroupComponentDrafts() {
    commitGroupComponentDrafts();
  },

  markGroupComponentMissing(componentId) {
    if (!canMutateReviewState()) return;
    const document = get().document;
    if (!document || !canMutateGroupComponent(document, componentId)) return;
    get().clearGroupComponentDraft(componentId);
    set((state) => !state.document ? state : { document: updateGroupLeaf(state.document, componentId, (component) => {
      const missing: CanonicalGroupComponent = {
        ...component, value: null, displayValue: null, bboxes: [], isMissing: true, verified: false, mutation: 'missing',
        values: component.values.length ? [{ ...component.values[0], value: null, displayValue: null, verified: false, bboxes: [] }, ...component.values.slice(1)] : [],
      };
      delete missing.attribution;
      return missing;
    }) });
  },

  restoreGroupComponentOriginal(componentId) {
    if (!canMutateReviewState()) return;
    const document = get().document;
    if (!document || !canMutateGroupComponent(document, componentId)) return;
    get().clearGroupComponentDraft(componentId);
    set((state) => !state.document ? state : { document: updateGroupLeaf(state.document, componentId, (component) => {
      const original = component.originalGroupState;
      if (!original) return component;
      const restored: CanonicalGroupComponent = { ...component, ...original, values: original.values.map((value) => ({ ...value, bboxes: cloneBboxes(value.bboxes) })), bboxes: cloneBboxes(original.bboxes), mutation: 'unchanged' };
      delete restored.attribution;
      return restored;
    }) });
  },

  updateGroupComponentAttribution(componentId, value, bboxes, attribution) {
    if (!canMutateReviewState()) return;
    const document = get().document;
    if (!document || !canMutateGroupComponent(document, componentId)) return;
    get().clearGroupComponentDraft(componentId);
    set((state) => !state.document ? state : { document: updateGroupLeaf(state.document, componentId, (component) => ({
      ...groupComponentWithValue(component, value), bboxes: cloneBboxes(bboxes), confidence: 1, mutation: 'attribution', attribution: attribution.map((reference) => ({ ...reference, boxes: reference.boxes.map((box) => [...box]) })),
      values: component.values.length ? [attributionFieldValue(value, bboxes, component.values[0]), ...component.values.slice(1)] : [attributionFieldValue(value, bboxes)],
    })) });
  },

  addGroupOccurrence(groupId) {
    if (!canMutateReviewState()) return null;
    commitGroupComponentDrafts();
    const document = get().document;
    const group = document && findFieldGroup(document, groupId);
    if (!document || !group || !group.repeatable || !canMutateGroupStructure(document, groupId)) return null;
    const occurrence = instantiateGroupOccurrence(group);
    set((state) => {
      const frameIndex = state.groupContext.findIndex((frame) => frame.groupId === groupId);
      const frame = frameIndex >= 0 ? state.groupContext[frameIndex] : null;
      const parentRoute = frame
        ? state.groupContext.slice(0, frameIndex)
        : state.groupContext.length > 0
          ? state.groupContext
          : findFieldGroupRoute(document, groupId) ?? [];
      const parentFrame = parentRoute.at(-1);
      const parentOccurrence = parentFrame && findGroupOccurrence(document, parentFrame.occurrenceId);
      const belongsToParent = (componentId: string | null | undefined) => Boolean(componentId && parentOccurrence?.children.some(
        (child) => child.kind === 'component' && child.id === componentId
      ));
      const returnComponentId = belongsToParent(state.activeGroupComponentId)
        ? state.activeGroupComponentId
        : belongsToParent(frame?.returnComponentId)
          ? frame!.returnComponentId
          : belongsToParent(parentFrame?.returnComponentId)
            ? parentFrame!.returnComponentId
            : null;
      const nextDocument = mapGroupBranch(document, { groupId }, (item) => {
          const target = item as CanonicalFieldGroup;
          return {
            ...target,
            structurallyChanged: true,
            occurrences: [...target.occurrences, { ...occurrence, structurallyChanged: true }],
          };
        });
      const addedOccurrence = findGroupOccurrence(nextDocument, occurrence.id)!;
      const opening = occurrenceOpening(nextDocument, groupId, addedOccurrence, state.showOnlyLowConfidence, state.confidenceThreshold);
      const fallbackRoute = frame
          ? [...state.groupContext.slice(0, frameIndex), { ...frame, occurrenceId: occurrence.id }]
          : [...parentRoute, { groupId, occurrenceId: occurrence.id, returnComponentId }];
      const route = mergeGroupContextRoute(opening?.route ?? fallbackRoute, state.groupContext);
      return {
        document: nextDocument,
        groupContext: route,
        activeGroupComponentId: opening?.componentId ?? null,
        activeFieldId: null, activeCell: null, activeIndexEntryId: null, activeRuleId: null, activeBusinessRuleValidation: null, focusRequestId: state.focusRequestId + 1,
      };
    });
    return occurrence.id;
  },

  deleteGroupOccurrence(groupId, occurrenceId) {
    if (!canMutateReviewState()) return;
    commitGroupComponentDrafts();
    set((state) => {
      if (!state.document) return state;
      const group = findFieldGroup(state.document, groupId);
      const occurrence = group?.occurrences.find((item) => item.id === occurrenceId);
      if (!group || !occurrence || !canMutateGroupStructure(state.document, groupId) || occurrence.componentsCollection?.canMutate === false) return state;
      const oldIndex = group.occurrences.indexOf(occurrence);
      const nextOccurrences = group.occurrences.filter((item) => item.id !== occurrenceId);
      const replacement = nextOccurrences[oldIndex] ?? nextOccurrences[oldIndex - 1];
      const frameIndex = state.groupContext.findIndex((frame) => frame.occurrenceId === occurrenceId);
      const frame = frameIndex >= 0 ? state.groupContext[frameIndex] : null;
      const deletedActive = groupDescendantComponents(occurrence).some(
        (leaf) => leaf.id === state.activeGroupComponentId
      );
      const deletedComponentIds = new Set(groupDescendantComponents(occurrence).map((leaf) => leaf.id));
      const groupComponentDrafts = Object.fromEntries(
        Object.entries(state.groupComponentDrafts).filter(([componentId]) => !deletedComponentIds.has(componentId))
      );
      const nextDocument = mapGroupBranch(state.document, { groupId }, (item) => {
          const target = item as CanonicalFieldGroup;
          return {
            ...target,
            structurallyChanged: true,
            occurrences: nextOccurrences,
            deletedOccurrenceIds: occurrence.origin === 'source' ? [...target.deletedOccurrenceIds, occurrenceId] : target.deletedOccurrenceIds,
          };
        });
      const replacementOccurrence = replacement && findGroupOccurrence(nextDocument, replacement.id);
      const opening = replacementOccurrence
        ? occurrenceOpening(nextDocument, groupId, replacementOccurrence, state.showOnlyLowConfidence, state.confidenceThreshold)
        : null;
      const fallbackRoute = frame
          ? replacement
            ? [...state.groupContext.slice(0, frameIndex), { ...frame, occurrenceId: replacement.id }]
            : state.groupContext.slice(0, frameIndex)
          : state.groupContext;
      const route = opening ? mergeGroupContextRoute(opening.route, state.groupContext) : fallbackRoute;
      return {
        document: nextDocument,
        groupContext: route,
        activeGroupComponentId: replacement
          ? opening?.componentId ?? null
          : deletedActive ? frame?.returnComponentId ?? null : state.activeGroupComponentId,
        groupComponentDrafts,
      };
    });
  },

  renameTableColumn(tableId, columnId, name) {
    if (!canMutateReviewState()) return;
    const nextName = name.trim();
    if (!nextName) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: prepareDocumentForReview({
          ...state.document,
          tables: state.document.tables.map((table) =>
            table.id !== tableId
              ? table
              : {
                  ...table,
                  columnDefs: table.columnDefs.map((column) =>
                    column.id === columnId ? { ...column, name: nextName } : column
                  ),
                }
          ),
        }),
      };
    });
  },

  verifyTableCell(tableId, rowIndex, colIndex) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: {
          ...state.document,
          tables: state.document.tables.map((t) =>
            t.id !== tableId
              ? t
              : {
                  ...t,
                  rows: t.rows.map((row, ri) =>
                    ri !== rowIndex
                      ? row
                      : {
                          ...row,
                          cells: row.cells.map((cell, ci) =>
                            ci !== colIndex
                              ? cell
                              : (() => {
                                  const nextCell = { ...cell, verified: true };
                                  delete nextCell.autoVerifiedByBusinessRule;
                                  delete nextCell.autoVerifiedRuleIds;
                                  return nextCell;
                                })()
                          ),
                        }
                  ),
                }
          ),
        },
      };
    });
  },

  verifyTableRow(tableId, rowIndex) {
    if (!canMutateReviewState()) return;
    const { document } = get();
    if (!document) return;
    const table = document.tables.find((t) => t.id === tableId);
    if (!table) return;
    const row = table.rows[rowIndex];
    if (!row) return;
    row.cells.forEach((_, colIndex) => {
      if (isReviewableTableCell(document, tableId, colIndex)) {
        get().verifyTableCell(tableId, rowIndex, colIndex);
      }
    });
  },

  updateTableCellValue(tableId, rowIndex, colIndex, value) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: prepareDocumentForReview({
          ...state.document,
          tables: state.document.tables.map((t) =>
            t.id !== tableId
              ? t
              : {
                  ...t,
                  rows: t.rows.map((row, ri) =>
                    ri !== rowIndex
                      ? row
                      : {
                          ...row,
                          cells: row.cells.map((cell, ci) =>
                            ci !== colIndex
                              ? cell
                              : (() => {
                                  const nextCell = {
                                    ...cell,
                                    value,
                                    displayValue: value,
                                    verified: false,
                    isMissing: value.trim().length === 0 ? cell.isMissing : false,
                    sourceState: { mutation: 'value' as const },
                                  };
                                  delete nextCell.autoVerifiedByBusinessRule;
                                  delete nextCell.autoVerifiedRuleIds;
                                  return nextCell;
                                })()
                          ),
                        }
                  ),
                }
          ),
        }),
      };
    });
  },

  updateFieldAttribution(fieldId, value, bboxes, attribution) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;

      const nextDocument = {
        ...state.document,
        fields: state.document.fields.map((field) =>
          field.id === fieldId ? fieldWithAttribution(field, value, bboxes, attribution) : field
        ),
      };
      const preparedDocument = prepareDocumentForReview(nextDocument);

      return {
        document: {
          ...preparedDocument,
          fields: preparedDocument.fields.map((field) =>
            field.id === fieldId ? fieldWithAttribution(field, value, bboxes, attribution) : field
          ),
        },
        focusRequestId: state.focusRequestId + 1,
      };
    });
  },

  updateTableCellAttribution(tableId, rowIndex, colIndex, value, bboxes, attribution) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;

      const nextDocument = {
        ...state.document,
        tables: state.document.tables.map((table) =>
          table.id !== tableId
            ? table
            : {
                ...table,
                rows: table.rows.map((row, ri) =>
                  ri !== rowIndex
                    ? row
                    : {
                        ...row,
                        cells: row.cells.map((cell, ci) =>
                          ci === colIndex ? cellWithAttribution(cell, value, bboxes, attribution) : cell
                        ),
                      }
                ),
              }
        ),
      };
      const preparedDocument = prepareDocumentForReview(nextDocument);

      return {
        document: {
          ...preparedDocument,
          tables: preparedDocument.tables.map((table) =>
            table.id !== tableId
              ? table
              : {
                  ...table,
                  rows: table.rows.map((row, ri) =>
                    ri !== rowIndex
                      ? row
                      : {
                          ...row,
                          cells: row.cells.map((cell, ci) =>
                           ci === colIndex ? cellWithAttribution(cell, value, bboxes, attribution) : cell
                          ),
                        }
                  ),
                }
          ),
        },
        focusRequestId: state.focusRequestId + 1,
      };
    });
  },

  applyTokenSelectionToActiveTarget() {
    if (!canMutateReviewState()) return false;
    const { document, documentTokens, tokenSelection, activeFieldId, activeCell, activeGroupComponentId } = get();
    const selectedTokens = selectedTokensById(documentTokens, tokenSelection.tokenIds);
    const region = selectedRegion(tokenSelection);
    if (selectedTokens.length === 0 && !region) return false;

    const selectedText = selectedTokens.length > 0 ? assembleTokenSelectionText(selectedTokens) : '';
    const bboxes = region ? [region] : selectedTokens.map((token) => token.bbox);
    const attribution = tokenReferences(selectedTokens) ?? undefined;
    if (activeFieldId) {
      const field = document?.fields.find((candidate) => candidate.id === activeFieldId);
      if (!field) return false;
      const value = attributionValue(field, selectedText, Boolean(region));
      if (value.trim().length === 0) return false;
      get().updateFieldAttribution(activeFieldId, value, bboxes, attribution);
      get().clearTokenSelection();
      return true;
    }

    if (activeCell) {
      const table = document?.tables.find((candidate) => candidate.id === activeCell.tableId);
      const cell = table?.rows[activeCell.rowIndex]?.cells[activeCell.colIndex];
      if (!cell) return false;
      const value = attributionValue(cell, selectedText, Boolean(region));
      if (value.trim().length === 0) return false;
      get().updateTableCellAttribution(
        activeCell.tableId,
        activeCell.rowIndex,
        activeCell.colIndex,
        value,
        bboxes,
        attribution
      );
      get().clearTokenSelection();
      return true;
    }

    if (activeGroupComponentId) {
      const attribution = tokenReferences(selectedTokens);
      if (!attribution || !get().document || !canMutateGroupComponent(get().document!, activeGroupComponentId)) return false;
      get().updateGroupComponentAttribution(activeGroupComponentId, selectedText, bboxes, attribution);
      get().clearTokenSelection();
      return true;
    }

    return false;
  },

  markTableCellMissing(tableId, rowIndex, colIndex) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: prepareDocumentForReview({
          ...state.document,
          tables: state.document.tables.map((t) =>
            t.id !== tableId
              ? t
              : {
                  ...t,
                  rows: t.rows.map((row, ri) =>
                    ri !== rowIndex
                      ? row
                      : {
                          ...row,
                          cells: row.cells.map((cell, ci) =>
                            ci !== colIndex
                              ? cell
                              : {
                                  ...cell,
                                  value: null,
                                  displayValue: null,
                                  isMissing: true,
                                  verified: true,
                                  sourceState: { mutation: 'missing' as const },
                                }
                          ),
                        }
                  ),
                }
          ),
        }),
      };
    });
  },

  restoreTableCellOriginal(tableId, rowIndex, colIndex) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: prepareDocumentForReview({
          ...state.document,
          tables: state.document.tables.map((t) =>
            t.id !== tableId
              ? t
              : {
                  ...t,
                  rows: t.rows.map((row, ri) =>
                    ri !== rowIndex
                      ? row
                      : {
                          ...row,
                          cells: row.cells.map((cell, ci) =>
                            ci !== colIndex
                              ? cell
                              : {
                                  ...cell,
                                  value: cell.originalValue ?? null,
                                  displayValue: cell.originalDisplayValue ?? cell.originalValue ?? null,
                                  confidence: cell.originalConfidence ?? cell.confidence,
                                  verified: cell.originalVerified ?? false,
                                  isMissing: cell.originalIsMissing ?? false,
                                  sourceState: { mutation: 'unchanged' as const },
                                }
                          ),
                        }
                  ),
                }
          ),
        }),
      };
    });
  },

  moveTableCells(tableId, moves) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;

      return {
        document: prepareDocumentForReview({
          ...state.document,
          tables: state.document.tables.map((table) => {
            if (table.id !== tableId) return table;

            const sourceKeys = new Set<string>();
            const targetKeys = new Set<string>();
            const validMoves: TableCellMove[] = [];

            moves.forEach((move) => {
              const sourceCell = table.rows[move.source.rowIndex]?.cells[move.source.colIndex];
              const targetCell = table.rows[move.target.rowIndex]?.cells[move.target.colIndex];
              const sourceColumnId = table.columnDefs[move.source.colIndex]?.id;
              const targetColumnId = table.columnDefs[move.target.colIndex]?.id;
              const sourceKey = tableCellPositionKey(move.source);
              const targetKey = tableCellPositionKey(move.target);

              if (!sourceCell || !targetCell || !sourceColumnId || !targetColumnId) return;
              if (sourceKey === targetKey) return;
              if (sourceKeys.has(sourceKey) || targetKeys.has(targetKey)) return;

              sourceKeys.add(sourceKey);
              targetKeys.add(targetKey);
              validMoves.push(move);
            });

            if (validMoves.length === 0) return table;

            const moveBySource = new Map(
              validMoves.map((move) => [tableCellPositionKey(move.source), move])
            );
            const moveByTarget = new Map(
              validMoves.map((move) => [tableCellPositionKey(move.target), move])
            );

            return {
              ...table,
              rows: table.rows.map((row, rowIndex) => {
                return {
                  ...row,
                  cells: row.cells.map((cell, colIndex) => {
                    const currentPosition = { rowIndex, colIndex };
                    const currentKey = tableCellPositionKey(currentPosition);
                    const targetMove = moveByTarget.get(currentKey);

                    if (targetMove) {
                      const sourceCell =
                        table.rows[targetMove.source.rowIndex]?.cells[targetMove.source.colIndex];
                      const targetColumnId = table.columnDefs[colIndex]?.id;
                      if (!sourceCell || !targetColumnId) return cell;
                      return { ...sourceCell, columnId: targetColumnId };
                    }

                    const sourceMove = moveBySource.get(currentKey);

                    if (sourceMove) {
                      const sourceColumnId = table.columnDefs[colIndex]?.id;
                      const targetCell =
                        table.rows[sourceMove.target.rowIndex]?.cells[sourceMove.target.colIndex];
                      const targetKey = tableCellPositionKey(sourceMove.target);
                      if (!sourceColumnId || !targetCell) return cell;

                      return tableCellHasPayload(targetCell) && !sourceKeys.has(targetKey)
                        ? { ...targetCell, columnId: sourceColumnId }
                        : emptyTableCell(sourceColumnId);
                    }

                    return cell;
                  }),
                };
              }),
            };
          }),
        }),
        activeCell: null,
        activeFieldId: null,
        activeRuleId: null,
      };
    });
  },

  setShowOnlyLowConfidence(v) {
    set({ showOnlyLowConfidence: v });
  },

  addTableRow(tableId) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      return {
        document: prepareDocumentForReview({
          ...state.document,
          tables: state.document.tables.map((t) => {
            if (t.id !== tableId) return t;
            const emptyRow = {
              cells: t.columnDefs.map((col) => ({
                columnId: col.id,
                value: null,
                displayValue: null,
                confidence: -1,
                verified: false,
                isMissing: false,
                bboxes: [],
              })),
              confidence: -1,
            };
            return { ...t, rows: [...t.rows, emptyRow] };
          }),
        }),
      };
    });
  },

  deleteTableRow(tableId, rowIndex) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;
      const table = state.document.tables.find((item) => item.id === tableId);
      if (!table || rowIndex < 0 || rowIndex >= table.rows.length) return state;

      let nextActiveCell = state.activeCell;
      let nextActiveFieldId = state.activeFieldId;
      let nextActiveRuleId = state.activeRuleId;
      let nextFocusRequestId = state.focusRequestId;

      if (state.activeCell?.tableId === tableId) {
        nextActiveFieldId = null;
        if (state.activeCell.rowIndex === rowIndex) {
          nextActiveCell = null;
        } else if (state.activeCell.rowIndex > rowIndex) {
          nextActiveCell = {
            ...state.activeCell,
            rowIndex: state.activeCell.rowIndex - 1,
          };
          nextFocusRequestId += 1;
        }
      }
      if (state.activeRuleId) {
        nextActiveRuleId = null;
      }

      return {
        document: prepareDocumentForReview({
          ...state.document,
          tables: state.document.tables.map((item) =>
            item.id === tableId
              ? { ...item, rows: item.rows.filter((_, index) => index !== rowIndex) }
              : item
          ),
        }),
        activeCell: nextActiveCell,
        activeFieldId: nextActiveFieldId,
        activeRuleId: nextActiveRuleId,
        focusRequestId: nextFocusRequestId,
      };
    });
  },

  setConfidenceThreshold(v) {
    set({ confidenceThreshold: v });
  },

  advanceToNextReviewTarget() {
    commitGroupComponentDrafts();
    const { document, activeRuleId, activeFieldId, activeCell, activeIndexEntryId, activeGroupComponentId, activeBusinessRuleValidation, showOnlyLowConfidence, confidenceThreshold } = get();
    if (!document) return;

    if (activeBusinessRuleValidation) {
      const target = nextBusinessRuleTarget(document, activeBusinessRuleValidation, 1);
      set((state) => ({
        ...(target
          ? selectionForBusinessRuleTarget(document, activeBusinessRuleValidation.ruleId, target)
          : {
              activeRuleId: activeBusinessRuleValidation.ruleId,
              activeFieldId: null,
              activeCell: null,
              activeBusinessRuleValidation: null,
            }),
        focusRequestId: state.focusRequestId + 1,
      }));
      return;
    }

    const target = nextReviewTarget(document, activeRuleId, activeFieldId, activeCell, activeIndexEntryId, activeGroupComponentId, showOnlyLowConfidence, confidenceThreshold);
    set((state) => ({
      ...selectionForReviewTarget(document, target),
      focusRequestId: target && target.kind !== 'index' ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  advanceToPrevReviewTarget() {
    commitGroupComponentDrafts();
    const { document, activeRuleId, activeFieldId, activeCell, activeIndexEntryId, activeGroupComponentId, activeBusinessRuleValidation, showOnlyLowConfidence, confidenceThreshold } = get();
    if (!document) return;

    if (activeBusinessRuleValidation) {
      const target = nextBusinessRuleTarget(document, activeBusinessRuleValidation, -1);
      set((state) => ({
        ...(target
          ? selectionForBusinessRuleTarget(document, activeBusinessRuleValidation.ruleId, target)
          : {
              activeRuleId: activeBusinessRuleValidation.ruleId,
              activeFieldId: null,
              activeCell: null,
              activeBusinessRuleValidation: null,
            }),
        focusRequestId: state.focusRequestId + 1,
      }));
      return;
    }

    const target = prevReviewTarget(document, activeRuleId, activeFieldId, activeCell, activeIndexEntryId, activeGroupComponentId, showOnlyLowConfidence, confidenceThreshold);
    set((state) => ({
      ...selectionForReviewTarget(document, target),
      focusRequestId: target && target.kind !== 'index' ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  advanceToNextField() {
    get().advanceToNextReviewTarget();
  },

  advanceToPrevField() {
    get().advanceToPrevReviewTarget();
  },

  exportCanonicalJson() {
    commitGroupComponentDrafts();
    return JSON.stringify(get().document, null, 2);
  },

  buildValidatedOutput() {
    commitGroupComponentDrafts();
    const { document } = get();
    if (!document) return '{}';
    const indexing = document.indexing;
    const finalIndexCodes = indexing ? sortedFinalIndexCodes(indexing) : [];
    const indexEntries = indexing?.entries ?? [];

    const output = {
      documentId: document.documentId,
      documentType: document.documentType,
      documentTypeName: document.documentTypeName,
      indexCodes: indexing ? finalIndexCodes : null,
      submittedAt: new Date().toISOString(),
      summary: {
        totalFields: document.fields.length,
        verifiedFields: document.fields.filter((f) => f.verified).length,
        ...(indexing
          ? {
              totalIndexCodes: finalIndexCodes.length,
              verifiedIndexCodes: indexEntries.filter((entry) => entry.verified).length,
              unverifiedIndexCodes: indexEntries.filter((entry) => !entry.verified).length,
              indexCodeWarnings: indexWarningCount(indexing),
            }
          : {}),
        totalBusinessRules: document.businessRules?.length ?? 0,
        passedBusinessRules: (document.businessRules ?? []).filter((rule) => rule.status === 'passed').length,
        failedBusinessRules: (document.businessRules ?? []).filter((rule) => rule.status === 'failed').length,
        blockedBusinessRules: (document.businessRules ?? []).filter((rule) => rule.status === 'blocked').length,
        totalTableRows: document.tables.reduce((n, t) => n + t.rows.length, 0),
        verifiedTableRows: document.tables.reduce((n, t) => {
          return (
            n +
            t.rows.filter((row) =>
              row.cells
                .filter((_, colIndex) => isReviewableTableCell(document, t.id, colIndex))
                .every((cell) => cell.verified)
            ).length
          );
        }, 0),
      },
      fields: document.fields.map((f) => ({
        id: f.id,
        name: f.name,
        value: f.value,
        displayValue: f.displayValue,
        confidence: f.confidence >= 0 ? Math.round(f.confidence * 1000) / 1000 : null,
        verified: f.verified,
        isMissing: f.isMissing,
      })),
      businessRules: (document.businessRules ?? []).map((rule) => ({
        id: rule.id,
        label: rule.label,
        status: rule.status,
        severity: rule.severity,
        reviewed: rule.reviewed,
        message: rule.message,
        formula: rule.formula ?? null,
        expected: rule.expected ?? null,
        actual: rule.actual ?? null,
        delta: rule.delta ?? null,
        relatedTargets: rule.relatedTargets,
        fieldContributions: rule.fieldContributions ?? [],
        tableContributions: rule.tableContributions ?? [],
      })),
      tables: document.tables.map((t) => ({
        id: t.id,
        name: t.name,
        columns: t.columnDefs.map((c) => c.name),
        rows: t.rows.map((row) =>
          Object.fromEntries(
            row.cells.map((cell, i) => [
              t.columnDefs[i]?.name ?? `col_${i}`,
              {
                value: cell.value,
                confidence: cell.confidence >= 0 ? Math.round(cell.confidence * 1000) / 1000 : null,
                verified: cell.verified,
                isMissing: cell.isMissing,
              },
            ])
          )
        ),
      })),
    };

    return JSON.stringify(output, null, 2);
  },

  reset() {
    commitGroupComponentDrafts();
    const { mediaUrl } = get();
    if (mediaUrl?.startsWith('blob:')) URL.revokeObjectURL(mediaUrl);
    set({
      document: null,
      vendorId: null,
      vendorName: null,
      rawJson: null,
      mediaUrl: null,
      mediaType: null,
      currentPage: 0,
      activeFieldId: null,
      activeCell: null,
      activeIndexEntryId: null,
      activeRuleId: null,
      activeGroupComponentId: null,
      groupContext: [],
      activeBusinessRuleValidation: null,
      focusRequestId: 0,
      documentTokens: [],
      tokenSelection: emptyTokenSelection(),
      groupComponentDrafts: {},
    });
  },
};
});
