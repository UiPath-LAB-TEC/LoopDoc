# Bank Statement Business Rules

This document summarizes the bank statement math rules implemented in `src/lib/businessRules/rules/bankStatement.ts` for:

- **Balance check** — validates that `beginning balance + deposits - withdrawals = ending balance` per account row in a summary table.

The rules run against the canonical document shape (`CanonicalDocument`) containing tables with normalized column definitions. When a table contains both `beginning balance` and `ending balance` columns, it is treated as an account summary table.

## Applicability

The rule pack (`bank-statement`) applies when **at least one table** in the document contains both a beginning balance column and an ending balance column. These are detected by:

```text
hasColumn(table, ['beginning', 'balance']) AND hasColumn(table, ['ending', 'balance'])
```

## Table Classification

Tables are classified into three categories:

| Category | Detection Logic |
| --- | --- |
| **Account summary table** | Has both `beginning balance` and `ending balance` columns. Each row represents one account's balances for a period. |
| **Deposit table** | Table name includes "deposit" OR any column text contains "deposit amount". Contains individual deposit line items with amounts. |
| **Withdrawal table** | Table name includes "withdrawal" OR any column text contains "withdrawal amount". Contains individual withdrawal line items with amounts. |

## Summary Table Columns

Each summary table is expected to have the following columns (looked up by normalized key):

| Column | Normalized keys searched |
| --- | --- |
| `accountType` | `['account', 'type']` |
| `accountNumber` | `['account', 'number']` |
| `beginningBalance` | `['beginning', 'balance']` |
| `endingBalance` | `['ending', 'balance']` |

A separate `amount` column is looked up in each deposit/withdrawal table via the key `['amount']`.

## Row Matching Across Tables

For each row in a summary table, the rule matches rows in deposit and withdrawal tables by comparing **account number** first, then **account type** as a fallback. Matching is done via `normalizedKey()` which lowercases and strips non-alphanumeric characters.

A summary row matches a transaction row when:

```text
accountNumber(summary) == accountNumber(transaction)
OR
accountType(summary) == accountType(transaction)
```

If neither column exists in the summary or transaction table, all rows match by default.

## Math Evaluation

For each row in each summary table:

1. Read `beginning` and `ending` balance amounts (parsed from cents strings).
2. Compute `depositTotal` by summing all matched deposit row amounts in the document's deposit tables.
3. Compute `withdrawalTotal` by summing all matched withdrawal row amounts in the document's withdrawal tables.
4. Calculate expected ending balance:

```text
expectedEnding = beginning + depositTotal - withdrawalTotal
```

5. Calculate delta:

```text
delta = expectedEnding - ending
```

6. Determine status and severity:

| Condition | Status | Severity |
| --- | --- | --- |
| `abs(delta) <= 1 cent` (MONEY_TOLERANCE_CENTS = 1) | `passed` | `info` |
| Any required amount is missing or unparseable, OR deposit/withdrawal amounts cannot be parsed | `blocked` | `warning` |
| None of the above, and delta exceeds tolerance | `failed` | `error` |

## Blockers

A rule is considered **blocked** (preventing evaluation) when any of the following are true:

- Beginning balance is missing or cannot be parsed as cents.
- Ending balance is missing or cannot be parsed as cents.
- Any matched deposit row amount cannot be parsed.
- Any matched withdrawal row amount cannot be parsed.

The blocker messages follow this pattern:

```text
<fieldName> row <N> cannot be parsed   (if text exists but parse fails)
<fieldName> row <N> is missing         (if cell is empty)
```

When blockers exist, the message reads:

```text
Required monetary values are missing or cannot be parsed. Blocked by: <blocker1>; <blocker2>.
```

## Output Rule Fields

Each rule instance is identified by a composite key:

```text
bank-balance:<summaryTableId>:<accountNumber || accountType || rowIndex>
```

The rule output includes:

| Field | Description |
| --- | --- |
| `id` | Composite identifier (see above) |
| `label` | `"Balance check - <accountLabel>"` or `"Balance check"` if no account identifier found |
| `status` | `"passed"`, `"failed"`, or `"blocked"` |
| `severity` | `"info"`, `"error"`, or `"warning"` respectively |
| `message` | Human-readable description of the result |
| `formula` | Formatted equation string, e.g. `"1000.00 + 500.00 - 200.00 = 1300.00"`, or `undefined` if any value is missing |
| `expected` | Expected ending balance as a formatted currency string, or `undefined` if uncomputable |
| `actual` | Extracted ending balance as a formatted currency string, or `undefined` if unparseable |
| `delta` | Difference between expected and actual as a formatted currency string, or `undefined` if uncomputable |
| `relatedTargets` | Array of `BusinessRuleRelatedTarget` objects pointing to the account cell, beginning balance, deposit rows, withdrawal rows, and ending balance cells |
| `tableContributions` | Array of `BusinessRuleTableContribution` objects breaking down beginning balance, deposits (grouped by table), withdrawals (grouped by table), and ending balance with their respective amounts |

## Tolerance

The monetary tolerance is defined as:

```text
MONEY_TOLERANCE_CENTS = 1
```

The rule passes when the absolute delta between expected and actual ending balance is **one cent or less**.
