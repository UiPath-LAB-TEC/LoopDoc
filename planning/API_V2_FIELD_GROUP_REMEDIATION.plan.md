# API V2 IXP Field-Group Requirements Specification

Assumption note: We will assume that we only receive well-formed inputs. It is not the responsibility of this application to properly account for malformed inputs. Upstream faults are out of scope.

## Reference

Ground-truth decisions: [`planning/API_V2_FIELD_GROUP_REMEDIATION.questions.md`](planning/API_V2_FIELD_GROUP_REMEDIATION.questions.md)

## 1. Purpose

LoopDoc shall fully support reviewing and submitting native UiPath IXP field groups stored under `ResultsValue.Components`.

The change shall preserve existing behavior for ordinary scalar fields and classic Document Understanding tables.

## 2. Target Data Contract

### 2.1 Input source

LoopDoc reads extraction artifacts from:

```text
ContentValidationData.automaticExtractionResultsPath
```

The supported storage artifact is:

- Plain JSON or ZIP containing JSON.
- A bare UiPath `ExtractionResult`.
- CamelCase or PascalCase.
- Not an API polling response envelope.

### 2.2 Output destination

LoopDoc writes validated results to:

```text
ContentValidationData.validatedExtractionResultsPath
```

The output shall:

- Remain a bare `ExtractionResult`.
- Preserve the input extraction result’s camelCase or PascalCase profile.
- Preserve JSON-versus-ZIP packaging.
- Preserve existing ZIP-member naming behavior.
- Preserve unknown and untouched properties.
- Not introduce synchronous or asynchronous API wrappers.

Exact JSON whitespace, property order, ZIP compression, and archive metadata are not required to remain byte-identical.

## 3. Representative Fixture

The implementation shall include an executable fixture derived from the synthetic production artifact:

```text
e7470339-d350-4a98-b3d9-3243f5b9dd5d/input_results.zip
```

The fixture shall retain:

- Bare PascalCase `ExtractionResult` structure.
- `Documents` field group.
- `Packet Level` field group.
- Child components.
- Present and missing values.
- Confidence values.
- Token references and bounding boxes.
- Empty `ResultsDocument.Tables`.

Unrelated Action inputs and indexing information shall not be included.

The fixture shall be used for behavioral normalization, editing, and round-trip tests.

## 4. Canonical Data Requirements

### FR-1: Distinct field-group representation

Canonical state shall represent native field groups separately from:

- Top-level scalar fields.
- Classic tables.

Field groups shall not be disguised as classic tables or flattened into the existing top-level field collection.

### FR-2: Recursive hierarchy

Canonical state shall support:

- Field groups.
- Ordered group occurrences.
- Leaf component fields.
- Non-repeating nested groups.
- Repeating nested groups.

Structural containment in `ResultsValue.Components` shall define parent-child relationships.

### FR-3: Stable identity

Every group, occurrence, and leaf component shall have a stable internal identity.

Identity shall distinguish components that:

- Share the same UiPath `FieldId`.
- Occur under different parent values.
- Occur at different nesting levels.
- Shift array position after additions or deletions.

Mutable array indexes alone shall not serve as identity.

Source-derived IDs should be deterministic. Newly created occurrences shall receive collision-resistant internal IDs.

### FR-4: Source provenance

Canonical nodes shall retain sufficient provenance to patch the corresponding source component during submission.

Provenance shall not be exposed as editable document content.

### FR-5: Existing data compatibility

Existing canonical scalar and table contracts shall remain compatible.

Documents without native field groups shall continue to normalize and render as before.

## 5. Normalization Requirements

### FR-6: Component traversal

The UiPath adapter shall recursively traverse every valid non-empty `ResultsValue.Components` collection.

### FR-7: Leaf normalization

Component leaves shall retain:

- Field ID and name.
- Field type.
- Value and unformatted value.
- Missing state.
- Confidence.
- Confirmation state.
- Token-derived bounding boxes.
- Validator metadata needed by existing behavior.

### FR-8: Occurrence mapping

Each parent `ResultsValue` shall become a distinct canonical group occurrence.

Component order shall follow source order unless taxonomy information is needed to place a missing component consistently.

### FR-9: Missing components

A component with `Values: null`, an empty value collection, or `IsMissing: true` shall remain visible and reviewable in its expected group position.

### FR-10: Ordinary multiple values

No new review UI is required for ordinary multi-valued scalar fields or multiple classic-table values.

Secondary values shall be preserved unchanged during submission.

## 6. Review Experience Requirements

### UX-1: Focused occurrence review

LoopDoc shall focus review on one group occurrence at a time.

The active occurrence shall:

- Display its child fields together.
- Remain spatially linked to source evidence.
- Focus the active child’s document region.
- Avoid exposing raw API concepts such as component arrays.

### UX-2: Repeating-group overview

Repeating groups shall provide a compact overview grid.

The grid shall:

- Show one row per occurrence.
- Summarize review state and important values.
- Allow direct occurrence selection.
- Open the selected occurrence in the focused group editor.

