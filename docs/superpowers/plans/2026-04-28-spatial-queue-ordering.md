# Spatial Queue Ordering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sort the review queue and ExtractionPanel field list by document reading order (page → y → x), behind a persisted boolean toggle defaulting to `true`.

**Architecture:** A shared `spatialFieldOrder` helper sorts `CanonicalField[]` by first bbox position; `buildReviewQueue` and `activeTargetOrder` in `useDocumentStore` both call it so queue position and order-lookup stay in sync; `ExtractionPanel.visibleFields` calls the same helper so the panel list matches Tab navigation order. The toggle lives in `useReviewPreferencesStore` and is surfaced in `SettingsPanel`.

**Tech Stack:** TypeScript, Zustand, React (Next.js 14). No test runner — verify via `npm run build` and manual smoke test.

---

### Task 1: Add `spatialQueueOrder` preference

**Files:**
- Modify: `src/store/useReviewPreferencesStore.ts`

- [ ] **Step 1: Add the field and setter to the store interface and implementation**

In `src/store/useReviewPreferencesStore.ts`, add `spatialQueueOrder` to the interface and the `create` call:

```typescript
// In the interface (after autoConfirmPassedRuleValues line):
spatialQueueOrder: boolean;
setSpatialQueueOrder(enabled: boolean): void;
```

In the initial state object (after `autoConfirmPassedRuleValues: true,`):
```typescript
spatialQueueOrder: true,
```

In the actions (after `setAutoConfirmPassedRuleValues` implementation):
```typescript
setSpatialQueueOrder(enabled) {
  set({ spatialQueueOrder: enabled });
},
```

- [ ] **Step 2: Verify build passes**

```bash
npm run build
```
Expected: compiles without type errors.

- [ ] **Step 3: Commit**

```bash
git add src/store/useReviewPreferencesStore.ts
git commit -m "feat: add spatialQueueOrder preference"
```

---

### Task 2: Add `spatialFieldOrder` helper and wire into `buildReviewQueue` + `activeTargetOrder`

**Files:**
- Modify: `src/store/useDocumentStore.ts`

- [ ] **Step 1: Add the `spatialFieldOrder` helper function**

Add this function immediately before `buildReviewQueue` in `src/store/useDocumentStore.ts` (around line 305):

```typescript
/**
 * Returns fields sorted by document reading order (page → y → x).
 * Fields with no bboxes sort after all positioned fields, preserving schema order among them.
 */
function spatialFieldOrder(fields: CanonicalField[]): CanonicalField[] {
  return [...fields].sort((a, b) => {
    const aBbox = a.bboxes[0];
    const bBbox = b.bboxes[0];
    if (!aBbox && !bBbox) return 0;
    if (!aBbox) return 1;
    if (!bBbox) return -1;
    if (aBbox.page !== bBbox.page) return aBbox.page - bBbox.page;
    if (aBbox.y !== bBbox.y) return aBbox.y - bBbox.y;
    return aBbox.x - bBbox.x;
  });
}
```

You will also need to import `CanonicalField` — it is already imported at the top of the file via `import type { ... CanonicalField ... } from '@/types/canonical'`. Confirm `CanonicalField` is in that import; if not, add it.

- [ ] **Step 2: Update `buildReviewQueue` to use the helper when spatial ordering is on**

Replace the existing `document.fields.forEach` loop in `buildReviewQueue` (lines ~315–319) with:

```typescript
const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
const orderedFields = spatialOrder ? spatialFieldOrder(document.fields) : document.fields;

orderedFields.forEach((field, index) => {
  if (!field.verified) {
    targets.push({ kind: 'field', fieldId: field.id, order: ruleCount + index });
  }
});
```

- [ ] **Step 3: Update `activeTargetOrder` to use the same sorted field array**

Replace the `activeFieldId` branch in `activeTargetOrder` (lines ~355–358):

```typescript
if (activeFieldId) {
  const spatialOrder = useReviewPreferencesStore.getState().spatialQueueOrder;
  const orderedFields = spatialOrder ? spatialFieldOrder(document.fields) : document.fields;
  const fieldIndex = orderedFields.findIndex((field) => field.id === activeFieldId);
  return fieldIndex >= 0 ? ruleCount + fieldIndex : null;
}
```

- [ ] **Step 4: Verify build passes**

```bash
npm run build
```
Expected: compiles without type errors.

- [ ] **Step 5: Commit**

```bash
git add src/store/useDocumentStore.ts
git commit -m "feat: sort review queue fields by spatial position"
```

---

### Task 3: Sort `visibleFields` in `ExtractionPanel`

