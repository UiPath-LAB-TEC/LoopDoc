# UiPath SDK Shortcomings And LoopDoc Workarounds

Last updated: 2026-05-06

This document captures the current gaps encountered while integrating LoopDoc as a UiPath Document Understanding HITL interface. These are implementation notes, not permanent design preferences. Revisit this file as the UiPath TypeScript SDK and Coded Action App runtime mature.

## Environment Observed

- Installed SDK: `@uipath/uipath-typescript@1.3.6`
- App target: UiPath Action Center Coded Action App
- LoopDoc integration entry points:
  - `src/lib/uipath/actionRuntime.ts`
  - `src/lib/uipath/contentValidationData.ts`
  - `src/lib/uipath/validationArtifacts.ts`
  - `src/store/useUiPathValidationStore.ts`
  - `src/lib/adapters/uipath/sdkNormalize.ts`
  - `src/lib/adapters/uipath/toExtractionResult.ts`

## Shortcomings

### 1. Coded Action App Runtime Package Is Not Available

The public docs reference a coded action runtime package, and older UiPath guidance references `@uipath/uipath-ts-coded-action-apps`, but both package names returned npm `404` in this environment:

- `@uipath/coded-action-app`
- `@uipath/uipath-ts-coded-action-apps`

**Impact:** LoopDoc cannot import an official `getTask`, `setTaskData`, `completeTask`, `isReadOnly`, or theme API.

**Workaround:** `src/lib/uipath/actionRuntime.ts` isolates a small host bridge that looks for browser globals:

- `window.__LOOPDOC_ACTION_HOST__`
- `window.UiPathCodedActionApp`
- `window.uipathCodedActionApp`
- `window.__LOOPDOC_ACTION_TASK__`

The rest of LoopDoc calls only `loadActionTask()` and `completeActionTask()`, so replacing this with an official package should be localized.

**Retire when:** UiPath publishes a stable coded action host package with documented task IO methods. Replace `actionRuntime.ts` internals without changing store/UI callers.

### 2. Document Understanding SDK Currently Exposes Types But No Validation Service Client

`@uipath/uipath-typescript/document-understanding` exposes `DuFramework` types and enums such as `ContentValidationData`, `ExtractionResult`, `ResultsDataPoint`, and validation request/response shapes. It does not expose a high-level service class for loading validation artifacts, starting/finishing validation, or writing validated extraction results.

**Impact:** LoopDoc must manually load bucket artifacts and write output to `validatedExtractionResultsPath`.

**Workaround:** `src/lib/uipath/validationArtifacts.ts` uses:

- `@uipath/uipath-typescript/core` for SDK initialization
- `@uipath/uipath-typescript/buckets` for signed read URIs and uploads
- local artifact parsing/writing helpers for DU validation artifacts

**Retire when:** UiPath provides a first-class Document Understanding validation/artifacts client. Replace bucket-level artifact IO with SDK methods and keep LoopDoc canonical mapping unchanged.

### 3. Validation Artifact File Shape Is Not Strongly Typed

`ContentValidationData` gives paths such as `automaticExtractionResultsPath`, `taxonomyPath`, `documentObjectModelPath`, and `validatedExtractionResultsPath`, but the SDK does not provide typed helpers for:

- whether each artifact is plain JSON or zip
- which JSON filename inside a zip should be read or written
- whether the extraction result is wrapped as `{ extractionResult }` or stored directly
- the exact expected output artifact wrapper for `validatedExtractionResultsPath`

**Impact:** Hardcoding one artifact shape would be brittle across UiPath versions and activities.

**Workaround:** `validationArtifacts.ts`:

- detects zip files by bytes
- reads the first JSON member in a zip
- accepts both direct extraction results and `{ extractionResult }` wrappers
- preserves the input JSON filename when writing zipped output
- writes plain JSON when the template was plain JSON
- writes zip output when the output path ends in `.zip`

**Retire when:** UiPath publishes a typed artifact reader/writer or formal artifact schema. Replace heuristic parsing with the official parser and add fixture tests from real UiPath samples.

### 4. SDK Uses CamelCase DU Types While Existing Demo Data Uses PascalCase

The installed SDK types use camelCase fields such as `resultsDocument`, `fieldId`, `values`, `reference.tokens`, `pageWidth`, and `boxes`. LoopDoc’s existing UiPath demo adapter expected PascalCase JSON such as `ResultsDocument`, `FieldId`, `Values`, `Reference.Tokens`, `PageWidth`, and `Boxes`.

**Impact:** A single adapter implementation cannot safely assume one casing without breaking either local demos or SDK-sourced payloads.

**Workaround:** The adapter now has two paths:

- existing PascalCase handling remains in `src/lib/adapters/uipath/index.ts`
- SDK camelCase handling lives in `src/lib/adapters/uipath/sdkNormalize.ts`

