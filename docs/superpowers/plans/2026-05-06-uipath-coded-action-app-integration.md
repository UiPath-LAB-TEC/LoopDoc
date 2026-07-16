# UiPath Coded Action App Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make LoopDoc run as a UiPath Action Center Coded Action App that receives `ContentValidationData`, loads DU artifacts, reviews them in LoopDoc, writes validated DU output, and completes the action.

**Architecture:** Keep the existing LoopDoc UI and local demo queue. Add a UiPath runtime path that bypasses the queue, downloads artifacts through the UiPath SDK bucket service, maps SDK DU results into canonical LoopDoc state, then patches the original DU result on submit.

**Tech Stack:** Next.js 14 static export, React, Zustand, `@uipath/uipath-typescript`, `fflate`, and a small LoopDoc host adapter for Action Center task APIs.

---

## Task 1: Add UiPath Action App Packaging

**Files:**
- Modify: `package.json`
- Modify: `next.config.mjs`
- Create: `action-schema.json`
- Create: `src/lib/uipath/publicAssets.ts`

- [x] Add `fflate` for zip artifact parsing and writing.
- [x] Add scripts: `export`, `uipath:pack`, `uipath:publish:action`, and `test`.
- [x] Configure Next static export for UiPath packaging.
- [x] Add `action-schema.json` with one input, `contentValidationData`, outputs `documentId`, `validatedExtractionResultsPath`, `reviewSummary`, `reviewStatus`, and outcome `Submit`.
- [x] Add public asset and route helpers and replace absolute `/demo/...` and `/pdf.worker.min.mjs` references with them.
- [x] Verify with `npm run build`.

## Task 2: Add UiPath Runtime And Artifact Loading

**Files:**
- Create: `src/lib/uipath/actionRuntime.ts`
- Create: `src/lib/uipath/contentValidationData.ts`
- Create: `src/lib/uipath/validationArtifacts.ts`
- Create: `src/store/useUiPathValidationStore.ts`

- [x] Wrap Action Center task APIs behind `loadActionTask()` and `completeActionTask()`.
- [x] Add runtime guards for SDK `DuFramework.ContentValidationData`.
- [x] Add bucket download/upload helpers using `@uipath/uipath-typescript/buckets`.
- [x] Parse artifacts as plain JSON or zipped JSON; preserve the first JSON filename from input zips for output when available.
- [x] Store CVD, original extraction result, document media URL, artifact metadata, read-only status, loading state, and submit errors in a dedicated Zustand store.
- [x] Verify with focused tests for CVD validation, signed URI fetch behavior, JSON artifact parsing, and zip artifact parsing.

## Task 3: Make The UiPath Adapter Bidirectional

**Files:**
- Modify/Split: `src/lib/adapters/uipath/index.ts`
- Create: `src/lib/adapters/uipath/sdkNormalize.ts`
- Create: `src/lib/adapters/uipath/toExtractionResult.ts`
- Test: `src/lib/adapters/uipath/*.test.mjs`

- [x] Keep legacy PascalCase demo JSON support.
- [x] Add SDK camelCase `DuFramework.ExtractionResult` detection and normalization.
- [x] Normalize fields, tables, confidence, notes, missing state, operator confirmation, and bboxes using UiPath token boxes `[y_top, x_left, width, height]`.
- [x] Preserve raw DU metadata outside canonical state so round-trip output does not drop references, OCR confidence, extractor payloads, taxonomy IDs, or business-rule results.
- [x] Add reverse mapping from canonical state back into a cloned SDK `ExtractionResult`.
- [x] For edited values, set `operatorConfirmed: true` and `dataSource: ManuallyChanged`.
- [x] For manually added values, set `dataSource: Manual` and omit source tokens.
- [x] For missing fields/cells, set `isMissing: true`, clear values, and mark operator-confirmed.
- [x] Verify legacy demo JSON still normalizes and SDK camelCase fixtures round-trip.

## Task 4: Wire UiPath Mode Into The App

**Files:**
- Modify: `src/app/page.tsx`
- Modify: `src/app/review/page.tsx`
- Modify: `src/store/useDocumentStore.ts`

- [x] On app load, detect Action Center runtime.
- [x] If Action Center runtime is present, load `contentValidationData`, download artifacts, normalize the automatic extraction result, set document/media state, and route to review.
- [x] If Action Center runtime is absent, preserve the existing local upload/demo queue.
- [x] In review mode, hide queue navigation when running as a UiPath action.
- [x] Respect read-only mode by disabling edits and submit.
- [x] On submit in UiPath mode, build validated DU output, upload to `validatedExtractionResultsPath`, then complete the action with the `Submit` outcome and output summary.
- [x] Verify local queue behavior is unchanged.

## Task 5: Validation And Packaging

**Files:**
- Add focused tests next to changed modules.
- No broad UI redesign.

- [x] Test action runtime with mocked `getTask`, `setTaskData`, and `completeTask`.
- [x] Test submit failure leaves the document open and surfaces an error.
- [x] Test successful submit uploads the validated artifact before completing the task.
- [x] Run `npm run test`.
- [x] Run `npm run build`.
- [x] Run `npm run uipath:pack` when the `uip` coded app tool is available.
- [ ] Smoke test in Action Center with a real UiPath-generated `ContentValidationData` sample.

## Assumptions

- Production path is a UiPath Coded Action App embedded in Action Center.
- The UiPath workflow or agent creates and passes `ContentValidationData`.
- LoopDoc writes validated DU results to `validatedExtractionResultsPath`; it does not call a high-level DU validation service because the installed SDK currently exposes DU types but not a DU validation service client.
- First version has one outcome: `Submit`.
- Existing dirty worktree changes are preserved and not reverted.
- Manual attribution editing is out of scope for this pass; existing references are preserved, new manual values have no source tokens.
- `@uipath/coded-action-app` and `@uipath/uipath-ts-coded-action-apps` are not available from npm in this environment, so the host API is isolated behind `src/lib/uipath/actionRuntime.ts`.

## References

- SDK shortcomings and workaround notes: `docs/uipath-sdk-shortcomings.md`
- UiPath TypeScript SDK: https://uipath.github.io/uipath-typescript/
- Coded Action Apps: https://uipath.github.io/uipath-typescript/coded-action-apps/getting-started/
- DU validation service: https://docs.uipath.com/document-understanding/automation-cloud/latest/api-guide/use-the-validation-service
- `ContentValidationData`: https://docs.uipath.com/activities/other/latest/document-understanding/contentvalidationdata-class
