import type { DuFramework } from '@uipath/uipath-typescript/document-understanding';
import type {
  CanonicalDocument,
  CanonicalField,
  CanonicalFieldValue,
  CanonicalFieldGroup,
  CanonicalGroupComponent,
  CanonicalGroupOccurrence,
  CanonicalGroupSchemaNode,
  CanonicalSourceCollection,
  CanonicalSourceProvenance,
  CanonicalTable,
  CanonicalTableCell,
  CanonicalTableColumnDef,
  CanonicalTableRow,
  FieldType,
  NormalizedBBox,
  ProjectionWarning,
} from '@/types/canonical';
import type { ExtractionResultCasing } from '@/lib/uipath/validationArtifacts';
import { deriveGroupConfirmation } from '@/lib/fieldGroups';

export type SdkExtractionResult = DuFramework.ExtractionResult;
type SdkResultsValue = DuFramework.ResultsValue;
type SdkResultsValueTokens = DuFramework.ResultsValueTokens;
type SdkResultsDataPoint = DuFramework.ResultsDataPoint;
type SdkResultsTable = DuFramework.ResultsTable;
type SdkResultsTableCell = DuFramework.ResultsTableCell;
type SdkFieldGroupValue = SdkResultsValue & {
  components?: SdkResultsDataPoint[];
};

