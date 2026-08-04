# Indexing Disablement Requirements and Design Specification

## Context and Problem

LoopDoc currently treats missing `indexCodes` input as an enabled indexing workflow with no predicted codes. It renders the Indexing section and permits reviewers to introduce index codes manually.

This behavior is incompatible with workflows created before indexing support and workflows intended exclusively for document validation. Those workflows do not provide `indexCodes` and must not acquire indexing behavior implicitly.

The workflow configuration must determine whether indexing is enabled. Reviewers must not be able to introduce indexing into workflows that do not expect indexing output.

## Goals and Non-Goals

### Goals

- Allow workflows to disable document-level indexing.
- Preserve validation-only behavior for workflows that omit `indexCodes`.
- Provide an explicit disabled value through `indexCodes: null`.
- Preserve the distinction between disabled indexing and enabled indexing with no selected codes.
- Preserve indexing mode through completion output, chaining, persistence, and reload.
- Keep behavior consistent across supported runtime and local environments.
- Leave document field and table validation unchanged.

### Non-Goals

- Adding an in-application indexing enablement toggle.
- Changing indexing mode during review.
- Changing existing indexing validation behavior when indexing is enabled.
- Changing table row or column indexes, document page indexes, OCR text indexes, or other numeric index concepts.
- Adding alternative input names or casing conventions for `indexCodes`.
- Changing Document Understanding extraction-result contents to include index codes.

## Functional Requirements

### Mode Selection

**IDXDIS-001 — Workflow-controlled mode**  
The incoming workflow configuration must determine whether document-level indexing is enabled. Reviewers must not be able to enable or disable indexing within LoopDoc.

**IDXDIS-002 — Disabled by omission**  
When `indexCodes` is omitted, LoopDoc must treat indexing as disabled.

**IDXDIS-003 — Explicit disablement**  
When `indexCodes` is explicitly `null`, LoopDoc must treat indexing as disabled.

**IDXDIS-004 — Array opt-in**  
When `indexCodes` is an array, LoopDoc must treat indexing as enabled.

**IDXDIS-005 — Enabled-empty distinction**  
An empty array, `indexCodes: []`, must enable indexing with no initial predicted codes. It must not be interpreted as disabled.

### Disabled-Mode Behavior

**IDXDIS-006 — Indexing UI absent**  
When indexing is disabled, LoopDoc must not render the Indexing section, its empty state, indexing controls, indexing warnings, or indexing status indicators.

**IDXDIS-007 — No indexing review behavior**  
When indexing is disabled, indexing must not participate in:

- review-queue construction or ordering;
- active review targets;
- keyboard navigation or indexing keyboard actions;
- verified or unverified review counts;
- submit guards;
- automatic confirmation;
- indexing warnings; or
- other review-completion decisions.

**IDXDIS-008 — Validation preserved**  
Disabling indexing must not disable or alter document field validation, group validation, table validation, document viewing, source attribution, or submission behavior unrelated to indexing.

**IDXDIS-009 — No reviewer override**  
LoopDoc must not offer a reviewer control that introduces indexing into a disabled workflow. A task must remain in its configured mode throughout its review lifecycle.

### Enabled-Mode Behavior

**IDXDIS-010 — Existing indexing behavior preserved**  
When `indexCodes` is an array, existing indexing validation behavior must remain in force, including:

- parsing and normalization of predicted codes;
- manual catalog-backed additions;
- per-entry verification;
- duplicate handling;
- out-of-catalog handling;
- warnings;
- review-queue participation;
- submit guards and auto-confirmation;
- display and output ordering; and
- enabled indexing summary values.

**IDXDIS-011 — Malformed non-null input**  
A present, non-null value that is not an array must not be interpreted as disabled. Runtime handling must preserve the existing tolerant behavior: indexing remains enabled, invalid predictions are ignored, and a non-blocking malformed-input warning is displayed.

**IDXDIS-012 — Invalid array members**  
Non-string members within an `indexCodes` array must preserve existing behavior: indexing remains enabled, invalid members are ignored, and the applicable non-blocking warning is displayed.

## Interfaces, Consumers, and Boundaries

### Input Contract

