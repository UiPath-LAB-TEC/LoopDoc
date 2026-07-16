import type { CanonicalDocument, CanonicalField, CanonicalTableCell } from '@/types/canonical';

function hasOwnValue<T extends object>(item: T, key: keyof T): boolean {
  return Object.prototype.hasOwnProperty.call(item, key);
}

function snapshotField(field: CanonicalField): CanonicalField {
  if (hasOwnValue(field, 'originalValue')) return field;

  return {
    ...field,
    originalValue: field.value,
    originalDisplayValue: field.displayValue,
    originalConfidence: field.confidence,
    originalVerified: field.verified,
    originalIsMissing: field.isMissing,
  };
}

function snapshotCell(cell: CanonicalTableCell): CanonicalTableCell {
  if (hasOwnValue(cell, 'originalValue')) return cell;

  return {
    ...cell,
    originalValue: cell.value,
    originalDisplayValue: cell.displayValue,
    originalConfidence: cell.confidence,
    originalVerified: cell.verified,
    originalIsMissing: cell.isMissing,
  };
}

export function withOriginalValueSnapshots(document: CanonicalDocument): CanonicalDocument {
  return {
    ...document,
    fields: document.fields.map(snapshotField),
    tables: document.tables.map((table) => ({
      ...table,
      rows: table.rows.map((row) => ({
        ...row,
        cells: row.cells.map(snapshotCell),
      })),
    })),
  };
}

export function originalDraftValue(item: {
  originalValue?: string | null;
  originalDisplayValue?: string | null;
}): string {
  return item.originalValue ?? item.originalDisplayValue ?? '';
}
