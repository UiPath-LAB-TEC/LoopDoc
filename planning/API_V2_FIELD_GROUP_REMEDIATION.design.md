# API V2 Field-Group Remediation — Functional Implementation Design

## 1. Scope and design goals

This design implements native UiPath IXP field groups represented by `ResultsValue.Components`. It deliberately does not remodel ordinary scalar fields, ordinary multi-valued fields, classic tables, business rules, or the artifact transport envelope.

Success means:

- Native groups remain separate from `CanonicalDocument.fields` and `CanonicalDocument.tables`.
- Every projected group, occurrence, and component has stable identity and immutable source provenance.
- Normalization and output traversal are recursive.
- A reviewer can focus, edit, verify, attribute, add, and delete group occurrences.
- Invalid coordinates and isolated malformed fragments warn but remain lossless and non-blocking.
- Submission patches a clone of the original bare extraction result and retains its casing and packaging.
- Existing scalar and classic-table tests remain unchanged and passing.

## 2. Decisions, assumptions, and non-goals

### 2.1 Decisions

1. **Raw source and normalization view are distinct.** The parsed bare JSON object is retained as the output patch source. A camelCase SDK-compatible view may still be produced for normalization, but must never replace the raw source.
2. **Canonical IDs are UI identities, not UiPath `FieldId`s.** A component stores both its unique internal `id` and possibly duplicated `fieldId`.
3. **A source index is provenance, not mutable identity.** Source-derived IDs encode the immutable path at load time. Canonical add/delete operations never recompute those IDs.
4. **Warnings live on `CanonicalDocument`.** This makes warnings available to local/demo and UiPath paths without a second warning model.
5. **Mutation intent is explicit on group leaves.** Comparing only current and original text cannot distinguish text edit, missing, attribution, and verification-only metadata rules.
6. **Parent confirmation is derived, never independently editable.** It is recalculated after descendant actions and again during output patching.
7. **New occurrences are appended.** Reordering occurrences is not in scope.
8. **Malformed fragments are not synthesized into editable nodes.** They stay only in the immutable source and are copied through output.

### 2.2 Repeatability assumption

Use explicit taxonomy cardinality/repeatability metadata when present. Otherwise, an existing group with more than one `ResultsValue` is repeating. A one-value group without explicit repeatability remains non-repeating and does not expose Add. This avoids inventing repeatability from a field name. Tests for Add must supply either explicit taxonomy repeatability or multiple source occurrences.

Taxonomy key aliases should be limited to keys actually present in the representative fixture or UiPath SDK contract. Do not add speculative aliases. If production evidence identifies a different explicit repeatability key, add only that key and a fixture assertion.

### 2.3 Reviewability and confirmation

- A projected component leaf is reviewable, including a missing leaf.
- A group-only or malformed-only occurrence is not vacuously confirmed.
- An occurrence is confirmed when it has at least one projected descendant leaf and every descendant leaf is confirmed.
- A group data point is confirmed when it has at least one retained occurrence and every retained occurrence is confirmed.
- Adding an occurrence makes it and its ancestors unconfirmed.
- Editing, marking missing, or re-attributing a leaf leaves that leaf unconfirmed. This intentionally follows the plan/questions, even though current scalar `markFieldMissing` confirms a scalar; scalar behavior must not be changed.

### 2.4 Non-goals

- API polling envelopes.
- New UI for secondary scalar values or secondary classic-table values.
- Classic-table row/header remediation.
- Group reordering, schema editing, or component add/delete.
- Business-rule targeting of group descendants.
- Byte-identical JSON or ZIP output.

## 3. Canonical contracts

Add the following documented types to `src/types/canonical.ts`. Names may be adjusted to project conventions, but fields and semantics are contractual.