export interface NormalizeSdkExtractionOptions {
  taxonomy?: unknown | null;
  sourceExtractionResult?: Record<string, unknown>;
  sourceCasing?: ExtractionResultCasing;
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
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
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
        ...(sourceCell ? { sourceLocation: { rowIndex, columnIndex } } : {}),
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

type GroupDataPoint = SdkResultsDataPoint & { values?: GroupValue[] | null };
type GroupValue = SdkResultsValue & { components?: unknown[] | null };

/** Creates a stable source identity without deriving it from mutable canonical arrays. */
function sourceProvenance(documentId: string, sourcePath: Array<string | number>): CanonicalSourceProvenance {
  const semanticPath = sourcePath.map((segment) => ({
    resultsDocument: 'ResultsDocument', fields: 'Fields', values: 'Values', components: 'Components',
  })[String(segment)] ?? segment);
  return { sourceId: `src:${documentId}:/${semanticPath.map(String).join('/')}`, sourcePath };
}

function sourceKeys(casing: ExtractionResultCasing): { document: string; fields: string; values: string; components: string } {
  return casing === 'pascal'
    ? { document: 'ResultsDocument', fields: 'Fields', values: 'Values', components: 'Components' }
    : { document: 'resultsDocument', fields: 'fields', values: 'values', components: 'components' };
}

function sourcePathKeys(path: ReadonlyArray<string | number>): { values: string; components: string; reference: string; tokens: string; boxes: string } {
  return path.includes('resultsDocument')
    ? { values: 'values', components: 'components', reference: 'reference', tokens: 'tokens', boxes: 'boxes' }
    : { values: 'Values', components: 'Components', reference: 'Reference', tokens: 'Tokens', boxes: 'Boxes' };
}

function groupFieldType(field: SdkResultsDataPoint, taxonomyNode: Record<string, unknown> | null): FieldType {
  return mapFieldType(
    taxonomyNode?.fieldType ?? taxonomyNode?.FieldType ?? taxonomyNode?.type ?? taxonomyNode?.Type ?? field.fieldType,
    field
  );
}

/** Returns whether source values contain a non-empty, structurally valid components collection. */
function hasGroupComponents(field: GroupDataPoint): boolean {
  return Array.isArray(field.values) && field.values.some((value) => {
    const record = objectRecord(value);
    return Boolean(record && Array.isArray(record.components) && record.components.length > 0);
  });
}

/** Identifies a group from its source type, scoped taxonomy, or component structure. */
function isGroup(field: GroupDataPoint, taxonomyNode: Record<string, unknown> | null = null): boolean {
  return String(field.fieldType ?? '').toLowerCase() === 'fieldgroup' ||
    String(taxonomyNode?.fieldType ?? taxonomyNode?.FieldType ?? taxonomyNode?.type ?? taxonomyNode?.Type ?? '').toLowerCase() === 'fieldgroup' ||
    hasGroupComponents(field);
}

type PendingWarning = Omit<ProjectionWarning, 'id'>;
type WarningContext = Pick<ProjectionWarning, 'groupId' | 'occurrenceId' | 'componentId'> & {
  name?: string;
};

function warningDetails(context: WarningContext): Pick<ProjectionWarning, 'groupId' | 'occurrenceId' | 'componentId'> {
  const { groupId, occurrenceId, componentId } = context;
  return { ...(groupId ? { groupId } : {}), ...(occurrenceId ? { occurrenceId } : {}), ...(componentId ? { componentId } : {}) };
}

function warningCollector(): { warnings: ProjectionWarning[]; add: (warning: PendingWarning) => void } {
  const warnings: ProjectionWarning[] = [];
  const ids = new Set<string>();
  return {
    warnings,
    add(warning) {
      const id = `${warning.code}:${warning.sourcePath.join('/')}`;
      if (!ids.has(id)) {
        ids.add(id);
        warnings.push({ ...warning, id });
      }
    },
  };
}

/** Reads an optional group fragment without allowing malformed SDK data to abort siblings. */
function readArray(value: unknown, path: Array<string | number>, warnings: ReturnType<typeof warningCollector>, details: WarningContext = {}): unknown[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value;
  warnings.add({
    code: 'malformed-component',
    message: 'Malformed group collection.',
    sourcePath: path,
    ...warningDetails(details),
  });
  return [];
}

/** Retains a source collection's distinct state so unsupported mutations can be disabled. */
function sourceCollection(
  object: Record<string, unknown>,
  key: string,
  requireRecordMember = false
): CanonicalSourceCollection {
  if (!(key in object)) return { state: 'absent', canMutate: true };
  if (object[key] === null) return { state: 'null', canMutate: true };
  if (Array.isArray(object[key])) {
    const values = object[key] as unknown[];
    return {
      state: 'array',
      canMutate: !requireRecordMember || values.length === 0 || values.some(objectRecord),
    };
  }
  return { state: 'malformed', canMutate: false };
}

/** Normalizes a group box, recording invalid source geometry rather than clamping it. */
function normalizeGroupBox(
  token: SdkResultsValueTokens,
  box: number[],
  context: { path: Array<string | number>; groupId: string; occurrenceId: string; componentId: string; name: string },
  warnings: ReturnType<typeof warningCollector>,
  pageCount: number | undefined
): NormalizedBBox | null {
  const [top, left, width, height] = box;
  const pageWidth = token.pageWidth;
  const pageHeight = token.pageHeight;
  const normalized = [left / (pageWidth ?? NaN), top / (pageHeight ?? NaN), width / (pageWidth ?? NaN), height / (pageHeight ?? NaN)];
  if (
    box.length !== 4 || ![top, left, width, height, pageWidth, pageHeight].every(Number.isFinite) ||
    (pageWidth ?? 0) <= 0 || (pageHeight ?? 0) <= 0 || top < 0 || left < 0 || width <= 0 || height <= 0 ||
    typeof token.page !== 'number' || !Number.isFinite(token.page) || !Number.isInteger(token.page) || token.page < 0 ||
    (pageCount !== undefined && token.page >= pageCount) ||
    !normalized.every(Number.isFinite) || normalized[0] + normalized[2] > 1 || normalized[1] + normalized[3] > 1
  ) {
    warnings.add({ code: 'invalid-coordinate', message: `Invalid coordinate for ${context.name}.`, ...warningDetails(context), sourcePath: context.path });
    return null;
  }
  return { page: token.page, x: normalized[0], y: normalized[1], w: normalized[2], h: normalized[3] };
}

function groupBboxes(values: unknown, context: { path: Array<string | number>; groupId: string; occurrenceId: string; componentId: string; name: string }, warnings: ReturnType<typeof warningCollector>, pageCount: number | undefined): NormalizedBBox[] {
  const bboxes: NormalizedBBox[] = [];
  const keys = sourcePathKeys(context.path);
  const sourceValues = readArray(values, context.path.concat(keys.values), warnings, context);
  for (let valueIndex = 0; valueIndex < sourceValues.length; valueIndex += 1) {
    const value = sourceValues[valueIndex];
    const record = objectRecord(value);
    if (!record) { warnings.add({ code: 'malformed-component', message: `Malformed value for ${context.name}.`, sourcePath: context.path.concat(keys.values, valueIndex), ...warningDetails(context) }); continue; }
    const reference = record.reference;
    if (reference == null) continue;
    const referenceRecord = objectRecord(reference);
    if (!referenceRecord) { warnings.add({ code: 'malformed-component', message: `Malformed reference for ${context.name}.`, sourcePath: context.path.concat(keys.values, valueIndex, keys.reference), ...warningDetails(context) }); continue; }
    const tokens = readArray(referenceRecord.tokens, context.path.concat(keys.values, valueIndex, keys.reference, keys.tokens), warnings, context);
    for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex += 1) {
      const token = tokens[tokenIndex];
      const tokenRecord = objectRecord(token);
      if (!tokenRecord) { warnings.add({ code: 'malformed-component', message: `Malformed token for ${context.name}.`, sourcePath: context.path.concat(keys.values, valueIndex, keys.reference, keys.tokens, tokenIndex), ...warningDetails(context) }); continue; }
      const boxes = readArray(tokenRecord.boxes, context.path.concat(keys.values, valueIndex, keys.reference, keys.tokens, tokenIndex, keys.boxes), warnings, context);
      for (let boxIndex = 0; boxIndex < boxes.length; boxIndex += 1) {
        const box = boxes[boxIndex];
        if (!Array.isArray(box) || !box.every((entry) => typeof entry === 'number')) { warnings.add({ code: 'malformed-component', message: `Malformed box for ${context.name}.`, sourcePath: context.path.concat(keys.values, valueIndex, keys.reference, keys.tokens, tokenIndex, keys.boxes, boxIndex), ...warningDetails(context) }); continue; }
        const bbox = normalizeGroupBox(tokenRecord as SdkResultsValueTokens, box, {
          ...context,
          path: context.path.concat(keys.values, valueIndex, keys.reference, keys.tokens, tokenIndex, keys.boxes, boxIndex),
        }, warnings, pageCount);
        if (bbox) bboxes.push(bbox);
      }
    }
  }
  return bboxes;
}

/** Returns direct component definitions; nested IDs are never searched globally. */
function taxonomyComponents(node: Record<string, unknown> | null): Record<string, unknown>[] {
  if (!node) return [];
  const components = node.components ?? node.Components;
  return (Array.isArray(components) ? components : [])
    .map(objectRecord)
    .filter((child): child is Record<string, unknown> => Boolean(child));
}

/** Returns document types declared anywhere in the taxonomy wrapper structure. */
function taxonomyDocumentTypes(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(taxonomyDocumentTypes);
  const record = objectRecord(value);
  if (!record) return [];

  const documentTypes = record.documentTypes ?? record.DocumentTypes;
  if (Array.isArray(documentTypes)) {
    return documentTypes.map(objectRecord).filter((entry): entry is Record<string, unknown> => Boolean(entry));
  }
  return Object.values(record).flatMap(taxonomyDocumentTypes);
}

