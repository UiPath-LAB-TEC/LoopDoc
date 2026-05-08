import type {
  CanonicalDocument,
  CanonicalTable,
  CanonicalTableCell,
  ReviewColumnProfile,
  ReviewContextGroup,
  TableReviewProfile,
} from '@/types/canonical';

interface ColumnAnalysis {
  values: string[];
  normalizedValues: string[];
  fillRatio: number;
  dominantRatio: number;
  distinctValueCount: number;
  repeatedScore: number;
  crossTableScore: number;
  contextNameScore: number;
  rowNameScore: number;
  valueRowScore: number;
  confidence: number;
  reasons: string[];
}

interface ContextItem {
  label: string;
  value: string;
  columnId: string;
}

const CONTEXT_ENTITY_PATTERN =
  /\b(account|acct|routing|aba|iban|swift|bank|customer|client|employee|employer|vendor|supplier|payer|payee|patient|provider|member|policy|claim|invoice|po|purchase order|taxpayer|borrower|loan|case)\b/;

const CONTEXT_QUALIFIER_PATTERN =
  /\b(number|num|no|id|identifier|type|name|address|code|entity)\b/;

const ROW_FACT_PATTERN =
  /\b(transaction|deposit|withdrawal|date|amount|desc|description|memo|quantity|qty|unit|price|line|item|service|procedure|hours|rate|current|ytd|tax|earning|deduction|balance|total|debit|credit|fee|payment)\b/;

const STRONG_ROW_FACT_PATTERN =
  /\b(desc|description|memo|date|amount|quantity|qty|unit|price|line|item|service|procedure|hours|rate|debit|credit|payment)\b/;

function cellText(cell: CanonicalTableCell | undefined): string {
  return (cell?.value ?? cell?.displayValue ?? '').trim();
}

function normalizedText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function normalizedName(value: string): string {
  return normalizedText(value).replace(/[_/-]+/g, ' ');
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

function isDateLike(value: string): boolean {
  const text = value.trim();
  return (
    /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/.test(text) ||
    /\b\d{4}[/-]\d{1,2}[/-]\d{1,2}\b/.test(text) ||
    /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{2,4}\b/i.test(text)
  );
}

function isAmountLike(value: string): boolean {
  const text = value.trim();
  return (
    /[$€£]?\s*-?\(?\d[\d,]*(?:\.\d{2})?\)?(?:\s[A-Z]{3})?/.test(text) &&
    /(?:[$€£]|\.\d{2}|\bUSD\b|\bEUR\b|\bGBP\b|-|\(|\))/.test(text)
  );
}

function maskLongIdentifier(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 6) return value;
  return `${'x'.repeat(Math.max(4, Math.min(8, digits.length - 4)))}${digits.slice(-4)}`;
}

function displayColumnName(name: string): string {
  return normalizedName(name)
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(' ');
}

function collectExternalValues(document: CanonicalDocument, tableId: string): Set<string> {
  const values = new Set<string>();

  document.fields.forEach((field) => {
    const value = normalizedText(field.value ?? field.displayValue ?? '');
    if (value) values.add(value);
  });

  document.tables.forEach((table) => {
    if (table.id === tableId) return;
    table.rows.forEach((row) => {
      row.cells.forEach((cell) => {
        const value = normalizedText(cellText(cell));
        if (value) values.add(value);
      });
    });
  });

  return values;
}

