import type {
  BusinessRuleRelatedTarget,
  BusinessRuleTableContribution,
  CanonicalDocument,
  CanonicalTable,
  CanonicalTableRow,
} from '@/types/canonical';
import type { BusinessRuleDraft, BusinessRulePack } from '../core';
import {
  cellTarget,
  cellText,
  columnText,
  compactTargets,
  findColumn,
  formatCents,
  hasColumn,
  normalizedKey,
  normalizedName,
  parseMoneyCents,
} from '../helpers';

const MONEY_TOLERANCE_CENTS = 1;

interface TableColumns {
  accountType: number;
  accountNumber: number;
  amount: number;
  beginningBalance: number;
  endingBalance: number;
}

interface AmountReference {
  tableId: string;
  rowIndex: number;
  colIndex: number;
  cents: number | null;
  label: string;
  fieldName: string;
}

function tableColumns(table: CanonicalTable): TableColumns {
  return {
    accountType: findColumn(table, ['account', 'type']),
    accountNumber: findColumn(table, ['account', 'number']),
    amount: findColumn(table, ['amount']),
    beginningBalance: findColumn(table, ['beginning', 'balance']),
    endingBalance: findColumn(table, ['ending', 'balance']),
  };
}

function isAccountSummaryTable(table: CanonicalTable): boolean {
  return hasColumn(table, ['beginning', 'balance']) && hasColumn(table, ['ending', 'balance']);
}

function isDepositTable(table: CanonicalTable): boolean {
  const name = normalizedName(table.name);
  return (
    name.includes('deposit') ||
    table.columnDefs.some((_, colIndex) => columnText(table, colIndex).includes('deposit amount'))
  );
}

function isWithdrawalTable(table: CanonicalTable): boolean {
  const name = normalizedName(table.name);
  return (
    name.includes('withdrawal') ||
    table.columnDefs.some((_, colIndex) =>
      columnText(table, colIndex).includes('withdrawal amount')
    )
  );
}

function rowHasValue(row: CanonicalTableRow): boolean {
  return row.cells.some((cell) => cellText(cell).length > 0);
}

function rowsMatchAccount(
  summaryRow: CanonicalTableRow,
  summaryColumns: TableColumns,
  row: CanonicalTableRow,
  transactionColumns: TableColumns
): boolean {
  const summaryAccountNumber =
    summaryColumns.accountNumber >= 0
      ? normalizedKey(cellText(summaryRow.cells[summaryColumns.accountNumber]))
      : '';
  const transactionAccountNumber =
    transactionColumns.accountNumber >= 0
      ? normalizedKey(cellText(row.cells[transactionColumns.accountNumber]))
      : '';

  if (summaryAccountNumber && transactionAccountNumber) {
    return summaryAccountNumber === transactionAccountNumber;
  }

  const summaryAccountType =
    summaryColumns.accountType >= 0
      ? normalizedKey(cellText(summaryRow.cells[summaryColumns.accountType]))
      : '';
  const transactionAccountType =
    transactionColumns.accountType >= 0
      ? normalizedKey(cellText(row.cells[transactionColumns.accountType]))
      : '';

  if (summaryAccountType && transactionAccountType) {
    return summaryAccountType === transactionAccountType;
  }

  return true;
}

function amountReferencesForTables(
  tables: CanonicalTable[],
  summaryRow: CanonicalTableRow,
  summaryColumns: TableColumns,
  label: string
): AmountReference[] {
  return tables.flatMap((table) => {
    const columns = tableColumns(table);
    if (columns.amount < 0) return [];

    return table.rows
      .map((row, rowIndex): AmountReference | null => {
        if (!rowsMatchAccount(summaryRow, summaryColumns, row, columns)) return null;

        const amountCell = row.cells[columns.amount];
        const amountText = cellText(amountCell);
        if (!amountText && !rowHasValue(row)) return null;

        return {
          tableId: table.id,
          rowIndex,
          colIndex: columns.amount,
          cents: parseMoneyCents(amountText),
          label: `${label} row ${rowIndex + 1}`,
          fieldName: table.columnDefs[columns.amount]?.name || `${label} amount`,
        };
      })
      .filter((item): item is AmountReference => item !== null);
  });
}

function amountTargets(amounts: AmountReference[], role: string): BusinessRuleRelatedTarget[] {
  return amounts.map((amount) => ({
    kind: 'cell' as const,
    tableId: amount.tableId,
    rowIndex: amount.rowIndex,
    colIndex: amount.colIndex,
    label: amount.label,
    role,
  }));
}

function amountContributions(
  amounts: AmountReference[],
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
    message: summary.hasParseError ? `${role} include an unparseable amount.` : undefined,
  }));
}

function makeBalanceRuleId(
  summaryTable: CanonicalTable,
  rowIndex: number,
  summaryRow: CanonicalTableRow,
  columns: TableColumns
): string {
  const accountNumber =
    columns.accountNumber >= 0 ? normalizedKey(cellText(summaryRow.cells[columns.accountNumber])) : '';
  const accountType =
    columns.accountType >= 0 ? normalizedKey(cellText(summaryRow.cells[columns.accountType])) : '';
  return `bank-balance:${summaryTable.id}:${accountNumber || accountType || rowIndex}`;
}

function blockedMessage(message: string, blockers: string[]): string {
  return blockers.length > 0 ? `${message} Blocked by: ${blockers.join('; ')}.` : message;
}

