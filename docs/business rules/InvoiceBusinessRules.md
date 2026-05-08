# Invoice Business Rules

This document summarizes the invoice math rules implemented in `src/lib/businessRules/rules/invoice.ts` for:

- **Invoice total check** — validates that `line amounts + tax - discount = total amount`.
- **Invoice tax rate check** — validates that `line amounts × tax rate = tax amount`.

The rules run against the canonical document shape (`CanonicalDocument`) containing fields and tables with normalized names.

## Applicability

The rule pack (`invoice`) applies when any of the following are true:

- `document.documentType` or `document.documentTypeName` contains "invoice" (case-insensitive, non-alphanumeric stripped).
- A field matching `['total', 'amount']` exists.
- Any table has a column identifiable as a line amount column (see below).

## Table Classification

### Line Item Tables

A table is classified as a line item table when:

- The table name includes "item" or "line", OR
- Any column text contains "description".

### Line Amount Column Detection

Within a line item table, the line amount column is found by:

1. First looking for an explicit column with normalized key `['line', 'amount']`.
2. Falling back to the first column whose text contains "amount" but does **not** contain "tax" or "discount".

## Field Detection

| Role | Lookup Logic |
| --- | --- |
| **Total amount** | `findField(document, ['total', 'amount'])` → fallback to `findField(document, ['total'])`. |
| **Tax amount** | `findField(document, ['tax', 'amount'])` → fallback to any field whose normalized name+id contains "tax" but not "rate". |
| **Tax rate** | `findField(document, ['tax', 'rate'])` only. No fallback. |
| **Discount** | `findField(document, ['discount'])`. Optional — may be absent. |

## Rule 1: Invoice Total Check

**Rule ID:** `invoice-total:<documentId>`
**Label:** "Invoice total check"

### Inputs

| Role | Field / Source | Required? |
| --- | --- | --- |
| Total amount | `['total', 'amount']` or `['total']` field | Yes |
| Line amounts | All rows from line item tables, `line amount` column | Yes (at least one row expected) |
| Tax amount | `['tax', 'amount']` field | Optional (treated as 0 if missing) |
| Discount | `['discount']` field | Optional (treated as 0 if missing) |

### Math Evaluation

1. Parse `total` from the total amount field.
2. Compute `lineTotal` by summing all line item row amounts.
3. Parse `tax.cents` from the tax amount field (0 if missing, flagged as unused).
4. Parse `discount.cents` from the discount field (0 if missing, flagged as unused).
5. Calculate expected total:

```text
expectedTotal = lineTotal + tax - discount
```

6. Calculate delta:

```text
delta = expectedTotal - total
```

7. Determine status and severity:

| Condition | Status | Severity |
| --- | --- | --- |
| `abs(delta) <= 1 cent` (`MONEY_TOLERANCE_CENTS = 1`) | `passed` | `info` |
| Total amount missing, no line amount rows, or any parseable value fails to parse | `blocked` | `warning` |
| None of the above, and delta exceeds tolerance | `failed` | `error` |

### Blockers

The rule is blocked when:

- Total amount field is missing or cannot be parsed.
- No line amount rows exist in any line item table.
- Any line row has an unparseable amount.
- Tax amount field exists but cannot be parsed (optional — absence is fine).
- Discount field exists but cannot be parsed (optional — absence is fine).

### Output Fields

| Field | Description |
| --- | --- |
| `formula` | `"\<lineTotal> + \<tax> - \<discount> = \<total>"`, or `undefined` if uncomputable |
| `expected` | Expected total as formatted currency string, or `undefined` |
| `actual` | Extracted total as formatted currency string, or `undefined` |
| `delta` | Difference as formatted currency string, or `undefined` |
| `message` | Includes optional notes like "missing tax treated as 0" when optional fields are absent |
| `relatedTargets` | Line amount cells, tax amount field, discount field, total amount field |
| `fieldContributions` | Tax amount, discount, and total amount contributions with parse status |
| `tableContributions` | Line amounts grouped by table, with total and unparseable flag |

## Rule 2: Invoice Tax Rate Check

**Rule ID:** `invoice-tax-rate:<documentId>`
**Label:** "Invoice tax rate check"

### Inputs

| Role | Field / Source | Required? |
| --- | --- | --- |
| Tax rate | `['tax', 'rate']` field | Yes — rule returns empty if absent or unparseable |
| Tax amount | `['tax', 'amount']` field (same lookup as total check) | Yes |
| Line amounts | All rows from line item tables, `line amount` column | Yes (at least one row expected) |

### Math Evaluation

1. Parse `taxRateBasisPoints` from the tax rate field (stored as basis points, i.e., hundredths of a percent).
2. Parse `taxAmount` from the tax amount field.
3. Compute `lineTotal` by summing all line item row amounts.
4. Calculate expected tax:

```text
expectedTax = round(lineTotal × taxRateBasisPoints / 10000)
```

5. Calculate delta:

```text
delta = expectedTax - taxAmount
```

6. Determine status and severity:

| Condition | Status | Severity |
| --- | --- | --- |
| `abs(delta) <= 1 cent` (`MONEY_TOLERANCE_CENTS = 1`) | `passed` | `info` |
| Tax rate field missing/unparseable, tax amount missing/unparseable, or no line rows | `blocked` | `warning` |
| None of the above, and delta exceeds tolerance | `failed` | `error` |

### Blockers

The rule is blocked when:

- Tax rate field is missing or cannot be parsed as basis points.
- Tax amount field is missing or cannot be parsed.
- No line amount rows exist in any line item table.
- Any line row has an unparseable amount.

The rule returns **no results** (empty array) if the tax rate field is entirely absent or has no text.

### Output Fields

| Field | Description |
| --- | --- |
| `formula` | `"\<lineTotal> × \<taxRate> = \<taxAmount>"`, or `undefined` if uncomputable |
| `expected` | Expected tax as formatted currency string, or `undefined` |
| `actual` | Extracted tax amount as formatted currency string, or `undefined` |
| `delta` | Difference as formatted currency string, or `undefined` |
| `relatedTargets` | Line amount cells, tax rate field, tax amount field |
| `fieldContributions` | Tax rate (as percentage) and tax amount contributions |
| `tableContributions` | Line amounts grouped by table, role labeled as "Taxable line amount" |

## Tolerance

The monetary tolerance is defined as:

```text
MONEY_TOLERANCE_CENTS = 1
```

Both rules pass when the absolute delta is **one cent or less**.

## Percentage Format

Tax rates are stored and parsed as **basis points** (1% = 100 basis points). The helper `parsePercentBasisPoints()` converts the field text to this format, and `formatPercentBasisPoints()` formats it back for display.