**IDXDIS-013 — Input type**  
The public Action input contract for `indexCodes` must support:

| Input | Meaning |
|---|---|
| Property omitted | Indexing disabled |
| `null` | Indexing disabled |
| `[]` | Indexing enabled without predicted codes |
| Non-empty string array | Indexing enabled with predicted codes |

Valid arrays must continue to contain string values.

**IDXDIS-014 — Public schema**  
The published Action schema must declare `indexCodes` as optional and nullable, with a string array as its non-null type.

Malformed non-null values may be tolerated defensively at runtime but must not be declared schema-valid.

**IDXDIS-015 — Input name**  
The input property must remain the lowercase `indexCodes`. This change must not introduce alternative names or casing aliases.

### Completion Output

**IDXDIS-016 — Mode-preserving output**  
Completion output must preserve indexing mode:

| Configured mode | Completed `indexCodes` |
|---|---|
| Disabled | `null` |
| Enabled | Alphabetized string array, including `[]` when no codes are selected |

**IDXDIS-017 — Required output property**  
Completion output must continue to contain an `indexCodes` property. Its public type must become nullable rather than omitting the property when indexing is disabled.

**IDXDIS-018 — Chaining semantics**  
A disabled task’s `indexCodes: null` output must be usable as the input to another task without enabling indexing. An enabled task’s array output must continue to enable indexing when chained.

**IDXDIS-019 — Extraction artifact boundary**  
Index codes and indexing mode must remain separate from the validated Document Understanding extraction-result artifact.

### Review Summary

**IDXDIS-020 — Disabled summary shape**  
When indexing is disabled, `reviewSummary` must omit all indexing-specific summary properties, including:

- `totalIndexCodes`;
- `verifiedIndexCodes`;
- `unverifiedIndexCodes`; and
- `indexCodeWarnings`.

It must not emit these properties with zero values.

**IDXDIS-021 — Enabled summary shape**  
When indexing is enabled, existing indexing-specific `reviewSummary` properties and their calculation behavior must remain unchanged.

### Environment Boundary

**IDXDIS-022 — Consistent ingestion semantics**  
Mode selection and observable behavior must be consistent across:

- the UiPath Action runtime;
- the local Action emulator;
- supported local queue paths;
- persisted task restoration;
- legacy saved-document loading; and
- applicable canonical export/import or reload paths.

**IDXDIS-023 — Explicit null preservation**  
An explicit `null` supplied through any supported payload location must remain distinguishable from an absent property and an empty array. Fallback behavior must not replace or discard an explicit `null`.

## Data, State, and Compatibility

### State Preservation

**IDXDIS-024 — Persistent mode**  
The configured indexing mode must survive supported task persistence, browser reload, task reopening, and review-state export/import.

**IDXDIS-025 — Enabled-empty persistence**  
An enabled task with no index entries must remain distinguishable from a disabled task after persistence or reload.

**IDXDIS-026 — Deterministic restoration**  
The same task data and configuration must restore the same indexing mode regardless of environment. Internal normalization must not cause an opaque transition between disabled and enabled states.

### Backward Compatibility

**IDXDIS-027 — Pre-indexing workflows**  
Workflows that predate indexing and therefore omit `indexCodes` must operate as validation-only workflows.

**IDXDIS-028 — Legacy saved documents**  
Saved documents with no indexing configuration or indexing state because they predate indexing support must open with indexing disabled.

**IDXDIS-029 — Existing enabled workflows**  
Existing workflows that provide an `indexCodes` array must retain enabled indexing behavior. This includes workflows providing an empty array.

**IDXDIS-030 — Output contract extension**  
The output contract’s change from `string[]` to `string[] | null` is an agreed compatibility extension required to preserve mode through chaining. Enabled workflows must continue to receive arrays.

## Error and Edge Behavior

**IDXDIS-031 — Null is not malformed**  
Neither an omitted `indexCodes` property nor `indexCodes: null` may produce an indexing warning or task-loading error.

**IDXDIS-032 — Disabled tasks remain submittable**  
A disabled task must be submittable based solely on its non-indexing validation state. It must not be blocked by absent indexing state or entries.

