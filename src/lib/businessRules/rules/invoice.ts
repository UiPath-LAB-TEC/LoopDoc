import type {
  BusinessRuleFieldContribution,
  BusinessRuleRelatedTarget,
  BusinessRuleTableContribution,
  CanonicalDocument,
  CanonicalField,
  CanonicalTable,
  CanonicalTableCell,
} from '@/types/canonical';
import type { BusinessRuleDraft, BusinessRulePack } from '../core';
import {
  cellText,
  cellTarget,
  columnText,
  compactTargets,
  fieldTarget,
  fieldText,
  findColumn,
  findField,
  formatCents,
  formatPercentBasisPoints,
  normalizedName,
  parseMoneyCents,
  parsePercentBasisPoints,
} from '../helpers';

const MONEY_TOLERANCE_CENTS = 1;

interface LineAmountReference {
  tableId: string;
  rowIndex: number;
  colIndex: number;
  cents: number | null;
  label: string;
}

interface OptionalAmount {
  cents: number;
  target: BusinessRuleRelatedTarget | null;
  parseBlocked: boolean;
  used: boolean;
}

function isInvoiceDocument(document: CanonicalDocument): boolean {
  const docType = normalizedName(`${document.documentType} ${document.documentTypeName}`);
  if (isPaystubDocument(document)) return false;

  return (
    docType.includes('invoice') ||
    Boolean(findField(document, ['total', 'amount'])) ||
    document.tables.some((table) => isLikelyLineItemTable(table) && findLineAmountColumn(table) >= 0)
  );
}

function isPaystubDocument(document: CanonicalDocument): boolean {
  const docType = normalizedName(`${document.documentType} ${document.documentTypeName}`);
  if (docType.includes('paystub')) return true;

  return document.tables.some((table) => {
    const name = normalizedName(`${table.name} ${table.id}`);
    return name.includes('paystub');
  });
}

function findLineAmountColumn(table: CanonicalTable): number {
  const explicit = findColumn(table, ['line', 'amount']);
  if (explicit >= 0) return explicit;

  return table.columnDefs.findIndex((_, colIndex) => {
    const text = columnText(table, colIndex);
    return text.includes('amount') && !text.includes('tax') && !text.includes('discount');
  });
}

function isLikelyLineItemTable(table: CanonicalTable): boolean {
  const name = normalizedName(table.name);
  return (
    name.includes('item') ||
    name.includes('line') ||
    table.columnDefs.some((_, colIndex) => columnText(table, colIndex).includes('description'))
  );
}

function lineAmountReferences(document: CanonicalDocument): LineAmountReference[] {
  return document.tables
    .filter((table) => isLikelyLineItemTable(table))
    .flatMap((table) => {
      const lineAmountColumn = findLineAmountColumn(table);
      if (lineAmountColumn < 0) return [];

      return table.rows
        .map((row, rowIndex): LineAmountReference | null => {
          const amountCell = row.cells[lineAmountColumn];
          const amountText = cellText(amountCell);
          if (!amountText && !rowHasValue(row.cells)) return null;

          return {
            tableId: table.id,
            rowIndex,
            colIndex: lineAmountColumn,
            cents: parseMoneyCents(amountText),
            label: `Line amount row ${rowIndex + 1}`,
          };
        })
        .filter((item): item is LineAmountReference => item !== null);
    });
}

function rowHasValue(cells: CanonicalTableCell[]): boolean {
  return cells.some((cell) => cellText(cell).length > 0);
}

function lineAmountTargets(
  document: CanonicalDocument,
  amounts: LineAmountReference[]
): BusinessRuleRelatedTarget[] {
  return amounts
    .map((amount) => {
      const table = document.tables.find((candidate) => candidate.id === amount.tableId);
      if (!table) return null;
      return cellTarget(table, amount.rowIndex, amount.colIndex, amount.label, 'Line amount');
    })
    .filter((target): target is BusinessRuleRelatedTarget => target !== null);
}

function lineAmountContributions(amounts: LineAmountReference[]): BusinessRuleTableContribution[] {
  return lineAmountContributionsForRole(amounts, 'Line amount');
}

function lineAmountContributionsForRole(
  amounts: LineAmountReference[],
  role: string
): BusinessRuleTableContribution[] {
  const byTable = new Map<
    string,
    { total: number; hasParseError: boolean; rowIndexes: Set<number> }
  >();

  amounts.forEach((amount) => {
    const current =
      byTable.get(amount.tableId) ?? {
        total: 0,
        hasParseError: false,
        rowIndexes: new Set<number>(),
      };

    current.rowIndexes.add(amount.rowIndex);
    if (amount.cents === null) {
      current.hasParseError = true;
    } else {
      current.total += amount.cents;
    }
    byTable.set(amount.tableId, current);
  });

  return Array.from(byTable.entries()).map(([tableId, summary]) => ({
    tableId,
    role,
    amount: summary.hasParseError ? null : formatCents(summary.total),
    rowCount: summary.rowIndexes.size,
    message: summary.hasParseError ? 'Line amounts include an unparseable value.' : undefined,
  }));
}