/** Returns whether a taxonomy document type identifies the active result document type. */
function matchesDocumentType(
  documentType: Record<string, unknown>,
  documentTypeId: string | undefined,
  documentTypeName: string | undefined
): boolean {
  const id = documentType.documentTypeId ?? documentType.DocumentTypeId ?? documentType.id ?? documentType.Id;
  const name = documentType.documentTypeName ?? documentType.DocumentTypeName ?? documentType.name ?? documentType.Name;
  return (typeof id === 'string' && id === documentTypeId) || (typeof name === 'string' && name === documentTypeName);
}

/**
 * Finds a group among the active document type, or unscoped fields when no document types exist.
 * A sole document type with neither an ID nor a name is safe legacy fallback.
 */
function topLevelTaxonomyGroup(
  taxonomy: unknown,
  fieldId: string | undefined,
  documentTypeId: string | undefined,
  documentTypeName: string | undefined,
  ordinal = 0,
  isGroupSlot = true
): Record<string, unknown> | null {
  if (!fieldId) return null;
  const findField = (record: Record<string, unknown>): Record<string, unknown> | null => {
    const fields = record.fields ?? record.Fields;
    if (Array.isArray(fields)) {
      const matches = fields.map(objectRecord).filter((field) => {
        if (!field || (field.fieldId !== fieldId && field.FieldId !== fieldId)) return false;
        const fieldType = field.fieldType ?? field.FieldType ?? field.type ?? field.Type;
        return (String(fieldType ?? '').toLowerCase() === 'fieldgroup') === isGroupSlot;
      });
      if (matches[ordinal]) return matches[ordinal];
      if (matches.length === 0) {
        return fields.map(objectRecord).filter((field) => field?.fieldId === fieldId || field?.FieldId === fieldId)[ordinal] ?? null;
      }
    }
    return null;
  };
  const documentTypes = taxonomyDocumentTypes(taxonomy);
  if (documentTypes.length > 0) {
    for (const documentType of documentTypes) {
      if (matchesDocumentType(documentType, documentTypeId, documentTypeName)) return findField(documentType);
    }
    if (documentTypes.length === 1) {
      const [documentType] = documentTypes;
      const id = documentType.documentTypeId ?? documentType.DocumentTypeId ?? documentType.id ?? documentType.Id;
      const name = documentType.documentTypeName ?? documentType.DocumentTypeName ?? documentType.name ?? documentType.Name;
      if (id == null && name == null) return findField(documentType);
    }
    return null;
  }

  const record = objectRecord(taxonomy);
  return record ? findField(record) : null;
}

function taxonomyChild(
  node: Record<string, unknown> | null,
  fieldId: string | undefined,
  ordinal = 0,
  isGroupSlot = false
): Record<string, unknown> | null {
  const children = taxonomyComponents(node);
  const matches = children.filter((child) => {
    if (child.fieldId !== fieldId && child.FieldId !== fieldId) return false;
    const fieldType = child.fieldType ?? child.FieldType ?? child.type ?? child.Type;
    return (String(fieldType ?? '').toLowerCase() === 'fieldgroup') === isGroupSlot;
  });
  return matches[ordinal] ?? (matches.length === 0
    ? children.filter((child) => child.fieldId === fieldId || child.FieldId === fieldId)[ordinal]
    : null) ?? null;
}

function taxonomyRepeatable(node: Record<string, unknown> | null): boolean | undefined {
  if (!node) return undefined;
  if ('repeatable' in node) return Boolean(node.repeatable);
  if ('Repeatable' in node) return Boolean(node.Repeatable);
  if ('isMultiValue' in node) return Boolean(node.isMultiValue);
  if ('IsMultiValue' in node) return Boolean(node.IsMultiValue);
  return undefined;
}

/** Retains source cardinality only when the original Values member is an array. */
function sourceRepeatability(values: unknown): Pick<CanonicalFieldGroup, 'repeatable' | 'repeatabilitySource'> {
  return Array.isArray(values)
    ? { repeatable: values.length > 1, repeatabilitySource: 'source' }
    : { repeatable: false };
}

/** A placeholder is safe only when an authority explicitly establishes one occurrence. */
function isKnownNonRepeating(group: Pick<CanonicalGroupSchemaNode, 'repeatable' | 'repeatabilitySource'>): boolean {
  return group.repeatabilitySource !== undefined && group.repeatable === false;
}

/** Merges cardinality evidence without letting unknown source data become known. */
function mergeRepeatability(
  current: Pick<CanonicalGroupSchemaNode, 'repeatable' | 'repeatabilitySource'>,
  incoming: Pick<CanonicalGroupSchemaNode, 'repeatable' | 'repeatabilitySource'>
): Pick<CanonicalGroupSchemaNode, 'repeatable' | 'repeatabilitySource'> {
  if (current.repeatabilitySource === 'taxonomy') {
    return { repeatable: current.repeatable ?? false, repeatabilitySource: 'taxonomy' };
  }
  if (incoming.repeatabilitySource === 'taxonomy') {
    return { repeatable: incoming.repeatable ?? false, repeatabilitySource: 'taxonomy' };
  }
  if (current.repeatabilitySource === 'source' && incoming.repeatabilitySource === 'source') {
    return { repeatable: current.repeatable === true || incoming.repeatable === true, repeatabilitySource: 'source' };
  }
  if (current.repeatabilitySource === 'source') {
    return { repeatable: current.repeatable ?? false, repeatabilitySource: 'source' };
  }
  if (incoming.repeatabilitySource === 'source') {
    return { repeatable: incoming.repeatable ?? false, repeatabilitySource: 'source' };
  }
  return { repeatable: false };
}