```ts
export type ProjectionWarningCode =
  | 'invalid-coordinate'
  | 'malformed-component';

export interface ProjectionWarning {
  id: string;
  code: ProjectionWarningCode;
  message: string;
  groupId?: string;
  occurrenceId?: string;
  componentId?: string;
  /** Immutable source location for diagnostics; never shown as editable content. */
  sourcePath: ReadonlyArray<string | number>;
}

export interface CanonicalSourceProvenance {
  /** Stable source-origin identity generated during normalization. */
  sourceId: string;
  /** Path in the original bare extraction result, before any canonical mutation. */
  sourcePath: ReadonlyArray<string | number>;
}

export type GroupLeafMutation =
  | 'unchanged'
  | 'value'
  | 'missing'
  | 'attribution';

export interface CanonicalTokenReference {
  page: number;
  pageWidth: number;
  pageHeight: number;
  textStartIndex: number;
  textLength: number;
  /** UiPath order: [top, left, width, height]. */
  boxes: number[][];
}

export interface CanonicalGroupComponent extends CanonicalField {
  kind: 'component';
  /** Unique internal identity; unlike scalar field IDs, not a UiPath FieldId. */
  id: string;
  fieldId: string;
  provenance: CanonicalSourceProvenance | null;
  mutation: GroupLeafMutation;
  /** Present only after reviewer re-attribution. */
  attribution?: CanonicalTokenReference[];
}

export interface CanonicalGroupSchemaNode {
  fieldId: string;
  name: string;
  type: FieldType;
  kind: 'component' | 'group';
  repeatable?: boolean;
  children?: CanonicalGroupSchemaNode[];
  /** Source node used only as a compatible creation prototype. */
  prototypeSourceId?: string;
}

export interface CanonicalFieldGroup {
  kind: 'group';
  id: string;
  fieldId: string;
  name: string;
  type: 'fieldGroup';
  repeatable: boolean;
  occurrences: CanonicalGroupOccurrence[];
  /** Source occurrences removed explicitly by the reviewer. */
  deletedOccurrenceIds: string[];
  schema: CanonicalGroupSchemaNode[];
  provenance: CanonicalSourceProvenance | null;
  verified: boolean;
}

export interface CanonicalGroupOccurrence {
  kind: 'occurrence';
  id: string;
  groupId: string;
  origin: 'source' | 'added';
  children: Array<CanonicalGroupComponent | CanonicalFieldGroup>;
  provenance: CanonicalSourceProvenance | null;
  verified: boolean;
}

export interface GroupContextFrame {
  groupId: string;
  occurrenceId: string;
  /** Child to restore when returning from a nested group. */
  returnComponentId: string | null;
}
```

Extend existing types without changing existing field/table members:

```ts
export interface CanonicalDocument {
  // existing members unchanged
  fieldGroups: CanonicalFieldGroup[];
  warnings: ProjectionWarning[];
}

export interface DocumentToken {
  // existing members unchanged
  textLength: number;
  sourcePageWidth: number;
  sourcePageHeight: number;
  sourceBoxes: number[][];
}
```

The new `DocumentToken` fields allow selected DOM words to be converted back into exact UiPath token references. Existing token consumers continue using normalized `bbox`. `normalizeDocumentTokens` supplies the source values from DOM page size and word box; tests and local fixtures creating tokens manually must add them only where attribution output is exercised. If compatibility requires optional fields, `applyTokenSelectionToActiveTarget` must reject only group re-attribution lacking source geometry and leave the selection intact; ordinary scalar/table attribution remains unchanged.

### 3.1 Identity format

Source identities use an unambiguous escaped path, for example:

```text
src:<document-id>:/ResultsDocument/Fields/3/Values/1/Components/2
src:<document-id>:/ResultsDocument/Fields/3/Values/1
```

Use the actual root casing in `sourcePath`, but normalize path segment names to semantic names when forming `sourceId`, so the same camelCase and PascalCase structure produces the same deterministic identity. Array indexes are source-origin coordinates only. They are not looked up from the current canonical array and are never regenerated after edits.

Added occurrence and descendant IDs use one generated root, `new:${crypto.randomUUID()}`, followed by schema-relative suffixes. Generate once in the store and retain it through all updates. A test-injectable ID factory should be a small exported helper in the field-group utility module; production defaults to `crypto.randomUUID()`.

## 4. Artifact and serialization profile

### 4.1 Public interfaces

Update `src/lib/uipath/validationArtifacts.ts`:

```ts
export type ExtractionResultCasing = 'camel' | 'pascal';

export interface LoadedValidationArtifacts {
  /** CamelCase SDK view used by normalization. */
  extractionResult: ExtractionResult;
  /** Original bare JSON extraction result used as the output patch source. */
  sourceExtractionResult: Record<string, unknown>;
  extractionResultCasing: ExtractionResultCasing;
  // existing artifact/media members unchanged
}
```

`loadValidationArtifacts` must:

1. Parse JSON/ZIP as today.
2. Require the artifact value itself to be a bare extraction result for this path. Existing wrapper compatibility in the generic adapter remains unchanged, but validation artifact loading must not retain or output a wrapper.
3. Detect casing from `ResultsDocument` versus `resultsDocument`.
4. Keep the parsed object untouched as `sourceExtractionResult`.
5. Produce `extractionResult` through `sdkExtractionResultFromRaw` for normalization.
6. Fail only if neither root results-document key contains a usable object.

`ParsedJsonArtifact` remains responsible for `zipped` and `jsonFileName`; `buildJsonArtifactBytes` remains responsible for packaging. Thus ZIP member naming and JSON-versus-ZIP behavior do not move into the adapter.

### 4.2 Integration store state

In `src/store/useUiPathValidationStore.ts`, replace `originalExtractionResult` with:

```ts
sourceExtractionResult: Record<string, unknown> | null;
extractionResultCasing: ExtractionResultCasing | null;
```

Activation passes the SDK view to normalization and the raw source to document metadata/state. Submission calls:

```ts
toValidatedExtractionResult(
  sourceExtractionResult,
  document,
  { casing: extractionResultCasing }
)
```

