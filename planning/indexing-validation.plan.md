# Indexing Validation Implementation Plan

Reference ground truth: `planning/indexing-validation.questions.md`

## Goal

Add document-level indexing validation to LoopDoc without disrupting existing Document Understanding field/table/business-rule validation.

Indexing has two forms:

- Parent-only: `Replacement`
- Parent + child: `FullSurrender > ACH Surrenders`

Upstream predicted indexing arrives separately from DU extraction as a task/local input named exactly `indexCodes`, shaped as a JSON string array. The final submitted output must include a separate top-level `indexCodes` string array, alphabetized, and must not embed index codes into the DU validated extraction result artifact.

## Current code areas to extend

- Types: `src/types/canonical.ts`
- Main review state/store: `src/store/useDocumentStore.ts`
- UiPath task loading/submission: `src/store/useUiPathValidationStore.ts`
- UiPath action output type: `src/lib/uipath/actionRuntime.ts`
- Local task queue loading: `src/store/useQueueStore.ts`
- Right-side panel: `src/components/panel/ExtractionPanel.tsx`
- Keyboard shortcuts: `src/hooks/useKeyboardShortcuts.ts`
- Tests: existing test style uses `.test.mjs` files and `npm test`

## Implementation steps

### 1. Add indexing domain model

Update `src/types/canonical.ts`.

Add JSDoc-documented types:

```ts
export type IndexEntrySource = 'predicted' | 'manual';

export interface CanonicalIndexEntry {
  id: string;
  code: string;
  verified: boolean;
  source: IndexEntrySource;
  warning?: string;
}

export interface CanonicalIndexingState {
  entries: CanonicalIndexEntry[];
  warnings: string[];
}
```

Add optional indexing state to `CanonicalDocument`:

```ts
indexing?: CanonicalIndexingState;
```

Use this as the internal review-state representation. Canonical export and local saved task state should retain this full state.

### 2. Add hard-coded index catalog

Create `src/lib/indexing/catalog.ts`.

It should contain the provided index list as product configuration and expose typed helper structures. Include all parent-only and parent-child entries from the supplied list.

Supplied index list:

```text
Benefits
Benefits > Accelerated Benefit Rider
Benefits > Annuitization
Benefits > Authorization
Benefits > Autopsy Report
Benefits > Death Certificate
Benefits > Death Notice
Benefits > Life Insurance Claim Packet
Benefits > Maturity Claim Packet
Benefits > Medical Records
Benefits > Miscellaneous Inquiry
Benefits > Notice of Claim Under ADB Provision
Benefits > Police Report
Benefits > Statement of Eye Witness
CntrctReinstate
CntrctReinstate > Life Reinstatement Application
CntrctReinstate > REIN Quote
CntrctReinstate > Reinstate Policy
CntrctReinstate > Reinstatement Additional Requirements
Corr
Corr > Billing Amount Change
Corr > Billing Correspondence
Corr > Frequency Change
Corr > Payment Coupon
Corr > Premium Payment Form
CustAddrNmeChng
CustAddrNmeChng > Address Change
CustAddrNmeChng > Returned Mail Address Pending
CustAddrNmeChng > Returned Mail Forwarding - High Priority
CustAddrNmeChng > Returned Mail Forwarding - Privacy
CustAddrNmeChng > Returned Mail Forwarding - Regulatory
CustAddrNmeChng > Returned Mail NON Forwarding - High Priority
CustAddrNmeChng > Returned Mail NON Forwarding - Privacy
CustAddrNmeChng > Returned Mail NON Forwarding - Regulatory
CustAddrNmeChng > Returned Mail Pending
DivdndOptionChng
DivdndOptionChng > Dividend Option Change
DivdndOptionChng > Standing Dividend Order
Dividend
Dividend > Dividend History
Dividend > Dividend Research
Dividend > Dividend Withdrawal
FullSurrender
FullSurrender > 1035 Exchange External
FullSurrender > 1035 Exchange Internal
FullSurrender > 1035 Release of Assignment External
FullSurrender > ACH Partial Withdrawal
FullSurrender > ACH Surrenders
FullSurrender > Absolute Assignment
FullSurrender > Disability Policy Cancellation Request
FullSurrender > EFT/Wire Transfer Request
FullSurrender > Federal Tax Withholding
FullSurrender > Full Surrender
FullSurrender > Full Surrender - TSA
FullSurrender > Not Taken
FullSurrender > Partial Surrender
FullSurrender > Partial Surrender - TSA
FullSurrender > Request to Surrender Policy
FullSurrender > Required Minimum Distribution Form
FullSurrender > Surrender Form Request
FullSurrender > Surrender Research
FullSurrender > Surrender Under IS
FullSurrender > Tax - Full Surr Do Not Withhold
FullSurrender > Tax - Part Surr Do Not Withhold
FullSurrender > Term Cancellation
General
General > 1099 Research or Reissue
General > Agency Phone Request
General > Annual Statement
General > Annual Statement Bulk
General > Census Reconciliation - New Participants
General > Census Reconciliation - Terminated Participants
General > Complex Report
General > Cost Basis
General > Deferment
General > Duplicate Policy No Check
General > Duplicate Statement
General > Extension Beyond 65
General > Extension Beyond 65 - Urgent
General > Form Inquiry
General > General Inquiry
General > General Inquiry Bulk
General > General Inquiry with Inforce Ledger
General > Legal Document
General > Lien Notice
General > Lien Release
General > Maturity Claim Packet
General > Miscellaneous Inquiry
General > PS58 Cost
General > Power of Attorney
General > Premium History
General > Quarterly Confirmation
General > Reissue Check
General > Request for Cost Information
General > Return SL Delivery Requirements
General > Taxpayer ID Action Required
General > Third Party Authorization
General > Third Party Authorization - Maine
General > Variable Life Select Delivery Receipt
GiftTax
GiftTax > 712 Cash Value
GiftTax > 712 Death
GiftTax > 712 Request
InactivePolicyResearch
InactivePolicyResearch > Inactive Policy Research
Loan
Loan > ACH-Div
Loan > ACH-Loan
Loan > ACH/EFT - Loan
Loan > FR2345
Loan > Loan History
Loan > Loan Research
Loan > Request for Policy Loan
Loan > Wire Transfer - Loan
ModGrp
ModGrp > Census Reconciliation - New Participants
ModGrp > Census Reconciliation - Terminated Participants
ModGrp > Group Add Policy
ModGrp > Group Remove Policy
ModGrp > eBill Setup
OwnrBenePayor
OwnrBenePayor > Bene Form Request
OwnrBenePayor > Beneficiary
OwnrBenePayor > Certification of Trust Agreement
OwnrBenePayor > Collateral Assignment
OwnrBenePayor > Customer Identification Protection
OwnrBenePayor > Customer Identification Protection - Death Referral
OwnrBenePayor > Death Certificate
OwnrBenePayor > F6734 - Trust Certificate
OwnrBenePayor > F6734NY - Trust Cert NY
OwnrBenePayor > F7833 - Partnership Cert
OwnrBenePayor > F9528 - Split Dollar Acknow
OwnrBenePayor > FR2054 - LTC Acknow and Disc
OwnrBenePayor > FR2057 - Corporate Resolution
OwnrBenePayor > FR2103 - Additional Bene Info
OwnrBenePayor > FR2104 - Additional Owner Info
OwnrBenePayor > FR3025-Associated Person Info
OwnrBenePayor > Name Change
OwnrBenePayor > Owner Beneficiary Info Request
OwnrBenePayor > Owner Beneficiary Written Correspondence
OwnrBenePayor > Owner Change
OwnrBenePayor > Owner Form Request
OwnrBenePayor > Quote
OwnrBenePayor > Recipient Benefits
OwnrBenePayor > Release of Assignment
OwnrBenePayor > Tax id or SSN Change
OwnrBenePayor > Trustee Change
OwnrBenePayor > W-9
PolChng
PolChng > 8424
PolChng > Add/Delete Rider
PolChng > Age/Gender Error
PolChng > Automatic Benefit Increase
PolChng > Cancellation Request
PolChng > Certification of Trust Agreement
PolChng > Change to Life Policy (A11) - Section 2
PolChng > Change to Life Policy (A11) - Section 3
PolChng > Change to Life Policy (A11) - Section 4 or 5
PolChng > Change to Life Policy (A60) with Additional Forms
PolChng > Change to Life Policy FR2105 Form
PolChng > Chg to Life (A11) - Sec 1 - Chk Conv/Opt
PolChng > Chg to Life (A11) - Sec 1 - Unchk Conv/Opt
PolChng > Contract Signature Authorization
PolChng > Court Docs
PolChng > Death Benefit Option
PolChng > Deferment
PolChng > Dollar Cost Averaging
PolChng > Duplicate Policy
PolChng > FTR/CTR Conversion Notice
PolChng > Face Amount Increase
PolChng > Face Amount Reduction
PolChng > Fund Allocation
PolChng > Fund Transfer
PolChng > General Plan Change Request
PolChng > Insurance Enrollment
PolChng > LISR Change
PolChng > Lapse
PolChng > Lost Policy Agreement
PolChng > Military Reinstatement
PolChng > Military Suspend
PolChng > Modified Endowment Contract
PolChng > Policy Certificate
PolChng > Portfolio Rebalancing Request
PolChng > Power of Attorney
PolChng > RER Exchange
PolChng > Secondary Address
PolChng > Smoker Change
PolChng > Source of Funds
PolChng > Suitability Review
PolChng > Variable Life Product Directed Monthly Deduction Program Request
PolChng > Variable Life Product Unscheduled Portfolio Rebalancing Request
PolChng > Variable Loan Rate Update
PrivEnhancement
PrivEnhancement > Domestic Violence
ProdRoleChng
ProdRoleChng > Agent Change
Replacement
Replacement > Reg 60
Replacement > Reg 60 Replacement Follow-up
Replacement > Replacement
Replacement > Replacement Follow-up
RevQuote
RevQuote > Cash Value Quote
RevQuote > Cash Value Quote Bulk
RevQuote > Cash and Death Benefit Quote
RevQuote > Death Benefit
RevQuote > Death Payout
RevQuote > Inforce Illustration
RevQuote > Inforce Illustration - Urgent
RevQuote > Loan Value
RevQuote > Schedule A
RevQuote > Split Dollar Annual Report
StndConfirm
StndConfirm > Standard Confirmation
UncashedCheck
UncashedCheck > CM2/SWL
UncashedCheck > HOSU
UncashedCheck > IPM-96017
UncashedCheck > MPR CS DIV
UncashedCheck > MPR EX DIV
UncashedCheck > MPR Loan/Div
UncashedCheck > MPR Surr
UncashedCheck > Miscellaneous
UncashedCheck > OPM CS Div
UncashedCheck > OPM DA
UncashedCheck > OPM Loan
UncashedCheck > OPM PD
UncashedCheck > OPM Surr
UncashedCheck > SPM Group
UncashedCheck > SPM IND
```

