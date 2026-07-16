import { DuFramework } from '@uipath/uipath-typescript/document-understanding';
import type { CanonicalDocument, CanonicalField, CanonicalTableCell } from '@/types/canonical';
import type { SdkExtractionResult } from './sdkNormalize';

type ResultsDataPoint = DuFramework.ResultsDataPoint;
type ResultsTable = DuFramework.ResultsTable;
type ResultsTableCell = DuFramework.ResultsTableCell;
type ResultsValue = DuFramework.ResultsValue;
type ResultsFieldGroupValue = ResultsValue & {
  components?: ResultsDataPoint[];
};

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

function fieldGroupValues(field: ResultsDataPoint): ResultsFieldGroupValue[] {
  return (field.values ?? []) as ResultsFieldGroupValue[];
}

function fieldGroupComponents(value: ResultsFieldGroupValue | undefined): ResultsDataPoint[] {
  return value?.components ?? [];
}

function isFieldGroup(field: ResultsDataPoint): boolean {
  return (
    String(field.fieldType ?? '').toLowerCase() === 'fieldgroup' ||
    fieldGroupValues(field).some((value) => fieldGroupComponents(value).length > 0)
  );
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

function patchFieldGroupComponentCell(
  target: ResultsDataPoint,
  cell: CanonicalTableCell,
  columnName: string
): ResultsDataPoint {
  const changed = cellChanged(cell);
  return {
    ...target,
    fieldId: target.fieldId ?? cell.columnId,
    fieldName: target.fieldName ?? columnName,
    isMissing: cell.isMissing,
    operatorConfirmed: cell.verified,
    dataSource: changed ? DuFramework.ResultsDataSource.ManuallyChanged : target.dataSource,
    values: cell.isMissing ? [] : [valueForCell(cell, target.values?.[0])],
  };
}

function fieldGroupComponentTemplate(
  values: ResultsFieldGroupValue[],
  columnId: string
): ResultsDataPoint | undefined {
  for (const value of values) {
    const component = fieldGroupComponents(value).find((candidate) => candidate.fieldId === columnId);
    if (component) return component;
  }
  return undefined;
}

function patchFieldGroupFields(
  field: ResultsDataPoint,
  fieldsById: Map<string, CanonicalField>
): ResultsDataPoint {
  const values = fieldGroupValues(field);
  const nextValues = values.map((value) => {
    const components = fieldGroupComponents(value);
    const nextComponents = components.map((component) => {
      const canonicalField = fieldsById.get(component.fieldId ?? '');
      return canonicalField ? patchField(component, canonicalField) : clone(component);
    });

    return {
      ...clone(value),
      components: nextComponents,
      operatorConfirmed:
        nextComponents.length > 0 && nextComponents.every((component) => component.operatorConfirmed),
    };
  });

  return {
    ...field,
    values: nextValues,
    operatorConfirmed:
      nextValues.length > 0 &&
      nextValues.every((value) =>
        fieldGroupComponents(value).every((component) => component.operatorConfirmed)
      ),
  };
}

function patchFieldGroupTable(
  field: ResultsDataPoint,
  table: CanonicalDocument['tables'][number]
): ResultsDataPoint {
  const sourceValues = fieldGroupValues(field);
  const nextValues = table.rows.map((row, rowIndex) => {
    const sourceValue = sourceValues[rowIndex];
    const componentsById = new Map(
      fieldGroupComponents(sourceValue).map((component) => [component.fieldId ?? '', component])
    );
    const nextComponents = table.columnDefs.map((column, columnIndex) => {
      const sourceComponent =
        componentsById.get(column.id) ?? fieldGroupComponentTemplate(sourceValues, column.id);
      return patchFieldGroupComponentCell(
        sourceComponent ? clone(sourceComponent) : { fieldId: column.id, fieldName: column.name },
        row.cells[columnIndex],
        column.name
      );
    });

    return {
      ...(sourceValue ? clone(sourceValue) : {}),
      components: nextComponents,
      confidence: row.confidence >= 0 ? row.confidence : sourceValue?.confidence,
      operatorConfirmed: row.cells.every((cell) => cell.verified),
    };
  });

  return {
    ...field,
    isMissing: nextValues.length === 0,
    operatorConfirmed:
      nextValues.length > 0 &&
      table.rows.every((row) => row.cells.every((cell) => cell.verified)),
    values: nextValues,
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
  const fieldsById = new Map(document.fields.map((field) => [field.id, field]));
  const fieldGroupTablesById = new Map(document.tables.map((table) => [table.id, table]));
  result.resultsDocument.fields = sourceFields.map((field) => {
    if (isFieldGroup(field)) {
      const table = fieldGroupTablesById.get(field.fieldId ?? '');
      return table ? patchFieldGroupTable(field, table) : patchFieldGroupFields(field, fieldsById);
    }

    const canonicalField = fieldsById.get(field.fieldId ?? '');
    return canonicalField ? patchField(field, canonicalField) : clone(field);
  });

  const sourceTables = result.resultsDocument.tables ?? [];
  result.resultsDocument.tables = sourceTables.map((table) => {
    const canonicalTable = document.tables.find((candidate) => candidate.id === table.fieldId);
    return canonicalTable ? patchTable(table, canonicalTable) : clone(table);
  });

  result.documentId = result.documentId ?? document.documentId;
  result.resultsDocument.documentTypeId = result.resultsDocument.documentTypeId ?? document.documentType;
  result.resultsDocument.documentTypeName =
    result.resultsDocument.documentTypeName ?? document.documentTypeName;

  return result;
}
