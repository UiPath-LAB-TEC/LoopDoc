# Business Rules Architecture

Business rules are document-level validation checks that run after extraction is normalized into the LoopDoc canonical model. They are separate from confidence scores:

- Confidence answers: "How sure is extraction about this value?"
- Business rules answer: "Do these values make sense together?"

Rules are first-class review items. Failed or blocked rules enter the review queue before normal fields and table cells. Passed rules stay visible in the Business Rules pane and table/popup summaries, but they are not queued for human review.

## File Layout

```txt
src/lib/businessRules.ts                     Public API re-export
src/lib/businessRules/core.ts                Generic rule engine and UI helpers
src/lib/businessRules/helpers.ts             Shared matching/parsing helpers
src/lib/businessRules/registry.ts            Registered rule packs
src/lib/businessRules/rules/bankStatement.ts Bank-statement-specific rules
src/lib/businessRules/rules/invoice.ts       Invoice-specific rules
src/lib/businessRules/rules/paystub.ts       Paystub-specific rules
```

The core engine must stay document-type agnostic. Document-specific logic belongs in a rule pack under `src/lib/businessRules/rules/`.

## Core Types

A rule pack implements `BusinessRulePack`:

```ts
export interface BusinessRulePack {
  id: string;
  label: string;
  appliesTo(document: CanonicalDocument): boolean;
  evaluate(context: BusinessRuleEvaluationContext): BusinessRuleDraft[];
}
```

Each evaluated rule returns a `BusinessRuleDraft`. The engine adds `reviewed` state afterward.

```ts
export type BusinessRuleDraft = Omit<BusinessRuleResult, 'reviewed'>;
```

`BusinessRuleResult` lives in `src/types/canonical.ts`. Important fields:

- `id`: stable ID for preserving acknowledged review state.
- `status`: `passed`, `failed`, or `blocked`.
- `severity`: `info`, `warning`, or `error`.
- `message`: human-readable explanation.
- `formula`: optional display formula.
- `expected`, `actual`, `delta`: optional comparison values.
- `relatedTargets`: fields/cells/tables that should be highlighted when the rule is active.
- `fieldContributions`: optional field-level summaries shown on regular field rows.
- `tableContributions`: optional table-level summaries shown in the table header and validation popup.

## Rule Status Semantics

Use these consistently:

- `passed`: the rule could be computed and the values match within tolerance.
- `failed`: the rule could be computed and the values do not match.
- `blocked`: required values are missing or present values cannot be parsed.

Optional fields should not block a rule just because they are missing. For example, the invoice discount field may be absent; that should be treated as `0` if the business rule defines it as optional.

## Blocked Diagnostics

Blocked rule messages must identify the exact field, column, row, or table that prevented evaluation. The reviewer should be able to tell what extraction value needs correction without reverse-engineering the formula.

Use this message shape:

```txt
<plain blocked explanation> Blocked by: <specific blocker>; <specific blocker>.
```

Examples:

- `Required ytd net pay values are missing or cannot be parsed. Blocked by: Net pay ytd is missing.`
- `Required invoice amounts are missing or cannot be parsed. Blocked by: Total amount is missing; Line amount row 2 cannot be parsed.`
- `Required monetary values are missing or cannot be parsed. Blocked by: Beginning Balance row 1 is missing; Withdrawal Amount (Withdrawal row 3) cannot be parsed.`

For regular fields, use the canonical field name when available, falling back to the business-rule role name. For table data, include the column/role and row number, such as `Line amount row 3 cannot be parsed` or `Net pay ytd is missing`.

Do not use a vague blocked message such as `Required monetary values are missing or cannot be parsed.` unless no more specific blocker can be determined.

## Evaluation Flow

1. Raw vendor JSON is normalized into `CanonicalDocument`.
2. `withOriginalValueSnapshots` stores undo/reset values.
3. `withReviewProfile` infers row/context table behavior.
4. `withBusinessRules` evaluates all registered packs.
5. `applyBusinessRuleAutoConfirmations` optionally verifies non-missing values used by passed rules.
6. Failed/blocked unreviewed rules are added to the review queue before fields/cells.