**Retire when:** Local demo fixtures move to SDK-style payloads or UiPath provides an official normalized DU JSON format. Until then, keep both paths.

### 5. Round-Trip Validation Output Requires Manual Patching

LoopDoc’s canonical model intentionally stores normalized review state, not every UiPath DU field. UiPath output must preserve metadata such as references, OCR confidence, extractor payloads, taxonomy IDs, and business rule results.

**Impact:** Exporting LoopDoc’s existing `buildValidatedOutput()` is not sufficient for UiPath DU continuation.

**Workaround:** `src/lib/adapters/uipath/toExtractionResult.ts` clones the original SDK `ExtractionResult` and patches only reviewed fields/tables:

- edited values use `ResultsDataSource.ManuallyChanged`
- manually added values use `ResultsDataSource.Manual`
- missing values clear `values` and set `isMissing`
- existing references/tokens are preserved when source cells/fields exist
- table headers and column metadata are preserved where available

**Retire when:** UiPath exposes a canonical "apply reviewer edits" helper or a validated result builder. Replace the manual patcher and keep canonical state as LoopDoc’s UI model.

### 6. Action Read-Only State Has No Official Runtime API Here

Because the coded action host package is unavailable, there is no official imported `isReadOnly()` API in this project.

**Impact:** LoopDoc still needs to prevent edits when an Action Center task is already read-only or completed.

**Workaround:** `actionRuntime.ts` checks common task fields and optional host methods. `src/lib/uipath/readOnly.ts` stores a process-local read-only flag. `useDocumentStore` mutation methods call `canMutateReviewState()` before applying review edits.

**Retire when:** Official host runtime exposes read-only state. Wire that value directly into `useUiPathValidationStore` and remove the global fallback if unnecessary.

### 7. Packaging Requires UiPath Credentials Even For Local Pack

`uip codedapp pack out -n loopdoc -v 0.1.0` currently fails without:

- `UIPATH_ORG_ID`
- `UIPATH_TENANT_ID`
- `UIPATH_ACCESS_TOKEN`

**Impact:** Build verification can complete locally, but producing the `.nupkg` requires a logged-in/credentialed UiPath CLI environment.

**Workaround:** The repo has `npm run uipath:pack`, but CI/local developers must provide those environment variables before expecting a package artifact.

**Retire when:** UiPath CLI supports offline/local package creation without cloud credentials, or the project adds a documented authenticated packaging job.

### 8. UiPath Packager Rejects Absolute Asset Paths

Next.js static export emits absolute `/_next/...` paths by default. The UiPath coded app packager warns about absolute asset paths.

**Impact:** A default Next static export is not directly packager-friendly.

**Workaround:** `next.config.mjs` sets:

```js
output: 'export',
assetPrefix: './',
images: {
  unoptimized: true,
}
```

Public assets are resolved through `src/lib/uipath/publicAssets.ts`, and the favicon is relative in `src/app/layout.tsx`.

**Retire when:** If LoopDoc migrates to Vite for coded apps, replace this with Vite `base: './'`. If Next gains a cleaner UiPath-compatible export mode, simplify the helper.

### 9. No Official Mapping Between ContentValidationData And Viewer Media

`ContentValidationData.encodedDocumentPath` gives a bucket path, but there is no SDK helper that returns a viewer-ready document URL/blob plus media type.

**Impact:** LoopDoc has to infer whether the document is PDF or image from the path extension.

**Workaround:** `validationArtifacts.ts` downloads the blob and infers:

- `.pdf` as `pdf`
- common image extensions as `image`
- otherwise no viewer media type

**Retire when:** UiPath exposes media metadata or a viewer-ready document artifact helper.

## Open Questions For UiPath

- What is the stable npm package name for Coded Action App host APIs?
- What exact browser object, if any, is guaranteed inside Action Center if no package is used?
- Is `ContentValidationData.validatedExtractionResultsPath` expected to contain a raw `ExtractionResult`, a wrapper object, or a zip with a specific filename?
- Are automatic extraction artifacts always zip files in production, or can they be plain JSON?
- Can action apps receive an already-authenticated SDK instance or task-scoped token instead of initializing OAuth from meta tags?
- Will Document Understanding get a first-class TypeScript service client for validation artifact load/submit?

## Migration Checklist When SDK Matures

- Replace `src/lib/uipath/actionRuntime.ts` host probing with the official coded action package.
- Replace bucket-level artifact download/upload in `validationArtifacts.ts` with official DU validation artifact methods.
- Replace zip/plain JSON heuristics with official artifact schema handling.
- Replace `toValidatedExtractionResult.ts` if UiPath provides an official validated result builder.
- Remove `src/lib/uipath/readOnly.ts` if official task state can be subscribed to directly.
- Keep existing tests as migration guards, then add real UiPath fixture tests for production artifact samples.
