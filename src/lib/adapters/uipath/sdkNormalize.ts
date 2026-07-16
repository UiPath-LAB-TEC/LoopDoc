import type { DuFramework } from '@uipath/uipath-typescript/document-understanding';
import type {
  CanonicalDocument,
  CanonicalField,
  CanonicalFieldValue,
  CanonicalTable,
  CanonicalTableCell,
  CanonicalTableColumnDef,
  CanonicalTableRow,
  FieldType,
  NormalizedBBox,
} from '@/types/canonical';

export type SdkExtractionResult = DuFramework.ExtractionResult;
type SdkResultsValue = DuFramework.ResultsValue;
type SdkResultsValueTokens = DuFramework.ResultsValueTokens;
type SdkResultsDataPoint = DuFramework.ResultsDataPoint;
type SdkResultsTable = DuFramework.ResultsTable;
type SdkResultsTableCell = DuFramework.ResultsTableCell;
type SdkFieldGroupValue = SdkResultsValue & {
  components?: SdkResultsDataPoint[];
};

interface NormalizeSdkExtractionOptions {
  taxonomy?: unknown | null;
}

interface ExtractBboxOptions {
  preferZeroLengthTokens?: boolean;
}

interface FieldTypeHints {
  fieldId?: string | null;
  fieldName?: string | null;
}

type FieldTypeMap = Map<string, unknown>;

/**
 * Returns true when a value looks like an SDK-style UiPath extraction result.
 */
export function isSdkExtractionResult(value: unknown): value is SdkExtractionResult {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'resultsDocument' in value &&
      typeof (value as SdkExtractionResult).resultsDocument === 'object'
  );
}

function isPascalExtractionResult(value: unknown): boolean {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'ResultsDocument' in value &&
      typeof (value as { ResultsDocument?: unknown }).ResultsDocument === 'object'
  );
}

function camelCaseUiPathKey(key: string): string {
  return key.charAt(0).toLowerCase() + key.slice(1);
}

function camelCaseUiPathKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelCaseUiPathKeys);
  if (!value || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
      camelCaseUiPathKey(key),
      camelCaseUiPathKeys(entry),
    ])
  );
}

/**
 * Extracts an SDK-style extraction result from either a direct result or a wrapper.
 */
export function sdkExtractionResultFromRaw(raw: unknown): SdkExtractionResult | null {
  if (isSdkExtractionResult(raw)) return raw;
  if (isPascalExtractionResult(raw)) return camelCaseUiPathKeys(raw) as SdkExtractionResult;

  if (raw && typeof raw === 'object' && 'extractionResult' in raw) {
    const nested = (raw as { extractionResult?: unknown }).extractionResult;
    return sdkExtractionResultFromRaw(nested);
  }

  if (raw && typeof raw === 'object' && 'ExtractionResult' in raw) {
    const nested = (raw as { ExtractionResult?: unknown }).ExtractionResult;
    return sdkExtractionResultFromRaw(nested);
  }

  return null;
}

function normalizeBox(
  token: SdkResultsValueTokens,
  box: number[],
  widthScale = 1
): NormalizedBBox | null {
  const pageWidth = token.pageWidth ?? 0;
  const pageHeight = token.pageHeight ?? 0;
  if (box.length < 4 || pageWidth <= 0 || pageHeight <= 0) return null;
  const width = Math.min(box[2] * widthScale, pageWidth - box[1]);

  return {
    page: token.page ?? 0,
    x: box[1] / pageWidth,
    y: box[0] / pageHeight,
    w: width / pageWidth,
    h: box[3] / pageHeight,
  };
}

function decimalDisplayText(value: SdkResultsValue): string | null {
  const text = String(value.unformattedValue ?? value.value ?? '').trim();
  return /^-?\d+(?:,\d{3})*(?:\.\d+)$/.test(text) ? text : null;
}

function singleTokenDecimalWidthScale(
  value: SdkResultsValue,
  tokens: SdkResultsValueTokens[]
): number {
  if (tokens.length !== 1) return 1;
  const tokenLength = tokens[0].textLength ?? 0;
  const displayText = decimalDisplayText(value);
  if (!displayText || tokenLength <= 0 || displayText.length <= tokenLength) return 1;
  return displayText.length / tokenLength;
}