function analyzeColumn(
  document: CanonicalDocument,
  table: CanonicalTable,
  colIndex: number
): ColumnAnalysis {
  const column = table.columnDefs[colIndex];
  const name = normalizedName(`${column.name} ${column.id}`);
  const values = table.rows.map((row) => cellText(row.cells[colIndex])).filter(Boolean);
  const normalizedValues = values.map(normalizedText).filter(Boolean);
  const distinctValues = new Set(normalizedValues);
  const fillRatio = table.rows.length > 0 ? values.length / table.rows.length : 0;
  const distinctValueList = Array.from(distinctValues);
  const counts = distinctValueList.map((value) =>
    normalizedValues.filter((candidate) => candidate === value).length
  );
  const maxCount = counts.length > 0 ? Math.max(...counts) : 0;
  const dominantRatio = normalizedValues.length > 0 ? maxCount / normalizedValues.length : 0;
  const distinctValueCount = distinctValues.size;
  const repeatedScore =
    table.rows.length >= 2 && fillRatio >= 0.45
      ? clamp((dominantRatio - 0.45) / 0.5) * 0.42
      : 0;
  const externalValues = collectExternalValues(document, table.id);
  const externalMatches = distinctValueList.filter((value) => externalValues.has(value)).length;
  const crossTableScore =
    distinctValueCount > 0 ? clamp(externalMatches / distinctValueCount) * 0.32 : 0;

  const hasContextEntity = CONTEXT_ENTITY_PATTERN.test(name);
  const hasContextQualifier = CONTEXT_QUALIFIER_PATTERN.test(name);
  const hasRowFact = ROW_FACT_PATTERN.test(name);
  const hasStrongRowFact = STRONG_ROW_FACT_PATTERN.test(name);
  const contextNameScore =
    (hasContextEntity ? 0.45 : 0) +
    (hasContextEntity && hasContextQualifier ? 0.22 : 0) +
    (!hasContextEntity && hasContextQualifier ? 0.08 : 0);
  const rowNameScore = (hasRowFact ? 0.28 : 0) + (hasStrongRowFact ? 0.32 : 0);
  const typedValues = normalizedValues.length > 0 ? values : [];
  const dateRatio =
    typedValues.length > 0
      ? typedValues.filter(isDateLike).length / typedValues.length
      : 0;
  const amountRatio =
    typedValues.length > 0
      ? typedValues.filter(isAmountLike).length / typedValues.length
      : 0;
  const valueRowScore = Math.max(dateRatio, amountRatio) * 0.25;

  const contextScore = contextNameScore + repeatedScore + crossTableScore;
  const rowScore = rowNameScore + valueRowScore + (distinctValueCount > 1 ? 0.08 : 0);
  const confidence = clamp(contextScore - rowScore * 0.45);
  const reasons: string[] = [];

  if (contextNameScore >= 0.45) reasons.push('entity or relationship-style column name');
  if (repeatedScore >= 0.2) reasons.push('same value repeats across rows');
  if (crossTableScore >= 0.2) reasons.push('value also appears outside this table');
  if (rowNameScore >= 0.4) reasons.push('row fact-style column name');
  if (valueRowScore >= 0.15) reasons.push('date or amount-like row values');

  return {
    values,
    normalizedValues,
    fillRatio,
    dominantRatio,
    distinctValueCount,
    repeatedScore,
    crossTableScore,
    contextNameScore,
    rowNameScore,
    valueRowScore,
    confidence,
    reasons,
  };
}

function profileColumn(
  document: CanonicalDocument,
  table: CanonicalTable,
  colIndex: number,
  tableHasRowFacts: boolean
): ReviewColumnProfile {
  const column = table.columnDefs[colIndex];
  const analysis = analyzeColumn(document, table, colIndex);
  const isContext =
    table.rows.length >= 2 &&
    analysis.confidence >= 0.38 &&
    (analysis.contextNameScore >= 0.45 || analysis.crossTableScore >= 0.2) &&
    analysis.contextNameScore + analysis.repeatedScore + analysis.crossTableScore >
      analysis.rowNameScore + analysis.valueRowScore;
  const hiddenInRowReview = isContext && tableHasRowFacts && analysis.confidence >= 0.46;

  return {
    columnId: column.id,
    columnName: column.name,
    role: isContext ? 'context' : 'row',
    confidence: Math.round(analysis.confidence * 100) / 100,
    hiddenInRowReview,
    reasons: analysis.reasons,
    fillRatio: Math.round(analysis.fillRatio * 100) / 100,
    dominantRatio: Math.round(analysis.dominantRatio * 100) / 100,
    distinctValueCount: analysis.distinctValueCount,
  };
}

function contextGroupLabel(items: ContextItem[]): string {
  const values = items.map((item) => maskLongIdentifier(item.value)).filter(Boolean);
  if (values.length === 0) return 'Missing context';
  return values.join(' | ');
}

