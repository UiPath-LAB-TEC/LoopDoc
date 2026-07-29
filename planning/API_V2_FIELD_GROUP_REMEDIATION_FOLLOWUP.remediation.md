# API V2 Field-Group Remediation — Follow-up Implementation Plan

## Scope

Close the remaining source-level gaps against `API_V2_FIELD_GROUP_REMEDIATION.remediation.md` without changing unrelated scalar, classic-table, or field-group behavior.

## 1. Centralize route-aware group reviewability

1. Define one reusable route-reviewability primitive that evaluates the leaf `Values` collection and every containing group `Values` and occurrence `Components` collection.
2. Make derived confirmation, occurrence verification, bulk confirmation, submit accounting, and output parent-confirmation derivation consume that primitive rather than maintaining independent recursive predicates.
3. Keep confidence/visibility filtering separate from source-route reviewability so the same route decision applies consistently in every caller.

## 2. Retain blocked schema placeholders under malformed group values

1. When a schema-known non-repeating group has a malformed `Values` collection, create its review-only placeholder occurrence just as for other schema-known empty states.
2. Apply this behavior to top-level and nested groups without inventing occurrences where repeatability leaves cardinality unknown.
3. Preserve the malformed source collection and warning, and mark the inherited route non-mutable so the placeholder remains visible but cannot become active, confirmed, auto-confirmed, counted for submission, or patched.

## 3. Preserve legacy missing collection semantics

1. For scalar fields and source-backed classic-table cells whose `Values` collection is absent or null, retain the prior missing-output behavior of materializing an empty `Values` array.
2. For array-backed collections, clear only the represented primary entry in place and retain every secondary entry at its original index with unchanged metadata.
3. Keep existing missing, data-source, and confirmation writes unchanged in both cases.

## Completion criteria

- Every confirmation and accounting path obtains route reviewability from one shared implementation.
- Schema placeholders below malformed non-repeating group `Values` remain visible with warnings but are non-actionable and excluded from confirmation/submission state.
- Missing scalar and classic-table output preserves legacy absent/null collection behavior while retaining all array-backed secondary values in place.
