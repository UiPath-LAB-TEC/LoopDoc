# API V2 Field-Group Remediation — Remaining Implementation Work

## Scope

Close the remaining source-level gaps against `API_V2_FIELD_GROUP_REMEDIATION.plan.md` without changing unrelated scalar or classic-table behavior.

## 1. Preserve secondary values in place

1. Change scalar and classic-table missing output transformations so only the represented primary value is marked/cleared.
2. Keep every secondary `Values` entry at its original array position with unchanged metadata.
3. Preserve the existing field/cell missing and confirmation semantics without promoting a secondary value into the primary slot.

## 2. Use route-aware group reviewability everywhere

1. Define one predicate that checks a leaf's `Values` collection and every containing group `Values` and occurrence `Components` collection.
2. Use it for derived confirmation, occurrence verification, bulk confirmation, submit accounting, and output parent-confirmation derivation.
3. Keep placeholders beneath malformed ancestors visible with warnings, but exclude them from actionable review and confirmation state because their source route cannot be patched.

## 3. Reject token coordinates without an explicit page

1. Require component tokens to provide a finite, non-negative integer page within the known document page range.
2. Do not default an absent or null page to page zero.
3. Preserve the source reference, omit its unsafe geometry from overlays/focus, and emit the existing non-blocking coordinate warning.

## 4. Avoid no-op confirmation mutations

1. Track group-leaf verification intent against the normalized component-level confirmation baseline.
2. Do not infer reviewer intent merely because a source primary value's `OperatorConfirmed` differs from its containing component.
3. Ensure an untouched document does not gain or change occurrence/group `OperatorConfirmed` properties.

## 5. Match occurrence deletion confirmation to the specification

1. Require confirmation only for non-empty descendant values or explicit review state.
2. Do not treat untouched source bounding boxes alone as reviewed or non-empty content.
3. Continue requiring confirmation after verification, editing, marking missing, or re-attribution.

## Completion criteria

- Scalar and classic-table missing mutations retain secondary values at their original indexes.
- Leaves blocked by malformed ancestors are not actionable or included in derived confirmation/submission accounting.
- Missing/null token pages create no overlay or focus target and produce a visible warning.
- No-edit output preserves source parent confirmation properties even when component/value confirmation flags differ.
- Untouched empty occurrences with source geometry delete without a confirmation prompt.