The returned value is a bare object and is passed unchanged to `uploadValidatedExtractionResult`. Action completion remains after successful upload. Warnings never participate in readiness or submission guards.

## 5. Recursive normalization module

Primary file: `src/lib/adapters/uipath/sdkNormalize.ts`. If this becomes unwieldy, put group-only helpers in `src/lib/adapters/uipath/fieldGroups.ts`; do not refactor scalar/table code into it.

### 5.1 Public interface

Keep the existing function and return type:

```ts
normalizeSdkExtractionResult(result, options): CanonicalDocument
```

Extend options with the raw source/profile needed for provenance:

```ts
interface NormalizeSdkExtractionOptions {
  taxonomy?: unknown | null;
  sourceExtractionResult?: Record<string, unknown>;
  sourceCasing?: ExtractionResultCasing;
}
```

When raw source is absent (generic adapter/local input), use the supplied SDK result as source and camel casing. Existing scalar/table output is unchanged.

### 5.2 Traversal algorithm

For each `ResultsDocument.Fields` item in source order:

1. If it is a classic table, retain current handling.
2. If its effective type is not `FieldGroup`, retain current scalar handling.
3. If it is a `FieldGroup`, omit it from `fields` and call `normalizeGroup(dataPoint, path, taxonomySchema)`.

`normalizeGroup`:

1. Build group provenance and deterministic ID from the data-point path.
2. Resolve `repeatable` from taxonomy, else `values.length > 1`.
3. Build ordered schema by merging:
   - taxonomy components in taxonomy order when available;
   - source components not represented by taxonomy, in first-seen source order.
4. Treat each parent `ResultsValue` as one occurrence and recurse through its `components`.
5. If `Values` is `null`/empty or the data point is `IsMissing`, retain the schema node as a visible missing leaf. Use the source data-point provenance even though no value provenance exists.
6. Compute occurrence and group confirmation from descendants.

`normalizeOccurrence` walks expected schema order. For each expected child:

- Match source data points within this one parent occurrence by source position first, then taxonomy field identity only for filling an absent schema slot. Never globally match by `FieldId`.
- A nested effective `FieldGroup` becomes `CanonicalFieldGroup` and recurses over its own values.
- A normal data point becomes `CanonicalGroupComponent` using the existing field-value conversion for primary value, confidence, notes, and confirmation.
- Keep all source values in the canonical leaf's `values`, but expose primary shortcuts exactly as scalar fields do.
- Set `mutation: 'unchanged'`, no `attribution`, and snapshot originals during document preparation.

### 5.3 Missing components

If taxonomy expects a component absent from a source occurrence, synthesize a canonical missing component with:

- deterministic identity under the occurrence plus schema position;
- `provenance: null`;
- `value/displayValue: null`, `values: []`, `confidence: -1`;
- `isMissing: true`, `verified: false`, `bboxes: []`;
- schema field ID/name/type and empty notes.

This node can be edited or attributed and is emitted as a new component data point in the correct schema position. A source component with `Values: null`, `[]`, or `IsMissing: true` receives source provenance and the same visible canonical value state.

### 5.4 Coordinate validation

`normalizeBox` must accept a warning collector and context. A box is usable only when:

- it has at least four finite numbers;
- page width and height are finite and greater than zero;
- top/left are non-negative;
- width/height are greater than zero;
- normalized `x`, `y`, `w`, `h` are finite and all edges fit in `[0, 1]`.

Do not clamp. For an invalid box, append one deduplicated warning for its source path and omit that box from canonical `bboxes`. Continue with other valid boxes/tokens. The raw source remains untouched.

To minimize regression risk, apply strict coordinate warnings first to group traversal. Existing scalar/table normalization behavior remains as-is unless tests prove shared validation can be adopted without changing their output.

### 5.5 Malformed fragments

A component fragment is unprojectable when it is not an object or lacks enough field/schema information to create a leaf or group node. Append `malformed-component`, include nearest group/occurrence IDs, skip only that fragment, and continue siblings. Do not throw. Since output begins from the raw clone and patches only represented source IDs, skipped fragments survive unchanged.

The only fatal normalization condition remains a missing/non-object results document.

## 6. Original snapshots and group utilities

### 6.1 `src/lib/originalValues.ts`

Extend `withOriginalValueSnapshots` to recursively snapshot `CanonicalGroupComponent`s. Do not alter scalar/table snapshot behavior. `restore` for a group leaf must restore text, display text, confidence, missing, verified, values, bboxes, `mutation: 'unchanged'`, and remove `attribution`.

Because existing original fields do not include bbox/value-array snapshots, add group-only `original` state if needed:

```ts
originalGroupState?: {
  values: CanonicalFieldValue[];
  value: string | null;
  displayValue: string | null;
  confidence: number;
  verified: boolean;
  isMissing: boolean;
  bboxes: NormalizedBBox[];
}
```

Do not widen scalar restore behavior as part of this work.

### 6.2 Pure group utility module

Add `src/lib/fieldGroups.ts` exposing documented pure functions:

