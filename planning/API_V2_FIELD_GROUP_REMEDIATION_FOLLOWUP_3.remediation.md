# API V2 Field-Group Remediation Follow-up 3 — Remaining Implementation Work

## Scope

Close the remaining occurrence-verification gap against `API_V2_FIELD_GROUP_REMEDIATION_FOLLOWUP_2.remediation.md` without changing valid field-group, scalar, or classic-table behavior.

## 1. Make occurrence verification use the complete document route

1. Resolve the complete ancestor frame route for the occurrence being verified, including every containing group `Values` and occurrence `Components` collection.
2. Pass that route through the shared `groupLeafReviewability` decision when selecting unchanged descendants to confirm and when deriving occurrence state.
3. Remove the nested-occurrence fallback that treats the owning group as a route root when it is actually contained by another occurrence.
4. Keep the action a no-op when no descendant has a fully reviewable source route, including direct store invocations below malformed ancestor collections.

## Completion criteria

- Verifying a nested occurrence cannot confirm any leaf when any containing source collection is blocked.
- Top-level and fully reviewable nested occurrence verification retain their existing behavior.
- Occurrence verification obtains route reviewability from the same complete-route implementation used by component mutation, bulk confirmation, submit accounting, and output confirmation derivation.
