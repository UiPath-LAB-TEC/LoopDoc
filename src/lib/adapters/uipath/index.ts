/**
 * Adapter for UiPath Document Understanding extraction results.
 *
 * Coordinate format: UiPath Boxes are [y_top, x_left, width, height] in
 * absolute pixels. PageWidth / PageHeight are provided per-token for
 * normalization.
 */
import type { VendorAdapter } from '../vendor.interface';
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
import {
  normalizeSdkExtractionResult,
  sdkExtractionResultFromRaw,
} from './sdkNormalize';
export { toValidatedExtractionResult } from './toExtractionResult';
export type { SdkExtractionResult } from './sdkNormalize';

// ── Raw UiPath types ────────────────────────────────────────────────────────

interface UIToken {
  TextStartIndex: number;
  TextLength: number;
  Page: number;
  PageWidth: number;
  PageHeight: number;
  Boxes: [number, number, number, number][];
}

interface UIValue {
  Value: string;
  UnformattedValue: string;
  Confidence: number;
  OperatorConfirmed: boolean;
  Reference: { Tokens: UIToken[] };
  Components?: UIField[];
}

interface UIField {
  FieldId: string;
  FieldName: string;
  FieldType: string;
  IsMissing: boolean;
  Values: UIValue[] | null;
  OperatorConfirmed: boolean;
  ValidatorNotes: string;
}

interface UITableCellValue {
  Value: string;
  UnformattedValue: string;
  Confidence: number;
  OperatorConfirmed: boolean;
  Reference: { Tokens: UIToken[] };
}

interface UITableCell {
  RowIndex: number;
  ColumnIndex: number;
  IsHeader: boolean;
  IsMissing: boolean;
  OperatorConfirmed: boolean;
  Values: UITableCellValue[] | null;
}

interface UIColumnInfo {
  FieldId: string;
  FieldName: string;
  FieldType: string;
}

interface UITable {
  FieldId: string;
  FieldName: string;
  IsMissing: boolean;
  Values: Array<{
    Confidence: number;
    OperatorConfirmed: boolean;
    Cells: UITableCell[];
    ColumnInfo: UIColumnInfo[];
    NumberOfRows: number;
  }>;
}

interface UIResultsDocument {
  Bounds: { PageCount: number };
  DocumentTypeId: string;
  DocumentTypeName: string;
  Fields: UIField[];
  Tables: UITable[];
}

interface UIExtractionResult {
  DocumentId: string;
  ResultsDocument: UIResultsDocument;
}

