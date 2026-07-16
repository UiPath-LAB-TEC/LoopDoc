import type {
  BusinessRuleFieldContribution,
  BusinessRuleRelatedTarget,
  BusinessRuleStatus,
  BusinessRuleTableContribution,
  CanonicalDocument,
  CanonicalField,
  CanonicalTable,
} from '@/types/canonical';
import type { BusinessRuleDraft, BusinessRulePack } from '../core';
import {
  cellTarget,
  cellText,
  compactTargets,
  fieldTarget,
  fieldText,
  formatCents,
  normalizedKey,
  normalizedName,
  parseMoneyCents,
} from '../helpers';

const STRICT_MONEY_TOLERANCE_CENTS = 1;

interface TableAmountReference {
  tableId: string;
  rowIndex: number;
  colIndex: number;
  cents: number | null;
  label: string;
  parseBlocked: boolean;
}

interface SummaryAmountReference {
  table: CanonicalTable | undefined;
  field: CanonicalField | undefined;
  rowIndex: number;
  colIndex: number;
  cents: number | null;
  present: boolean;
  parseBlocked: boolean;
  target: BusinessRuleRelatedTarget | null;
}

interface ComponentAmounts {
  references: TableAmountReference[];
  total: number;
  parseBlocked: boolean;
  missingAmountColumn: boolean;
  blockers: string[];
}

interface NetCandidate {
  amount: number;
  includesTaxes: boolean;
  includesAdjustments: boolean;
}

const PAYSTUB_TABLE_ALIASES = ['Paystub'];
const EARNINGS_TABLE_ALIASES = ['Paystub > Earnings', 'Paystub Earnings'];
const DEDUCTIONS_TABLE_ALIASES = ['Paystub > Deductions', 'Paystub Deductions'];
const TAXES_TABLE_ALIASES = ['Paystub > Taxes', 'Paystub Taxes'];
const ADJUSTMENTS_TABLE_ALIASES = ['Paystub > Adjustments', 'Paystub Adjustments'];

const SUMMARY_COLUMNS = {
  grossCurrent: ['Total Gross earnings this period', 'Total Gross Earnings This Period'],
  grossYtd: [
    'Total Gross earnings Year to Date',
    'Total Gross Earnings Year to Date',
    'Total Gross Earnings YTD',
  ],
  netCurrent: ['Net pay', 'Net Pay'],
  netYtd: ['Net pay ytd', 'Net Pay YTD'],
};

const SUMMARY_FIELD_NAMES = {
  grossCurrent: 'Total Gross earnings this period',
  grossYtd: 'Total Gross earnings Year to Date',
  netCurrent: 'Net pay',
  netYtd: 'Net pay ytd',
};

const EARNINGS_COLUMNS = {
  label: ['Earnings type', 'Earning type', 'Type'],
  current: ['Earnings this period', 'Current'],
  ytd: ['Gross earnings YTD', 'Earnings YTD', 'YTD'],
};

const DEDUCTION_COLUMNS = {
  label: ['Deduction type', 'Type'],
  current: ['Deductions this period', 'Deduction this period', 'Current'],
  ytd: ['Deductions YTD', 'Deduction YTD', 'YTD'],
};

const TAX_COLUMNS = {
  label: ['Tax type', 'Type'],
  current: ['Tax this period', 'Current'],
  ytd: ['Tax ytd', 'Tax YTD', 'YTD'],
};

const ADJUSTMENT_COLUMNS = {
  label: ['Adjustment type', 'Type'],
  current: ['Adjustments this period', 'Adjustment this period', 'Current'],
  ytd: ['Adjustments YTD', 'Adjustment YTD', 'YTD'],
};

function isPaystubDocument(document: CanonicalDocument): boolean {
  const docType = normalizedName(`${document.documentType} ${document.documentTypeName}`);
  return (
    docType.includes('paystub') ||
    document.tables.some((table) =>
      tableMatches(table, [
        ...PAYSTUB_TABLE_ALIASES,
        ...EARNINGS_TABLE_ALIASES,
        ...DEDUCTIONS_TABLE_ALIASES,
        ...TAXES_TABLE_ALIASES,
        ...ADJUSTMENTS_TABLE_ALIASES,
      ])
    )
  );
}

function tableMatches(table: CanonicalTable, aliases: string[]): boolean {
  const tableKeys = [table.id, table.name].map(normalizedKey);
  const aliasKeys = aliases.map(normalizedKey);
  return tableKeys.some((tableKey) => aliasKeys.some((aliasKey) => tableKey === aliasKey));
}

