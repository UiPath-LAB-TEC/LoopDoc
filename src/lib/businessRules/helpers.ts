import type {
  BusinessRuleRelatedTarget,
  CanonicalDocument,
  CanonicalField,
  CanonicalTable,
  CanonicalTableCell,
} from '@/types/canonical';

export function fieldText(field: CanonicalField | undefined): string {
  return (field?.value ?? field?.displayValue ?? '').trim();
}

export function cellText(cell: CanonicalTableCell | undefined): string {
  return (cell?.value ?? cell?.displayValue ?? '').trim();
}

export function normalizedName(value: string): string {
  return value.toLowerCase().replace(/[_/-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function normalizedKey(value: string): string {
  return normalizedName(value).replace(/[^a-z0-9]+/g, '');
}

export function columnText(table: CanonicalTable, colIndex: number): string {
  const column = table.columnDefs[colIndex];
  return normalizedName(`${column?.name ?? ''} ${column?.id ?? ''}`);
}

export function findColumn(table: CanonicalTable, terms: string[]): number {
  return table.columnDefs.findIndex((_, colIndex) => {
    const text = columnText(table, colIndex);
    return terms.every((term) => text.includes(term));
  });
}

export function hasColumn(table: CanonicalTable, terms: string[]): boolean {
  return findColumn(table, terms) >= 0;
}

export function fieldNameText(field: CanonicalField | undefined): string {
  return normalizedName(`${field?.name ?? ''} ${field?.id ?? ''}`);
}

export function findField(document: CanonicalDocument, terms: string[]): CanonicalField | undefined {
  return document.fields.find((field) => {
    const text = fieldNameText(field);
    return terms.every((term) => text.includes(term));
  });
}

export function fieldTarget(
  field: CanonicalField | undefined,
  label: string,
  role: string
): BusinessRuleRelatedTarget | null {
  if (!field) return null;
  return {
    kind: 'field',
    fieldId: field.id,
    label,
    role,
  };
}

export function cellTarget(
  table: CanonicalTable,
  rowIndex: number,
  colIndex: number,
  label: string,
  role: string
): BusinessRuleRelatedTarget | null {
  if (colIndex < 0) return null;
  if (!table.rows[rowIndex]?.cells[colIndex]) return null;
  return {
    kind: 'cell',
    tableId: table.id,
    rowIndex,
    colIndex,
    label,
    role,
  };
}

export function compactTargets(
  targets: Array<BusinessRuleRelatedTarget | null>
): BusinessRuleRelatedTarget[] {
  return targets.filter((target): target is BusinessRuleRelatedTarget => target !== null);
}

export function parseMoneyCents(value: string | null | undefined): number | null {
  const raw = (value ?? '').trim();
  if (!raw) return null;

  const match = raw.match(/-?\(?\d[\d,]*(?:\.\d{1,2})?\)?/);
  if (!match) return null;

  const matched = match[0];
  const negative = matched.includes('-') || (matched.includes('(') && matched.includes(')'));
  const unsigned = matched.replace(/[-(),]/g, '');
  const [wholePart, fractionalPart = ''] = unsigned.split('.');
  const whole = Number.parseInt(wholePart.replace(/,/g, ''), 10);
  if (!Number.isFinite(whole)) return null;

  const cents = Number.parseInt(fractionalPart.padEnd(2, '0').slice(0, 2) || '0', 10);
  if (!Number.isFinite(cents)) return null;

  const valueInCents = whole * 100 + cents;
  return negative ? -valueInCents : valueInCents;
}

export function formatCents(value: number | null): string | null {
  if (value === null) return null;
  const sign = value < 0 ? '-' : '';
  const absolute = Math.abs(value);
  const dollars = Math.floor(absolute / 100).toLocaleString('en-US');
  const cents = String(absolute % 100).padStart(2, '0');
  return `${sign}${dollars}.${cents}`;
}

export function parsePercentBasisPoints(value: string | null | undefined): number | null {
  const raw = (value ?? '').trim();
  if (!raw) return null;

  const match = raw.match(/-?\d[\d,]*(?:\.\d+)?\s*%?/);
  if (!match) return null;

  const matched = match[0].trim();
  const hasPercentSign = matched.includes('%');
  const numeric = Number.parseFloat(matched.replace(/[,%\s]/g, ''));
  if (!Number.isFinite(numeric) || numeric < 0) return null;

  const percent = !hasPercentSign && numeric > 0 && numeric < 1 ? numeric * 100 : numeric;
  if (percent > 100) return null;

  return Math.round(percent * 100);
}

export function formatPercentBasisPoints(value: number | null): string | null {
  if (value === null) return null;

  const percent = value / 100;
  const formatted = Number.isInteger(percent)
    ? percent.toFixed(0)
    : percent.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${formatted}%`;
}