Recommended exports:

- `INDEX_CATALOG_CODES: string[]`
- `INDEX_PARENT_CODES: string[]`
- `childrenForParent(parent: string): string[]`
- `matchCatalogCode(input: string): string | null`
- `isCatalogCode(input: string): boolean`
- `normalizeIndexCodeForMatching(input: string): string`

Matching rules:

- Trim leading/trailing whitespace.
- Normalize whitespace around `>` for matching.
- Match case-insensitively.
- Return canonical catalog casing when matched.
- Do not otherwise normalize internal whitespace except through a catalog match.

Manual additions must only use known catalog parents and known catalog children.

### 3. Add indexing state helpers

Create `src/lib/indexing/state.ts`.

Functional helpers should handle:

- Parsing predicted input:
  - missing `indexCodes` => empty entries, no warning
  - malformed non-array `indexCodes` => empty entries plus warning
  - non-string array items => ignored plus warning
  - empty strings after trim => ignored
  - exact semantic duplicates merged case-insensitively after separator normalization
  - all predicted entries start `verified: false`
  - catalog matches use canonical catalog casing
  - out-of-catalog predictions are kept with a warning
- Manual add:
  - catalog-only
  - manual entries start `verified: true`
  - duplicate manual add has no duplicate output
  - duplicate manual add matching an existing unverified predicted entry marks that predicted entry verified while keeping `source: 'predicted'`
- Remove entry by id.
- Verify entry by id.
- Confirm all entries.
- Sort for UI:
  - verified entries alphabetized first
  - unverified predicted entries alphabetized at bottom
- Sort for output:
  - all retained codes alphabetized case-insensitively
- Build warning counts.

Keep these helpers pure and unit-testable.

### 4. Load predicted index codes

#### UiPath mode