The grid is a review presentation and shall not cause the group to be emitted as a classic UiPath table.

### UX-3: Nested groups

A nested non-repeating group shall appear as a compact labeled section.

Opening a nested group shall:

- Replace or focus the current editor context.
- Provide a clear Back action.
- Preserve the reviewer’s prior position when returning.
- Avoid presenting several dense grids simultaneously.

### UX-4: Labels and hierarchy

The UI shall prefer concise field labels.

Hierarchy context shall be shown only when needed for disambiguation, such as through a breadcrumb or section heading.

### UX-5: Missing values

Missing components shall remain visible in schema order and provide the same attribution affordances as existing missing scalar fields.

### UX-6: Existing review filtering

Existing confidence filtering, focus behavior, and review-target navigation shall apply to group components.

Verified or high-confidence content shall be skipped according to existing LoopDoc preferences.

## 7. Editing Requirements

### FR-11: Leaf editing

Reviewers shall be able to edit an individual component without changing:

- Sibling components.
- Other occurrences.
- Parent groups.
- Unrelated scalar fields or tables.

### FR-12: Marking missing

Reviewers shall be able to mark an individual component missing.

This action shall not implicitly mark its siblings or entire occurrence missing.

### FR-13: Attribution

Reviewers shall be able to attribute selected OCR tokens to an individual component using the existing token-selection workflow.

### FR-14: Add occurrence

Reviewers shall be able to add a repeating group occurrence.

A new occurrence shall:

- Use the group’s component schema.
- Begin unverified.
- Begin with missing or empty child values.
- Receive stable internal identity.
- Be emitted as a new parent `ResultsValue`.

### FR-15: Delete occurrence

Reviewers shall be able to delete a repeating occurrence through an explicit control.

Deletion shall require confirmation only when the occurrence:

- Contains non-empty values; or
- Contains reviewed values.

Delete and Backspace shall not act as group-deletion shortcuts.

## 8. Verification Requirements

### FR-16: Child verification

Verifying a component shall confirm only that component.

### FR-17: Derived group confirmation

A group occurrence shall be considered confirmed when all reviewable descendants are confirmed.

### FR-18: Verify occurrence

Reviewers shall be able to verify all unchanged descendants of the active occurrence in one action.

### FR-19: Confirmation invalidation

Editing or marking a descendant missing shall:

- Clear that descendant’s confirmation.
- Clear the derived confirmation of ancestor occurrences and groups.

### FR-20: Submission confirmation

Submission shall derive parent occurrence and field-group `OperatorConfirmed` values from descendant state.

## 9. Keyboard Requirements

### UX-7: Required bindings

| Shortcut | Group behavior |
|---|---|
| `Enter` | Verify the current component and advance |
| `Shift+Enter` | Verify the active group occurrence and advance |
| `Tab` | Move to the next review target |
| `Shift+Tab` | Move to the previous review target |
| `Esc` | Return to the parent group; close the editor at the top level |
| `Ctrl/Cmd+Enter` | Submit the document |

### UX-8: Compatibility

Group shortcuts shall:

- Work while the focused editor input is active.
- Use the shared review-target navigation system.
- Not execute twice through both input and global handlers.
- Not intercept document submission.
- Preserve existing linking, missing, undo, filtering, page-navigation, scalar, and table shortcuts.

The keyboard legend shall describe the contextual group behavior.

## 10. Source Metadata Requirements

### FR-21: Text edits

A text edit shall:

- Retain the existing token reference.
- Clear derived fields that may describe the previous value.

### FR-22: Mark missing

Marking a component missing shall clear:

- Token references.
- Derived fields.

### FR-23: Re-attribution

Re-attribution shall:

- Replace the prior reference with the selected OCR tokens.
- Clear stale derived fields.

### FR-24: Verification-only changes

Verification without a value or attribution change shall preserve source metadata unchanged.

### FR-25: Mutation boundary

Metadata changes shall apply only to the affected component leaf.

## 11. Warning Requirements

### FR-26: Invalid coordinates

If source coordinates cannot safely satisfy LoopDoc’s normalized coordinate contract:

- Preserve the original source JSON.
- Do not clamp or repair coordinates.
- Do not use the coordinates for overlays or focus calculations.
- Show a visible warning.
- Continue review and submission.

### FR-27: Malformed fragments

If an isolated component fragment cannot be projected:

- Preserve it unchanged.
- Show a visible warning.
- Continue processing valid siblings.
- Permit submission.

### FR-28: Fatal document condition

Loading may fail only when there is no usable results document and therefore no document content that LoopDoc can review.

### UX-9: Warning presentation

Warnings shall:

- Be concise and non-blocking.
- Identify the affected group or component when possible.
- Be visible without interrupting normal keyboard review.
- Never disable submission.

## 12. Output Transformation Requirements

### FR-29: Recursive patching

Submission shall patch field-group component trees recursively.

It shall not serialize group children as:

- Top-level scalar fields; or
- Classic `ResultsDocument.Tables`.

### FR-30: Precise mutation

Only explicitly reviewed or structurally changed nodes shall be changed.

The transformer shall preserve:

- Untouched parent properties.
- Untouched sibling components.
- Untouched occurrences.
- Unknown properties.
- Unrepresented malformed fragments.
- Ordinary secondary values.
- Classic secondary table values.

### FR-31: Added occurrences

A newly added occurrence shall be emitted using source-compatible field and value structure.

Manual values shall use the appropriate UiPath data-source state.

### FR-32: Deleted occurrences

Only occurrences explicitly deleted through the UI shall be removed.

Deletion shall use stable occurrence identity rather than current array position.

### FR-33: Casing

A PascalCase extraction artifact shall produce PascalCase output.

A camelCase extraction artifact shall produce camelCase output.

Casing restoration shall preserve unknown source property names rather than blindly renaming every key.

## 13. Regression Requirements

### NFR-1: Scalar behavior

Existing scalar-field normalization, editing, verification, attribution, navigation, and output behavior shall remain unchanged except where shared infrastructure must support group descendants.

### NFR-2: Classic-table behavior

Classic-table normalization and UI semantics shall remain unchanged.

This remediation shall not alter:

- Header detection.
- Row-index interpretation.
- Empty-table behavior.
- Existing table presentation.

### NFR-3: Lossless unrelated content

The implementation shall not discard content merely because LoopDoc does not expose it through new UI.

### NFR-4: Performance

Group review shall not introduce full-document rerenders for every keystroke.

Selectors and immutable updates should target the active group branch.

### NFR-5: Accessibility

All group actions shall be available through:

- Keyboard controls.
- Visible buttons.
- Accessible labels or titles.

## 14. Required Code Areas

The implementation is expected to affect:

- `src/types/canonical.ts`
- `src/lib/adapters/uipath/sdkNormalize.ts`
- `src/lib/adapters/uipath/toExtractionResult.ts`
- `src/store/useDocumentStore.ts`
- `src/lib/originalValues.ts`
- `src/components/panel/ExtractionPanel.tsx`
- New field-group components under `src/components/panel/`
- `src/components/viewer/ValidationPopover.tsx`
- `src/components/viewer/BboxOverlay.tsx`
- `src/components/viewer/DocumentViewer.tsx`
- `src/hooks/useKeyboardShortcuts.ts`
- `src/lib/uipath/validationArtifacts.ts`
- `src/store/useUiPathValidationStore.ts`
- Relevant colocated tests and fixtures

Before changing styles, the implementer shall read and follow `DESIGN.md`.

## 15. Behavioral Test Requirements

Tests shall execute transformations rather than merely inspect source text.

### Normalization tests

- Production-shaped PascalCase fixture.
- One occurrence with present and missing children.
- Multiple occurrences.
- Duplicate component IDs under different occurrences.
- Nested non-repeating groups.
- Nested repeating groups.
- Invalid coordinates.
- Isolated malformed component.
- Existing scalar and classic-table regression fixtures.

### Store tests

- Edit one repeated child without changing another.
- Verify a child.
- Verify an occurrence.
- Invalidate ancestor confirmation after editing.
- Mark a child missing.
- Re-attribute a child.
- Restore original state.
- Add an occurrence.
- Delete an occurrence.
- Preserve identity after preceding occurrence deletion.

### UI tests

- Render the production fixture’s groups.
- Display missing components.
- Select an occurrence from the overview.
- Navigate into and out of a nested group.
- Add and delete occurrences.
- Display warnings without disabling submission.
- Preserve existing scalar and table views.

### Keyboard tests

- `Enter` verifies a component.
- `Shift+Enter` verifies an occurrence.
- `Tab` and `Shift+Tab` navigate correctly.
- `Esc` returns through nested group context.
- `Ctrl/Cmd+Enter` still submits.
- Input and global handlers do not duplicate actions.

### Output tests

- No-edit semantic round trip.
- PascalCase preservation.
- Bare extraction-result output.
- ZIP packaging preservation.
- Leaf text edit with retained token reference.
- Missing leaf with cleared reference.
- Re-attributed leaf with replacement tokens.
- Correct parent confirmation.
- Added and deleted occurrences.
- Preserved siblings, unknown properties, malformed fragments, and secondary values.
- Unchanged scalar and classic-table output.

## 16. Acceptance Criteria

The change is accepted when:

1. The synthetic production fixture loads without losing field-group components.
2. Both fixture groups and every child are reviewable.
3. The missing requested-action component can be attributed.
4. Component edits affect only the intended occurrence.
5. Group verification follows descendant state.
6. Repeating occurrences can be added and deleted safely.
7. Keyboard review works without shortcut conflicts.
8. Warnings never block submission.
9. Submitted output is a bare PascalCase `ExtractionResult`.
10. The original component hierarchy is retained.
11. Untouched source data remains semantically unchanged.
12. Existing scalar and classic-table behavior passes regression tests.
13. `npm test` passes.
14. `npm run build` passes.

## 17. Delivery Requirement

Implementation shall proceed from this specification using tests as the verification boundary. No additional API V2 report findings shall be included unless they are required to satisfy these requirements or are supported by representative production evidence.
