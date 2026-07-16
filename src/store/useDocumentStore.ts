import { create } from 'zustand';
import type {
  BusinessRuleRelatedTarget,
  CanonicalDocument,
  CanonicalField,
  CanonicalFieldValue,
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

type ReviewTarget = ReviewRuleTarget | ReviewFieldTarget | ReviewCellTarget;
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
  activeRuleId: string | null;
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

  // ── Actions ─────────────────────────────────────────────────────────────
  loadJson(raw: unknown): void;
  /** Load a pre-normalized document from an integration path. */
  loadCanonicalDocument(
    document: CanonicalDocument,
    metadata?: { vendorId?: string; vendorName?: string; rawJson?: unknown }
  ): void;
  /** Restore a previously saved task document state (skips re-parsing) */
  loadFromTaskState(state: CanonicalDocument): void;
  /** Re-run review metadata after preference changes. */
  refreshDocumentReviewState(): void;
  setMedia(url: string, type: 'image' | 'pdf'): void;
  clearMedia(): void;

  setActiveField(fieldId: string | null): void;
  setActiveCell(cell: ActiveCell | null): void;
  setActiveRule(ruleId: string | null): void;
  setActiveBusinessRuleTarget(ruleId: string, target: BusinessRuleRelatedTarget): void;
  setCurrentPage(page: number): void;
  /** Load UI-only OCR tokens for document word selection. */
  loadDocumentTokens(tokens: DocumentToken[]): void;
  /** Replace the current UI-only OCR token selection. */
  setTokenSelection(selection: DocumentTokenSelection): void;
  /** Clear the current UI-only OCR token selection. */
  clearTokenSelection(): void;

  acknowledgeBusinessRule(ruleId: string): void;
  verifyField(fieldId: string): void;
  /** Confirm every current field and table-cell value before final submit. */
  confirmUnverifiedReviewTargets(): void;
  updateFieldValue(fieldId: string, value: string): void;
  markFieldMissing(fieldId: string): void;
  restoreFieldOriginal(fieldId: string): void;
  renameTableColumn(tableId: string, columnId: string, name: string): void;
  verifyTableCell(tableId: string, rowIndex: number, colIndex: number): void;
  verifyTableRow(tableId: string, rowIndex: number): void;
  updateTableCellValue(tableId: string, rowIndex: number, colIndex: number, value: string): void;
  /** Replace a field value and its bbox attribution from selected document words. */
  updateFieldAttribution(fieldId: string, value: string, bboxes: NormalizedBBox[]): void;
  /** Replace a table-cell value and its bbox attribution from selected document words. */
  updateTableCellAttribution(
    tableId: string,
    rowIndex: number,
    colIndex: number,
    value: string,
    bboxes: NormalizedBBox[]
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
      activeBusinessRuleValidation: context,
    };
  }

  return {
    activeRuleId: ruleId,
    activeFieldId: null,
    activeCell: null,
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

function activeCellOrder(
  document: CanonicalDocument,
  activeCell: ActiveCell,
  spatialOrder: boolean
): number | null {
  const orderedCells = spatialOrder ? spatialTableCellOrder(document) : tableCellOrder(document);
  const cellIndex = orderedCells.findIndex(
    ({ tableId, rowIndex, colIndex }) =>
      tableId === activeCell.tableId &&
      rowIndex === activeCell.rowIndex &&
      colIndex === activeCell.colIndex
  );

  return cellIndex >= 0 ? document.fields.length + cellIndex : null;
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

function buildReviewQueue(document: CanonicalDocument, spatialOrder: boolean): ReviewTarget[] {
  const targets: ReviewTarget[] = [];
  const ruleCount = document.businessRules?.length ?? 0;

  document.businessRules?.forEach((rule, index) => {
    if (businessRuleNeedsReview(rule)) {
      targets.push({ kind: 'rule', ruleId: rule.id, order: index });
    }
  });

  const orderedFields = spatialOrder ? spatialFieldOrder(document.fields) : document.fields;

  orderedFields.forEach((field, index) => {
    if (!field.verified) {
      targets.push({ kind: 'field', fieldId: field.id, order: ruleCount + index });
    }
  });

  const orderedCells = spatialOrder ? spatialTableCellOrder(document) : tableCellOrder(document);
  orderedCells.forEach(({ tableId, rowIndex, colIndex, cell }, index) => {
    if (!cell.verified) {
      targets.push({
        kind: 'cell',
        tableId,
        rowIndex,
        colIndex,
        order: ruleCount + orderedFields.length + index,
      });
    }
  });

  return targets.sort((a, b) => a.order - b.order);
}

function activeTargetOrder(
  document: CanonicalDocument,
  activeRuleId: string | null,
  activeFieldId: string | null,
  activeCell: ActiveCell | null,
  spatialOrder: boolean
): number | null {
  const ruleCount = document.businessRules?.length ?? 0;

  if (activeRuleId) {
    const ruleIndex = document.businessRules?.findIndex((rule) => rule.id === activeRuleId) ?? -1;
    return ruleIndex >= 0 ? ruleIndex : null;
  }

  if (activeFieldId) {
    const orderedFields = spatialOrder ? spatialFieldOrder(document.fields) : document.fields;
    const fieldIndex = orderedFields.findIndex((field) => field.id === activeFieldId);
    return fieldIndex >= 0 ? ruleCount + fieldIndex : null;
  }

  if (!activeCell) return null;

  const cellOrder = activeCellOrder(document, activeCell, spatialOrder);
  if (cellOrder === null) return null;
  return ruleCount + cellOrder;
}

function nextReviewTarget(
  document: CanonicalDocument,
  activeRuleId: string | null,
  activeFieldId: string | null,
  activeCell: ActiveCell | null
): ReviewTarget | null {
  const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
  const queue = buildReviewQueue(document, spatialOrder);
  if (queue.length === 0) return null;

  const currentOrder = activeTargetOrder(document, activeRuleId, activeFieldId, activeCell, spatialOrder);
  if (currentOrder === null) return queue[0];

  return queue.find((target) => target.order > currentOrder) ?? queue[0];
}

function prevReviewTarget(
  document: CanonicalDocument,
  activeRuleId: string | null,
  activeFieldId: string | null,
  activeCell: ActiveCell | null
): ReviewTarget | null {
  const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
  const queue = buildReviewQueue(document, spatialOrder);
  if (queue.length === 0) return null;

  const currentOrder = activeTargetOrder(document, activeRuleId, activeFieldId, activeCell, spatialOrder);
  if (currentOrder === null) return queue[queue.length - 1];

  return [...queue].reverse().find((target) => target.order < currentOrder) ?? queue[queue.length - 1];
}

function selectionForReviewTarget(document: CanonicalDocument, target: ReviewTarget | null) {
  if (!target) {
    return {
      activeRuleId: null,
      activeFieldId: null,
      activeCell: null,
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
      activeBusinessRuleValidation: null,
    };
  }

  if (target.kind === 'field') {
    return {
      activeRuleId: null,
      activeFieldId: target.fieldId,
      activeCell: null,
      activeBusinessRuleValidation: null,
    };
  }

  return {
    activeRuleId: null,
    activeFieldId: null,
    activeCell: {
      tableId: target.tableId,
      rowIndex: target.rowIndex,
      colIndex: target.colIndex,
    },
    activeBusinessRuleValidation: null,
  };
}

function prepareDocumentForReview(document: CanonicalDocument): CanonicalDocument {
  return prepareCanonicalDocumentForReview(document, {
    autoConfirmPassedRuleValues:
      useReviewPreferencesStore.getState().autoConfirmPassedRuleValues,
  });
}

function canMutateReviewState(): boolean {
  return !isUiPathReadOnly();
}

function confirmFieldCurrentValue(field: CanonicalField): CanonicalField {
  const nextField = {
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
  bboxes: NormalizedBBox[]
): CanonicalField {
  const nextField = {
    ...field,
    value,
    displayValue: value,
    confidence: 1,
    verified: false,
    isMissing: false,
    bboxes: cloneBboxes(bboxes),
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
  bboxes: NormalizedBBox[]
): CanonicalTableCell {
  const nextCell = {
    ...cell,
    value,
    displayValue: value,
    confidence: 1,
    verified: false,
    isMissing: false,
    bboxes: cloneBboxes(bboxes),
  };
  delete nextCell.autoVerifiedByBusinessRule;
  delete nextCell.autoVerifiedRuleIds;
  return nextCell;
}

export const useDocumentStore = create<DocumentStore>((set, get) => ({
  document: null,
  vendorId: null,
  vendorName: null,
  rawJson: null,
  mediaUrl: null,
  mediaType: null,
  currentPage: 0,
  activeFieldId: null,
  activeCell: null,
  activeRuleId: null,
  activeBusinessRuleValidation: null,
  focusRequestId: 0,
  documentTokens: [],
  tokenSelection: emptyTokenSelection(),
  showOnlyLowConfidence: false,
  confidenceThreshold: 0.9,

  loadJson(raw) {
    const { vendorId, vendorName, document } = detectAndNormalize(raw);
    get().loadCanonicalDocument(document, { vendorId, vendorName, rawJson: raw });
  },

  loadCanonicalDocument(document, metadata) {
    const columnNames = useReviewPreferencesStore.getState().tableColumnNames;
    const nextDocument = prepareDocumentForReview(applyTableColumnNameOverrides(document, columnNames));
    const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
    const firstTarget = buildReviewQueue(nextDocument, spatialOrder)[0] ?? null;
    set((state) => ({
      rawJson: metadata?.rawJson ?? null,
      vendorId: metadata?.vendorId ?? null,
      vendorName: metadata?.vendorName ?? null,
      document: nextDocument,
      ...selectionForReviewTarget(nextDocument, firstTarget),
      focusRequestId: firstTarget ? state.focusRequestId + 1 : state.focusRequestId,
      currentPage: 0,
      documentTokens: [],
      tokenSelection: emptyTokenSelection(),
    }));
  },

  loadFromTaskState(state) {
    const columnNames = useReviewPreferencesStore.getState().tableColumnNames;
    const nextDocument = prepareDocumentForReview(applyTableColumnNameOverrides(state, columnNames));
    const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
    const firstTarget = buildReviewQueue(nextDocument, spatialOrder)[0] ?? null;
    set((currentState) => ({
      document: nextDocument,
      ...selectionForReviewTarget(nextDocument, firstTarget),
      focusRequestId: firstTarget ? currentState.focusRequestId + 1 : currentState.focusRequestId,
      currentPage: 0,
      documentTokens: [],
      tokenSelection: emptyTokenSelection(),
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
    set((state) => ({
      activeFieldId: fieldId,
      activeCell: null,
      activeRuleId: null,
      activeBusinessRuleValidation: null,
      focusRequestId: fieldId ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  setActiveCell(cell) {
    set((state) => ({
      activeCell: cell,
      activeFieldId: null,
      activeRuleId: null,
      activeBusinessRuleValidation: null,
      focusRequestId: cell ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  setActiveRule(ruleId) {
    set((state) => ({
      activeRuleId: ruleId,
      activeFieldId: null,
      activeCell: null,
      activeBusinessRuleValidation: null,
      focusRequestId: ruleId ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  setActiveBusinessRuleTarget(ruleId, target) {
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

  updateFieldAttribution(fieldId, value, bboxes) {
    if (!canMutateReviewState()) return;
    set((state) => {
      if (!state.document) return state;

      const nextDocument = {
        ...state.document,
        fields: state.document.fields.map((field) =>
          field.id === fieldId ? fieldWithAttribution(field, value, bboxes) : field
        ),
      };
      const preparedDocument = prepareDocumentForReview(nextDocument);

      return {
        document: {
          ...preparedDocument,
          fields: preparedDocument.fields.map((field) =>
            field.id === fieldId ? fieldWithAttribution(field, value, bboxes) : field
          ),
        },
        focusRequestId: state.focusRequestId + 1,
      };
    });
  },

  updateTableCellAttribution(tableId, rowIndex, colIndex, value, bboxes) {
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
                          ci === colIndex ? cellWithAttribution(cell, value, bboxes) : cell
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
                            ci === colIndex ? cellWithAttribution(cell, value, bboxes) : cell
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
    const { document, documentTokens, tokenSelection, activeFieldId, activeCell } = get();
    const selectedTokens = selectedTokensById(documentTokens, tokenSelection.tokenIds);
    const region = selectedRegion(tokenSelection);
    if (selectedTokens.length === 0 && !region) return false;

    const selectedText = selectedTokens.length > 0 ? assembleTokenSelectionText(selectedTokens) : '';
    const bboxes = region ? [region] : selectedTokens.map((token) => token.bbox);

    if (activeFieldId) {
      const field = document?.fields.find((candidate) => candidate.id === activeFieldId);
      if (!field) return false;
      const value = attributionValue(field, selectedText, Boolean(region));
      if (value.trim().length === 0) return false;
      get().updateFieldAttribution(activeFieldId, value, bboxes);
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
        bboxes
      );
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
    const { document, activeRuleId, activeFieldId, activeCell, activeBusinessRuleValidation } = get();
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

    const target = nextReviewTarget(document, activeRuleId, activeFieldId, activeCell);
    set((state) => ({
      ...selectionForReviewTarget(document, target),
      focusRequestId: target ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  advanceToPrevReviewTarget() {
    const { document, activeRuleId, activeFieldId, activeCell, activeBusinessRuleValidation } = get();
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

    const target = prevReviewTarget(document, activeRuleId, activeFieldId, activeCell);
    set((state) => ({
      ...selectionForReviewTarget(document, target),
      focusRequestId: target ? state.focusRequestId + 1 : state.focusRequestId,
    }));
  },

  advanceToNextField() {
    get().advanceToNextReviewTarget();
  },

  advanceToPrevField() {
    get().advanceToPrevReviewTarget();
  },

  exportCanonicalJson() {
    return JSON.stringify(get().document, null, 2);
  },

  buildValidatedOutput() {
    const { document } = get();
    if (!document) return '{}';

    const output = {
      documentId: document.documentId,
      documentType: document.documentType,
      documentTypeName: document.documentTypeName,
      submittedAt: new Date().toISOString(),
      summary: {
        totalFields: document.fields.length,
        verifiedFields: document.fields.filter((f) => f.verified).length,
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
      activeRuleId: null,
      activeBusinessRuleValidation: null,
      focusRequestId: 0,
      documentTokens: [],
      tokenSelection: emptyTokenSelection(),
    });
  },
}));