In `src/store/useUiPathValidationStore.ts`, after `loadActionTask()` returns inputs, read:

```ts
actionTask.inputs.indexCodes
```

Do not support `IndexCodes`.

When loading the canonical document, initialize `document.indexing` from that value.

A clean approach is to add an optional parameter to `loadCanonicalDocument`, for example:

```ts
loadCanonicalDocument(document, metadata, options?: { indexCodes?: unknown })
```

or include it in metadata. Keep the API simple and consistent.

#### Local/demo queue mode

In `src/store/useQueueStore.ts`, when `addTasks(rawJsonList)` normalizes a raw document, read a top-level `indexCodes` value from the raw JSON object if present and initialize `documentState.indexing`.

If missing, initialize empty indexing.

### 5. Ensure all loaded documents have indexing state

In `useDocumentStore`:

- During `loadCanonicalDocument`, ensure `document.indexing` exists.
- During `loadFromTaskState`, preserve existing `document.indexing`; if absent, initialize empty indexing.
- During `reset`, no special indexing cleanup is needed beyond clearing `document`.

### 6. Extend store state/actions for indexing

Add to `DocumentStore` actions such as:

```ts
setActiveIndexEntry(entryId: string | null): void;
verifyIndexEntry(entryId: string): void;
removeIndexEntry(entryId: string): void;
addIndexEntry(parent: string, child?: string): void;
confirmUnverifiedIndexEntries(): void;
```

Also add `activeIndexEntryId: string | null` to selection state.

Selection behavior:

- Activating an index entry clears active field, cell, rule, and business-rule validation.
- Activating fields/cells/rules clears active index entry.
- Index entries do not change viewer focus or current page.

Mutation behavior:

- Respect `canMutateReviewState()` just like fields/tables.
- Manual add is disabled in read-only mode.
- Verify/remove are disabled in read-only mode.
- Any state-changing indexing action should update `document.indexing`.

### 7. Add index entries to the review queue

Update review target types in `useDocumentStore.ts` to include:

```ts
{ kind: 'index'; entryId: string; order: number }
```

Queue behavior:

- Unverified index entries appear before field targets.
- Enter on active index target verifies it and advances to next review target.
- Tab/Shift+Tab navigation includes index targets.
- Index activation scrolls/focuses the index row in the right panel but does not focus the document viewer.

Update:

- `buildReviewQueue`
- `activeTargetOrder`
- `nextReviewTarget`
- `prevReviewTarget`
- `selectionForReviewTarget`
- selection-clearing logic

### 8. Extend keyboard shortcuts

In `src/hooks/useKeyboardShortcuts.ts`:

- Include `activeIndexEntryId`.
- On plain `Enter`, if an index entry is active:
  - verify it
  - advance to next review target
- On `Delete` or `Backspace`, if an index entry is active and the event target is not an input/textarea/contenteditable:
  - remove the index entry
- Keep existing input-typing guard.
- Keep `Ctrl/Cmd+Enter` submit behavior untouched in `src/app/review/page.tsx`.

### 9. Build Indexing UI section

Create a component such as:

`src/components/panel/IndexingPanel.tsx`

Render it above Fields inside `ExtractionPanel`.

The section should always be visible.

It should include:

- Header: `Indexing`
- Summary such as:
  - `0 selected`
  - `3 selected · 1 to verify`
- Compact inline warning text/count if malformed predicted inputs were ignored.
- Parent typeahead.
- Child typeahead filtered by selected parent.
- Add button, with shortcut hint `⇧ Enter`.
- Selected index rows.

Selected row behavior:

- Alphabetized verified entries first.
- Alphabetized unverified predicted entries at the bottom.
- Active row gets the existing focus-ring/active visual language.
- Unverified predicted rows show status requiring validation.
- Verified rows show confirmed status.
- Out-of-catalog predicted rows show inline warning badge/icon such as `Not in catalog`.
- Remove button on each row.

No inline editing. Corrections are remove + add.

### 10. Implement typeahead keyboard behavior

Parent/child dropdown behavior:

- Both inputs are typeable.
- Options sorted alphabetically.
- Parent selection immediately focuses child input.
- Child options are filtered by selected parent.
- While dropdown is open:
  - `Tab`: move highlighted option forward
  - `Shift+Tab`: move highlighted option backward
  - `Enter`: select highlighted option