function schemaFromNode(node: Record<string, unknown>, slotId: string): CanonicalGroupSchemaNode | null {
  const fieldId = node.fieldId ?? node.FieldId;
  if (typeof fieldId !== 'string' || !fieldId) return null;
  const fieldType = node.fieldType ?? node.FieldType ?? node.type ?? node.Type;
  const children = (node.components ?? node.Components) as unknown;
  const isFieldGroup = String(fieldType ?? '').toLowerCase() === 'fieldgroup';
  return {
    slotId, fieldId, name: String(node.fieldName ?? node.FieldName ?? fieldId), type: mapFieldType(fieldType, { fieldId }), kind: isFieldGroup ? 'group' : 'component', sourceFieldType: String(fieldType ?? ''),
    ...(isFieldGroup ? {
      repeatable: taxonomyRepeatable(node),
      ...(taxonomyRepeatable(node) !== undefined ? { repeatabilitySource: 'taxonomy' as const } : {}),
      children: Array.isArray(children) ? children.map(objectRecord).map((child, index) => child && schemaFromNode(child, `taxonomy:${index}`)).filter((child): child is CanonicalGroupSchemaNode => Boolean(child)) : [],
    } : {}),
  };
}

/** Merges repeated source schema observations without overriding explicit taxonomy cardinality. */
function mergeSchemaChildren(
  existing: CanonicalGroupSchemaNode[],
  incoming: CanonicalGroupSchemaNode[]
): CanonicalGroupSchemaNode[] {
  const merged = [...existing];
  for (const node of incoming) {
    const index = merged.findIndex((candidate) => candidate.slotId === node.slotId);
    if (index < 0) {
      merged.push(node);
      continue;
    }
    const current = merged[index];
    if (current.kind !== 'group' || node.kind !== 'group') continue;
    merged[index] = {
      ...current,
      sourceFieldType: current.sourceFieldType || node.sourceFieldType,
      prototypeSourceId: current.prototypeSourceId ?? node.prototypeSourceId,
      provenance: current.provenance ?? node.provenance,
      occurrencePrototypeSourceId: current.occurrencePrototypeSourceId ?? node.occurrencePrototypeSourceId,
      ...mergeRepeatability(current, node),
      children: mergeSchemaChildren(current.children ?? [], node.children ?? []),
    };
  }
  return merged;
}

function mergeSchema(field: GroupDataPoint, path: Array<string | number>, documentId: string, taxonomyNode: Record<string, unknown> | null, warnings: ReturnType<typeof warningCollector>, context: WarningContext): CanonicalGroupSchemaNode[] {
  const valuesKey = path.includes('resultsDocument') ? 'values' : 'Values';
  const componentsKey = path.includes('resultsDocument') ? 'components' : 'Components';
  const taxonomyNodes = taxonomyComponents(taxonomyNode).map((node, index) => schemaFromNode(node, `taxonomy:${index}`)).filter((node): node is CanonicalGroupSchemaNode => Boolean(node));
  const schema = taxonomyNodes.map((node) => ({ ...node }));
  const values = readArray(field.values, path.concat(valuesKey), warnings, context);
  for (let valueIndex = 0; valueIndex < values.length; valueIndex += 1) {
    const value = values[valueIndex];
    const valueRecord = objectRecord(value);
    const occurrenceId = sourceProvenance(documentId, path.concat(valuesKey, valueIndex)).sourceId;
    const occurrenceContext = { ...context, occurrenceId };
    if (!valueRecord) { warnings.add({ code: 'malformed-component', message: `Malformed group value for ${context.name ?? field.fieldName ?? field.fieldId ?? 'group'}.`, sourcePath: path.concat(valuesKey, valueIndex), ...warningDetails(occurrenceContext) }); continue; }
    const components = readArray(valueRecord.components, path.concat(valuesKey, valueIndex, componentsKey), warnings, occurrenceContext);
    const fieldOrdinals = new Map<string, number>();
    for (let componentIndex = 0; componentIndex < components.length; componentIndex += 1) {
      const component = components[componentIndex];
      const child = objectRecord(component);
      const fieldId = child?.fieldId ?? child?.FieldId;
      const componentPath = path.concat(valuesKey, valueIndex, componentsKey, componentIndex);
      const componentId = sourceProvenance(documentId, componentPath).sourceId;
      const componentName = typeof child?.fieldName === 'string' ? child.fieldName : typeof child?.FieldName === 'string' ? child.FieldName : typeof fieldId === 'string' ? fieldId : 'component';
      const componentContext = { ...occurrenceContext, componentId, name: componentName };
      if (!child || typeof fieldId !== 'string') {
        warnings.add({ code: 'malformed-component', message: `Malformed component in ${context.name ?? field.fieldName ?? field.fieldId ?? 'group'}.`, sourcePath: componentPath, ...warningDetails(componentContext) });
        continue;
      }
      const fieldType = child.fieldType ?? child.FieldType;
      const sourceIsGroup = String(fieldType ?? '').toLowerCase() === 'fieldgroup' || hasGroupComponents(child as GroupDataPoint);
      const ordinalKey = `${sourceIsGroup ? 'group' : 'component'}:${fieldId}`;
      const ordinal = fieldOrdinals.get(ordinalKey) ?? 0;
      fieldOrdinals.set(ordinalKey, ordinal + 1);
      const scopedTaxonomyNode = taxonomyChild(taxonomyNode, fieldId, ordinal, sourceIsGroup);
      const nested = isGroup(child as GroupDataPoint, scopedTaxonomyNode);
      const prototypeSourceId = componentId;
      const matchingSlots = schema.map((node, index) => ({ node, index })).filter(({ node }) => node.fieldId === fieldId && node.kind === (nested ? 'group' : 'component'));
      const index = matchingSlots[ordinal]?.index;
      const explicitRepeatability = taxonomyRepeatable(scopedTaxonomyNode);
      const sourceNode: CanonicalGroupSchemaNode = { slotId: index === undefined ? `source:${fieldId}:${ordinal}` : schema[index].slotId, fieldId, name: String(child.fieldName ?? child.FieldName ?? fieldId), type: groupFieldType(child as SdkResultsDataPoint, scopedTaxonomyNode), kind: nested ? 'group' : 'component', sourceFieldType: String(fieldType ?? ''), prototypeSourceId, provenance: sourceProvenance(documentId, componentPath),
        ...(nested ? { ...(explicitRepeatability === undefined
          ? sourceRepeatability(child.values)
          : { repeatable: explicitRepeatability, repeatabilitySource: 'taxonomy' as const }),
          occurrencePrototypeSourceId: sourceProvenance(documentId, componentPath.concat(valuesKey, 0)).sourceId,
          children: mergeSchema(child as GroupDataPoint, componentPath, documentId, scopedTaxonomyNode, warnings, { groupId: componentId, name: componentName }) } : {}) };
      if (index == null) { schema.push(sourceNode); }
      else if (schema[index].kind === sourceNode.kind) {
        const current = schema[index];
        if (!nested) {
          schema[index] = { ...current, sourceFieldType: sourceNode.sourceFieldType || current.sourceFieldType, prototypeSourceId: current.prototypeSourceId ?? prototypeSourceId };
          continue;
        }
        schema[index] = { ...current, sourceFieldType: sourceNode.sourceFieldType || current.sourceFieldType, prototypeSourceId: current.prototypeSourceId ?? prototypeSourceId, provenance: current.provenance ?? sourceNode.provenance, occurrencePrototypeSourceId: current.occurrencePrototypeSourceId ?? sourceNode.occurrencePrototypeSourceId, ...mergeRepeatability(current, sourceNode), children: mergeSchemaChildren(current.children ?? [], sourceNode.children ?? []) };
      }
    }
  }
  return schema;
}

