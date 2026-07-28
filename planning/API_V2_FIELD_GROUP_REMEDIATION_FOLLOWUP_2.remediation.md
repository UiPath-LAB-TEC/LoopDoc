# API V2 Field-Group Remediation Follow-up — Remaining Implementation Work

## Scope

Close the remaining source-level gaps against `API_V2_FIELD_GROUP_REMEDIATION_FOLLOWUP.remediation.md` without changing unrelated scalar, classic-table, or valid field-group behavior.

## 1. Centralize complete route reviewability

1. Replace the step-only collection conjunction with one shared full-route implementation that determines a leaf's reviewability from its own `Values` collection and every containing group `Values` and occurrence `Components` collection.
2. Make component mutation eligibility, derived confirmation, occurrence verification, bulk confirmation, submit accounting, and output parent-confirmation derivation use that full-route implementation; remove the independent recursive route predicates from `fieldGroups.ts` and `toExtractionResult.ts`.
3. Keep source-route reviewability independent from confidence and visibility filtering. Compose those decisions only at the callers that need both.
4. Retain output-side validation of the cloned raw source collections while routing that validation through the same shared route decision.

## 2. Preserve unknown repeatability for malformed group values

1. Retain whether group repeatability is explicitly known separately from the boolean used by existing presentation code.
2. Do not infer non-repeatability from the empty projection returned for a malformed `Values` collection.
3. Create malformed-value schema placeholders only when taxonomy or usable source evidence establishes that the group is non-repeating.
4. Apply the same cardinality decision to top-level and nested groups while preserving the malformed source collection, warning, and blocked route behavior.

## Completion criteria

- All confirmation and accounting paths obtain complete source-route reviewability from one shared implementation, with confidence and visibility filtering kept separate.
- A schema-known group with malformed `Values` receives a blocked placeholder only when non-repeatability is known; unknown and repeating cardinalities do not gain invented occurrences.
- Malformed source collections remain warned, visible where a valid placeholder is warranted, non-actionable, excluded from confirmation/submission accounting, and unchanged in output.