function findTaxAmountField(document: CanonicalDocument): CanonicalField | undefined {
  const explicit = findField(document, ['tax', 'amount']);
  if (explicit) return explicit;

  return document.fields.find((field) => {
    const text = normalizedName(`${field.name} ${field.id}`);
    return text.includes('tax') && !text.includes('rate');
  });
}

function findTaxRateField(document: CanonicalDocument): CanonicalField | undefined {
  return findField(document, ['tax', 'rate']);
}

function optionalFieldAmount(
  field: CanonicalField | undefined,
  label: string,
  role: string
): OptionalAmount {
  const text = fieldText(field);
  if (!field || !text) {
    return {
      cents: 0,
      target: fieldTarget(field, label, role),
      parseBlocked: false,
      used: false,
    };
  }

  const cents = parseMoneyCents(text);
  return {
    cents: cents ?? 0,
    target: fieldTarget(field, label, role),
    parseBlocked: cents === null,
    used: true,
  };
}

function fieldAmountContribution(
  field: CanonicalField | undefined,
  role: string,
  amount: number | null,
  wasPresent: boolean
): BusinessRuleFieldContribution | null {
  if (!field) return null;

  return {
    fieldId: field.id,
    role,
    amount: formatCents(amount),
    message: wasPresent ? undefined : `${role} is missing and treated as 0.`,
  };
}

function fieldPercentContribution(
  field: CanonicalField | undefined,
  role: string,
  basisPoints: number | null
): BusinessRuleFieldContribution | null {
  if (!field) return null;

  return {
    fieldId: field.id,
    role,
    amount: formatPercentBasisPoints(basisPoints),
  };
}

function blockedMessage(message: string, blockers: string[]): string {
  return blockers.length > 0 ? `${message} Blocked by: ${blockers.join('; ')}.` : message;
}

function amountFieldBlockers(
  field: CanonicalField | undefined,
  expectedName: string,
  amount: number | null
): string[] {
  if (amount !== null) return [];
  if (!field) return [`${expectedName} field is missing`];

  const name = field.name || expectedName;
  return fieldText(field) ? [`${name} cannot be parsed`] : [`${name} is missing`];
}

function percentFieldBlockers(
  field: CanonicalField | undefined,
  expectedName: string,
  basisPoints: number | null
): string[] {
  if (basisPoints !== null) return [];
  if (!field) return [`${expectedName} field is missing`];

  const name = field.name || expectedName;
  return fieldText(field) ? [`${name} cannot be parsed`] : [`${name} is missing`];
}

function lineAmountBlockers(amounts: LineAmountReference[]): string[] {
  const parseBlockers = amounts
    .filter((amount) => amount.cents === null)
    .map((amount) => `${amount.label} cannot be parsed`);

  return amounts.length === 0 ? ['Line amount rows are missing'] : parseBlockers;
}

function makeInvoiceTotalRule(document: CanonicalDocument): BusinessRuleDraft[] {
  const totalField = findField(document, ['total', 'amount']) ?? findField(document, ['total']);
  const taxField = findTaxAmountField(document);
  const discountField = findField(document, ['discount']);
  const lineAmounts = lineAmountReferences(document);

  if (!totalField && lineAmounts.length === 0) return [];

  const total = parseMoneyCents(fieldText(totalField));
  const lineParseBlocked = lineAmounts.some((amount) => amount.cents === null);
  const lineTotal = lineAmounts.reduce((sum, amount) => sum + (amount.cents ?? 0), 0);
  const tax = optionalFieldAmount(taxField, 'Tax amount', 'Tax amount');
  const discount = optionalFieldAmount(discountField, 'Discount', 'Discount');
  const expectedTotal =
    lineAmounts.length === 0 || lineParseBlocked || tax.parseBlocked || discount.parseBlocked
      ? null
      : lineTotal + tax.cents - discount.cents;
  const delta = expectedTotal === null || total === null ? null : expectedTotal - total;

  const blockers = [
    ...amountFieldBlockers(totalField, 'Total amount', total),
    ...lineAmountBlockers(lineAmounts),
    ...(tax.parseBlocked ? amountFieldBlockers(taxField, 'Tax amount', null) : []),
    ...(discount.parseBlocked ? amountFieldBlockers(discountField, 'Discount', null) : []),
  ];
  const blocked = blockers.length > 0;
  const status = blocked
    ? 'blocked'
    : Math.abs(delta ?? 0) <= MONEY_TOLERANCE_CENTS
    ? 'passed'
    : 'failed';
  const severity = status === 'failed' ? 'error' : status === 'blocked' ? 'warning' : 'info';
  const expected = formatCents(expectedTotal);
  const actual = formatCents(total);
  const formattedDelta = formatCents(delta);
  const formula =
    expectedTotal === null || total === null
      ? undefined
      : `${formatCents(lineTotal)} + ${formatCents(tax.cents)} - ${formatCents(discount.cents)} = ${formatCents(total)}`;
  const optionalNotes = [
    tax.used ? null : 'missing tax treated as 0',
    discount.used ? null : 'missing discount treated as 0',
  ].filter(Boolean);
  const message =
    status === 'passed'
      ? `Line amounts plus tax less discount matches total amount${optionalNotes.length > 0 ? ` (${optionalNotes.join(', ')})` : ''}.`
      : status === 'failed'
      ? `Expected total amount ${expected}; extracted ${actual}.`
      : blockedMessage('Required invoice amounts are missing or cannot be parsed.', blockers);

  return [
    {
      id: `invoice-total:${document.documentId}`,
      label: 'Invoice total check',
      status,
      severity,
      message,
      formula,
      expected,
      actual,
      delta: formattedDelta,
      relatedTargets: compactTargets([
        ...lineAmountTargets(document, lineAmounts),
        tax.target,
        discount.target,
        fieldTarget(totalField, 'Total amount', 'Total amount'),
      ]),
      fieldContributions: [
        fieldAmountContribution(taxField, 'Tax amount', tax.parseBlocked ? null : tax.cents, tax.used),
        fieldAmountContribution(
          discountField,
          'Discount',
          discount.parseBlocked ? null : discount.cents,
          discount.used
        ),
        fieldAmountContribution(totalField, 'Total amount', total, Boolean(fieldText(totalField))),
      ].filter((item): item is BusinessRuleFieldContribution => item !== null),
      tableContributions: lineAmountContributions(lineAmounts),
    },
  ];
}

