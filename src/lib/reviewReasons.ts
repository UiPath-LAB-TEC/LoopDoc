import type { CanonicalDocument, FieldType } from '@/types/canonical';
import type { ConfidenceThresholds } from '@/lib/utils';
import { DEFAULT_THRESHOLDS } from '@/lib/utils';

export type ReasonColor = 'red' | 'amber' | 'blue' | 'gray';

export interface ReviewReason {
  label: string;
  color: ReasonColor;
}

function looksLikeDate(value: string): boolean {
  const v = value.trim();
  return (
    /^\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}$/.test(v) ||
    /^\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}$/.test(v) ||
    /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{2,4}$/i.test(v)
  );
}

function looksLikeNumber(value: string): boolean {
  const stripped = value.trim().replace(/[$€£,\s]/g, '').replace(/^\(([^)]+)\)$/, '-$1');
  return stripped.length > 0 && !isNaN(Number(stripped));
}

function hasFormatMismatch(value: string, type: FieldType): boolean {
  if (type === 'date') return !looksLikeDate(value);
  if (type === 'number') return !looksLikeNumber(value);
  if (type === 'boolean') return !/^(true|false|yes|no|1|0)$/i.test(value.trim());
  return false;
}

export function fieldReviewReasons(
  field: {
    value: string | null;
    displayValue?: string | null;
    confidence: number;
    verified: boolean;
    isMissing: boolean;
    originalValue?: string | null;
    type?: FieldType;
  },
  document?: CanonicalDocument | null,
  fieldId?: string,
  thresholds: ConfidenceThresholds = DEFAULT_THRESHOLDS
): ReviewReason[] {
  if (field.verified || field.isMissing) return [];

  const reasons: ReviewReason[] = [];

  const isEmpty = !field.value && !field.displayValue;
  if (isEmpty) {
    reasons.push({ label: 'Not extracted', color: 'red' });
    return reasons.slice(0, 2);
  }

  if (field.confidence >= 0 && field.confidence < thresholds.veryLow) {
    reasons.push({ label: 'Very low confidence', color: 'red' });
  } else if (field.confidence >= thresholds.veryLow && field.confidence < thresholds.low) {
    reasons.push({ label: 'Low confidence', color: 'amber' });
  }

  const valueToCheck = field.value ?? field.displayValue ?? '';
  if (field.type && field.type !== 'text' && field.type !== 'unknown' && valueToCheck) {
    if (hasFormatMismatch(valueToCheck, field.type)) {
      reasons.push({ label: 'Format mismatch', color: 'amber' });
    }
  }

  if (
    field.originalValue !== undefined &&
    field.originalValue !== null &&
    field.value !== field.originalValue
  ) {
    reasons.push({ label: 'Value edited', color: 'blue' });
  }

  if (reasons.length === 0) {
    reasons.push({ label: 'Not yet reviewed', color: 'gray' });
  }

  return reasons.slice(0, 2);
}

export function cellReviewReasons(
  cell: {
    value: string | null;
    displayValue?: string | null;
    confidence: number;
    verified: boolean;
    isMissing: boolean;
    originalValue?: string | null;
  },
  colType: FieldType,
  document?: CanonicalDocument | null,
  tableId?: string,
  rowIndex?: number,
  colIndex?: number,
  thresholds: ConfidenceThresholds = DEFAULT_THRESHOLDS
): ReviewReason[] {
  if (cell.verified || cell.isMissing) return [];

  const reasons: ReviewReason[] = [];

  const isEmpty = !cell.value && !cell.displayValue;
  if (isEmpty) {
    reasons.push({ label: 'Not extracted', color: 'red' });
    return reasons.slice(0, 2);
  }

  if (cell.confidence >= 0 && cell.confidence < thresholds.veryLow) {
    reasons.push({ label: 'Very low confidence', color: 'red' });
  } else if (cell.confidence >= thresholds.veryLow && cell.confidence < thresholds.low) {
    reasons.push({ label: 'Low confidence', color: 'amber' });
  }

  const valueToCheck = cell.value ?? cell.displayValue ?? '';
  if (colType !== 'text' && colType !== 'unknown' && valueToCheck) {
    if (hasFormatMismatch(valueToCheck, colType)) {
      reasons.push({ label: 'Format mismatch', color: 'amber' });
    }
  }

  if (
    cell.originalValue !== undefined &&
    cell.originalValue !== null &&
    cell.value !== cell.originalValue
  ) {
    reasons.push({ label: 'Value edited', color: 'blue' });
  }

  if (reasons.length === 0) {
    reasons.push({ label: 'Not yet reviewed', color: 'gray' });
  }

  return reasons.slice(0, 2);
}

export function reasonColorClass(color: ReasonColor): string {
  if (color === 'red') return 'text-[var(--workspace-danger-text)]';
  if (color === 'amber') return 'text-[var(--workspace-warning-text)]';
  if (color === 'blue') return 'text-[var(--workspace-accent-strong)]';
  return 'text-[var(--workspace-text-dim)]';
}