function findTable(document: CanonicalDocument, aliases: string[]): CanonicalTable | undefined {
  return document.tables.find((table) => tableMatches(table, aliases));
}

function columnKey(table: CanonicalTable, colIndex: number): string {
  const column = table.columnDefs[colIndex];
  return normalizedKey(`${column?.id ?? ''} ${column?.name ?? ''}`);
}

function findColumnByAliases(table: CanonicalTable, aliases: string[]): number {
  const aliasKeys = aliases.map(normalizedKey);
  return table.columnDefs.findIndex((_, colIndex) => {
    const key = columnKey(table, colIndex);
    return aliasKeys.some((aliasKey) => key.includes(aliasKey));
  });
}

function findSummaryField(document: CanonicalDocument, aliases: string[]): CanonicalField | undefined {
  const aliasKeys = aliases.map(normalizedKey);

  return document.fields.find((field) => {
    const fieldKey = normalizedKey(`${field.name} ${field.id}`);
    return aliasKeys.some((aliasKey) => fieldKey.includes(aliasKey));
  });
}

function firstDataRowIndex(table: CanonicalTable | undefined): number {
  if (!table) return -1;
  return table.rows.findIndex((row) => row.cells.some((cell) => amountTextState(cellText(cell)).present));
}

function amountTextState(text: string): {
  present: boolean;
  cents: number | null;
  parseBlocked: boolean;
} {
  const raw = text.trim();
  if (!raw || /^n\/?a$/i.test(raw)) {
    return { present: false, cents: null, parseBlocked: false };
  }

  const cents = parseMoneyCents(raw);
  return {
    present: true,
    cents,
    parseBlocked: cents === null,
  };
}

function summaryAmountReference(
  document: CanonicalDocument,
  table: CanonicalTable | undefined,
  aliases: string[],
  label: string,
  role: string
): SummaryAmountReference {
  const colIndex = table ? findColumnByAliases(table, aliases) : -1;
  const rowIndex = firstDataRowIndex(table);
  const cell = table && rowIndex >= 0 && colIndex >= 0 ? table.rows[rowIndex]?.cells[colIndex] : undefined;
  const state = amountTextState(cellText(cell));

  const tableReference: SummaryAmountReference = {
    table,
    field: undefined,
    rowIndex,
    colIndex,
    cents: state.cents,
    present: state.present,
    parseBlocked: state.parseBlocked,
    target:
      table && rowIndex >= 0 && colIndex >= 0
        ? cellTarget(table, rowIndex, colIndex, label, role)
        : null,
  };

  if (tableReference.present || tableReference.parseBlocked) {
    return tableReference;
  }

  const field = findSummaryField(document, aliases);
  if (!field) return tableReference;

  const fieldState = amountTextState(fieldText(field));
  if (!fieldState.present) return tableReference;

  return {
    table: undefined,
    field,
    rowIndex: -1,
    colIndex: -1,
    cents: fieldState.cents,
    present: fieldState.present,
    parseBlocked: fieldState.parseBlocked,
    target: fieldTarget(field, label, role),
  };
}

function isSummaryRowLabel(label: string): boolean {
  return /\btotals?\b/.test(normalizedName(label));
}

function amountReferences(
  table: CanonicalTable | undefined,
  labelAliases: string[],
  amountAliases: string[],
  role: string
): ComponentAmounts {
  const amountFieldName = amountAliases[0];

  if (!table) {
    return {
      references: [],
      total: 0,
      parseBlocked: false,
      missingAmountColumn: false,
      blockers: [],
    };
  }

  const labelColIndex = findColumnByAliases(table, labelAliases);
  const amountColIndex = findColumnByAliases(table, amountAliases);
  const missingAmountColumn = amountColIndex < 0 && table.rows.length > 0;
  if (amountColIndex < 0) {
    return {
      references: [],
      total: 0,
      parseBlocked: false,
      missingAmountColumn,
      blockers: missingAmountColumn ? [`${amountFieldName} column is missing`] : [],
    };
  }

  const references = table.rows
    .map((row, rowIndex): TableAmountReference | null => {
      const labelText = labelColIndex >= 0 ? cellText(row.cells[labelColIndex]) : '';
      if (isSummaryRowLabel(labelText)) return null;

      const state = amountTextState(cellText(row.cells[amountColIndex]));
      if (!state.present) return null;

      return {
        tableId: table.id,
        rowIndex,
        colIndex: amountColIndex,
        cents: state.cents,
        label: `${role} row ${rowIndex + 1}`,
        parseBlocked: state.parseBlocked,
      };
    })
    .filter((item): item is TableAmountReference => item !== null);

  return {
    references,
    total: references.reduce((sum, reference) => sum + (reference.cents ?? 0), 0),
    parseBlocked: references.some((reference) => reference.parseBlocked),
    missingAmountColumn: false,
    blockers: references
      .filter((reference) => reference.parseBlocked)
      .map((reference) => `${amountFieldName} row ${reference.rowIndex + 1} cannot be parsed`),
  };
}

