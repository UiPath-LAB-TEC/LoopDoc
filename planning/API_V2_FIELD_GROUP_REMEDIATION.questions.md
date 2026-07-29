# API V2 Field-Group Remediation — Questions and Answers

## Scope and evidence

### What problem is this remediation solving?

LoopDoc must provide full review support for native UiPath IXP field groups stored under `ResultsValue.Components`. The existing adapter recognizes the `FieldGroup` type and displays its badge, but it does not normalize, render, edit, verify, attribute, or safely write child components.

The implementation must preserve previous scalar-field and classic-table behavior.

### What production-shaped evidence defines the target?

The synthetic UiPath run for validation job `02468013-bfd9-4f21-9974-0ccdcc5a9807` produced a storage artifact at:

`e7470339-d350-4a98-b3d9-3243f5b9dd5d/input_results.zip`

The artifact is a ZIP containing `input_results.json`, which is a bare PascalCase `ExtractionResult`. It contains two native field groups under `ResultsDocument.Fields`:

- `Documents`, with `document_index`, `document_type`, and `page_range` components.
- `Packet Level`, with policy/application number, customer name, customer identifier, and a missing requested-action component.

It contains token references and no classic tables. A production-shaped executable fixture may be added to the project. The source document is synthetic, so its values do not require sanitization, although unrelated indexing inputs should not be included.

### Does this remediation support API polling envelopes?

No. LoopDoc reads extraction artifacts from `ContentValidationData.automaticExtractionResultsPath`. UiPath documentation, project fixtures, and the live sample establish that this storage artifact contains a bare serialized `ExtractionResult`; synchronous and asynchronous API wrappers are transport envelopes outside this workflow.

Existing synchronous-wrapper compatibility remains unchanged, but new async polling-envelope support is out of scope.

### What output artifact contract applies?

Write a bare `ExtractionResult` to `validatedExtractionResultsPath`, not an API response envelope. Preserve the extraction result's serialization profile, including PascalCase for the observed production artifact, as well as JSON-versus-ZIP packaging and the existing ZIP-member naming behavior. Preserve untouched data and unknown properties semantically; exact whitespace and ZIP compression metadata are not required.

## Field-group model and UX

### Is a child group's relationship to a parent occurrence knowable?

Yes, through structural containment. A child component belongs to the specific parent `ResultsValue` whose `Components` array contains it. The API does not appear to provide a durable global occurrence ID, so LoopDoc must assign stable internal occurrence identities based on structural provenance when loading. UI edits must use those identities rather than mutable array indexes or non-unique component field IDs.

### What review experience should field groups provide?

Use a group-aware, task-focused experience optimized for validation throughput:

- Focus one group occurrence at a time and spatially link it to the document.
- Present its child fields together in a compact editor.
- Provide a compact overview grid for repeating group occurrences.
- Selecting an occurrence opens the focused group editor.
- Hide API hierarchy details unless needed to disambiguate labels.
- Keep missing components in their expected position for immediate attribution.
- Skip verified/high-confidence content according to existing review behavior.

This should reuse the existing row popover, grid, bbox focus, token attribution, and review-navigation primitives while adding a thin field-group-aware presentation layer.

### How should nested field groups behave?

Structural containment is authoritative. Non-repeating nested groups appear as compact labeled sections in the focused editor. A nested group may be opened in place, with a Back action returning to the parent while preserving keyboard position. Stable internal paths must distinguish repeated component IDs across occurrences.

The production fixture currently proves one level of components rather than nested child groups, so implementation should remain recursive without inventing unrelated hierarchy features.

### Can reviewers add and delete repeating group occurrences?

Yes. Use explicit UI controls rather than Delete/Backspace shortcuts. Deleting a reviewed or non-empty occurrence requires confirmation; deleting an untouched empty occurrence does not. Stable occurrence identity must prevent row-index shifts from patching the wrong source value.

## Verification and keyboard behavior

### How does group verification work?

- Verifying a child confirms only that child.
- A group is confirmed when all reviewable descendants are confirmed.
- Verifying a group confirms all unchanged descendants at once.
- Editing or marking a descendant missing clears that descendant's confirmation and the derived confirmation of ancestor groups.
- Submission derives parent occurrence and group `OperatorConfirmed` values from descendants.

### Which keyboard interactions apply?

- `Enter`: verify the current child and advance.
- `Shift+Enter`: verify the active group occurrence and advance, matching existing table-row behavior.
- `Tab` / `Shift+Tab`: move to the next/previous review target through the shared navigation system.
- `Esc`: return from a nested group; at the top level, close the editor.
- `Ctrl/Cmd+Enter`: retain document submission and must not be intercepted by group handling.
- Existing linking, missing, undo, filtering, and page shortcuts remain unchanged.

Controls must work naturally both inside editors and through the global shortcut handler without conflicting with existing shortcuts.

## Editing, attribution, and metadata

### How should source metadata change after review actions?

- Text edit: retain the existing token reference, but clear stale derived fields.
- Mark missing: clear token references and derived fields.
- Re-attribution: replace the reference with the selected OCR tokens and clear stale derived fields.
- Verification without editing: preserve metadata unchanged.
- Change only the affected leaf; preserve parent, sibling, and other occurrence metadata.

### How should invalid coordinates or isolated malformed components be handled?

Warn only:

- Do not clamp, repair, or delete source JSON.
- Preserve the original data unchanged for submission.
- Do not use invalid coordinates in overlay calculations.
- Show a visible warning when a location or fragment cannot be rendered/reviewed.
- Allow review and submission normally.

An artifact may fail to load only when it lacks a usable results document and therefore has no reviewable document content.

## Explicit exclusions

### Are ordinary multi-valued scalar fields and multiple classic-table values supported in the UI?

No new UI support is included. Preserve secondary values unchanged so the remediation cannot discard or modify them. Existing primary-value review behavior remains unchanged.

### Are classic-table edge cases part of this remediation?

No. The report's zero-based-headerless-row and empty-table observations are reproducible for constructed SDK-valid shapes, but no production fixture establishes those semantics, and the field-group sample contains no tables. Do not change classic-table normalization behavior in this remediation. Investigate those issues separately with representative UiPath table artifacts.

### May submission be blocked for unsupported valid content?

No. Valid field-group content must be recursively exposed. Isolated content that cannot be safely projected must be preserved unchanged, visibly warned about, and must not prevent submission.
