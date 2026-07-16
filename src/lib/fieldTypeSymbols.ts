import type { FieldType } from '@/types/canonical';

const FIELD_TYPE_SYMBOLS: Record<FieldType, string> = {
  text: 'Aa',
  name: 'Nm',
  address: 'Ad',
  keyword: 'Kw',
  set: 'Set',
  number: '01',
  monetaryQuantity: '$',
  date: 'Dt',
  boolean: 'Yn',
  table: 'Tbl',
  fieldGroup: 'Grp',
  internal: 'Int',
  unknown: '?',
};

const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Text',
  name: 'Name',
  address: 'Address',
  keyword: 'Keyword',
  set: 'Set',
  number: 'Number',
  monetaryQuantity: 'Monetary quantity',
  date: 'Date',
  boolean: 'Boolean',
  table: 'Table',
  fieldGroup: 'Field group',
  internal: 'Internal',
  unknown: 'Unknown',
};

/** Returns the compact UI symbol for a canonical field type. */
export function fieldTypeSymbol(type: FieldType): string {
  return FIELD_TYPE_SYMBOLS[type];
}

/** Returns a readable label for a canonical field type. */
export function fieldTypeLabel(type: FieldType): string {
  return FIELD_TYPE_LABELS[type];
}