`evaluateBusinessRules` strips previous `businessRules` before evaluating packs so rule logic cannot accidentally depend on stale rule output. It uses previous rule results only to preserve `reviewed` state for unchanged failed/blocked rules.

## UI Integration

No document-specific UI code should be needed for new rules if the rule emits the right canonical metadata.

The generic UI uses:

- `relatedTargets` to highlight source fields/cells in the document viewer.
- `businessRuleNeedsReview` to queue failed/blocked rules.
- `fieldContributions` to show field-level summaries in `FieldItem`.
- `tableContributions` to show table-level summaries in `TableGrid` and `ValidationPopover`.
- `businessRuleFieldSummaries(document, fieldId)` to convert rule contributions into field UI summaries.
- `businessRuleTableSummaries(document, tableId)` to convert rule contributions into UI-ready summaries.

The Business Rules pane condenses repeated table-cell targets that share the same table and role into one chip. For example, ten `Line amount` row targets are shown as one `Line amount (10 rows)` chip instead of ten separate chips. Rule packs should still emit every contributing row as an individual `relatedTargets` cell target; grouping is a display concern only.

Clicking a grouped chip starts validation at the first included row:

- When the row validation popup is enabled, the click selects the first summed value cell so the popup opens at that value.
- When the row validation popup is off, the click selects the first summed value cell in the table validation pane; if that cell is already verified, it falls back to the first reviewable/unverified value in that row.

When validation starts from a business-rule chip, `Enter`, `Tab`, and check actions stay scoped to that business rule. The walkthrough follows the active rule's field and cell `relatedTargets`, including already-verified values from passed rules and the next row in a grouped sum. Once the walkthrough reaches the end of the rule targets, focus returns to the rule card instead of jumping to unrelated document fields.

Field-level rule chips and related field rows enter the same scoped walkthrough when a business rule is active.

Business-rule target chips show walkthrough state. The chip containing the active popup target is highlighted blue and scrolled into view. A chip turns green only after every field or table cell represented by that chip has been human-confirmed; values that were only auto-verified by a passed business rule do not count as completed for this walkthrough state.

Validation popups prefer rules directly related to the active field, cell, or row before showing broader table-level rule summaries. Failed and blocked rules sort ahead of passed rules so the popup explains the active validation problem first. The editable value stays directly under the popup header, close to the source value on the document, and related rules are listed vertically below the value controls.

Missing fields and missing table cells still open in the validation popup when popups are enabled. If the extraction has no bounding box for the missing value, the viewer uses a small fallback anchor on the current page so the reviewer can enter or confirm the missing value without switching to the side pane.

## Auto-Confirmation

User preferences include `autoConfirmPassedRuleValues`, exposed in the Preferences drawer under Business Rules.

When enabled, passed rules automatically mark their non-missing related fields and table cells as verified. The engine derives those targets from:

- `relatedTargets` entries with `kind: 'field'` or `kind: 'cell'`.
- `fieldContributions`, so regular field rows can be validated even when the display summary is emitted separately.

The engine skips missing or blank values. Optional values that are absent, such as an invoice discount, can help a rule pass as `0` without being auto-verified.

Auto-confirmed values are tagged with `autoVerifiedByBusinessRule` and `autoVerifiedRuleIds`. On every rule refresh, the engine clears previous auto-confirmations before applying the current passed rules. This prevents stale verification when a reviewer changes a value and the rule later fails or when the user turns the preference off.

## Adding A Rule Pack

1. Create a file under `src/lib/businessRules/rules/`, for example:

```ts
import type { BusinessRuleDraft, BusinessRulePack } from '../core';
import type { CanonicalDocument } from '@/types/canonical';

function evaluateMyRules(document: CanonicalDocument): BusinessRuleDraft[] {
  return [
    {
      id: `my-rule:${document.documentId}`,
      label: 'My rule',
      status: 'passed',
      severity: 'info',
      message: 'The values match.',
      relatedTargets: [],
    },
  ];
}

export const myRulePack: BusinessRulePack = {
  id: 'my-rule-pack',
  label: 'My rules',
  appliesTo(document) {
    return document.documentTypeName.includes('My Type');
  },
  evaluate({ document }) {
    return evaluateMyRules(document);
  },
};
```

2. Register it in `src/lib/businessRules/registry.ts`:

```ts
import { myRulePack } from './rules/myRule';

const registeredBusinessRulePacks: BusinessRulePack[] = [
  bankStatementRulePack,
  invoiceRulePack,
  myRulePack,
];
```

3. Add `relatedTargets` for every field/table cell that explains the rule. This powers document highlighting and jump actions.

4. Add `fieldContributions` if the rule should appear on regular field rows.

5. Add `tableContributions` if the rule should appear at table-group level.

6. Make blocked messages specific. Include the field, column, row, or table names that caused the block.

7. Run:

```sh
npm run build
```

## Example: Invoice Total Rule

Location: `src/lib/businessRules/rules/invoice.ts`

Rule:

```txt
sum(Line Amount) + Tax Amount - Discount = Total Amount
```

Behavior:

- Line amounts are summed from line-item tables.
- Tax is optional; missing or blank tax contributes `0`.
- Discount is optional; missing or blank discount contributes `0`.
- Present-but-unparseable amounts block the rule.
- Missing total amount or missing line amounts block the rule.
- Blocked messages identify the specific field or row, such as `Total amount is missing` or `Line amount row 2 cannot be parsed`.
- Tax, discount, and total emit `fieldContributions`, so regular field rows show the current rule contribution and status.
- The items table receives a `Line amount` table contribution so reviewers see the current sum in the table header and popup.

Rule:

```txt
sum(Line Amount) * Tax Rate = Tax Amount
```

Behavior:

- The rule is emitted only when a Tax Rate field has a value.
- Tax Rate accepts percent values such as `10%` and normalized numeric percent values such as `10`.
- Decimal rate values between 0 and 1 are treated as fractions, so `0.1` is interpreted as `10%`.
- Missing or unparseable tax rate, tax amount, or line amounts block the rule once Tax Rate is present.
- Blocked messages identify the specific Tax Rate, Tax Amount, or line amount blocker.
- Tax Rate and Tax Amount emit `fieldContributions`.
- The items table receives a `Taxable line amount` table contribution.

## Example: Bank Statement Balance Rule

Location: `src/lib/businessRules/rules/bankStatement.ts`

Rule:

```txt
Beginning Balance + Deposits - Withdrawals = Ending Balance
```

Behavior:

- Account summary rows are matched to deposit and withdrawal rows by account number, falling back to account type.
- Deposit and withdrawal tables emit table contributions.
- Missing/unparseable required monetary values block the rule.
- Blocked messages identify the specific summary or transaction amount, including row context.

## Example: Paystub Rules

Location: `src/lib/businessRules/rules/paystub.ts`

Rules:

```txt
sum(Current Earnings rows) = Total Gross Earnings This Period
sum(YTD Earnings rows) = Total Gross Earnings YTD
Net Pay = one accepted gross/deductions/taxes/adjustments candidate
Net Pay YTD = one accepted YTD gross/deductions/taxes/adjustments candidate
```

Behavior:

- Paystub rules read the canonical `Paystub`, `Paystub > Earnings`, `Paystub > Deductions`, `Paystub > Taxes`, and `Paystub > Adjustments` tables.
- Summary rows are skipped when the row label contains `total` or `totals`.
- Missing adjustment tables contribute `0`; present but unparseable adjustment values block the rule.
- YTD gross and net checks pass by default only when no relevant YTD context exists.
- Missing or unparseable required paystub values block the rule instead of failing it.
- Blocked messages identify exact paystub fields or columns, such as `Net pay ytd is missing`, `Total Gross earnings Year to Date cannot be parsed`, or `Deductions YTD row 4 cannot be parsed`.

## Design Rules

- Keep rule packs pure: they should read a `CanonicalDocument` and return rule results.
- Do not mutate the document inside a rule pack.
- Use stable rule IDs. If an ID changes across edits, acknowledged rules will re-enter the queue.
- Prefer name/ID matching helpers over sample-specific IDs where possible.
- Treat optional missing values as `0` only when the business rule explicitly defines them as optional.
- Treat present-but-unparseable values as `blocked`.
- Use cents/integer math for money rules to avoid floating-point drift.
- Keep core generic. If a rule mentions a specific document type, table name, or field name, it belongs in a rule pack.