```ts
findFieldGroup(document, groupId): CanonicalFieldGroup | null
findGroupOccurrence(document, occurrenceId): CanonicalGroupOccurrence | null
findGroupComponent(document, componentId): CanonicalGroupComponent | null
findGroupComponentRoute(document, componentId): GroupContextFrame[] | null
mapGroupComponent(document, componentId, update): CanonicalDocument
deriveGroupConfirmation(group): CanonicalFieldGroup
groupDescendantComponents(occurrence): CanonicalGroupComponent[]
groupOccurrenceHasContent(occurrence): boolean
groupOccurrenceNeedsDeleteConfirmation(occurrence): boolean
instantiateGroupOccurrence(group, idFactory?): CanonicalGroupOccurrence
groupReviewTargets(document, filter): GroupComponentReviewTarget[]
```

All recursive immutable updates clone only the ancestor chain containing the target. This module is the testable boundary for recursion, identity preservation, derived confirmation, deletion guards, and low-rerender updates.

`groupOccurrenceHasContent` is true for non-empty value/display text, attribution/bboxes, or a non-missing child value. Delete confirmation is required when it has content or any descendant is verified/review-mutated. An untouched newly added empty occurrence can be deleted without confirmation.

## 7. Document store contracts

### 7.1 Selection state

Extend `DocumentStore`:

```ts
activeGroupComponentId: string | null;
groupContext: GroupContextFrame[];

openGroupOccurrence(groupId: string, occurrenceId: string): void;
openNestedGroup(groupId: string, occurrenceId: string): void;
exitGroupContext(): void;
setActiveGroupComponent(componentId: string | null): void;
```

The last frame is current. Opening a top-level occurrence replaces `groupContext`; opening nested appends and records the current component as `returnComponentId`. Exiting pops and restores that component; exiting the top frame closes the group editor. Selecting any scalar, table cell, or rule clears group selection/context. Selecting a group component clears scalar/cell/rule selections and increments `focusRequestId`.

### 7.2 Mutation actions

Add these public actions using stable IDs only:

```ts
verifyGroupComponent(componentId: string): void;
verifyGroupOccurrence(occurrenceId: string): void;
updateGroupComponentValue(componentId: string, value: string): void;
markGroupComponentMissing(componentId: string): void;
restoreGroupComponentOriginal(componentId: string): void;
updateGroupComponentAttribution(
  componentId: string,
  value: string,
  bboxes: NormalizedBBox[],
  attribution: CanonicalTokenReference[]
): void;
addGroupOccurrence(groupId: string): string | null;
deleteGroupOccurrence(groupId: string, occurrenceId: string): void;
```

Behavior:

- Every action obeys `canMutateReviewState()`.
- Unknown IDs are no-ops.
- Update changes only the selected primary value, preserves secondary values, sets missing false for non-empty text, clears confirmation, and sets mutation `value`.
- Text edits retain source reference during output but clear derived fields there.
- Mark missing clears canonical primary text/bboxes, leaves the component unverified, and sets mutation `missing`.
- Attribution replaces text/bboxes, stores exact token references, clears missing/verified, and sets mutation `attribution`.
- Verify sets only the component and primary canonical value confirmed; it does not change mutation intent.
- Verify occurrence confirms every unchanged descendant. A descendant with mutation `value`, `missing`, or `attribution` is not silently verified by the bulk action. “Unchanged” means `mutation === 'unchanged'`.
- After every descendant action, recompute confirmation along that branch.
- Add is available only for `repeatable`; instantiate schema recursively and return the new occurrence ID.
- Delete records source IDs in `deletedOccurrenceIds`; added IDs are simply removed. If the deleted occurrence/context is active, select the nearest remaining occurrence or close that context.
- Store action does not show confirmation UI; the UI calls `groupOccurrenceNeedsDeleteConfirmation` before dispatch.

### 7.3 Token selection

Extend `applyTokenSelectionToActiveTarget` after existing scalar/cell branches:

1. Build text and normalized bboxes as today.
2. Build `CanonicalTokenReference[]` from selected tokens, preserving page dimensions, source boxes, start, and length.
3. Call `updateGroupComponentAttribution`.
4. Clear selection only on success.

Existing scalar/table branches and signatures remain unchanged.

### 7.4 Review queue

Add a `group-component` variant to the internal `ReviewTarget`:

```ts
{
  kind: 'group-component';
  componentId: string;
  route: GroupContextFrame[];
  order: number;
}
```

Flatten group descendants in source/schema depth-first order. Place top-level group targets after scalar fields and before classic-table cells; this changes no relative scalar/table ordering. Spatial mode sorts group leaves by first valid bbox with the same fallback behavior used for fields. Missing/unpositioned group leaves remain in schema order.

Selection for a queue target opens its route and active component. `Tab`/`Shift+Tab` use this same queue. Apply existing scalar filtering semantics exactly: when the low-confidence filter is active, include unverified missing or non-high-confidence group leaves; otherwise include unverified group leaves. Do not change scalar/table eligibility in this remediation.

