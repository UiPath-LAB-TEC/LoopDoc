/**
 * Vendor-agnostic canonical types for IDP extraction results.
 * All coordinates are normalized to [0, 1] relative to page dimensions.
 */

/** Semantic field types normalized from vendor extraction metadata. */
export type FieldType =
  | 'text'
  | 'date'
  | 'number'
  | 'boolean'
  | 'table'
  | 'name'
  | 'address'
  | 'keyword'
  | 'set'
  | 'internal'
  | 'fieldGroup'
  | 'monetaryQuantity'
  | 'unknown';

/** A single bounding box on a specific page, normalized 0–1. */
export interface NormalizedBBox {
  page: number;
  x: number; // left edge
  y: number; // top edge
  w: number; // width
  h: number; // height
}

/** A normalized OCR word token from the source document DOM. */
export interface DocumentToken {
  /** Stable UI-only token id. */
  id: string;
  /** Zero-based page index. */
  page: number;
  /** Word text exactly as provided by OCR. */
  text: string;
  /** Word bounding box normalized to page dimensions. */
  bbox: NormalizedBBox;
  /** Character index in the document text when provided by OCR. */
  indexInText: number;
  /** Visual OCR line number when provided by the DOM. */
  visualLineNumber?: number;
  /** OCR confidence when provided by the DOM. */
  ocrConfidence?: number;
  /** Source character length used when creating UiPath token references. */
  textLength?: number;
  /** Source page width used when creating UiPath token references. */
  sourcePageWidth?: number;
  /** Source page height used when creating UiPath token references. */
  sourcePageHeight?: number;
  /** UiPath-order source boxes: [top, left, width, height]. */
  sourceBoxes?: number[][];
}

/** UI-only OCR token selection state. */
export interface DocumentTokenSelection {
  /** Selected OCR token ids. */
  tokenIds: string[];
  /** Page where the selection was made. */
  page: number | null;
  /** Reviewer-drawn region used as the attribution box when available. */
  bbox?: NormalizedBBox;
}

export interface CanonicalFieldValue {
  /** Normalized / parsed value (e.g. "2020-02-01" for dates) */
  value: string | null;
  /** Raw text as it appears in the document (e.g. "1 February 2020") */
  displayValue: string | null;
  /** 0–1 confidence score; -1 means not applicable */
  confidence: number;
  verified: boolean;
  bboxes: NormalizedBBox[];
}

/** Origin of a canonical node that can be projected back to a vendor result. */
export type CanonicalNodeOrigin = 'source' | 'taxonomy-placeholder' | 'added';

/** Reviewer action applied to a source-backed editable value. */
export type ReviewMutation = 'unchanged' | 'value' | 'missing' | 'attribution';

/** Source mutation metadata retained only while editing a canonical document. */
export interface CanonicalEditableSourceState {
  mutation: ReviewMutation;
  attribution?: CanonicalTokenReference[];
}

export interface CanonicalField {
  id: string;
  name: string;
  type: FieldType;
  isMissing: boolean;
  /** All possible values extracted (usually just one) */
  values: CanonicalFieldValue[];
  /** Convenience shortcuts to the primary value */
  value: string | null;
  displayValue: string | null;
  confidence: number;
  verified: boolean;
  /** True when verification was applied by a passed business rule. */
  autoVerifiedByBusinessRule?: boolean;
  autoVerifiedRuleIds?: string[];
  bboxes: NormalizedBBox[];
  notes: string;
  /** Initial extracted state, used by reviewer undo/reset actions. */
  originalValue?: string | null;
  originalDisplayValue?: string | null;
  originalConfidence?: number;
  originalVerified?: boolean;
  originalIsMissing?: boolean;
  /** Optional edit intent used when patching a source extraction. */
  sourceState?: CanonicalEditableSourceState;
}

/** A warning emitted while projecting a vendor extraction into canonical data. */
export type ProjectionWarningCode = 'invalid-coordinate' | 'malformed-component';

/** Non-blocking diagnostic for a source fragment that could not be fully projected. */
export interface ProjectionWarning {
  id: string;
  code: ProjectionWarningCode;
  message: string;
  groupId?: string;
  occurrenceId?: string;
  componentId?: string;
  /** Immutable source location; never editable content. */
  sourcePath: ReadonlyArray<string | number>;
}

/** Immutable source identity retained for output patching and diagnostics. */
export interface CanonicalSourceProvenance {
  sourceId: string;
  sourcePath: ReadonlyArray<string | number>;
}

/** Original state and safe-mutation capability of a vendor collection. */
export interface CanonicalSourceCollection {
  /** Whether the source collection key was absent, null, malformed, or an array. */
  state: 'absent' | 'null' | 'malformed' | 'array';
  /** False when changing this collection would replace unrepresentable source content. */
  canMutate: boolean;
}

/** Explicit reviewer intent for a group component. */
export type GroupLeafMutation = 'unchanged' | 'value' | 'missing' | 'attribution';