**Files:**
- Modify: `src/components/panel/ExtractionPanel.tsx`

- [ ] **Step 1: Import the preference and add a sort utility**

At the top of `ExtractionPanel.tsx`, the `useReviewPreferencesStore` import is already present. Add `spatialQueueOrder` to the destructured store reads (after the existing `thresholds` line):

```typescript
const spatialQueueOrder = useReviewPreferencesStore((s) => s.spatialQueueOrder);
```

- [ ] **Step 2: Add an inline sort helper**

Add this small helper at module scope (outside the component, near the top of the file after the imports):

```typescript
import type { CanonicalField } from '@/types/canonical';

function sortFieldsSpatially(fields: CanonicalField[]): CanonicalField[] {
  return [...fields].sort((a, b) => {
    const aBbox = a.bboxes[0];
    const bBbox = b.bboxes[0];
    if (!aBbox && !bBbox) return 0;
    if (!aBbox) return 1;
    if (!bBbox) return -1;
    if (aBbox.page !== bBbox.page) return aBbox.page - bBbox.page;
    if (aBbox.y !== bBbox.y) return aBbox.y - bBbox.y;
    return aBbox.x - bBbox.x;
  });
}
```

> Note: This duplicates the sort logic from `useDocumentStore.ts`. The duplication is intentional — `ExtractionPanel` is a React component that cannot import pure functions from a Zustand store module without pulling in all store side-effects. Three lines of sort logic does not warrant a shared utility file.

- [ ] **Step 3: Apply the sort in `visibleFields`**

Replace the existing `visibleFields` memo:

```typescript
const visibleFields = useMemo(() => {
  if (!document) return [];
  const base = showOnlyLowConfidence
    ? document.fields.filter(
        (f) => !f.verified && (f.isMissing || confidenceLevel(f.confidence, thresholds) !== 'high')
      )
    : document.fields;
  return spatialQueueOrder ? sortFieldsSpatially(base) : base;
}, [document, showOnlyLowConfidence, confidenceThreshold, thresholds, spatialQueueOrder]);
```

- [ ] **Step 4: Verify build passes**

```bash
npm run build
```
Expected: compiles without type errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/panel/ExtractionPanel.tsx
git commit -m "feat: sort extraction panel fields spatially"
```

---

### Task 4: Add toggle to SettingsPanel

**Files:**
- Modify: `src/components/settings/SettingsPanel.tsx`

- [ ] **Step 1: Read the `spatialQueueOrder` preference in `SettingsPanel`**

Add these two lines to the existing store reads near the top of `SettingsPanel` (after `setAutoConfirmPassedRuleValues`):

```typescript
const spatialQueueOrder = useReviewPreferencesStore((s) => s.spatialQueueOrder);
const setSpatialQueueOrder = useReviewPreferencesStore((s) => s.setSpatialQueueOrder);
```

- [ ] **Step 2: Add the checkbox below the "Auto-confirm" checkbox**

In the "Business Rules" `<section>` (around line 262), add a second `<label>` block immediately after the closing `</label>` of the auto-confirm checkbox:

```tsx
<label className="flex items-start gap-3 rounded-[var(--workspace-radius-md)] border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] p-3 text-xs text-[var(--workspace-text-secondary)]">
  <input
    type="checkbox"
    checked={spatialQueueOrder}
    onChange={(e) => setSpatialQueueOrder(e.target.checked)}
    className="mt-0.5 h-4 w-4 rounded border-[color:var(--workspace-input-border)] bg-[var(--workspace-input-bg)] accent-[var(--workspace-accent)]"
  />
  <span className="space-y-1">
    <span className="block font-medium text-[var(--workspace-text)]">
      Spatial field ordering
    </span>
    <span className="block text-[11px] leading-4 text-[var(--workspace-text-muted)]">
      Sort fields by position in document (top-to-bottom, left-to-right).
    </span>
  </span>
</label>
```

- [ ] **Step 3: Verify build passes**

```bash
npm run build
```
Expected: compiles without type errors.

- [ ] **Step 4: Smoke test**

Start the dev server and open a document with multiple fields:

```bash
npm run dev
```

1. Open Preferences (gear icon) — "Spatial field ordering" checkbox should appear, checked by default.
2. Load a demo document. Tab through fields in the ExtractionPanel — field order should follow reading order top-to-bottom.
3. Uncheck "Spatial field ordering" in Preferences — field order reverts to schema order, Tab navigation matches.
4. Reload the page — the preference persists.

- [ ] **Step 5: Commit**

```bash
git add src/components/settings/SettingsPanel.tsx
git commit -m "feat: add spatial field ordering toggle to settings panel"
```
