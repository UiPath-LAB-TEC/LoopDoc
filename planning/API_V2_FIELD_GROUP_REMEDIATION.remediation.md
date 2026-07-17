# API V2 Field-Group Remediation — Remaining Implementation Plan

## Scope

Close the remaining implementation gaps against `API_V2_FIELD_GROUP_REMEDIATION.plan.md` without changing unrelated scalar or classic-table behavior.

## 1. Preserve ordinary secondary values when marking content missing

1. Update scalar and classic-table-cell missing transformations in `src/lib/adapters/uipath/toExtractionResult.ts` so the represented primary mutation does not remove an array entry and shift secondary `Values` into the primary position.
2. Keep every secondary value at its original source index and preserve its metadata unchanged.
3. Retain the existing field/cell missing state and confirmation behavior while limiting the value mutation to the represented primary slot.

## 2. Derive group reviewability through the complete source route

1. Define one route-aware predicate that considers a leaf's `Values` collection and every containing group `Values` and occurrence `Components` collection.
2. Use that predicate in occurrence verification, derived group confirmation, final auto-confirmation, submit accounting, and output parent-confirmation derivation.
3. Exclude placeholders beneath malformed ancestor collections from review and confirmation while continuing to expose and process valid sibling branches.
4. Use the same predicate to disable nested add/delete/verify controls whose store actions cannot mutate the complete source route.

## 3. Reject incomplete component token coordinates

1. Require each component token to contain an explicit finite, non-negative integer page within the available page range.
2. Do not default an absent or null token page to page zero.
3. Preserve the source reference unchanged, omit unsafe boxes from overlays and focus calculations, and emit the existing non-blocking coordinate warning.

## 4. Preserve focus through deeply nested group navigation

1. Correct `findFieldGroupRoute` so each nesting level writes its return component to the frame for the child group entered at that level.
2. Avoid repeatedly overwriting the deepest frame while recursion unwinds.
3. Keep existing stable group/occurrence IDs and route ordering so Open, Add, Delete, Back, and `Esc` restore the appropriate parent position at every depth.

## 5. Match occurrence-deletion confirmation to the specified predicate

1. Refine `groupOccurrenceHasContent` so confirmation is required only for non-empty descendant values or explicit review state.
2. Do not treat untouched source bounding boxes or attribution metadata alone as reviewed/non-empty content.
3. Continue requiring confirmation after verification, editing, marking missing, or re-attribution.

## 6. Emit clean, source-compatible added occurrences

1. Keep a verified-but-missing added component's `Values` collection empty instead of creating an otherwise empty value object solely to carry `OperatorConfirmed`.
2. Derive new occurrence structure from declared schema/prototype structure without copying occurrence-instance extension values through a hard-coded property-name allowlist.
3. Preserve unknown properties on existing source occurrences, but do not duplicate potentially instance-specific metadata onto newly created occurrences unless the UiPath contract identifies it as reusable schema metadata.
4. Continue applying the correct manual data-source state to newly materialized fields and values.

## Completion criteria

- Missing scalar and classic-table mutations leave all secondary values at their original indexes.
- A group leaf blocked by any malformed ancestor collection is neither actionable nor included in derived confirmation or submit accounting.
- Missing/null token pages produce no overlay or focus target and produce a visible non-blocking warning.
- Back navigation restores the correct parent component through arbitrary supported nesting depth.
- Untouched empty occurrences delete without confirmation even when they retain source geometry.
- Added missing components retain empty value collections, and new occurrences do not inherit source occurrence-instance metadata.