- `Shift+Enter`: add current valid parent-only or parent+child entry.
- Clicking Add also adds current valid entry.
- `Ctrl/Cmd+Enter` must not be intercepted.

Parent-only add:

- Select parent, leave child empty, press `Shift+Enter` from child input or click Add.

Manual validation constraints:

- Parent must be known catalog parent.
- Child, if selected, must be known child for selected parent.
- Unknown free-typed manual entries cannot be added.

### 11. Update submit guard and auto-confirm

In `src/app/review/page.tsx`:

- Include unverified index entries in `unconfirmedSubmitCount`.
- Update auto-confirm dialog copy to mention index codes, fields, and table values without making the message overly verbose.
- `handleAutoConfirmSubmit()` should call a store action that confirms unverified fields/cells and index entries, or call both existing field/cell confirmation plus new indexing confirmation.
- Existing field/table behavior must remain unchanged.

### 12. Update progress/review counts

Include index validation in visible progress counts where review targets are summarized.

Add Indexing section summary to make its own status clear.

Maintain existing field/table/business-rule counts where they are specifically scoped to those concepts.

### 13. Update validated output

In `useDocumentStore.buildValidatedOutput()`:

- Add top-level:

```ts
indexCodes: sortedFinalIndexCodes
```

- Extend `summary`:

```ts
totalIndexCodes
verifiedIndexCodes
unverifiedIndexCodes
indexCodeWarnings
```

Final `indexCodes` must:

- contain only strings
- contain no duplicates
- be alphabetized case-insensitively
- include retained out-of-catalog predictions if not removed
- include zero entries as `[]` when none selected
- include no metadata

### 14. Update UiPath outputs

In `src/lib/uipath/actionRuntime.ts`:

- Add `indexCodes: string[]` to `UiPathActionOutputs`.

In `src/store/useUiPathValidationStore.ts`:

- When submitting, continue uploading the DU validated extraction result artifact as-is.
- Add `indexCodes` directly to Action Center outputs alongside:
  - `documentId`
  - `validatedExtractionResultsPath`
  - `reviewSummary`
  - `reviewStatus`

Do not add index codes into `toValidatedExtractionResult()`.

### 15. Preserve canonical export and saved state

Because indexing state lives on `CanonicalDocument`:

- `exportCanonicalJson()` should naturally include full indexing state.
- Local queue saved `documentState` should naturally persist indexing state.
- `buildValidatedOutput()` should intentionally output only final clean `indexCodes`.

### 16. Add minimal functional tests

Follow existing `.test.mjs` pattern.

Add tests for pure helpers only where possible:

- Catalog matching:
  - case-insensitive match
  - whitespace around `>` normalization
  - canonical casing returned
- Predicted input parsing:
  - missing input
  - malformed input warning
  - non-string warning
  - duplicate prediction merge
  - out-of-catalog prediction retained with warning
- Manual add:
  - manual entries verified immediately
  - duplicate manual add has no duplicate
  - duplicate manual add verifies existing predicted entry and keeps source predicted
  - out-of-catalog manual add rejected
- Ordering:
  - UI grouping verified first / unverified bottom
  - final output always alphabetized
- Output summary:
  - index code counts included

Avoid broad UI tests unless necessary.

### 17. Verification commands

Run:

```bash
npm test
npm run build
```

Fix any failures caused by the indexing changes.

## Success criteria

- UiPath/local inputs with missing `indexCodes` still load successfully.
- UiPath/local inputs with valid `indexCodes` show predicted indexing in the Indexing section.
- Predicted entries start unverified.
- Manual catalog additions are verified immediately.
- Duplicate predictions merge.
- Duplicate manual add does not duplicate and verifies matching unverified prediction.
- Out-of-catalog predictions are warning-only and can be verified/submitted or removed.
- Manual out-of-catalog addition is impossible.
- Index entries participate in Tab/Shift+Tab review queue and Enter verification.
- Indexing has no document viewer attribution/focus behavior.
- Submit guard includes unverified predicted index entries.
- Auto-confirm submit verifies unverified index entries.
- Final validated output includes clean top-level alphabetical `indexCodes`.
- UiPath Action Center outputs include direct `indexCodes`.
- DU validated extraction result output remains unchanged except for existing field/table validation behavior.
- Existing field/table/business-rule workflows continue to work.
- Tests and build pass.