function missingComponent(schema: CanonicalGroupSchemaNode, id: string): CanonicalGroupComponent {
  return { kind: 'component', id, fieldId: schema.fieldId, schemaSlotId: schema.slotId, name: schema.name, type: schema.type, isMissing: true, values: [], value: null, displayValue: null, confidence: -1, verified: false, bboxes: [], notes: '', provenance: null, primaryValueProvenance: null, valuesCollection: { state: 'absent', canMutate: true }, origin: 'taxonomy-placeholder', mutation: 'unchanged', prototypeSourceId: schema.prototypeSourceId, sourceFieldType: schema.sourceFieldType };
}

function placeholderGroup(schema: CanonicalGroupSchemaNode, id: string, valuesKey: string, componentsKey: string): CanonicalFieldGroup {
  const occurrenceId = `${id}/${valuesKey}/placeholder`;
  return {
    kind: 'group', id, fieldId: schema.fieldId, schemaSlotId: schema.slotId, name: schema.name, type: 'fieldGroup', repeatable: schema.repeatable ?? false, ...(schema.repeatabilitySource ? { repeatabilitySource: schema.repeatabilitySource } : {}), deletedOccurrenceIds: [], schema: schema.children ?? [], provenance: null, valuesCollection: { state: 'absent', canMutate: true }, origin: 'taxonomy-placeholder', prototypeSourceId: schema.prototypeSourceId, occurrencePrototypeSourceId: schema.occurrencePrototypeSourceId, verified: false, reviewed: false, structurallyChanged: false,
    occurrences: isKnownNonRepeating(schema) ? [{ kind: 'occurrence', id: occurrenceId, groupId: id, origin: 'taxonomy-placeholder', provenance: null, componentsCollection: { state: 'absent', canMutate: true }, verified: false, reviewed: false, structurallyChanged: false, children: (schema.children ?? []).map((child, index) => child.kind === 'component' ? missingComponent(child, `${occurrenceId}/${componentsKey}/schema-${index}`) : placeholderGroup(child, `${occurrenceId}/${componentsKey}/schema-${index}`, valuesKey, componentsKey)) }] : [],
  };
}

/** Creates the review-only occurrence for a schema-known empty non-repeating group. */
function placeholderOccurrence(group: CanonicalFieldGroup, valuesKey: string, componentsKey: string): CanonicalGroupOccurrence {
  const id = `${group.id}/${valuesKey}/placeholder`;
  return {
    kind: 'occurrence', id, groupId: group.id, origin: 'taxonomy-placeholder', provenance: null,
    componentsCollection: { state: 'absent', canMutate: true }, verified: false, reviewed: false, structurallyChanged: false,
    children: group.schema.map((child, index) => child.kind === 'component'
      ? missingComponent(child, `${id}/${componentsKey}/schema-${index}`)
      : placeholderGroup(child, `${id}/${componentsKey}/schema-${index}`, valuesKey, componentsKey)),
  };
}