function absSum(amounts: ComponentAmounts): ComponentAmounts {
  return {
    ...amounts,
    total: Math.abs(amounts.total),
  };
}

function sumAbs(amounts: ComponentAmounts): ComponentAmounts {
  return {
    ...amounts,
    total: amounts.references.reduce((sum, reference) => sum + Math.abs(reference.cents ?? 0), 0),
  };
}

function summaryBlockers(reference: SummaryAmountReference, fieldName: string): string[] {
  if (!reference.present) return [`${fieldName} is missing`];
  if (reference.parseBlocked) return [`${fieldName} cannot be parsed`];
  return [];
}

function requiredTableBlockers(table: CanonicalTable | undefined, tableName: string): string[] {
  return table ? [] : [`${tableName} table is missing`];
}

function blockedMessage(message: string, blockers: string[]): string {
  return blockers.length > 0 ? `${message} Blocked by: ${blockers.join('; ')}.` : message;
}

function amountTargets(
  document: CanonicalDocument,
  amounts: TableAmountReference[],
  role: string
): BusinessRuleRelatedTarget[] {
  return amounts
    .map((amount) => {
      const table = document.tables.find((candidate) => candidate.id === amount.tableId);
      if (!table) return null;
      return cellTarget(table, amount.rowIndex, amount.colIndex, amount.label, role);
    })
    .filter((target): target is BusinessRuleRelatedTarget => target !== null);
}