function valueTokens(
  value: SdkResultsValue,
  options: ExtractBboxOptions
): SdkResultsValueTokens[] {
  const tokens = value.reference?.tokens ?? [];
  if (!options.preferZeroLengthTokens) return tokens;

  const zeroLengthTokens = tokens.filter((token) => token.textLength === 0);
  return zeroLengthTokens.length > 0 && zeroLengthTokens.length < tokens.length
    ? zeroLengthTokens
    : tokens;
}

function extractBboxes(
  values: SdkResultsValue[] | null | undefined,
  options: ExtractBboxOptions = {}
): NormalizedBBox[] {
  const bboxes: NormalizedBBox[] = [];
  for (const value of values ?? []) {
    const tokens = valueTokens(value, options);
    const widthScale = singleTokenDecimalWidthScale(value, tokens);
    for (const token of tokens) {
      for (const box of token.boxes ?? []) {
        const normalized = normalizeBox(token, box, widthScale);
        if (normalized) bboxes.push(normalized);
      }
    }
  }
  return bboxes;
}

function fieldTypeFromName(hints: FieldTypeHints): FieldType | null {
  const label = `${hints.fieldId ?? ''} ${hints.fieldName ?? ''}`.toLowerCase();
  if (/(^|[\s._-])(address|addr)([\s._-]|$)/.test(label)) return 'address';
  return null;
}

function mapFieldType(uiType: unknown, hints: FieldTypeHints = {}): FieldType {
  const normalizedType = String(uiType ?? '').toLowerCase();
  switch (normalizedType) {
    case 'boolean':
      return 'boolean';
    case 'date':
      return 'date';
    case 'number':
      return 'number';
    case 'table':
      return 'table';
    case 'text':
      return fieldTypeFromName(hints) ?? 'text';
    case 'name':
      return 'name';
    case 'address':
      return 'address';
    case 'keyword':
      return 'keyword';
    case 'set':
      return 'set';
    case 'internal':
      return 'internal';
    case 'fieldgroup':
      return 'fieldGroup';
    case 'monetaryquantity':
      return 'monetaryQuantity';
    default:
      return fieldTypeFromName(hints) ?? 'unknown';
  }
}

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function addTaxonomyFieldTypes(value: unknown, fieldTypes: FieldTypeMap): void {
  if (Array.isArray(value)) {
    value.forEach((entry) => addTaxonomyFieldTypes(entry, fieldTypes));
    return;
  }

  const record = objectRecord(value);
  if (!record) return;

  const fieldId = record.fieldId ?? record.FieldId;
  const fieldType = record.type ?? record.Type ?? record.fieldType ?? record.FieldType;
  if (typeof fieldId === 'string' && fieldId && fieldType) {
    fieldTypes.set(fieldId, fieldType);
    const shortId = fieldId.split('.').pop();
    if (shortId) fieldTypes.set(shortId, fieldType);
  }

  const fields = record.fields ?? record.Fields;
  const components = record.components ?? record.Components;
  const documentTypes = record.documentTypes ?? record.DocumentTypes;
  addTaxonomyFieldTypes(documentTypes, fieldTypes);
  addTaxonomyFieldTypes(fields, fieldTypes);
  addTaxonomyFieldTypes(components, fieldTypes);
}

function taxonomyFieldTypeMap(taxonomy: unknown): FieldTypeMap {
  const fieldTypes: FieldTypeMap = new Map();
  addTaxonomyFieldTypes(taxonomy, fieldTypes);
  return fieldTypes;
}

function taxonomyType(fieldTypes: FieldTypeMap, fieldId: string | null | undefined): unknown {
  if (!fieldId) return undefined;
  return fieldTypes.get(fieldId) ?? fieldTypes.get(fieldId.split('.').pop() ?? '');
}

function prefersZeroLengthTokenBboxes(field: SdkResultsDataPoint | undefined): boolean {
  return String(field?.fieldType ?? '').toLowerCase() === 'date';
}

function normalizeFieldValue(
  value: SdkResultsValue,
  options: ExtractBboxOptions = {}
): CanonicalFieldValue {
  const normalizedValue = value.value ?? null;
  return {
    value: normalizedValue,
    displayValue: value.unformattedValue ?? normalizedValue,
    confidence: value.confidence ?? -1,
    verified: value.operatorConfirmed ?? false,
    bboxes: extractBboxes([value], options),
  };
}