`confirmUnverifiedReviewTargets` recursively confirms group leaves in addition to existing scalar/table values, because submit auto-confirm must account for every review target. Review-page unconfirmed/progress totals must include group leaves.

## 8. UI component and context flow

### 8.1 New panel components

Add under `src/components/panel/`:

- `FieldGroupList.tsx`: top-level group cards and compact occurrence overview.
- `FieldGroupOverview.tsx`: one row per occurrence; status plus up to three immediate leaf summaries; select/add/delete controls.
- `FieldGroupEditor.tsx`: focused occurrence, breadcrumb/Back, child leaf rows, nested group sections, Verify occurrence.
- `FieldGroupComponentItem.tsx`: compact leaf presentation mirroring `FieldItem` status/edit affordances.
- Optional `DeleteGroupOccurrenceDialog.tsx` only if keeping the small confirmation dialog out of the overview materially simplifies it.

Public props should be canonical objects and stable IDs; mutation functions should be selected directly from the store inside leaf components to avoid prop callback trees.

### 8.2 Extraction panel flow

`ExtractionPanel.tsx` remains the owning panel:

- No group context: retain current scalar “Fields” list unchanged and add a “Field groups” section below it when groups exist.
- Active group context: replace the list body with `FieldGroupEditor`; retain the panel header/filter/progress and business-rules region.
- Group progress is counted by descendant leaves, not occurrences.
- Low-confidence filtering uses the same confidence helper and thresholds as scalar fields.
- A one-occurrence non-repeating group opens directly. A repeating group opens its overview; selecting a row opens the editor.
- Nested non-repeating groups render as labeled sections with Open. Nested repeating groups show a compact count/status row and open their overview only after selection. Do not render multiple nested grids at once.
- Labels use component `name`; breadcrumb adds ancestors only for ambiguity.
- Add/Delete are visible buttons with accessible titles. Delete/Backspace have no handlers.
- Delete confirmation is shown only when the pure guard returns true.

Use existing `review-*`, density, and semantic tone classes from `DESIGN.md`; add no theme tokens unless an existing token cannot express a required state.

### 8.3 Viewer flow

`BboxOverlay.tsx`:

- Recursively flatten group leaves for the current page.
- Render them with the same confidence colors/strokes as scalar fields.
- Key and select by internal component ID.
- Omit invalid coordinates because they never enter canonical `bboxes`.
- Preserve existing scalar/table rendering order and handlers.

`DocumentViewer.tsx`:

- Include active group component in `activeBbox` and missing-value search behavior.
- Include it in token-target hint logic.
- Focus request behavior remains identical to scalar fields.
- Update shortcut legend contextually: “Next/previous review target,” Shift+Enter “Verify row/group occurrence,” Esc “Back/close editor.”

`ValidationPopover.tsx`:

- Add `group-component` to `ActiveTarget`, mapping from `activeGroupComponentId` through `findGroupComponent`.
- Reuse the single field-attached label/editor layout, status, missing, restore, and textarea sizing.
- Label may include the nearest group name only when duplicate labels exist in the active occurrence.
- Dispatch only group-component store actions for this target.
- No row-strip behavior is shared with groups; the compact group editor lives in the panel.

### 8.4 Warning presentation

`src/app/review/page.tsx` renders a concise non-modal warning banner above the split pane when `document.warnings.length > 0`:

- semantic warning tokens, `role="status"`;
- count and first warning message; expandable list is optional only if the existing component pattern supports it cheaply;
- messages name group/component where available, never raw component arrays;
- no focus capture and no submit-button disablement.

`FieldGroupEditor` also shows a small warning badge beside an affected child/group. Both views consume the same canonical warning array; no warning is copied into editable node content.

## 9. Keyboard ownership and duplicate prevention

### 9.1 Global handler

Extend `useKeyboardShortcuts.ts` for group selection when focus is not in an editor:

- `Enter`: verify active group component, then shared advance.
- `Shift+Enter`: verify active occurrence, then shared advance.
- `Tab`/`Shift+Tab`: shared advance/previous.
- `Esc`: token selection first; then pop nested group context; then close top-level context; existing scalar/cell/rule clearing remains.
- `M`/`Shift+M`, `L`, and undo route to active group component using existing semantics.
- Never handle `Ctrl/Cmd+Enter`; the review page remains the sole submit owner.

### 9.2 Input-local handler

The active group input/popover must handle keys while typing because the global hook intentionally ignores typing targets:

- First check `Ctrl/Cmd+Enter` and return without `preventDefault` or `stopPropagation`, allowing review-page submission.
- Handle Enter, Shift+Enter, Tab, Shift+Tab, Esc, missing, and undo locally.
- For every locally handled key, call both `preventDefault()` and `stopPropagation()`.
- Do not install both a panel input and popover input handler on the same DOM event path. Each is a separate editor surface; only the focused element handles the event.