/** Exact UiPath token geometry retained after manual attribution. */
export interface CanonicalTokenReference {
  page: number;
  pageWidth: number;
  pageHeight: number;
  textStartIndex: number;
  textLength: number;
  /** UiPath order: [top, left, width, height]. */
  boxes: number[][];
}

/** Full state needed to restore a group component without changing scalar restore behavior. */
export interface OriginalGroupComponentState {
  values: CanonicalFieldValue[];
  value: string | null;
  displayValue: string | null;
  confidence: number;
  verified: boolean;
  isMissing: boolean;
  bboxes: NormalizedBBox[];
}

/** A reviewable leaf within a native field group. */
export interface CanonicalGroupComponent extends CanonicalField {
  kind: 'component';
  /** Internal identity, distinct from potentially duplicated vendor FieldId values. */
  id: string;
  fieldId: string;
  /** Schema position within the containing occurrence, when applicable. */
  schemaSlotId?: string;
  provenance: CanonicalSourceProvenance | null;
  /** Provenance of the source Values member supplying this component's primary value. */
  primaryValueProvenance?: CanonicalSourceProvenance | null;
  /** State and edit capability of this component's source Values collection. */
  valuesCollection?: CanonicalSourceCollection;
  /** Exact source component template selected within this group's schema scope. */
  prototypeSourceId?: string;
  /** Exact vendor field type retained for materialized components. */
  sourceFieldType?: string;
  /** Whether this leaf came from source data, taxonomy, or a reviewer action. */
  origin?: CanonicalNodeOrigin;
  mutation: GroupLeafMutation;
  attribution?: CanonicalTokenReference[];
  originalGroupState?: OriginalGroupComponentState;
}

/** Schema used to create a compatible new group occurrence. */
export interface CanonicalGroupSchemaNode {
  /** Stable identity of this schema position when sibling FieldId values are duplicated. */
  slotId: string;
  fieldId: string;
  name: string;
  type: FieldType;
  kind: 'component' | 'group';
  repeatable?: boolean;
  children?: CanonicalGroupSchemaNode[];
  /** Exact vendor spelling, for example `Text` or `FieldGroup`. */
  sourceFieldType?: string;
  /** Source data-point template used only when materializing new content. */
  prototypeSourceId?: string;
  /** Source ResultsValue template used when materializing a group occurrence. */
  occurrencePrototypeSourceId?: string;
  /** Source component provenance for this schema slot, when structurally observed. */
  provenance?: CanonicalSourceProvenance | null;
  /** Whether repeatability was explicitly governed by taxonomy or inferred from source values. */
  repeatabilitySource?: 'taxonomy' | 'source';
}

/** A native vendor field group, kept separate from scalar fields and tables. */
export interface CanonicalFieldGroup {
  kind: 'group';
  id: string;
  fieldId: string;
  /** Retains an explicit source missing state for schema-only occurrence remediation. */
  isMissing?: boolean;
  /** Schema position within the containing occurrence, when applicable. */
  schemaSlotId?: string;
  name: string;
  type: 'fieldGroup';
  /** Whether repeatability was explicitly governed by taxonomy or inferred from source values. */
  repeatabilitySource?: 'taxonomy' | 'source';
  repeatable: boolean;
  occurrences: CanonicalGroupOccurrence[];
  deletedOccurrenceIds: string[];
  schema: CanonicalGroupSchemaNode[];
  /** Source data-point template retained when this group is materialized. */
  prototypeSourceId?: string;
  /** Source ResultsValue template retained when an occurrence is materialized. */
  occurrencePrototypeSourceId?: string;
  provenance: CanonicalSourceProvenance | null;
  /** State and structural-mutation capability of this group's source Values collection. */
  valuesCollection?: CanonicalSourceCollection;
  /** Whether this group came from source data, taxonomy, or a reviewer action. */
  origin?: CanonicalNodeOrigin;
  verified: boolean;
  /** True only after an explicit review action requires derived parent confirmation output. */
  reviewed?: boolean;
  /** True only after add/delete/materialization changes this group's structure. */
  structurallyChanged?: boolean;
}

/** One source or reviewer-added occurrence of a field group. */
export interface CanonicalGroupOccurrence {
  kind: 'occurrence';
  id: string;
  groupId: string;
  origin: CanonicalNodeOrigin;
  children: Array<CanonicalGroupComponent | CanonicalFieldGroup>;
  provenance: CanonicalSourceProvenance | null;
  /** State and structural-mutation capability of this occurrence's Components collection. */
  componentsCollection?: CanonicalSourceCollection;
  verified: boolean;
  /** True only after an explicit review action requires derived occurrence confirmation output. */
  reviewed?: boolean;
  /** True only after adding, deleting, or materializing a child changes occurrence structure. */
  structurallyChanged?: boolean;
}

/** Navigation frame for an occurrence editor, including its nested return target. */
export interface GroupContextFrame {
  groupId: string;
  occurrenceId: string;
  returnComponentId: string | null;
}