/** Reconciles schema slots without moving existing source children or collapsing duplicate IDs. */
function reconcileOccurrenceSchema(
  group: CanonicalFieldGroup,
  occurrence: CanonicalGroupOccurrence,
  valuesKey: string,
  componentsKey: string
): void {
  const placeholder = (schema: CanonicalGroupSchemaNode): CanonicalGroupComponent | CanonicalFieldGroup => {
    const schemaIndex = group.schema.indexOf(schema);
    const id = `${occurrence.id}/${componentsKey}/schema-${schemaIndex}`;
    return schema.kind === 'component'
      ? missingComponent(schema, id)
      : placeholderGroup(schema, id, valuesKey, componentsKey);
  };

  const original = occurrence.children;
  const assigned = new Map<string, { child: CanonicalGroupComponent | CanonicalFieldGroup; index: number }>();
  const usedChildren = new Set<number>();
  const sourceFirst = (indexes: number[]): number | undefined => indexes.sort((left, right) => {
    const leftSource = original[left].origin === 'source' ? 0 : 1;
    const rightSource = original[right].origin === 'source' ? 0 : 1;
    return leftSource - rightSource || left - right;
  })[0];
  const assign = (schema: CanonicalGroupSchemaNode, candidates: number[]): void => {
    const index = sourceFirst(candidates.filter((candidate) => !usedChildren.has(candidate)));
    if (index === undefined) return;
    const child = original[index];
    child.schemaSlotId = schema.slotId;
    assigned.set(schema.slotId, { child, index });
    usedChildren.add(index);
  };

  // A retained slot or prototype is authoritative and protects duplicate FieldId positions.
  for (const schema of group.schema) {
    assign(schema, original.map((child, index) => index).filter((index) => {
      const child = original[index];
      return child.kind === schema.kind && child.schemaSlotId === schema.slotId;
    }));
    if (assigned.has(schema.slotId)) continue;
    assign(schema, original.map((child, index) => index).filter((index) => {
      const child = original[index];
      return child.kind === schema.kind && Boolean(schema.prototypeSourceId) && child.prototypeSourceId === schema.prototypeSourceId;
    }));
  }

  // Unique and repeated source children without retained identities consume same-kind slots in order.
  for (const schema of group.schema) {
    if (assigned.has(schema.slotId)) continue;
    assign(schema, original.map((child, index) => index).filter((index) => {
      const child = original[index];
      return child.kind === schema.kind && child.fieldId === schema.fieldId;
    }));
  }

  const children: Array<CanonicalGroupComponent | CanonicalFieldGroup> = [];
  const assignedByChild = new Map(Array.from(assigned.entries()).map(([slotId, match]) => [match.index, slotId]));
  const insertedSlots = new Set<string>();
  const insertBefore = (schemaIndex: number): void => {
    for (let index = 0; index < schemaIndex; index += 1) {
      const schema = group.schema[index];
      if (!assigned.has(schema.slotId) && !insertedSlots.has(schema.slotId)) {
        children.push(placeholder(schema));
        insertedSlots.add(schema.slotId);
      }
    }
  };
  original.forEach((child, index) => {
    const slotId = assignedByChild.get(index);
    if (slotId) insertBefore(group.schema.findIndex((schema) => schema.slotId === slotId));
    children.push(child);
  });
  for (const schema of group.schema) {
    if (!assigned.has(schema.slotId) && !insertedSlots.has(schema.slotId)) children.push(placeholder(schema));
  }
  occurrence.children = children;
}

/** Applies merged scoped schema evidence to every nested occurrence and its missing children. */
function applyMergedSchema(group: CanonicalFieldGroup): void {
  const keys = sourcePathKeys(group.provenance?.sourcePath ?? []);
  for (const occurrence of group.occurrences) {
    reconcileOccurrenceSchema(group, occurrence, keys.values, keys.components);
    for (const child of occurrence.children) {
      if (child.kind !== 'group') continue;
        const schema = group.schema.find((node) => node.kind === 'group' && node.slotId === child.schemaSlotId);
      if (schema) {
        child.repeatable = schema.repeatable ?? child.repeatable;
        child.repeatabilitySource = schema.repeatabilitySource;
        child.schema = schema.children ?? child.schema;
        child.occurrencePrototypeSourceId ??= schema.occurrencePrototypeSourceId;
        if (isKnownNonRepeating(child) && child.occurrences.length === 0 && child.schema.length > 0 &&
          (child.isMissing === true || child.valuesCollection?.state === 'null' || child.valuesCollection?.state === 'array' || child.valuesCollection?.state === 'malformed')) {
          child.occurrences = [placeholderOccurrence(child, keys.values, keys.components)];
        }
      }
      applyMergedSchema(child);
    }
  }
}

