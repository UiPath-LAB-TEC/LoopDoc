# DOM Word Selection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a hidden document-wide OCR token layer from UiPath `DocumentObjectModelPath` so reviewers can drag across document words and press `L` to link the selected words to the active field or table cell.

**Architecture:** Keep OCR word tokens in Zustand UI state, separate from `CanonicalDocument`, so they are not exported or submitted. Normalize UiPath DOM pages, sections, word groups, and words into `DocumentToken[]`; render an invisible viewer overlay for drag selection; apply selected token text and bboxes through store attribution actions.

**Tech Stack:** Next.js 14, React, TypeScript, Zustand, SVG overlays, `@uipath/uipath-typescript/document-understanding`.

---

## File Structure

- Create: `src/lib/documentTokens.ts` for DOM token normalization, hit testing, selected-token lookup, and text assembly.
- Create: `src/lib/documentTokens.test.mjs` for DOM normalization, selection, and text assembly tests.
- Create: `src/components/viewer/TokenSelectionOverlay.tsx` for invisible drag selection and selected-token bbox rendering.
- Create: `src/hooks/useKeyboardShortcuts.test.mjs` for shortcut source coverage.
- Modify: `src/types/canonical.ts` to add `DocumentToken` and `DocumentTokenSelection`.
- Modify: `src/store/useDocumentStore.ts` to store UI-only OCR tokens and apply token attribution to fields/cells.
- Modify: `src/store/useDocumentStore.test.mjs` to test attribution mutations.
- Modify: `src/store/useUiPathValidationStore.ts` to load tokens from `artifacts.documentObjectModel`.
- Modify: `src/store/useUiPathValidationStore.test.mjs` to assert token loading is wired.
- Modify: `src/components/viewer/DocumentViewer.tsx` to mount the token overlay and show a no-active-target hint.
- Modify: `src/components/viewer/DocumentViewer.test.mjs` to assert viewer wiring.
- Modify: `src/hooks/useKeyboardShortcuts.ts` to support `L` linking and token-first `Esc` clearing.

## Task 1: Add Canonical OCR Token Types

**Files:**
- Modify: `src/types/canonical.ts`

- [x] **Step 1: Add `DocumentToken`**

Add a UI-only token type with:

```typescript
export interface DocumentToken {
  id: string;
  page: number;
  text: string;
  bbox: NormalizedBBox;
  indexInText: number;
  visualLineNumber?: number;
  ocrConfidence?: number;
}
```

- [x] **Step 2: Add `DocumentTokenSelection`**

Add selection state:

```typescript
export interface DocumentTokenSelection {
  tokenIds: string[];
  page: number | null;
}
```

## Task 2: Normalize UiPath DOM Words

**Files:**
- Create: `src/lib/documentTokens.ts`
- Create: `src/lib/documentTokens.test.mjs`

- [x] **Step 1: Write DOM normalization tests**

Cover PascalCase zipped JSON shape, SDK/camelCase `DocumentEntity`, invalid page sizes, invalid boxes, UiPath DOM page sizes stored as `[x, y, width, height]`, and UiPath coordinate normalization:

```typescript
x = box[1] / pageWidth;
y = box[0] / pageHeight;
w = box[2] / pageWidth;
h = box[3] / pageHeight;
```

- [x] **Step 2: Implement `normalizeDocumentTokens`**

Flatten:

```text
pages -> sections -> wordGroups -> words
```

Drop empty text, invalid boxes, and pages without usable size. Accept both camelCase SDK keys and PascalCase artifact keys.

- [x] **Step 3: Add selection helper tests**

Cover current-page intersection hit testing and selected text assembly across visual lines.

- [x] **Step 4: Implement selection helpers**

Add:

```typescript
selectTokensInRect(tokens, currentPage, rect);
assembleTokenSelectionText(tokens);
selectedTokensById(tokens, tokenIds);
```

Text ordering sorts by page, `visualLineNumber`, `y`, then `x`; same visual line joins with spaces, multiple visual lines join with `\n`.

Follow-up correction: when tokens share the same `visualLineNumber`, order them left-to-right by `x` before considering small `y` differences, because OCR boxes on one visual line can have vertical jitter.

## Task 3: Add Store Token State And Attribution Actions

**Files:**
- Modify: `src/store/useDocumentStore.ts`
- Modify: `src/store/useDocumentStore.test.mjs`

- [x] **Step 1: Add OCR token state**

Add:

```typescript
documentTokens: DocumentToken[];
tokenSelection: DocumentTokenSelection;
```

Reset both on document load, task-state load, and full store reset.

- [x] **Step 2: Add token actions**

Add:

```typescript
loadDocumentTokens(tokens);
setTokenSelection(selection);
clearTokenSelection();
```

- [x] **Step 3: Add attribution actions**

Add:

```typescript
updateFieldAttribution(fieldId, value, bboxes);
updateTableCellAttribution(tableId, rowIndex, colIndex, value, bboxes);
applyTokenSelectionToActiveTarget();
```

For successful linking, replace `value`, `displayValue`, and `bboxes`; set `confidence` to `1`; set `verified` to `false`; set `isMissing` to `false`; clear `autoVerifiedByBusinessRule` and `autoVerifiedRuleIds`; increment `focusRequestId`; clear token selection.

- [x] **Step 4: Test store behavior**

Verify field linking, table-cell linking, and no-active-target behavior. No-active-target must leave the document unchanged and keep the token selection.

## Task 4: Load Tokens From UiPath Artifacts

**Files:**
- Modify: `src/store/useUiPathValidationStore.ts`
- Modify: `src/store/useUiPathValidationStore.test.mjs`

- [x] **Step 1: Normalize DOM after canonical document load**

After `loadCanonicalDocument(...)`, run:

```typescript
useDocumentStore
  .getState()
  .loadDocumentTokens(normalizeDocumentTokens(artifacts.documentObjectModel));
```

- [x] **Step 2: Preserve local/demo behavior**

Leave `loadJson`, `loadCanonicalDocument`, and `loadFromTaskState` resetting tokens to an empty selection unless the UiPath runtime explicitly loads DOM tokens.

## Task 5: Add Viewer Drag Selection

**Files:**
- Create: `src/components/viewer/TokenSelectionOverlay.tsx`
- Modify: `src/components/viewer/DocumentViewer.tsx`
- Modify: `src/components/viewer/DocumentViewer.test.mjs`

- [x] **Step 1: Create invisible overlay**

Render an SVG with `viewBox="0 0 1 1"` over the current page. It must receive pointer events across the page, convert pointer coordinates to normalized document coordinates, and update token selection as the drag rectangle changes.

- [x] **Step 2: Render only selected token boxes**

Keep tokens hidden by default. Render selected token boxes with a subtle active-selection fill and stroke.

- [x] **Step 3: Mount below extraction overlays**

Render `TokenSelectionOverlay` before `BboxOverlay` and `ValidationPopover` so extraction overlays remain visually dominant.

- [x] **Step 4: Add no-target hint**

If tokens are selected and no field/cell is active, show a small viewer hint: `Select a field or cell before linking`.

## Task 6: Add Keyboard Behavior

**Files:**
- Modify: `src/hooks/useKeyboardShortcuts.ts`
- Create: `src/hooks/useKeyboardShortcuts.test.mjs`
- Modify: `src/components/viewer/DocumentViewer.tsx`

- [x] **Step 1: Add `L` link shortcut**

When not typing and token selection is non-empty, pressing `L` applies the token selection to the active field or table cell.

- [x] **Step 2: Add token-first `Esc` behavior**

When `Esc` is pressed, clear token selection first. If there is no token selection, preserve the existing active review item clearing behavior.

- [x] **Step 3: Update keyboard legend**

Add `L` as `Link selected words`.

## Task 7: Verification

**Files:**
- Add and run focused tests next to changed modules.
- Run full repository verification.

- [x] **Step 1: Run focused tests**

```bash
node --test src/lib/documentTokens.test.mjs src/store/useDocumentStore.test.mjs src/store/useUiPathValidationStore.test.mjs src/hooks/useKeyboardShortcuts.test.mjs src/components/viewer/DocumentViewer.test.mjs
```

Expected: all focused tests pass.

- [x] **Step 2: Run full test suite**

```bash
npm test
```

Expected: 78 tests pass.

- [x] **Step 3: Run production build**

```bash
npm run build
```

Expected: Next.js compiles, type-checks, generates static pages, and prepares Coded Action App metadata.

## Assumptions

- "Missing field" means an existing extracted field or table cell marked missing, not creating new schema fields.
- First implementation assigns only to the active field or active table cell.
- Token bboxes stay hidden except during active drag selection or after words are selected.
- OCR tokens are UI-only state and are not part of submitted or exported canonical output.
- No parsing is added; selected text is used for both `value` and `displayValue`.

## Verification Record

- `node --test src/lib/documentTokens.test.mjs src/store/useDocumentStore.test.mjs src/store/useUiPathValidationStore.test.mjs src/hooks/useKeyboardShortcuts.test.mjs src/components/viewer/DocumentViewer.test.mjs`: passed.
- `npm test`: passed, 80 tests.
- `npm run build`: passed.