function buildContextGroups(
  table: CanonicalTable,
  contextProfiles: ReviewColumnProfile[]
): ReviewContextGroup[] {
  if (contextProfiles.length === 0) return [];

  const contextColumnIndexes = contextProfiles
    .map((profile) => table.columnDefs.findIndex((column) => column.id === profile.columnId))
    .filter((index) => index >= 0);
  const groups = new Map<string, ReviewContextGroup>();

  table.rows.forEach((row, rowIndex) => {
    const valuesByColumnId: Record<string, string | null> = {};
    const items: ContextItem[] = [];

    contextColumnIndexes.forEach((colIndex) => {
      const column = table.columnDefs[colIndex];
      const value = cellText(row.cells[colIndex]) || null;
      valuesByColumnId[column.id] = value;
      if (value) {
        items.push({
          label: displayColumnName(column.name),
          value,
          columnId: column.id,
        });
      }
    });

    const key = contextProfiles
      .map((profile) => normalizedText(valuesByColumnId[profile.columnId] ?? ''))
      .join('|');
    const existing = groups.get(key);

    if (existing) {
      existing.rowIndexes.push(rowIndex);
      return;
    }

    groups.set(key, {
      id: `${table.id}:context:${groups.size}`,
      label: contextGroupLabel(items),
      columnIds: contextProfiles.map((profile) => profile.columnId),
      valuesByColumnId,
      rowIndexes: [rowIndex],
      confidence:
        contextProfiles.length > 0
          ? Math.round(
              (contextProfiles.reduce((sum, profile) => sum + profile.confidence, 0) /
                contextProfiles.length) *
                100
            ) / 100
          : 0,
      reasons: Array.from(new Set(contextProfiles.flatMap((profile) => profile.reasons))),
    });
  });

  return Array.from(groups.values()).sort((a, b) => b.rowIndexes.length - a.rowIndexes.length);
}

function tableHasRowFacts(document: CanonicalDocument, table: CanonicalTable): boolean {
  if (table.rows.length < 2) return false;

  const rowFactColumns = table.columnDefs.filter((_, colIndex) => {
    const analysis = analyzeColumn(document, table, colIndex);
    return analysis.rowNameScore + analysis.valueRowScore >= 0.45;
  });

  return rowFactColumns.length >= 2;
}

export function buildDocumentReviewProfile(document: CanonicalDocument) {
  return {
    version: 1 as const,
    tableProfiles: document.tables.map((table): TableReviewProfile => {
      const hasRowFacts = tableHasRowFacts(document, table);
      const columnProfiles = table.columnDefs.map((_, colIndex) =>
        profileColumn(document, table, colIndex, hasRowFacts)
      );
      const contextProfiles = columnProfiles.filter((profile) => profile.hiddenInRowReview);

      return {
        tableId: table.id,
        tableName: table.name,
        columnProfiles,
        contextColumnIds: contextProfiles.map((profile) => profile.columnId),
        rowColumnIds: columnProfiles
          .filter((profile) => !profile.hiddenInRowReview)
          .map((profile) => profile.columnId),
        contextGroups: buildContextGroups(table, contextProfiles),
      };
    }),
  };
}

export function withReviewProfile(document: CanonicalDocument): CanonicalDocument {
  const documentWithoutProfile = { ...document, reviewProfile: undefined };
  return {
    ...document,
    reviewProfile: buildDocumentReviewProfile(documentWithoutProfile),
  };
}

export function tableReviewProfile(
  document: CanonicalDocument | null,
  tableId: string
): TableReviewProfile | null {
  return document?.reviewProfile?.tableProfiles.find((profile) => profile.tableId === tableId) ?? null;
}

export function columnReviewProfile(
  document: CanonicalDocument | null,
  tableId: string,
  colIndex: number
): ReviewColumnProfile | null {
  const table = document?.tables.find((candidate) => candidate.id === tableId);
  const columnId = table?.columnDefs[colIndex]?.id;
  if (!columnId) return null;
  return (
    tableReviewProfile(document, tableId)?.columnProfiles.find(
      (profile) => profile.columnId === columnId
    ) ?? null
  );
}

export function isReviewableTableCell(
  document: CanonicalDocument | null,
  tableId: string,
  colIndex: number
): boolean {
  return !columnReviewProfile(document, tableId, colIndex)?.hiddenInRowReview;
}

export function tableContextGroups(
  document: CanonicalDocument | null,
  tableId: string
): ReviewContextGroup[] {
  return tableReviewProfile(document, tableId)?.contextGroups ?? [];
}

export function rowContextItems(
  document: CanonicalDocument | null,
  tableId: string,
  rowIndex: number
): ContextItem[] {
  const table = document?.tables.find((candidate) => candidate.id === tableId);
  const profile = tableReviewProfile(document, tableId);
  if (!table || !profile) return [];

  return profile.contextColumnIds
    .map((columnId) => {
      const colIndex = table.columnDefs.findIndex((column) => column.id === columnId);
      const value = cellText(table.rows[rowIndex]?.cells[colIndex]);
      if (colIndex < 0 || !value) return null;
      return {
        label: displayColumnName(table.columnDefs[colIndex].name),
        value: maskLongIdentifier(value),
        columnId,
      };
    })
    .filter((item): item is ContextItem => item !== null);
}

export function rowContextLabel(
  document: CanonicalDocument | null,
  tableId: string,
  rowIndex: number
): string {
  return rowContextItems(document, tableId, rowIndex)
    .map((item) => item.value)
    .join(' | ');
}
