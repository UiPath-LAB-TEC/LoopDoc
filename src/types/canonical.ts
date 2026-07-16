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

export interface CanonicalDocument {
  documentId: string;
  documentType: string;
  documentTypeName: string;
  pageCount: number;
  fields: CanonicalField[];
  tables: CanonicalTable[];
  reviewProfile?: DocumentReviewProfile;
  businessRules?: BusinessRuleResult[];
}