function normalizeGroup(
  field: GroupDataPoint,
  path: Array<string | number>,
  documentId: string,
  taxonomyNode: Record<string, unknown> | null,
  warnings: ReturnType<typeof warningCollector>,
  pageCount: number | undefined
): CanonicalFieldGroup {
  const id = sourceProvenance(documentId, path).sourceId;
  const valuesKey = path.includes('resultsDocument') ? 'values' : 'Values';
  const schema = mergeSchema(field, path, documentId, taxonomyNode, warnings, { groupId: id, name: field.fieldName ?? field.fieldId ?? 'group' });
  const values = readArray(field.values, path.concat(valuesKey), warnings, { groupId: id, name: field.fieldName ?? field.fieldId ?? 'group' });
  const valuesCollection = sourceCollection(field as unknown as Record<string, unknown>, 'values');
  const explicitRepeatability = taxonomyRepeatable(taxonomyNode);
  const group: CanonicalFieldGroup = {
    kind: 'group', id, fieldId: field.fieldId ?? '', isMissing: field.isMissing ?? false, name: field.fieldName ?? field.fieldId ?? '', type: 'fieldGroup',
    ...(explicitRepeatability === undefined
      ? sourceRepeatability(field.values)
      : { repeatable: explicitRepeatability, repeatabilitySource: 'taxonomy' as const }), occurrences: [], deletedOccurrenceIds: [], schema,
    provenance: sourceProvenance(documentId, path), valuesCollection, origin: 'source', prototypeSourceId: id, occurrencePrototypeSourceId: values.length ? sourceProvenance(documentId, path.concat(valuesKey, 0)).sourceId : undefined, verified: false, reviewed: false, structurallyChanged: false,
  };
  group.occurrences = values.flatMap((value, index) => {
    if (objectRecord(value)) return [normalizeOccurrence(value as GroupValue, [...path, valuesKey, index], group, documentId, taxonomyNode, warnings, pageCount)];
    const occurrenceId = sourceProvenance(documentId, path.concat(valuesKey, index)).sourceId;
    warnings.add({ code: 'malformed-component', message: `Malformed group value for ${group.name}.`, groupId: id, occurrenceId, sourcePath: path.concat(valuesKey, index) });
    return [];
  });
  if (isKnownNonRepeating(group) && values.length === 0 && group.schema.length > 0 &&
    (group.isMissing === true || valuesCollection.state === 'null' || valuesCollection.state === 'array' || valuesCollection.state === 'malformed')) {
    group.occurrences = [placeholderOccurrence(group, valuesKey, path.includes('resultsDocument') ? 'components' : 'Components')];
  }
  applyMergedSchema(group);
  return deriveGroupConfirmation(group);
}

function normalizeOccurrence(
  value: GroupValue,
  path: Array<string | number>,
  group: CanonicalFieldGroup,
  documentId: string,
  taxonomyNode: Record<string, unknown> | null,
  warnings: ReturnType<typeof warningCollector>,
  pageCount: number | undefined
): CanonicalGroupOccurrence {
  const id = sourceProvenance(documentId, path).sourceId;
  const componentsKey = path.includes('resultsDocument') ? 'components' : 'Components';
  const components = readArray(value.components, path.concat(componentsKey), warnings, { groupId: group.id, occurrenceId: id });
  const valuesKey = path.includes('resultsDocument') ? 'values' : 'Values';
  const representedFieldIds = new Set<string>();
  const children: Array<CanonicalGroupComponent | CanonicalFieldGroup> = [];
  const taxonomyFieldIds = new Set(taxonomyComponents(taxonomyNode)
    .map((node) => node.fieldId ?? node.FieldId)
    .filter((fieldId): fieldId is string => typeof fieldId === 'string'));
  const sourceFieldIds = new Set(
    components.map(objectRecord)
      .map((component) => component?.fieldId ?? component?.FieldId)
      .filter((fieldId): fieldId is string => typeof fieldId === 'string')
  );
  const sourceOrdinals = new Map<string, number>();
  const missingBefore = new Map<string, CanonicalGroupSchemaNode[]>();
  const missingAtEnd: CanonicalGroupSchemaNode[] = [];
  group.schema.forEach((schema, schemaIndex) => {
    if (representedFieldIds.has(schema.fieldId) || sourceFieldIds.has(schema.fieldId)) return;
    const nextPresent = group.schema.slice(schemaIndex + 1).find((sibling) =>
      taxonomyFieldIds.has(sibling.fieldId) && sourceFieldIds.has(sibling.fieldId)
    );
    if (nextPresent) {
      const pending = missingBefore.get(nextPresent.fieldId) ?? [];
      pending.push(schema);
      missingBefore.set(nextPresent.fieldId, pending);
    } else {
      missingAtEnd.push(schema);
    }
  });
  const appendMissing = (schema: CanonicalGroupSchemaNode): void => {
    const schemaIndex = group.schema.indexOf(schema);
    if (schema.kind === 'component') children.push(missingComponent(schema, `${id}/${componentsKey}/schema-${schemaIndex}`));
    else children.push(placeholderGroup(schema, `${id}/${componentsKey}/schema-${schemaIndex}`, valuesKey, componentsKey));
  };
  for (let index = 0; index < components.length; index += 1) {
    const component = components[index];
    const record = objectRecord(component);
    if (!record || typeof (record.fieldId ?? record.FieldId) !== 'string') {
      warnings.add({ code: 'malformed-component', message: `Malformed component in ${group.name}.`, groupId: group.id, occurrenceId: id, componentId: sourceProvenance(documentId, [...path, componentsKey, index]).sourceId, sourcePath: [...path, componentsKey, index] });
      continue;
    }
    const fieldId = String(record.fieldId ?? record.FieldId);
    if (!group.schema.some((schema) => schema.fieldId === fieldId)) continue;
    const pending = missingBefore.get(fieldId);
    if (pending) {
      pending.forEach(appendMissing);
      missingBefore.delete(fieldId);
    }
    representedFieldIds.add(fieldId);
    const sourceIsGroup = String(record.fieldType ?? record.FieldType ?? '').toLowerCase() === 'fieldgroup' || hasGroupComponents(record as GroupDataPoint);
    const ordinalKey = `${sourceIsGroup ? 'group' : 'component'}:${fieldId}`;
    const ordinal = sourceOrdinals.get(ordinalKey) ?? 0;
    sourceOrdinals.set(ordinalKey, ordinal + 1);
    const childTaxonomyNode = taxonomyChild(taxonomyNode, fieldId, ordinal, sourceIsGroup);
    const child = normalizeGroupChild(record as GroupDataPoint, [...path, componentsKey, index], group, id, documentId, childTaxonomyNode, warnings, pageCount);
    child.schemaSlotId = group.schema.filter((schema) => schema.fieldId === fieldId && schema.kind === child.kind)[ordinal]?.slotId;
    children.push(child);
  }
  missingAtEnd.forEach(appendMissing);
  return { kind: 'occurrence', id, groupId: group.id, origin: 'source', children, provenance: sourceProvenance(documentId, path), componentsCollection: sourceCollection(value as unknown as Record<string, unknown>, 'components'), verified: false, reviewed: false, structurallyChanged: false };
}