function cellAmountBlockers(
  table: CanonicalTable,
  row: CanonicalTableRow,
  rowIndex: number,
  colIndex: number,
  fallbackName: string,
  amount: number | null
): string[] {
  if (amount !== null) return [];

  const fieldName = table.columnDefs[colIndex]?.name || fallbackName;
  const text = colIndex >= 0 ? cellText(row.cells[colIndex]) : '';
  return text
    ? [`${fieldName} row ${rowIndex + 1} cannot be parsed`]
    : [`${fieldName} row ${rowIndex + 1} is missing`];
}

function transactionAmountBlockers(amounts: AmountReference[]): string[] {
  return amounts
    .filter((amount) => amount.cents === null)
    .map((amount) => `${amount.fieldName} (${amount.label}) cannot be parsed`);
}

function buildBankStatementBalanceRules(document: CanonicalDocument): BusinessRuleDraft[] {
  const summaryTables = document.tables.filter(isAccountSummaryTable);
  if (summaryTables.length === 0) return [];

  const depositTables = document.tables.filter(isDepositTable);
  const withdrawalTables = document.tables.filter(isWithdrawalTable);

  return summaryTables.flatMap((summaryTable) => {
    const columns = tableColumns(summaryTable);

    return summaryTable.rows.map((row, rowIndex) => {
      const beginning = parseMoneyCents(cellText(row.cells[columns.beginningBalance]));
      const ending = parseMoneyCents(cellText(row.cells[columns.endingBalance]));
      const deposits = amountReferencesForTables(depositTables, row, columns, 'Deposit');
      const withdrawals = amountReferencesForTables(withdrawalTables, row, columns, 'Withdrawal');
      const hasUnparseableTransactionAmount = [...deposits, ...withdrawals].some(
        (amount) => amount.cents === null
      );

      const depositTotal = deposits.reduce((sum, amount) => sum + (amount.cents ?? 0), 0);
      const withdrawalTotal = withdrawals.reduce((sum, amount) => sum + (amount.cents ?? 0), 0);
      const expectedEnding = beginning === null ? null : beginning + depositTotal - withdrawalTotal;
      const delta = expectedEnding === null || ending === null ? null : expectedEnding - ending;

      const blockers = [
        ...cellAmountBlockers(
          summaryTable,
          row,
          rowIndex,
          columns.beginningBalance,
          'Beginning balance',
          beginning
        ),
        ...transactionAmountBlockers(deposits),
        ...transactionAmountBlockers(withdrawals),
        ...cellAmountBlockers(
          summaryTable,
          row,
          rowIndex,
          columns.endingBalance,
          'Ending balance',
          ending
        ),
      ];
      const blocked = blockers.length > 0 || hasUnparseableTransactionAmount;
      const status = blocked
        ? 'blocked'
        : Math.abs(delta ?? 0) <= MONEY_TOLERANCE_CENTS
        ? 'passed'
        : 'failed';
      const severity = status === 'failed' ? 'error' : status === 'blocked' ? 'warning' : 'info';
      const accountLabel =
        columns.accountNumber >= 0
          ? cellText(row.cells[columns.accountNumber])
          : columns.accountType >= 0
          ? cellText(row.cells[columns.accountType])
          : '';
      const label = accountLabel ? `Balance check - ${accountLabel}` : 'Balance check';
      const expected = formatCents(expectedEnding);
      const actual = formatCents(ending);
      const formattedDelta = formatCents(delta);
      const formula =
        beginning === null || ending === null || hasUnparseableTransactionAmount
          ? undefined
          : `${formatCents(beginning)} + ${formatCents(depositTotal)} - ${formatCents(withdrawalTotal)} = ${formatCents(ending)}`;
      const message =
        status === 'passed'
          ? 'Beginning balance plus deposits less withdrawals matches ending balance.'
          : status === 'failed'
          ? `Expected ending balance ${expected}; extracted ${actual}.`
          : blockedMessage('Required monetary values are missing or cannot be parsed.', blockers);

      return {
        id: makeBalanceRuleId(summaryTable, rowIndex, row, columns),
        label,
        status,
        severity,
        message,
        formula,
        expected,
        actual,
        delta: formattedDelta,
        relatedTargets: compactTargets([
          cellTarget(summaryTable, rowIndex, columns.accountNumber, 'Account', 'Account'),
          cellTarget(
            summaryTable,
            rowIndex,
            columns.beginningBalance,
            'Beginning balance',
            'Beginning balance'
          ),
          ...amountTargets(deposits, 'Deposits'),
          ...amountTargets(withdrawals, 'Withdrawals'),
          cellTarget(summaryTable, rowIndex, columns.endingBalance, 'Ending balance', 'Ending balance'),
        ]),
        tableContributions: [
          {
            tableId: summaryTable.id,
            role: 'Beginning balance',
            amount: formatCents(beginning),
            rowCount: 1,
          },
          ...amountContributions(deposits, 'Deposits'),
          ...amountContributions(withdrawals, 'Withdrawals'),
          {
            tableId: summaryTable.id,
            role: 'Ending balance',
            amount: formatCents(ending),
            rowCount: 1,
          },
        ],
      };
    });
  });
}

export const bankStatementRulePack: BusinessRulePack = {
  id: 'bank-statement',
  label: 'Bank statement rules',
  appliesTo(document) {
    return document.tables.some(isAccountSummaryTable);
  },
  evaluate({ document }) {
    return buildBankStatementBalanceRules(document);
  },
};