function amountContributions(
  amounts: ComponentAmounts,
  role: string,
  totalOverride = amounts.total
): BusinessRuleTableContribution[] {
  if (amounts.references.length === 0) return [];

  const byTable = new Map<
    string,
    { total: number; hasParseError: boolean; rowIndexes: Set<number> }
  >();

  amounts.references.forEach((amount) => {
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

  if (byTable.size === 1) {
    return Array.from(byTable.entries()).map(([tableId, summary]) => ({
      tableId,
      role,
      amount: summary.hasParseError ? null : formatCents(totalOverride),
      rowCount: summary.rowIndexes.size,
      message: summary.hasParseError ? `${role} include an unparseable amount.` : undefined,
    }));
  }

  return Array.from(byTable.entries()).map(([tableId, summary]) => ({
    tableId,
    role,
    amount: summary.hasParseError ? null : formatCents(summary.total),
    rowCount: summary.rowIndexes.size,
    message: summary.hasParseError ? `${role} include an unparseable amount.` : undefined,
  }));
}

function summaryContribution(
  reference: SummaryAmountReference,
  role: string
): BusinessRuleTableContribution | null {
  if (!reference.table) return null;
  return {
    tableId: reference.table.id,
    role,
    amount: formatCents(reference.cents),
    rowCount: reference.rowIndex >= 0 ? 1 : 0,
  };
}

function summaryFieldContribution(
  reference: SummaryAmountReference,
  role: string
): BusinessRuleFieldContribution | null {
  if (!reference.field) return null;
  return {
    fieldId: reference.field.id,
    role,
    amount: formatCents(reference.cents),
  };
}

function statusForDelta(delta: number | null, blocked: boolean): BusinessRuleStatus {
  if (blocked) return 'blocked';
  return delta !== null && Math.abs(delta) < STRICT_MONEY_TOLERANCE_CENTS ? 'passed' : 'failed';
}

function severityForStatus(status: BusinessRuleStatus): 'info' | 'warning' | 'error' {
  return status === 'failed' ? 'error' : status === 'blocked' ? 'warning' : 'info';
}

function grossRuleMessage(
  status: BusinessRuleStatus,
  periodLabel: string,
  expected: string | null,
  actual: string | null,
  blockers: string[]
): string {
  if (status === 'passed') {
    return `${periodLabel} gross earnings matches the earnings row total.`;
  }

  if (status === 'failed') {
    return `Expected ${periodLabel.toLowerCase()} gross earnings ${expected}; extracted ${actual}.`;
  }

  return blockedMessage(
    `Required ${periodLabel.toLowerCase()} gross earnings values are missing or cannot be parsed.`,
    blockers
  );
}

function makeGrossEarningsPeriodRule(document: CanonicalDocument): BusinessRuleDraft {
  const paystubTable = findTable(document, PAYSTUB_TABLE_ALIASES);
  const earningsTable = findTable(document, EARNINGS_TABLE_ALIASES);
  const grossCurrent = summaryAmountReference(
    document,
    paystubTable,
    SUMMARY_COLUMNS.grossCurrent,
    'Gross earnings',
    'Gross earnings'
  );
  const earnings = amountReferences(
    earningsTable,
    EARNINGS_COLUMNS.label,
    EARNINGS_COLUMNS.current,
    'Current earnings'
  );
  const totalCurrent = earnings.total;
  const blockers = [
    ...summaryBlockers(grossCurrent, SUMMARY_FIELD_NAMES.grossCurrent),
    ...requiredTableBlockers(earningsTable, 'Paystub > Earnings'),
    ...earnings.blockers,
  ];
  const blocked = blockers.length > 0;
  const delta = blocked || grossCurrent.cents === null ? null : grossCurrent.cents - totalCurrent;
  const status = statusForDelta(delta, blocked);
  const expected = formatCents(blocked && earnings.parseBlocked ? null : totalCurrent);
  const actual = formatCents(grossCurrent.cents);

  return {
    id: `paystub:grossEarnings:${document.documentId}`,
    label: 'Gross earnings',
    status,
    severity: severityForStatus(status),
    message: grossRuleMessage(status, 'Current-period', expected, actual, blockers),
    formula: delta === null ? undefined : `${formatCents(totalCurrent)} = ${formatCents(grossCurrent.cents)}`,
    expected,
    actual,
    delta: formatCents(delta),
    relatedTargets: compactTargets([
      ...amountTargets(document, earnings.references, 'Current earnings'),
      grossCurrent.target,
    ]),
    fieldContributions: [
      summaryFieldContribution(grossCurrent, 'Gross earnings'),
    ].filter((item): item is BusinessRuleFieldContribution => item !== null),
    tableContributions: [
      ...amountContributions(earnings, 'Current earnings'),
      summaryContribution(grossCurrent, 'Gross earnings'),
    ].filter((item): item is BusinessRuleTableContribution => item !== null),
  };
}

function makeGrossEarningsYtdRule(document: CanonicalDocument): BusinessRuleDraft {
  const paystubTable = findTable(document, PAYSTUB_TABLE_ALIASES);
  const earningsTable = findTable(document, EARNINGS_TABLE_ALIASES);
  const grossYtd = summaryAmountReference(
    document,
    paystubTable,
    SUMMARY_COLUMNS.grossYtd,
    'Gross earnings YTD',
    'Gross earnings YTD'
  );
  const earningsYtd = amountReferences(
    earningsTable,
    EARNINGS_COLUMNS.label,
    EARNINGS_COLUMNS.ytd,
    'YTD earnings'
  );
  const hasYtdContext = grossYtd.present || earningsYtd.references.length > 0 || earningsYtd.parseBlocked;
  const totalYtd = earningsYtd.total;
  const blockers = hasYtdContext
    ? [
        ...summaryBlockers(grossYtd, SUMMARY_FIELD_NAMES.grossYtd),
        ...requiredTableBlockers(earningsTable, 'Paystub > Earnings'),
        ...earningsYtd.blockers,
      ]
    : [];
  const blocked = hasYtdContext && blockers.length > 0;
  const delta =
    !hasYtdContext || blocked || grossYtd.cents === null ? null : grossYtd.cents - totalYtd;
  const status = !hasYtdContext ? 'passed' : statusForDelta(delta, blocked);
  const expected = hasYtdContext ? formatCents(blocked && earningsYtd.parseBlocked ? null : totalYtd) : null;
  const actual = hasYtdContext ? formatCents(grossYtd.cents) : null;
  const message = !hasYtdContext
    ? 'No YTD gross earnings context was extracted, so this check was not required.'
    : grossRuleMessage(status, 'YTD', expected, actual, blockers);

  return {
    id: `paystub:grossEarningsYtd:${document.documentId}`,
    label: 'Gross earnings YTD',
    status,
    severity: severityForStatus(status),
    message,
    formula: delta === null ? undefined : `${formatCents(totalYtd)} = ${formatCents(grossYtd.cents)}`,
    expected,
    actual,
    delta: formatCents(delta),
    relatedTargets: compactTargets([
      ...amountTargets(document, earningsYtd.references, 'YTD earnings'),
      grossYtd.target,
    ]),
    fieldContributions: [
      summaryFieldContribution(grossYtd, 'Gross earnings YTD'),
    ].filter((item): item is BusinessRuleFieldContribution => item !== null),
    tableContributions: [
      ...amountContributions(earningsYtd, 'YTD earnings'),
      summaryContribution(grossYtd, 'Gross earnings YTD'),
    ].filter((item): item is BusinessRuleTableContribution => item !== null),
  };
}

function netCandidates(
  gross: number,
  deductions: number,
  taxes: number,
  adjustments: number
): NetCandidate[] {
  return [
    {
      amount: gross - deductions,
      includesTaxes: false,
      includesAdjustments: false,
    },
    {
      amount: gross - deductions - taxes,
      includesTaxes: true,
      includesAdjustments: false,
    },
    {
      amount: gross - deductions + adjustments,
      includesTaxes: false,
      includesAdjustments: true,
    },
    {
      amount: gross - deductions - taxes + adjustments,
      includesTaxes: true,
      includesAdjustments: true,
    },
  ];
}

function closestCandidate(candidates: NetCandidate[], actual: number): NetCandidate {
  return candidates.reduce((closest, candidate) =>
    Math.abs(candidate.amount - actual) < Math.abs(closest.amount - actual) ? candidate : closest
  );
}

function acceptedCandidate(candidates: NetCandidate[], actual: number): NetCandidate | undefined {
  return candidates.find((candidate) => Math.abs(candidate.amount - actual) < STRICT_MONEY_TOLERANCE_CENTS);
}

function netFormula(
  candidate: NetCandidate,
  gross: number,
  deductions: number,
  taxes: number,
  adjustments: number
): string {
  const parts = [`${formatCents(gross)}`, `- ${formatCents(deductions)}`];
  if (candidate.includesTaxes) {
    parts.push(`- ${formatCents(taxes)}`);
  }
  if (candidate.includesAdjustments) {
    parts.push(`+ ${formatCents(adjustments)}`);
  }
  return `${parts.join(' ')} = ${formatCents(candidate.amount)}`;
}

function netRuleMessage(
  status: BusinessRuleStatus,
  periodLabel: string,
  expected: string | null,
  actual: string | null,
  blockers: string[]
): string {
  if (status === 'passed') {
    return `${periodLabel} net pay reconciles to gross earnings and extracted deductions, taxes, and adjustments.`;
  }

  if (status === 'failed') {
    return `Closest accepted ${periodLabel.toLowerCase()} net pay formula produced ${expected}; extracted ${actual}.`;
  }

  return blockedMessage(
    `Required ${periodLabel.toLowerCase()} net pay values are missing or cannot be parsed.`,
    blockers
  );
}

function makeNetEarningsRule(document: CanonicalDocument): BusinessRuleDraft {
  const paystubTable = findTable(document, PAYSTUB_TABLE_ALIASES);
  const grossCurrent = summaryAmountReference(
    document,
    paystubTable,
    SUMMARY_COLUMNS.grossCurrent,
    'Gross earnings',
    'Gross earnings'
  );
  const netCurrent = summaryAmountReference(
    document,
    paystubTable,
    SUMMARY_COLUMNS.netCurrent,
    'Net pay',
    'Net pay'
  );
  const deductions = absSum(
    amountReferences(
      findTable(document, DEDUCTIONS_TABLE_ALIASES),
      DEDUCTION_COLUMNS.label,
      DEDUCTION_COLUMNS.current,
      'Current deductions'
    )
  );
  const taxes = sumAbs(
    amountReferences(
      findTable(document, TAXES_TABLE_ALIASES),
      TAX_COLUMNS.label,
      TAX_COLUMNS.current,
      'Current taxes'
    )
  );
  const adjustments = absSum(
    amountReferences(
      findTable(document, ADJUSTMENTS_TABLE_ALIASES),
      ADJUSTMENT_COLUMNS.label,
      ADJUSTMENT_COLUMNS.current,
      'Current adjustments'
    )
  );
  const blockers = [
    ...summaryBlockers(grossCurrent, SUMMARY_FIELD_NAMES.grossCurrent),
    ...summaryBlockers(netCurrent, SUMMARY_FIELD_NAMES.netCurrent),
    ...deductions.blockers,
    ...taxes.blockers,
    ...adjustments.blockers,
  ];
  const blocked = blockers.length > 0;

  const candidates =
    blocked || grossCurrent.cents === null
      ? []
      : netCandidates(grossCurrent.cents, deductions.total, taxes.total, adjustments.total);
  const chosenCandidate =
    !blocked && netCurrent.cents !== null
      ? acceptedCandidate(candidates, netCurrent.cents) ?? closestCandidate(candidates, netCurrent.cents)
      : null;
  const delta =
    chosenCandidate === null || netCurrent.cents === null ? null : netCurrent.cents - chosenCandidate.amount;
  const status = blocked
    ? 'blocked'
    : chosenCandidate && Math.abs(delta ?? 0) < STRICT_MONEY_TOLERANCE_CENTS
    ? 'passed'
    : 'failed';
  const expected = formatCents(chosenCandidate?.amount ?? null);
  const actual = formatCents(netCurrent.cents);

  return {
    id: `paystub:netEarnings:${document.documentId}`,
    label: 'Net earnings',
    status,
    severity: severityForStatus(status),
    message: netRuleMessage(status, 'Current-period', expected, actual, blockers),
    formula:
      chosenCandidate && grossCurrent.cents !== null && netCurrent.cents !== null
        ? netFormula(
            chosenCandidate,
            grossCurrent.cents,
            deductions.total,
            taxes.total,
            adjustments.total
          )
        : undefined,
    expected,
    actual,
    delta: formatCents(delta),
    relatedTargets: compactTargets([
      grossCurrent.target,
      ...amountTargets(document, deductions.references, 'Current deductions'),
      ...amountTargets(document, taxes.references, 'Current taxes'),
      ...amountTargets(document, adjustments.references, 'Current adjustments'),
      netCurrent.target,
    ]),
    fieldContributions: [
      summaryFieldContribution(grossCurrent, 'Gross earnings'),
      summaryFieldContribution(netCurrent, 'Net pay'),
    ].filter((item): item is BusinessRuleFieldContribution => item !== null),
    tableContributions: [
      summaryContribution(grossCurrent, 'Gross earnings'),
      ...amountContributions(deductions, 'Current deductions', deductions.total),
      ...amountContributions(taxes, 'Current taxes', taxes.total),
      ...amountContributions(adjustments, 'Current adjustments', adjustments.total),
      summaryContribution(netCurrent, 'Net pay'),
    ].filter((item): item is BusinessRuleTableContribution => item !== null),
  };
}

function makeNetEarningsYtdRule(document: CanonicalDocument): BusinessRuleDraft {
  const paystubTable = findTable(document, PAYSTUB_TABLE_ALIASES);
  const grossYtd = summaryAmountReference(
    document,
    paystubTable,
    SUMMARY_COLUMNS.grossYtd,
    'Gross earnings YTD',
    'Gross earnings YTD'
  );
  const netYtd = summaryAmountReference(
    document,
    paystubTable,
    SUMMARY_COLUMNS.netYtd,
    'Net pay YTD',
    'Net pay YTD'
  );
  const earningsYtd = amountReferences(
    findTable(document, EARNINGS_TABLE_ALIASES),
    EARNINGS_COLUMNS.label,
    EARNINGS_COLUMNS.ytd,
    'YTD earnings'
  );
  const deductionsYtd = absSum(
    amountReferences(
      findTable(document, DEDUCTIONS_TABLE_ALIASES),
      DEDUCTION_COLUMNS.label,
      DEDUCTION_COLUMNS.ytd,
      'YTD deductions'
    )
  );
  const taxesYtd = sumAbs(
    amountReferences(
      findTable(document, TAXES_TABLE_ALIASES),
      TAX_COLUMNS.label,
      TAX_COLUMNS.ytd,
      'YTD taxes'
    )
  );
  const adjustmentsYtd = absSum(
    amountReferences(
      findTable(document, ADJUSTMENTS_TABLE_ALIASES),
      ADJUSTMENT_COLUMNS.label,
      ADJUSTMENT_COLUMNS.ytd,
      'YTD adjustments'
    )
  );
  const hasYtdContext =
    grossYtd.present ||
    netYtd.present ||
    earningsYtd.references.length > 0 ||
    deductionsYtd.references.length > 0 ||
    taxesYtd.references.length > 0 ||
    adjustmentsYtd.references.length > 0 ||
    earningsYtd.parseBlocked ||
    deductionsYtd.parseBlocked ||
    taxesYtd.parseBlocked ||
    adjustmentsYtd.parseBlocked;
  const blockers = hasYtdContext
    ? [
        ...summaryBlockers(grossYtd, SUMMARY_FIELD_NAMES.grossYtd),
        ...summaryBlockers(netYtd, SUMMARY_FIELD_NAMES.netYtd),
        ...deductionsYtd.blockers,
        ...taxesYtd.blockers,
        ...adjustmentsYtd.blockers,
      ]
    : [];
  const blocked = hasYtdContext && blockers.length > 0;

  const candidates =
    !hasYtdContext || blocked || grossYtd.cents === null
      ? []
      : netCandidates(grossYtd.cents, deductionsYtd.total, taxesYtd.total, adjustmentsYtd.total);
  const chosenCandidate =
    hasYtdContext && !blocked && netYtd.cents !== null
      ? acceptedCandidate(candidates, netYtd.cents) ?? closestCandidate(candidates, netYtd.cents)
      : null;
  const delta = chosenCandidate === null || netYtd.cents === null ? null : netYtd.cents - chosenCandidate.amount;
  const status = !hasYtdContext
    ? 'passed'
    : blocked
    ? 'blocked'
    : chosenCandidate && Math.abs(delta ?? 0) < STRICT_MONEY_TOLERANCE_CENTS
    ? 'passed'
    : 'failed';
  const expected = hasYtdContext ? formatCents(chosenCandidate?.amount ?? null) : null;
  const actual = hasYtdContext ? formatCents(netYtd.cents) : null;
  const message = !hasYtdContext
    ? 'No YTD paystub context was extracted, so this check was not required.'
    : netRuleMessage(status, 'YTD', expected, actual, blockers);

  return {
    id: `paystub:netEarningsYtd:${document.documentId}`,
    label: 'Net earnings YTD',
    status,
    severity: severityForStatus(status),
    message,
    formula:
      chosenCandidate && grossYtd.cents !== null && netYtd.cents !== null
        ? netFormula(
            chosenCandidate,
            grossYtd.cents,
            deductionsYtd.total,
            taxesYtd.total,
            adjustmentsYtd.total
          )
        : undefined,
    expected,
    actual,
    delta: formatCents(delta),
    relatedTargets: compactTargets([
      grossYtd.target,
      ...amountTargets(document, earningsYtd.references, 'YTD earnings'),
      ...amountTargets(document, deductionsYtd.references, 'YTD deductions'),
      ...amountTargets(document, taxesYtd.references, 'YTD taxes'),
      ...amountTargets(document, adjustmentsYtd.references, 'YTD adjustments'),
      netYtd.target,
    ]),
    fieldContributions: [
      summaryFieldContribution(grossYtd, 'Gross earnings YTD'),
      summaryFieldContribution(netYtd, 'Net pay YTD'),
    ].filter((item): item is BusinessRuleFieldContribution => item !== null),
    tableContributions: [
      summaryContribution(grossYtd, 'Gross earnings YTD'),
      ...amountContributions(earningsYtd, 'YTD earnings'),
      ...amountContributions(deductionsYtd, 'YTD deductions', deductionsYtd.total),
      ...amountContributions(taxesYtd, 'YTD taxes', taxesYtd.total),
      ...amountContributions(adjustmentsYtd, 'YTD adjustments', adjustmentsYtd.total),
      summaryContribution(netYtd, 'Net pay YTD'),
    ].filter((item): item is BusinessRuleTableContribution => item !== null),
  };
}

export const paystubRulePack: BusinessRulePack = {
  id: 'paystub',
  label: 'Paystub rules',
  appliesTo(document) {
    return isPaystubDocument(document);
  },
  evaluate({ document }) {
    return [
      makeGrossEarningsPeriodRule(document),
      makeGrossEarningsYtdRule(document),
      makeNetEarningsRule(document),
      makeNetEarningsYtdRule(document),
    ];
  },
};
