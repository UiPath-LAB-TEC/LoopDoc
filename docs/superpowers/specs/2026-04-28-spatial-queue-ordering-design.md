# Spatial Queue Ordering

**Date:** 2026-04-28  
**Status:** Approved  
**Scope:** Option A — spatial ordering only, no pre-pan lookahead

## Problem

`buildReviewQueue` assigns field order by schema index (arbitrary), so Tab navigation jumps spatially as the viewer pans. Fields in the ExtractionPanel list are also unsorted relative to their document position.

## Goal

Sort the review queue and the panel field list by document reading order (page → y → x), reducing average pan distance during keyboard navigation. Behind a persisted boolean toggle, default on.

## Design

### 1. Preference

Add `spatialQueueOrder: boolean` to `useReviewPreferencesStore` (persisted via `zustand/middleware/persist`, default `true`) with a `setSpatialQueueOrder(enabled: boolean)` setter.

### 2. `buildReviewQueue` sort (useDocumentStore.ts)

After collecting `ReviewFieldTarget` entries, conditionally sort them before assigning `order` values:

- **When enabled:** sort by `bbox.page → bbox.y → bbox.x` using `field.bboxes[0]`. Fields with no bboxes sort after all positioned fields (stable, preserving schema order among no-bbox fields).
- **When disabled:** existing schema-index order (no change).

Business rules and table cells are not spatially sorted — rules have no position; table cells already iterate row/column.

### 3. `activeTargetOrder` (useDocumentStore.ts)

This function maps `activeFieldId` back to a queue position to find next/prev. It currently uses `document.fields.findIndex(...)` which gives schema index. When spatial ordering is on, it must use the spatially-sorted field array's index instead — otherwise next/prev navigation breaks.

Fix: extract a `sortedFields(document, enabled)` helper that returns either the spatially sorted or schema-ordered array, and use it in both `buildReviewQueue` and `activeTargetOrder`.

### 4. `ExtractionPanel.visibleFields` (ExtractionPanel.tsx)

The `visibleFields` memo filters `document.fields`. When spatial ordering is on, sort the result by the same `page → y → x` key before returning. This keeps the visible list order consistent with Tab navigation order.

### 5. Settings UI (SettingsPanel.tsx)

Add a checkbox row beneath "Auto-confirm passed rule values" (same visual pattern):

- **Label:** Spatial field ordering  
- **Subtext:** Sort fields by position in document (top-to-bottom, left-to-right).

## Edge Cases

| Case | Handling |
|---|---|
| Field with no bboxes | Sorts after all positioned fields; schema order preserved among no-bbox fields |
| Multi-bbox field | Use `bboxes[0]` as sort key |
| Multi-page document | `bbox.page` is primary sort key; fields never jump across pages |

## Out of Scope

Pre-pan lookahead (Option B) — deferred to a future iteration.