This preserves current scalar/table input behavior and provides an explicit testable duplicate-prevention rule.

## 10. Recursive output transformer

Primary file: `src/lib/adapters/uipath/toExtractionResult.ts`. Keep scalar/table functions behaviorally unchanged. Add raw-object, casing-aware group patch helpers rather than converting the entire output object.

### 10.1 Public interface

```ts
export function toValidatedExtractionResult(
  source: Record<string, unknown>,
  document: CanonicalDocument,
  options?: { casing?: 'camel' | 'pascal' }
): Record<string, unknown>
```

Existing callers/tests may pass the current camel SDK object; default casing is camel.

### 10.2 Casing-aware access

Implement private helpers:

```ts
readKnown(object, 'resultsDocument', 'ResultsDocument')
writeKnown(object, profile, 'operatorConfirmed', 'OperatorConfirmed', value)
deleteKnown(object, 'derivedFields', 'DerivedFields')
```

`writeKnown` updates whichever known key already exists. If neither exists (new content), it uses the artifact profile. It must not rename or recursively transform unknown keys. Clone source before any write.

### 10.3 Source indexing

Before mutation, recursively walk the cloned raw source and build maps by the same source-origin ID algorithm used by normalization:

- group data point ID -> raw data point;
- occurrence ID -> raw `ResultsValue`;
- component ID -> raw component data point;
- prototype source ID -> raw component/group.

This walk occurs before any deletion. Current canonical indexes are never used to address raw arrays.

### 10.4 Group patch algorithm

For each source top-level field:

1. If its source group ID has no canonical group, leave it unchanged (covers malformed/unrepresented groups).
2. Patch known group properties only when confirmation or structure changed.
3. Rebuild its values from source order:
   - source occurrence ID in `deletedOccurrenceIds`: omit;
   - source occurrence represented canonically: recursively patch its cloned raw value;
   - source occurrence not represented because malformed: keep unchanged;
   - append canonical `origin: 'added'` occurrences in canonical order.
4. Derive group data-point `OperatorConfirmed` from retained canonical occurrences.

For an occurrence:

1. Keep all unknown value properties.
2. Patch its represented components in place by source ID.
3. Keep malformed/unrepresented siblings unchanged in their original positions.
4. Insert provenance-null schema components in schema order without reordering represented source siblings unnecessarily. The deterministic merge rule is: emit each schema node before the next represented schema sibling; append unknown fragments at their original relative position.
5. Set value-level `OperatorConfirmed` from descendants.

Nested groups call the same functions.

### 10.5 Leaf patch matrix

Always set component-level and primary-value `OperatorConfirmed` to canonical confirmation when represented. Other changes depend on `mutation`:

| Mutation | Value/reference behavior | Derived fields | Data source |
|---|---|---|---|
| `unchanged` | Preserve all values and reference exactly | Preserve | Preserve |
| `value` | Patch only primary value/unformatted value; retain primary reference and every secondary value | Remove from primary | `ManuallyChanged` for source leaf; `Manual` for new leaf |
| `missing` | Mark component missing; clear primary value/reference; preserve secondary values unchanged | Remove from primary | `ManuallyChanged` for source leaf; `Manual` for new leaf |
| `attribution` | Patch primary text and replace primary reference from canonical tokens; preserve secondary values | Remove from primary | `ManuallyChanged` for source leaf; `Manual` for new leaf |

For a missing leaf with no secondary values, `Values: []` is valid. With secondary values, retain entries after the cleared primary so ordinary secondary content is not discarded. Set `IsMissing` from canonical state. Verification-only output must not change confidence, OCR confidence, text type, validator metadata, references, derived fields, unknown properties, or secondary values.

### 10.6 Added occurrence construction

For each schema child:

- Clone its source prototype when available, preserving compatible field metadata and unknown structural properties, then clear extracted value/reference/derived content.
- Otherwise create only profile-cased UiPath known keys: field ID/name/type, missing, unconfirmed, `DataSource.Manual`, values.
- Nested group children recurse.
- Empty/missing leaves start `IsMissing: true`, `OperatorConfirmed: false`, `Values: []`.
- Parent value starts with `Components`, `OperatorConfirmed: false`; do not invent a scalar value/reference.

## 11. Fixture strategy

Add a minimal executable fixture directory, preferably:

```text
src/lib/adapters/uipath/fixtures/api-v2-field-groups/
  input_results.json
  input_results.zip
  taxonomy.json            # only if needed to prove schema/repeatability
```

Derive `input_results.json` from the cited synthetic production artifact and retain only the bare PascalCase extraction result. Keep:

- `Documents` and `Packet Level` group data points;
- all occurrences and child components;
- present/missing child values;
- confidence/confirmation, token references, derived fields needed by metadata tests;
- at least one unknown property at root, group, occurrence, and leaf levels;
- duplicate component `FieldId` values across occurrences;
- empty `ResultsDocument.Tables`.

