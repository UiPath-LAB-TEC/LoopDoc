import type { CanonicalDocument, CanonicalField, CanonicalFieldGroup, CanonicalGroupComponent, CanonicalTableCell } from '@/types/canonical';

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

/** Snapshots group-only state needed to restore all reviewer-editable leaf properties. */
function snapshotGroupComponent(component: CanonicalGroupComponent): CanonicalGroupComponent {
  if (component.originalGroupState) return component;
  return {
    ...component,
    originalGroupState: {
      values: component.values.map((value) => ({ ...value, bboxes: [...value.bboxes] })),
      value: component.value,
      displayValue: component.displayValue,
      confidence: component.confidence,
      verified: component.verified,
      isMissing: component.isMissing,
      bboxes: [...component.bboxes],
    },
  };
}

/** Recursively snapshots native group leaves without changing scalar/table behavior. */
function snapshotGroup(group: CanonicalFieldGroup): CanonicalFieldGroup {
  return {
    ...group,
    occurrences: group.occurrences.map((occurrence) => ({
      ...occurrence,
      children: occurrence.children.map((child) => child.kind === 'component' ? snapshotGroupComponent(child) : snapshotGroup(child)),
    })),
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
    fieldGroups: document.fieldGroups?.map(snapshotGroup),
  };
}

export function originalDraftValue(item: {
  originalValue?: string | null;
  originalDisplayValue?: string | null;
}): string {
  return item.originalValue ?? item.originalDisplayValue ?? '';
}
