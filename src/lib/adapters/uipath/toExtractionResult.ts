import { DuFramework } from '@uipath/uipath-typescript/document-understanding';
import type { CanonicalDocument, CanonicalField, CanonicalTableCell } from '@/types/canonical';
import type { SdkExtractionResult } from './sdkNormalize';

type ResultsDataPoint = DuFramework.ResultsDataPoint;
type ResultsTable = DuFramework.ResultsTable;
type ResultsTableCell = DuFramework.ResultsTableCell;
type ResultsValue = DuFramework.ResultsValue;

/**
 * Deep-clones JSON-compatible UiPath SDK data.
 */
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isChanged(current: string | null, original: string | null | undefined): boolean {
  return (current ?? null) !== (original ?? null);
}

function valueForField(field: CanonicalField, existing: ResultsValue | undefined): ResultsValue {
  return {
    ...(existing ?? {}),
    value: field.value,
    unformattedValue: field.displayValue ?? field.value,
    confidence: existing?.confidence ?? (field.confidence >= 0 ? field.confidence : 1),
    operatorConfirmed: field.verified,
  };
}

function fieldChanged(field: CanonicalField): boolean {
  return (
    isChanged(field.value, field.originalValue) ||
    isChanged(field.displayValue, field.originalDisplayValue) ||
    field.isMissing !== (field.originalIsMissing ?? false)
  );
}

function patchField(target: ResultsDataPoint, field: CanonicalField): ResultsDataPoint {
  const changed = fieldChanged(field);
  return {
    ...target,
    fieldId: target.fieldId ?? field.id,
    fieldName: target.fieldName ?? field.name,
    isMissing: field.isMissing,
    operatorConfirmed: field.verified,
    validatorNotes: field.notes,
    dataSource: changed ? DuFramework.ResultsDataSource.ManuallyChanged : target.dataSource,
    values: field.isMissing ? [] : [valueForField(field, target.values?.[0])],
  };
}

function valueForCell(cell: CanonicalTableCell, existing: ResultsValue | undefined): ResultsValue {
  return {
    ...(existing ?? {}),
    value: cell.value,
    unformattedValue: cell.displayValue ?? cell.value,
    confidence: existing?.confidence ?? (cell.confidence >= 0 ? cell.confidence : 1),
    operatorConfirmed: cell.verified,
  };
}

function cellChanged(cell: CanonicalTableCell): boolean {
  return (
    isChanged(cell.value, cell.originalValue) ||
    isChanged(cell.displayValue, cell.originalDisplayValue) ||
    cell.isMissing !== (cell.originalIsMissing ?? false)
  );
}

function sourceCellMap(cells: ResultsTableCell[]): Map<string, ResultsTableCell> {
  return new Map(cells.map((cell) => [`${cell.rowIndex ?? 0}:${cell.columnIndex ?? 0}`, cell]));
}

function tableCellDataSource(cell: CanonicalTableCell, source: ResultsTableCell | undefined) {
  if (!source) return DuFramework.ResultsDataSource.Manual;
  if (cellChanged(cell)) return DuFramework.ResultsDataSource.ManuallyChanged;
  return source.dataSource;
}

function patchTable(table: ResultsTable, canonicalTable: CanonicalDocument['tables'][number]): ResultsTable {
  const tableValue = table.values?.[0] ?? {};
  const sourceCells = tableValue.cells ?? [];
  const headerCells = sourceCells.filter((cell) => cell.isHeader || cell.rowIndex === 0);
  const dataRowOffset = headerCells.length > 0 ? 1 : 0;
  const byPosition = sourceCellMap(sourceCells);
  const nextCells: ResultsTableCell[] = [...headerCells.map(clone)];

  canonicalTable.rows.forEach((row, rowIndex) => {
    row.cells.forEach((cell, columnIndex) => {
      const sdkRowIndex = rowIndex + dataRowOffset;
      const source = byPosition.get(`${sdkRowIndex}:${columnIndex}`);
      nextCells.push({
        ...(source ? clone(source) : {}),
        rowIndex: sdkRowIndex,
        columnIndex,
        isHeader: false,
        isMissing: cell.isMissing,
        operatorConfirmed: cell.verified,
        dataSource: tableCellDataSource(cell, source),
        values: cell.isMissing ? [] : [valueForCell(cell, source?.values?.[0])],
      });
    });
  });

  const maxRowIndex = nextCells.reduce((max, cell) => Math.max(max, cell.rowIndex ?? 0), 0);

  return {
    ...table,
    fieldId: table.fieldId ?? canonicalTable.id,
    fieldName: table.fieldName ?? canonicalTable.name,
    isMissing: canonicalTable.rows.length === 0,
    operatorConfirmed: canonicalTable.rows.every((row) => row.cells.every((cell) => cell.verified)),
    values: [
      {
        ...tableValue,
        operatorConfirmed: canonicalTable.rows.every((row) =>
          row.cells.every((cell) => cell.verified)
        ),
        cells: nextCells,
        columnInfo:
          tableValue.columnInfo ??
          canonicalTable.columnDefs.map((column) => ({
            fieldId: column.id,
            fieldName: column.name,
          })),
        numberOfRows: maxRowIndex + 1,
      },
    ],
  };
}

/**
 * Patches an original SDK extraction result with LoopDoc-reviewed canonical values.
 */
export function toValidatedExtractionResult(
  source: SdkExtractionResult,
  document: CanonicalDocument
): SdkExtractionResult {
  const result = clone(source);
  result.resultsDocument = result.resultsDocument ?? {};

  const sourceFields = result.resultsDocument.fields ?? [];
  const fieldsById = new Map(sourceFields.map((field) => [field.fieldId ?? '', field]));
  result.resultsDocument.fields = document.fields.map((field) =>
    patchField(fieldsById.get(field.id) ?? { fieldId: field.id, fieldName: field.name }, field)
  );

  const sourceTables = result.resultsDocument.tables ?? [];
  const tablesById = new Map(sourceTables.map((table) => [table.fieldId ?? '', table]));
  result.resultsDocument.tables = document.tables.map((table) =>
    patchTable(tablesById.get(table.id) ?? { fieldId: table.id, fieldName: table.name }, table)
  );

  result.documentId = result.documentId ?? document.documentId;
  result.resultsDocument.documentTypeId = result.resultsDocument.documentTypeId ?? document.documentType;
  result.resultsDocument.documentTypeName =
    result.resultsDocument.documentTypeName ?? document.documentTypeName;

  return result;
}