The ZIP contains exactly that JSON under `input_results.json`. Do not add CVD, indexing, task, or unrelated artifacts.

Nested, malformed, invalid-coordinate, and explicit repeating variants should be produced by small test builders that clone and modify this fixture in memory. Do not maintain many nearly identical large JSON files.

## 12. Exact test boundaries

Tests remain colocated `*.test.mjs` and execute exported logic through `scripts/load-ts-module.mjs`. Source-regex assertions may verify React wiring where no DOM harness exists, but transformation/store requirements must be behavioral.

### 12.1 `sdkNormalize.test.mjs`

Behaviorally load the PascalCase fixture and assert:

- `fields` excludes native groups; `tables` remains empty; `fieldGroups` contains Documents and Packet Level.
- source order, present/missing children, confidence, notes, token bboxes, and field types.
- two occurrences with duplicate `FieldId`s have distinct stable IDs.
- a nested non-repeating and nested repeating in-memory variant preserves hierarchy.
- taxonomy-only missing component appears in schema order.
- invalid box emits warning and no bbox; source object deep-equals pre-normalization clone.
- malformed sibling emits warning while valid siblings remain.
- IDs are deterministic across two normalizations.
- existing scalar and classic-table fixture assertions are unchanged.

### 12.2 `fieldGroups.test.mjs` (new)

Test pure recursive utilities:

- find/map only the intended duplicate-ID component.
- branch update preserves referential equality for unrelated groups/occurrences.
- descendant and ancestor confirmation derivation.
- instantiate recursive schema with unique stable IDs and missing/unverified leaves.
- delete-confirm guard for empty added, valued, attributed, and reviewed occurrences.
- route construction and return component.
- review-target depth-first and spatial fallback ordering.

### 12.3 `useDocumentStore.test.mjs`

Extend the harness document with groups and behaviorally assert:

- edit one repeated child does not change duplicate-ID sibling.
- verify leaf and verify unchanged descendants of occurrence.
- edit/missing/attribution invalidate ancestors.
- group attribution stores exact source token references and clears selection.
- restore returns complete original group state and `mutation: unchanged`.
- add occurrence returns/selects stable ID.
- delete source occurrence records its ID; deleting preceding occurrence does not change remaining identity or patch target.
- context push/pop restores prior child.
- group targets participate in next/previous queue.
- read-only blocks every new mutation action.
- confirm-all includes group descendants.

### 12.4 `toExtractionResult.test.mjs`

Replace source-only coverage for the new path with executable tests:

- no-edit semantic round trip of the PascalCase fixture (allow confirmation fields only if canonical source differs; ideally deep equality).
- result is bare and PascalCase; unknown keys survive.
- camelCase constructed fixture stays camelCase.
- edit affects only one duplicate-ID occurrence, retains reference, clears primary derived fields, preserves siblings and secondary values.
- missing clears primary reference/derived fields only.
- attribution emits replacement token geometry and clears stale derived fields.
- verify-only changes confirmation and no other leaf metadata.
- parent occurrence/group confirmation is derived.
- added occurrence is source-compatible/Manual; deleted ID alone is removed.
- malformed fragments remain deep-equal.
- existing scalar and table output tests remain and prove their output unchanged.

### 12.5 `validationArtifacts.test.mjs`

Behaviorally assert:

- fixture JSON and ZIP parse to a bare PascalCase raw source.
- loader retains raw PascalCase and exposes a camel SDK view/profile.
- output bytes preserve plain/ZIP packaging and ZIP member name.
- uploaded JSON root is bare, not `ExtractionResult`/`extractionResult` wrapped.

### 12.6 `useUiPathValidationStore.test.mjs`

Assert activation passes raw source/profile into state and normalization options. Assert submit calls the transformer with raw source/profile, uploads before complete, and warnings do not block submission. Preserve existing failure behavior.

### 12.7 UI tests

Add `FieldGroupList.test.mjs`, `FieldGroupEditor.test.mjs`, and extend current component tests. Where rendering is practical with React server/test stubs, render fixture canonical data; otherwise test pure view-model exports behaviorally and use minimal source assertions only for store wiring. Boundaries:

- production groups and missing child labels are present;
- overview maps one row per occurrence and selects by occurrence ID;
- nested Open/Back uses context frames;
- Add visible only when repeatable; Delete invokes confirmation guard;
- warning banner/badges render and submit disabled expression does not reference warnings;
- scalar `FieldItem` map and `TableGrid` rendering remain present and unchanged;
- overlay/popover/viewer resolve active group leaf and omit warning-only invalid bboxes.

Do not introduce a browser test framework solely for this remediation. Pure view-model functions may live beside components when needed for executable Node tests.

### 12.8 Keyboard tests

Extend `useKeyboardShortcuts.test.mjs` and component tests to exercise an exported event-routing helper if necessary:

- Enter verifies leaf once and advances once.
- Shift+Enter verifies active occurrence once and advances once.
- Tab directions call shared navigation.
- Esc clears token selection first, then pops nested context, then closes top context.
- Ctrl/Cmd+Enter is not consumed by group handlers.
- input-local handled events stop propagation; global typing guard prevents duplicate dispatch.
- existing scalar/table/link/missing/undo/page bindings remain asserted.

### 12.9 Full verification

Run:

```bash
npm test
npm run build
```

Also compare representative fixture input/output semantically after no edits and after each mutation matrix case.

## 13. Conflict-minimized delegation map

### WP1 — Canonical contracts and pure group utilities

**Files:** `src/types/canonical.ts`, new `src/lib/fieldGroups.ts`, new `src/lib/fieldGroups.test.mjs`, `src/lib/originalValues.ts` and test.

**Deliverable:** canonical shapes, identity factory, recursive find/map/derive/schema utilities, snapshots.

**Depends on:** none.

**Unblocks:** WP2, WP3, WP4, WP5.

### WP2 — Artifact profile and representative fixture

**Files:** fixture directory, `src/lib/uipath/validationArtifacts.ts`, `validationArtifacts.test.mjs`.

**Deliverable:** raw source retention, casing profile, bare-result validation, executable JSON/ZIP fixture.

**Depends on:** none; coordinate with WP3 on option type location.

**Unblocks:** WP3, WP4, WP7.

### WP3 — Recursive normalization

**Files:** `src/lib/adapters/uipath/sdkNormalize.ts`, optionally new adapter-local helper, `sdkNormalize.test.mjs`, minimal `src/lib/adapters/uipath/index.ts` wiring.

**Deliverable:** recursive groups, schemas, provenance IDs, missing nodes, warnings.

**Depends on:** WP1 and fixture from WP2.

**Unblocks:** WP4, WP5, WP7.

### WP4 — Recursive output and casing preservation

**Files:** `src/lib/adapters/uipath/toExtractionResult.ts`, `toExtractionResult.test.mjs`, export in adapter index.

**Deliverable:** raw clone patcher, source maps, metadata matrix, add/delete, parent confirmation, unknown-key/casing preservation.

**Depends on:** WP1, WP2, WP3 canonical/provenance contract.

**Unblocks:** WP7.

### WP5 — Store state, actions, queue, and token provenance

**Files:** `src/store/useDocumentStore.ts`, `useDocumentStore.test.mjs`, `src/lib/documentTokens.ts`, `documentTokens.test.mjs`.

**Deliverable:** active context, recursive actions, add/delete, queue integration, attribution references.

**Depends on:** WP1 and WP3.

**Unblocks:** WP6.

### WP6A — Panel group UI

**Files:** `src/components/panel/ExtractionPanel.tsx`, new field-group panel components/tests.

**Deliverable:** overview, focused editor, nesting, controls, filters/progress.

**Depends on:** WP5.

**Can run parallel with:** WP6B and WP7.

### WP6B — Viewer, popover, keyboard, and warning UI

**Files:** `BboxOverlay.tsx`, `DocumentViewer.tsx`, `ValidationPopover.tsx`, `useKeyboardShortcuts.ts`, `src/app/review/page.tsx`, their tests.

**Deliverable:** group bbox/focus/popover, keyboard ownership, warning banner, submit/progress counts.

**Depends on:** WP5.

**Can run parallel with:** WP6A and WP7, but assign one owner to `page.tsx` and keyboard files.

### WP7 — UiPath lifecycle integration

**Files:** `src/store/useUiPathValidationStore.ts`, `useUiPathValidationStore.test.mjs`.

**Deliverable:** raw source/profile activation and submission flow; warning pass-through.

**Depends on:** WP2, WP3, WP4.

**Can run parallel with:** WP6A/WP6B.

### WP8 — Integration/regression closure

**Files:** tests and fixture corrections only unless a failing boundary identifies a defect.

**Deliverable:** fixture end-to-end normalize/edit/output cases, scalar/table semantic regression, `npm test`, `npm run build`.

**Depends on:** all prior packages.

### Merge order

1. WP1 and WP2 (disjoint except shared type import agreement).
2. WP3.
3. WP4 and WP5.
4. WP6A, WP6B, WP7.
5. WP8.

Keep single ownership for the high-conflict files `canonical.ts`, `useDocumentStore.ts`, `ExtractionPanel.tsx`, `ValidationPopover.tsx`, and `page.tsx`. Do not split individual high-conflict files across workers.

## 14. Minimal-change checklist

- Do not alter current scalar action semantics, including scalar missing behavior.
- Do not change classic table normalization/output algorithms.
- Do not move existing UI sections unless needed to insert group presentation.
- Do not globally recase JSON keys.
- Do not use current canonical indexes to patch source occurrences.
- Do not serialize provenance, mutation state, warnings, or internal IDs as UiPath content.
- Do not clamp invalid coordinates.
- Do not disable submission because of warnings.
- Do not add Delete/Backspace occurrence shortcuts.
- Do not add a new state library, test framework, or styling token without demonstrated need.