function makeInvoiceTaxRateRule(document: CanonicalDocument): BusinessRuleDraft[] {
  const taxRateField = findTaxRateField(document);
  const taxRateText = fieldText(taxRateField);
  if (!taxRateField || !taxRateText) return [];

  const taxField = findTaxAmountField(document);
  const lineAmounts = lineAmountReferences(document);
  const taxRateBasisPoints = parsePercentBasisPoints(taxRateText);
  const taxAmount = parseMoneyCents(fieldText(taxField));
  const lineParseBlocked = lineAmounts.some((amount) => amount.cents === null);
  const lineTotal = lineAmounts.reduce((sum, amount) => sum + (amount.cents ?? 0), 0);
  const expectedTax =
    lineAmounts.length === 0 || lineParseBlocked || taxRateBasisPoints === null
      ? null
      : Math.round((lineTotal * taxRateBasisPoints) / 10000);
  const delta = expectedTax === null || taxAmount === null ? null : expectedTax - taxAmount;

  const blockers = [
    ...percentFieldBlockers(taxRateField, 'Tax rate', taxRateBasisPoints),
    ...amountFieldBlockers(taxField, 'Tax amount', taxAmount),
    ...lineAmountBlockers(lineAmounts),
  ];
  const blocked = blockers.length > 0;
  const status = blocked
    ? 'blocked'
    : Math.abs(delta ?? 0) <= MONEY_TOLERANCE_CENTS
    ? 'passed'
    : 'failed';
  const severity = status === 'failed' ? 'error' : status === 'blocked' ? 'warning' : 'info';
  const expected = formatCents(expectedTax);
  const actual = formatCents(taxAmount);
  const formattedDelta = formatCents(delta);
  const formattedRate = formatPercentBasisPoints(taxRateBasisPoints);
  const formula =
    expectedTax === null || taxAmount === null || formattedRate === null
      ? undefined
      : `${formatCents(lineTotal)} * ${formattedRate} = ${formatCents(taxAmount)}`;
  const message =
    status === 'passed'
      ? 'Line amounts multiplied by tax rate matches tax amount.'
      : status === 'failed'
      ? `Expected tax amount ${expected}; extracted ${actual}.`
      : blockedMessage(
          'Required tax rate, line amounts, or tax amount are missing or cannot be parsed.',
          blockers
        );

  return [
    {
      id: `invoice-tax-rate:${document.documentId}`,
      label: 'Invoice tax rate check',
      status,
      severity,
      message,
      formula,
      expected,
      actual,
      delta: formattedDelta,
      relatedTargets: compactTargets([
        ...lineAmountTargets(document, lineAmounts),
        fieldTarget(taxRateField, 'Tax rate', 'Tax rate'),
        fieldTarget(taxField, 'Tax amount', 'Tax amount'),
      ]),
      fieldContributions: [
        fieldPercentContribution(taxRateField, 'Tax rate', taxRateBasisPoints),
        fieldAmountContribution(taxField, 'Tax amount', taxAmount, Boolean(fieldText(taxField))),
      ].filter((item): item is BusinessRuleFieldContribution => item !== null),
      tableContributions: lineAmountContributionsForRole(lineAmounts, 'Taxable line amount'),
    },
  ];
}

export const invoiceRulePack: BusinessRulePack = {
  id: 'invoice',
  label: 'Invoice rules',
  appliesTo(document) {
    return isInvoiceDocument(document);
  },
  evaluate({ document }) {
    return [...makeInvoiceTotalRule(document), ...makeInvoiceTaxRateRule(document)];
  },
};