function normalizeField(field: SdkResultsDataPoint, fieldTypes: FieldTypeMap): CanonicalField | null {
  if (String(field.fieldType ?? '').toLowerCase() === 'table') return null;
  if (isFieldGroup(field)) return null;

  const bboxOptions = {
    preferZeroLengthTokens: prefersZeroLengthTokenBboxes(field),
  };
  const values = (field.values ?? []).map((value) => normalizeFieldValue(value, bboxOptions));
  const primary = values[0] ?? null;

  return {
    id: field.fieldId ?? '',
    name: field.fieldName ?? field.fieldId ?? '',
    type: mapFieldType(taxonomyType(fieldTypes, field.fieldId) ?? field.fieldType, field),
    isMissing: field.isMissing ?? false,
    values,
    value: primary?.value ?? null,
    displayValue: primary?.displayValue ?? null,
    confidence: primary?.confidence ?? -1,
    verified: field.operatorConfirmed ?? false,
    bboxes: extractBboxes(field.values, bboxOptions),
    notes: field.validatorNotes ?? '',
  };
}

function fieldGroupValues(field: SdkResultsDataPoint): SdkFieldGroupValue[] {
  return (field.values ?? []) as SdkFieldGroupValue[];
}

function fieldGroupComponents(value: SdkFieldGroupValue | undefined): SdkResultsDataPoint[] {
  return value?.components ?? [];
}

function isFieldGroup(field: SdkResultsDataPoint): boolean {
  return (
    String(field.fieldType ?? '').toLowerCase() === 'fieldgroup' ||
    fieldGroupValues(field).some((value) => fieldGroupComponents(value).length > 0)
  );
}

function fieldGroupColumnComponents(values: SdkFieldGroupValue[]): SdkResultsDataPoint[] {
  const columns: SdkResultsDataPoint[] = [];
  const seen = new Set<string>();

  values.forEach((value) => {
    fieldGroupComponents(value).forEach((component) => {
      const fieldId = component.fieldId ?? '';
      if (!fieldId || seen.has(fieldId)) return;
      seen.add(fieldId);
      columns.push(component);
    });
  });

  return columns;
}

function normalizeFieldGroupFields(
  field: SdkResultsDataPoint,
  fieldTypes: FieldTypeMap
): CanonicalField[] {
  const values = fieldGroupValues(field).filter((value) => fieldGroupComponents(value).length > 0);
  if (values.length !== 1) return [];

  return fieldGroupComponents(values[0])
    .map((component) => normalizeField(component, fieldTypes))
    .filter((component): component is CanonicalField => component !== null);
}

function normalizeFieldGroupCell(
  component: SdkResultsDataPoint | undefined,
  columnId: string
): CanonicalTableCell {
  const value = primaryFieldValue(component);
  const normalizedValue = value?.value ?? null;
  const bboxOptions = {
    preferZeroLengthTokens: prefersZeroLengthTokenBboxes(component),
  };

  return {
    columnId,
    value: normalizedValue,
    displayValue: value?.unformattedValue ?? normalizedValue,
    confidence: value?.confidence ?? -1,
    verified: component?.operatorConfirmed ?? false,
    isMissing: component?.isMissing ?? true,
    bboxes: extractBboxes(component?.values, bboxOptions),
  };
}

function normalizeFieldGroupTable(
  field: SdkResultsDataPoint,
  fieldTypes: FieldTypeMap
): CanonicalTable | null {
  const values = fieldGroupValues(field).filter((value) => fieldGroupComponents(value).length > 0);
  if (values.length <= 1) return null;

  const columnComponents = fieldGroupColumnComponents(values);
  const columnDefs: CanonicalTableColumnDef[] = columnComponents.map((column) => ({
    id: column.fieldId ?? '',
    name: column.fieldName ?? column.fieldId ?? '',
    type: mapFieldType(taxonomyType(fieldTypes, column.fieldId) ?? column.fieldType, column),
  }));

  const rows: CanonicalTableRow[] = values.map((value) => {
    const componentsById = new Map(
      fieldGroupComponents(value).map((component) => [component.fieldId ?? '', component])
    );
    const cells = columnDefs.map((column) =>
      normalizeFieldGroupCell(componentsById.get(column.id), column.id)
    );
    const validConfidences = cells.map((cell) => cell.confidence).filter((confidence) => confidence >= 0);

    return {
      cells,
      confidence: validConfidences.length > 0 ? Math.min(...validConfidences) : -1,
    };
  });

  return {
    id: field.fieldId ?? '',
    name: field.fieldName ?? field.fieldId ?? '',
    columnDefs,
    rows,
  };
}