function normalizeGroupChild(
  field: GroupDataPoint, path: Array<string | number>, group: CanonicalFieldGroup, occurrenceId: string, documentId: string, taxonomyNode: Record<string, unknown> | null, warnings: ReturnType<typeof warningCollector>, pageCount: number | undefined
): CanonicalGroupComponent | CanonicalFieldGroup {
  if (isGroup(field, taxonomyNode)) return normalizeGroup(field, path, documentId, taxonomyNode, warnings, pageCount);
  const id = sourceProvenance(documentId, path).sourceId;
  const name = field.fieldName ?? field.fieldId ?? 'component';
  const context = { groupId: group.id, occurrenceId, componentId: id, name };
  const valuesKey = sourcePathKeys(path).values;
  let primaryValueProvenance: CanonicalSourceProvenance | null = null;
  const values = readArray(field.values, path.concat(valuesKey), warnings, context).flatMap((value, index) => {
    const record = objectRecord(value);
    if (!record) { warnings.add({ code: 'malformed-component', message: `Malformed value in ${name}.`, sourcePath: path.concat(valuesKey, index), ...warningDetails(context) }); return []; }
    const source = record as SdkResultsValue;
    const normalizedValue = source.value ?? null;
    primaryValueProvenance ??= sourceProvenance(documentId, path.concat(valuesKey, index));
    return [{ value: normalizedValue, displayValue: source.unformattedValue ?? normalizedValue, confidence: source.confidence ?? -1, verified: source.operatorConfirmed ?? false, bboxes: [] }];
  });
  const primary = values[0];
  const verified = field.operatorConfirmed ?? false;
  const bboxes = groupBboxes(field.values, { path, ...context }, warnings, pageCount);
  const component: CanonicalGroupComponent = {
    kind: 'component', id, fieldId: field.fieldId ?? '', name: field.fieldName ?? field.fieldId ?? '', type: groupFieldType(field, taxonomyNode),
    isMissing: field.isMissing ?? values.length === 0, values, value: primary?.value ?? null, displayValue: primary?.displayValue ?? null,
    confidence: primary?.confidence ?? -1, verified, bboxes,
    notes: field.validatorNotes ?? '', provenance: sourceProvenance(documentId, path), primaryValueProvenance, valuesCollection: sourceCollection(field as unknown as Record<string, unknown>, 'values', true), origin: 'source', mutation: 'unchanged',
    prototypeSourceId: id, sourceFieldType: String(field.fieldType ?? ''),
  };
  component.originalGroupState = {
    values: values.map((value) => ({ ...value, bboxes: [...value.bboxes] })),
    value: component.value,
    displayValue: component.displayValue,
    confidence: component.confidence,
    verified,
    isMissing: component.isMissing,
    bboxes: [...bboxes],
  };
  return component;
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
  const groups = warningCollector();
  const sourceDocumentId = typeof options.sourceExtractionResult?.DocumentId === 'string'
    ? options.sourceExtractionResult.DocumentId
    : typeof options.sourceExtractionResult?.documentId === 'string'
      ? options.sourceExtractionResult.documentId
      : result.documentId ?? '';
  const keys = sourceKeys(options.sourceCasing ?? 'camel');
  const groupFields = readArray(document.fields, [keys.document, keys.fields], groups);
  const topLevelOrdinals = new Map<string, number>();
  const topLevelTaxonomyNodes = groupFields.map((field) => {
    const dataPoint = objectRecord(field) ? field as SdkResultsDataPoint : null;
    if (!dataPoint) return null;
    const sourceIsGroup = String(dataPoint.fieldType ?? '').toLowerCase() === 'fieldgroup' || hasGroupComponents(dataPoint as GroupDataPoint);
    const key = `${sourceIsGroup ? 'group' : 'component'}:${dataPoint.fieldId ?? ''}`;
    const ordinal = topLevelOrdinals.get(key) ?? 0;
    topLevelOrdinals.set(key, ordinal + 1);
    return topLevelTaxonomyGroup(options.taxonomy, dataPoint.fieldId ?? undefined, document.documentTypeId ?? undefined, document.documentTypeName ?? undefined, ordinal, sourceIsGroup);
  });

  return {
    documentId: result.documentId ?? '',
    documentType: document.documentTypeId ?? '',
    documentTypeName: document.documentTypeName ?? '',
    pageCount: document.bounds?.pageCount ?? 1,
    fields: groupFields
      .filter((field, index): field is SdkResultsDataPoint => Boolean(objectRecord(field)) && !isGroup(field as GroupDataPoint, topLevelTaxonomyNodes[index]))
      .map((field) => normalizeField(field, fieldTypes))
      .filter((field): field is CanonicalField => field !== null),
    tables: (document.tables ?? [])
      .map((table) => normalizeTable(table, fieldTypes))
      .filter((table): table is CanonicalTable => table !== null),
    fieldGroups: groupFields.flatMap((field, index) => objectRecord(field) && isGroup(field as GroupDataPoint, topLevelTaxonomyNodes[index])
      ? [normalizeGroup(field as GroupDataPoint, [keys.document, keys.fields, index], sourceDocumentId, topLevelTaxonomyNodes[index], groups, document.bounds?.pageCount)]
      : []),
    warnings: groups.warnings,
  };
}