interface UIRaw {
  extractionResult: UIExtractionResult;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function normalizeBox(token: UIToken, box: [number, number, number, number]): NormalizedBBox {
  // UiPath box layout: [y_top, x_left, width, height]
  return {
    page: token.Page,
    x: box[1] / token.PageWidth,
    y: box[0] / token.PageHeight,
    w: box[2] / token.PageWidth,
    h: box[3] / token.PageHeight,
  };
}

function extractBboxes(values: UIValue[] | UITableCellValue[] | null): NormalizedBBox[] {
  if (!values || values.length === 0) return [];
  const bboxes: NormalizedBBox[] = [];
  for (const v of values) {
    for (const token of v.Reference?.Tokens ?? []) {
      for (const box of token.Boxes) {
        bboxes.push(normalizeBox(token, box));
      }
    }
  }
  return bboxes;
}

interface FieldTypeHints {
  FieldId?: string;
  FieldName?: string;
}

function fieldTypeFromName(hints: FieldTypeHints): FieldType | null {
  const label = `${hints.FieldId ?? ''} ${hints.FieldName ?? ''}`.toLowerCase();
  if (/(^|[\s._-])(address|addr)([\s._-]|$)/.test(label)) return 'address';
  return null;
}

function mapFieldType(uiType: unknown, hints: FieldTypeHints = {}): FieldType {
  switch (String(uiType ?? '').toLowerCase()) {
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

function normalizeFieldValue(v: UIValue): CanonicalFieldValue {
  const value = v.Value || null;
  return {
    value,
    displayValue: value,
    confidence: v.Confidence ?? -1,
    verified: v.OperatorConfirmed ?? false,
    bboxes: extractBboxes([v]),
  };
}

function normalizeField(f: UIField): CanonicalField | null {
  if (f.FieldType === 'Table') return null; // tables handled separately

  const values = (f.Values ?? []).map(normalizeFieldValue);
  const primary = values[0] ?? null;

  return {
    id: f.FieldId,
    name: f.FieldName,
    type: mapFieldType(f.FieldType, f),
    isMissing: f.IsMissing,
    values,
    value: primary?.value ?? null,
    displayValue: primary?.displayValue ?? null,
    confidence: primary?.confidence ?? -1,
    verified: f.OperatorConfirmed ?? false,
    bboxes: extractBboxes(f.Values ?? []),
    notes: f.ValidatorNotes ?? '',
  };
}

function normalizeTables(rawTables: UITable[]): CanonicalTable[] {
  return rawTables.map((table) => {
    const tv = table.Values?.[0];
    if (!tv) return null;

    const columnDefs: CanonicalTableColumnDef[] = (tv.ColumnInfo ?? []).map((col) => ({
      id: col.FieldId,
      name: col.FieldName,
      type: mapFieldType(col.FieldType, col),
    }));

    const cells = tv.Cells ?? [];
    const maxRow = cells.reduce((m, c) => Math.max(m, c.RowIndex), 0);

    const rows: CanonicalTableRow[] = [];
    for (let rowIdx = 1; rowIdx <= maxRow; rowIdx++) {
      const rowCells: CanonicalTableCell[] = columnDefs.map((col, colIdx) => {
        const cell = cells.find((c) => c.RowIndex === rowIdx && c.ColumnIndex === colIdx);
        const cellValues = cell?.Values ?? null;
        const primary = cellValues?.[0] ?? null;
        const value = primary?.Value ?? null;

        return {
          columnId: col.id,
          value,
          displayValue: value,
          confidence: primary?.Confidence ?? -1,
          verified: cell?.OperatorConfirmed ?? false,
          isMissing: cell?.IsMissing ?? true,
          bboxes: extractBboxes(cellValues),
        };
      });

      const validConfs = rowCells.map((c) => c.confidence).filter((c) => c >= 0);
      const rowConfidence = validConfs.length > 0 ? Math.min(...validConfs) : -1;

      rows.push({ cells: rowCells, confidence: rowConfidence });
    }

    return {
      id: table.FieldId,
      name: table.FieldName,
      columnDefs,
      rows,
    } satisfies CanonicalTable;
  }).filter((t): t is CanonicalTable => t !== null);
}

// ── Adapter ──────────────────────────────────────────────────────────────────

export const uipathAdapter: VendorAdapter = {
  name: 'UiPath Document Understanding',
  vendorId: 'uipath',

  detect(raw: unknown): boolean {
    return Boolean(
      sdkExtractionResultFromRaw(raw) ||
      (
      typeof raw === 'object' &&
      raw !== null &&
      'extractionResult' in raw &&
      typeof (raw as UIRaw).extractionResult?.ResultsDocument === 'object'
      )
    );
  },

  normalize(raw: unknown): CanonicalDocument {
    const sdkResult = sdkExtractionResultFromRaw(raw);
    if (sdkResult) return normalizeSdkExtractionResult(sdkResult);

    const { extractionResult: er } = raw as UIRaw;
    const doc = er.ResultsDocument;

    const fields = (doc.Fields ?? [])
      .map(normalizeField)
      .filter((f): f is CanonicalField => f !== null);

    const tables = normalizeTables(doc.Tables ?? []);

    return {
      documentId: er.DocumentId,
      documentType: doc.DocumentTypeId,
      documentTypeName: doc.DocumentTypeName,
      pageCount: doc.Bounds?.PageCount ?? 1,
      fields,
      tables,
      fieldGroups: [],
      warnings: [],
    };
  },
};