function primaryCellValue(cell: SdkResultsTableCell | undefined): SdkResultsValue | null {
  return cell?.values?.[0] ?? null;
}

function primaryFieldValue(field: SdkResultsDataPoint | undefined): SdkResultsValue | null {
  return field?.values?.[0] ?? null;
}

function normalizeTable(table: SdkResultsTable, fieldTypes: FieldTypeMap): CanonicalTable | null {
  const tableValue = table.values?.[0];
  if (!tableValue) return null;

  const columnDefs: CanonicalTableColumnDef[] = (tableValue.columnInfo ?? []).map((column) => ({
    id: column.fieldId ?? '',
    name: column.fieldName ?? column.fieldId ?? '',
    type: mapFieldType(taxonomyType(fieldTypes, column.fieldId) ?? column.fieldType, column),
  }));

  const cells = tableValue.cells ?? [];
  const maxRow = cells.reduce((max, cell) => Math.max(max, cell.rowIndex ?? 0), 0);
  const firstDataRow = cells.some((cell) => cell.isHeader || cell.rowIndex === 0) ? 1 : 0;
  const rows: CanonicalTableRow[] = [];

  for (let rowIndex = firstDataRow; rowIndex <= maxRow; rowIndex++) {
    const rowCells: CanonicalTableCell[] = columnDefs.map((column, columnIndex) => {
      const sourceCell = cells.find(
        (cell) => cell.rowIndex === rowIndex && cell.columnIndex === columnIndex
      );
      const sourceValue = primaryCellValue(sourceCell);
      const value = sourceValue?.value ?? null;

      return {
        columnId: column.id,
        value,
        displayValue: sourceValue?.unformattedValue ?? value,
        confidence: sourceValue?.confidence ?? -1,
        verified: sourceCell?.operatorConfirmed ?? false,
        isMissing: sourceCell?.isMissing ?? true,
        bboxes: extractBboxes(sourceCell?.values),
      };
    });
    const validConfidences = rowCells.map((cell) => cell.confidence).filter((confidence) => confidence >= 0);
    rows.push({
      cells: rowCells,
      confidence: validConfidences.length > 0 ? Math.min(...validConfidences) : -1,
    });
  }

  return {
    id: table.fieldId ?? '',
    name: table.fieldName ?? table.fieldId ?? '',
    columnDefs,
    rows,
  };
}

/**
 * Converts an SDK-style UiPath extraction result into LoopDoc canonical state.
 */
export function normalizeSdkExtractionResult(
  result: SdkExtractionResult,
  options: NormalizeSdkExtractionOptions = {}
): CanonicalDocument {
  const document = result.resultsDocument;
  if (!document) {
    throw new Error('UiPath extraction result is missing resultsDocument.');
  }
  const fieldTypes = taxonomyFieldTypeMap(options.taxonomy);
  const sourceFields = document.fields ?? [];

  return {
    documentId: result.documentId ?? '',
    documentType: document.documentTypeId ?? '',
    documentTypeName: document.documentTypeName ?? '',
    pageCount: document.bounds?.pageCount ?? 1,
    fields: sourceFields
      .flatMap((field) =>
        isFieldGroup(field)
          ? normalizeFieldGroupFields(field, fieldTypes)
          : [normalizeField(field, fieldTypes)]
      )
      .filter((field): field is CanonicalField => field !== null),
    tables: [
      ...(document.tables ?? []).map((table) => normalizeTable(table, fieldTypes)),
      ...sourceFields.map((field) => normalizeFieldGroupTable(field, fieldTypes)),
    ]
      .filter((table): table is CanonicalTable => table !== null),
  };
}