**IDXDIS-033 — Zero selected codes**  
An enabled task with zero selected index codes must remain valid and must complete with `indexCodes: []`.

**IDXDIS-034 — Runtime resilience**  
Malformed non-null indexing input must remain non-blocking under the existing tolerant behavior. It must not prevent document-validation work unless an independent document-validation error requires that outcome.

**IDXDIS-035 — Read-only tasks**  
When indexing is disabled, read-only tasks must also omit indexing UI and behavior. When indexing is enabled, existing read-only indexing behavior must remain unchanged.

## Non-Functional Constraints

**IDXDIS-036 — Environment consistency**  
Equivalent inputs must produce equivalent indexing modes and externally observable behavior in production and local runtime paths.

**IDXDIS-037 — No indexing side effects**  
Disabled indexing must not create indexing entries, warnings, review targets, or indexing-specific summary data as side effects of loading, reviewing, confirming, or submitting a task.

**IDXDIS-038 — Existing validation reliability**  
The change must not reduce the availability or correctness of document-validation functionality.

**IDXDIS-039 — Coordinate and document model isolation**  
The change must not alter normalized document coordinates, bounding boxes, source attribution, or table/OCR indexing semantics.

## Assumptions and Open Questions

### Assumptions

- Workflow authors or operators control whether an `indexCodes` array is supplied.
- Downstream consumers can accept the documented nullable completion output.
- Existing enabled indexing behavior is governed by the previously approved indexing-validation requirements except where this specification explicitly changes omission and null semantics.

### Open Questions

None.

## Acceptance Criteria

1. A task with no `indexCodes` property opens without an Indexing section and supports normal document validation.
2. A task with `indexCodes: null` behaves identically to a task with the property omitted.
3. A task with `indexCodes: []` displays the existing enabled Indexing section and permits existing manual indexing behavior.
4. A task with a non-empty string array displays and processes predicted index codes using existing behavior.
5. A malformed non-null `indexCodes` value enables indexing, displays the existing non-blocking warning, and does not prevent document validation.
6. Disabled indexing contributes no review targets, keyboard behavior, counts, warnings, submit restrictions, or auto-confirmation work.
7. Completing a disabled task returns `indexCodes: null`.
8. Completing an enabled task returns an alphabetized string array, including `[]` when no codes are selected.
9. A disabled completion output chained into another task keeps indexing disabled.
10. A disabled task’s `reviewSummary` contains no indexing-specific properties.
11. An enabled task’s `reviewSummary` retains the existing indexing-specific properties.
12. The public Action schema accepts omission, `null`, and string arrays for input and declares completion output nullable.
13. Explicit nested `null` values retain their meaning in the local Action emulator and are not replaced by fallback values.
14. The same payload produces the same mode in the UiPath runtime, local emulator, local queue, and supported restore paths.
15. A legacy saved document without indexing state opens with indexing disabled.
16. An enabled-empty task remains enabled after persistence, reload, or supported export/import.
17. Document field and table validation behavior remains unchanged in both modes.
18. Numeric table, page, and OCR index handling remains unchanged.

## References

- [Clarified questions and decisions](planning/indexing-disablement.questions.md)
- [Original indexing-validation decisions](planning/indexing-validation.questions.md)
- [`action-schema.json`](action-schema.json)
- [`src/lib/indexing/state.ts`](src/lib/indexing/state.ts)
- [`src/lib/uipath/actionRuntime.ts`](src/lib/uipath/actionRuntime.ts)
- [`src/lib/uipath/localActionEmulator.ts`](src/lib/uipath/localActionEmulator.ts)
- [`src/store/useDocumentStore.ts`](src/store/useDocumentStore.ts)
- [`src/store/useUiPathValidationStore.ts`](src/store/useUiPathValidationStore.ts)
- [`src/store/useQueueStore.ts`](src/store/useQueueStore.ts)
- [`src/components/panel/ExtractionPanel.tsx`](src/components/panel/ExtractionPanel.tsx)
- [`src/components/panel/IndexingPanel.tsx`](src/components/panel/IndexingPanel.tsx)
- [`src/app/review/page.tsx`](src/app/review/page.tsx)