/** A flattened group leaf eligible for the review queue. */
export interface GroupComponentReviewTarget {
  kind: 'group-component';
  componentId: string;
  route: GroupContextFrame[];
  order: number;
}

export interface CanonicalTableColumnDef {
  id: string;
  name: string;
  type: FieldType;
}

export interface CanonicalTableCell {
  columnId: string;
  value: string | null;
  displayValue: string | null;
  confidence: number;
  verified: boolean;
  /** True when verification was applied by a passed business rule. */
  autoVerifiedByBusinessRule?: boolean;
  autoVerifiedRuleIds?: string[];
  isMissing: boolean;
  bboxes: NormalizedBBox[];
  /** Initial extracted state, used by reviewer undo/reset actions. */
  originalValue?: string | null;
  originalDisplayValue?: string | null;
  originalConfidence?: number;
  originalVerified?: boolean;
  originalIsMissing?: boolean;
  /** Optional edit intent used when patching a source extraction. */
  sourceState?: CanonicalEditableSourceState;
  /** Original classic-table coordinates, retained when canonical rows are deleted. */
  sourceLocation?: { rowIndex: number; columnIndex: number };
}

export interface CanonicalTableRow {
  cells: CanonicalTableCell[]; // indexed by columnDef order
  /** Row-level confidence (min of cell confidences) */
  confidence: number;
}

export interface CanonicalTable {
  id: string;
  name: string;
  columnDefs: CanonicalTableColumnDef[];
  /** Data rows only — header is captured in columnDefs */
  rows: CanonicalTableRow[];
}

export type ReviewColumnRole = 'row' | 'context' | 'summary' | 'unknown';

export interface ReviewColumnProfile {
  columnId: string;
  columnName: string;
  role: ReviewColumnRole;
  confidence: number;
  hiddenInRowReview: boolean;
  reasons: string[];
  fillRatio: number;
  dominantRatio: number;
  distinctValueCount: number;
}

export interface ReviewContextGroup {
  id: string;
  label: string;
  columnIds: string[];
  valuesByColumnId: Record<string, string | null>;
  rowIndexes: number[];
  confidence: number;
  reasons: string[];
}

export interface TableReviewProfile {
  tableId: string;
  tableName: string;
  columnProfiles: ReviewColumnProfile[];
  contextColumnIds: string[];
  rowColumnIds: string[];
  contextGroups: ReviewContextGroup[];
}

export interface DocumentReviewProfile {
  version: 1;
  tableProfiles: TableReviewProfile[];
}

export type BusinessRuleStatus = 'passed' | 'failed' | 'blocked';
export type BusinessRuleSeverity = 'info' | 'warning' | 'error';

export type BusinessRuleRelatedTarget =
  | {
      kind: 'field';
      fieldId: string;
      label?: string;
      role?: string;
    }
  | {
      kind: 'cell';
      tableId: string;
      rowIndex: number;
      colIndex: number;
      label?: string;
      role?: string;
    }
  | {
      kind: 'table';
      tableId: string;
      label?: string;
      role?: string;
    };

export interface BusinessRuleResult {
  id: string;
  label: string;
  status: BusinessRuleStatus;
  severity: BusinessRuleSeverity;
  reviewed: boolean;
  message: string;
  formula?: string;
  expected?: string | null;
  actual?: string | null;
  delta?: string | null;
  relatedTargets: BusinessRuleRelatedTarget[];
  fieldContributions?: BusinessRuleFieldContribution[];
  tableContributions?: BusinessRuleTableContribution[];
}

export interface BusinessRuleFieldContribution {
  fieldId: string;
  role: string;
  amount?: string | null;
  message?: string;
}

export interface BusinessRuleTableContribution {
  tableId: string;
  role: string;
  amount?: string | null;
  rowCount?: number;
  message?: string;
}

/** Provenance for a selected document-level index entry. */
export type IndexEntrySource = 'predicted' | 'manual';

/** A single selected document-level indexing code and its review state. */
export interface CanonicalIndexEntry {
  id: string;
  code: string;
  verified: boolean;
  source: IndexEntrySource;
  warning?: string;
}

/** Document-level indexing review state. */
export interface CanonicalIndexingState {
  entries: CanonicalIndexEntry[];
  warnings: string[];
}

export interface CanonicalDocument {
  documentId: string;
  documentType: string;
  documentTypeName: string;
  pageCount: number;
  fields: CanonicalField[];
  tables: CanonicalTable[];
  /** Native field groups, intentionally separate from scalar fields and tables. */
  fieldGroups?: CanonicalFieldGroup[];
  /** Non-blocking projection diagnostics. */
  warnings?: ProjectionWarning[];
  reviewProfile?: DocumentReviewProfile;
  businessRules?: BusinessRuleResult[];
  /**
   * Document-level indexing values validated separately from DU extraction.
   * Its absence is the canonical disabled mode; a present empty state is enabled.
   */
  indexing?: CanonicalIndexingState;
}
