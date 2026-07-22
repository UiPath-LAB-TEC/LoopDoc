# LoopDoc Architecture

## Canonical document model

- **Interface:** `CanonicalDocument` exposes scalar `fields`, classic `tables`, recursive `fieldGroups`, and non-blocking `warnings`; editable nodes expose optional source-mutation state, while group nodes expose `source`/`taxonomy-placeholder`/`added` origin and source-compatible schema prototypes.
- **Behavior:** group nodes contain ordered occurrences and component/group descendants. Internal IDs are unique; UiPath `FieldId` remains separate. Source provenance, origin, mutation, and schema prototypes are internal and never emitted as document content. Taxonomy placeholders remain display-only until reviewed.
- **Dependencies:** vendor adapters, document store, review UI, output transformers.

## UiPath artifact transport

- **Interfaces:** `loadValidationArtifacts`, `uploadValidatedExtractionResult`, `ParsedJsonArtifact`, `LoadedValidationArtifacts`.
- **Behavior:** reads plain/ZIP bare extraction results, retains the untouched raw source and casing profile, loads Action `TextPath` and DOM artifacts with their original ownership, supplies an SDK normalization view, and preserves packaging/member naming on upload.
- **Dependencies:** UiPath Buckets SDK, `fflate`, content-validation paths, UiPath adapter parser.

## Raw OCR text viewer

- **Interfaces:** `src/lib/rawOcrText.ts`, `useUiPathValidationStore`, `DocumentViewer`.
- **Behavior:** derives current-page OCR by strict direct slicing of the original Action text using coherent DOM page `IndexInText` boundaries; it never reconstructs or normalizes text. The validation store retains Action-only OCR/DOM state, while the viewer owns transient source/OCR mode and shares `currentPage` across presentations. OCR renders inert read-only text with no spatial overlays; unavailable or incoherent OCR produces non-blocking warnings.
- **Dependencies:** validation artifact transport, UiPath validation lifecycle store, document viewer.

## UiPath recursive normalizer

- **Interface:** `normalizeSdkExtractionResult(result, options): CanonicalDocument`.
- **Behavior:** existing scalar/table projection remains compatible; guarded recursive traversal fault-isolates malformed collections/references/boxes. Native `ResultsValue.Components` become recursive field groups with deterministic IDs, scoped source/taxonomy schemas, explicit repeatability, correctly typed missing groups/leaves, prototypes, valid bboxes, and warnings.
- **Dependencies:** canonical types, optional taxonomy, raw source/casing profile.

## Field-group domain utilities

- **Interfaces:** recursive find/map-by-group/map-by-occurrence/map-by-component and route functions; `allGroupReviewTargets` plus eligibility filtering; one-pass confirmation/occurrence verification; occurrence instantiation/delete guard.
- **Behavior:** addresses nodes by stable ID, clones only the changed ancestor branch, derives every ancestor while unwinding, creates missing/unverified occurrences with scoped prototype provenance, and separates stable full ordering from confidence/verification eligibility. Routes preserve arbitrary-depth parent context.
- **Dependencies:** canonical model only.

## Document review store

- **Interfaces:** existing scalar/table actions plus mutation intent; group context navigation; component edit/verify/missing/restore/attribution; nested occurrence verify/add/delete; shared filtered next/previous review navigation.
- **Behavior:** scalar/table semantics and secondary source values are preserved. Group actions mutate one stable-ID branch, confirm primary values, derive the complete ancestor chain, retain arbitrary-depth context, and navigate from a pre-mutation full-order coordinate even when the active target becomes filtered or verified.
- **Dependencies:** Zustand, canonical model, field-group utilities, document tokens, review preferences.

## Extraction panel and group editor

- **Interfaces:** `ExtractionPanel`, `FieldGroupList`, `FieldGroupEditor`, `FieldGroupComponentItem`, backed by stable-ID branch selectors.
- **Behavior:** shows scalar fields as before; presents filtered group cards/occurrence overviews and one focused editor. Progress counts all descendant leaves independently of queue eligibility. Nested groups preserve context and expose guarded Add/Delete; both input surfaces share verify/navigation/link/missing/undo commands.
- **Dependencies:** document store, review preferences, canonical group selectors, design tokens.

## Document viewer and attribution UI

- **Interfaces:** `DocumentViewer`, `BboxOverlay`, `ValidationPopover`, token selection overlay.
- **Behavior:** scalar/table rendering remains intact; recursively flattened group leaves participate in mouse/keyboard bbox selection, focus, attached editing, and exact OCR-token re-attribution. Invalid coordinates are omitted and overlay derivation follows changed group branches.
- **Dependencies:** document store, canonical bboxes/tokens, field-group utilities, viewer preferences.

## Keyboard coordination

- **Interface:** framework-neutral `routeGroupKeyDown`, `useKeyboardShortcuts`, and input-local adapters.
- **Behavior:** one command mapping handles verify, occurrence verify, navigation, link, missing, undo, and Back in panel/popover/global contexts. Enter records a value mutation only when draft text changed, then advances from the leaf's stable position. Ctrl/Cmd+Enter remains owned by submission; handled input events dispatch once.
- **Dependencies:** document store and review page submit handler.

## Warning presentation

- **Interface:** canonical `ProjectionWarning[]` consumed by review-page banner and group badges.
- **Behavior:** concise, visible, keyboard-neutral, and non-blocking; normalization attaches nearest available group/occurrence/component provenance and warnings never disable submission.
- **Dependencies:** normalizer and review UI.

## UiPath recursive output transformer

- **Interface:** `toValidatedExtractionResult(rawSource, document, { casing })`.
- **Behavior:** clones the original bare result and uses casing-aware known-key patches for scalars, classic tables, and recursive groups. Collection state distinguishes absent/array/null/malformed; only explicit edits materialize invalid collections. Schema insertions preserve raw sibling order, additions use exact scoped prototypes, classic tables preserve legacy row/header/empty semantics, and all parent confirmation is derived from descendants.
- **Dependencies:** canonical model/provenance, UiPath known-key/data-source contract.

## Behavioral React test harness

- **Interface:** `src/test/renderReact.mjs` wrapping React Test Renderer `create`/`act` with accessibility-oriented queries and minimal ref mocks.
- **Behavior:** renders actual panel/viewer controls against store state and executes click/change/keyboard handlers; feature acceptance must not rely on source-regex assertions.
- **Dependencies:** `react-test-renderer@18.3.1`, React, Zustand, Node test runner.

## UiPath validation lifecycle store

- **Interfaces:** `activateUiPathTask`, `submitUiPathReview`, `resetUiPath`.
- **Behavior:** loads artifacts and canonical state, retains raw patch source/casing/packaging profile, submits transformed output before completing the Action task, preserves the input ZIP/plain profile and ZIP member name regardless of output extension, and does not treat projection warnings as submission failures.
- **Dependencies:** artifact transport, normalizer, output transformer, document store, Action Center runtime.
