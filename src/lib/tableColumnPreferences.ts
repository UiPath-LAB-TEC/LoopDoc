import type {
  CanonicalDocument,
  CanonicalTable,
  CanonicalTableColumnDef,
} from '@/types/canonical';

export function tableColumnPreferenceKey(
  documentType: string,
  table: Pick<CanonicalTable, 'id'>,
  column: Pick<CanonicalTableColumnDef, 'id'>
): string {
  return [documentType || 'unknown', table.id || 'table', column.id || 'column']
    .map(encodeURIComponent)
    .join('::');
}

export function applyTableColumnNameOverrides(
  document: CanonicalDocument,
  columnNames: Record<string, string>
): CanonicalDocument {
  let changed = false;

  const tables = document.tables.map((table) => {
    let tableChanged = false;
    const columnDefs = table.columnDefs.map((column) => {
      const override = columnNames[
        tableColumnPreferenceKey(document.documentType, table, column)
      ]?.trim();

      if (!override || override === column.name) return column;
      tableChanged = true;
      changed = true;
      return { ...column, name: override };
    });

    return tableChanged ? { ...table, columnDefs } : table;
  });

  return changed ? { ...document, tables } : document;
}
