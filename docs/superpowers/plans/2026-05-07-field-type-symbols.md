# UiPath Field Type Symbols Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preserve UiPath Document Understanding field types and render type-specific symbols in field rows and table column headers.

**Architecture:** Expand the canonical field type union, map SDK `DuFramework.FieldType` values into it during UiPath normalization, enrich from taxonomy when available, and centralize display metadata in one small helper plus a shared icon badge. UI components consume that badge without changing review behavior.

**Tech Stack:** Next.js App Router, TypeScript, React, Tailwind CSS, Node `node:test`.

---

### Task 1: Preserve UiPath Field Types

**Files:**
- Modify: `src/types/canonical.ts`
- Modify: `src/lib/adapters/uipath/sdkNormalize.ts`
- Modify: `src/lib/adapters/uipath/index.ts`
- Modify: `src/store/useUiPathValidationStore.ts`
- Test: `src/lib/adapters/uipath/sdkNormalize.test.mjs`
- Test: `src/store/useUiPathValidationStore.test.mjs`

- [ ] **Step 1: Write the failing tests**

Add tests to `src/lib/adapters/uipath/sdkNormalize.test.mjs`:

```js
test('SDK UiPath normalizer preserves supported UiPath field types', () => {
  const source = readFileSync(new URL('./sdkNormalize.ts', import.meta.url), 'utf8');
  const canonicalSource = readFileSync(new URL('../../../types/canonical.ts', import.meta.url), 'utf8');

  assert.match(canonicalSource, /'address'/);
  assert.match(canonicalSource, /'keyword'/);
  assert.match(canonicalSource, /'set'/);
  assert.match(canonicalSource, /'monetaryQuantity'/);
  assert.match(source, /case 'address':\s*return 'address';/);
  assert.match(source, /case 'keyword':\s*return 'keyword';/);
  assert.match(source, /case 'set':\s*return 'set';/);
  assert.match(source, /case 'monetaryquantity':\s*return 'monetaryQuantity';/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/lib/adapters/uipath/sdkNormalize.test.mjs`

Expected: FAIL because canonical `FieldType` and `mapFieldType()` do not yet include the new UiPath types.

- [ ] **Step 3: Write minimal implementation**

Change `src/types/canonical.ts`:

```ts
export type FieldType =
  | 'text'
  | 'date'
  | 'number'
  | 'boolean'
  | 'table'
  | 'name'
  | 'address'
  | 'keyword'
  | 'set'
  | 'internal'
  | 'fieldGroup'
  | 'monetaryQuantity'
  | 'unknown';
```

Change `mapFieldType()` in `src/lib/adapters/uipath/sdkNormalize.ts` and `src/lib/adapters/uipath/index.ts`:

```ts
function mapFieldType(uiType: unknown): FieldType {
  switch (String(uiType ?? '').toLowerCase()) {
    case 'boolean':
      return 'boolean';
    case 'date':
      return 'date';
    case 'number':
      return 'number';
    case 'table':
      return 'table';
    case 'text':
      return 'text';
    case 'name':
      return 'name';
    case 'address':
      return 'address';
    case 'keyword':
      return 'keyword';
    case 'set':
      return 'set';
    case 'internal':
      return 'internal';
    case 'fieldgroup':
      return 'fieldGroup';
    case 'monetaryquantity':
      return 'monetaryQuantity';
    default:
      return 'unknown';
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test src/lib/adapters/uipath/sdkNormalize.test.mjs`

Expected: PASS.

### Task 2: Add Shared Field Type Symbol Helper

**Files:**
- Create: `src/lib/fieldTypeSymbols.ts`
- Create: `src/components/common/FieldTypeBadge.tsx`
- Test: `src/lib/fieldTypeSymbols.test.mjs`
- Test: `src/components/common/FieldTypeBadge.test.mjs`

- [ ] **Step 1: Write the failing test**

Create `src/lib/fieldTypeSymbols.test.mjs`:

```js
import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

function loadFieldTypeSymbolsModule() {
  return loadTsModule(new URL('./fieldTypeSymbols.ts', import.meta.url));
}

test('returns compact symbols for UiPath field types', () => {
  const { fieldTypeSymbol } = loadFieldTypeSymbolsModule();

  assert.equal(fieldTypeSymbol('text'), 'Aa');
  assert.equal(fieldTypeSymbol('name'), 'Nm');
  assert.equal(fieldTypeSymbol('address'), 'Ad');
  assert.equal(fieldTypeSymbol('keyword'), 'Kw');
  assert.equal(fieldTypeSymbol('set'), 'Set');
  assert.equal(fieldTypeSymbol('number'), '01');
  assert.equal(fieldTypeSymbol('monetaryQuantity'), '$');
  assert.equal(fieldTypeSymbol('date'), 'Dt');
  assert.equal(fieldTypeSymbol('boolean'), 'Yn');
  assert.equal(fieldTypeSymbol('unknown'), '?');
});

test('returns readable labels for field type badges', () => {
  const { fieldTypeLabel } = loadFieldTypeSymbolsModule();

  assert.equal(fieldTypeLabel('monetaryQuantity'), 'Monetary quantity');
  assert.equal(fieldTypeLabel('fieldGroup'), 'Field group');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/lib/fieldTypeSymbols.test.mjs`

Expected: FAIL because `src/lib/fieldTypeSymbols.ts` does not exist.

- [ ] **Step 3: Write minimal implementation**

Create `src/lib/fieldTypeSymbols.ts`:

```ts
import type { FieldType } from '@/types/canonical';

const FIELD_TYPE_SYMBOLS: Record<FieldType, string> = {
  text: 'Aa',
  name: 'Nm',
  address: 'Ad',
  keyword: 'Kw',
  set: 'Set',
  number: '01',
  monetaryQuantity: '$',
  date: 'Dt',
  boolean: 'Yn',
  table: 'Tbl',
  fieldGroup: 'Grp',
  internal: 'Int',
  unknown: '?',
};

const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Text',
  name: 'Name',
  address: 'Address',
  keyword: 'Keyword',
  set: 'Set',
  number: 'Number',
  monetaryQuantity: 'Monetary quantity',
  date: 'Date',
  boolean: 'Boolean',
  table: 'Table',
  fieldGroup: 'Field group',
  internal: 'Internal',
  unknown: 'Unknown',
};

/** Returns the compact UI symbol for a canonical field type. */
export function fieldTypeSymbol(type: FieldType): string {
  return FIELD_TYPE_SYMBOLS[type];
}

/** Returns a readable label for a canonical field type. */
export function fieldTypeLabel(type: FieldType): string {
  return FIELD_TYPE_LABELS[type];
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test src/lib/fieldTypeSymbols.test.mjs`

Expected: PASS.

### Task 3: Render Symbols in Fields and Table Headers

**Files:**
- Modify: `src/components/panel/FieldItem.tsx`
- Modify: `src/components/table/TableGrid.tsx`
- Test: `src/components/table/TableGrid.test.mjs`

- [ ] **Step 1: Write the failing UI source-contract test**

Create or update `src/components/table/TableGrid.test.mjs`:

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('table column headers render canonical field type symbols', () => {
  const source = readFileSync(new URL('./TableGrid.tsx', import.meta.url), 'utf8');

  assert.match(source, /import \{ fieldTypeLabel, fieldTypeSymbol \} from '@\/lib\/fieldTypeSymbols';/);
  assert.match(source, /fieldTypeSymbol\(column\.type\)/);
  assert.match(source, /fieldTypeLabel\(column\.type\)/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/components/table/TableGrid.test.mjs`

Expected: FAIL because `TableGrid` does not yet import or render `fieldTypeSymbol()`.

- [ ] **Step 3: Update field row badge**

Change `src/components/panel/FieldItem.tsx`:

```ts
import { fieldTypeLabel, fieldTypeSymbol } from '@/lib/fieldTypeSymbols';
```

Remove the local `fieldTypeBadge()` function and render:

```tsx
<span
  title={fieldTypeLabel(field.type)}
  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] bg-[var(--workspace-panel-strong)] font-mono text-[8px] font-semibold text-[var(--workspace-text-muted)]"
>
  {fieldTypeSymbol(field.type)}
</span>
```

- [ ] **Step 4: Update table column header badge**

Change `src/components/table/TableGrid.tsx`:

```ts
import { fieldTypeLabel, fieldTypeSymbol } from '@/lib/fieldTypeSymbols';
```

Add a compact symbol before the column input in `TableColumnHeader`:

```tsx
<span
  title={fieldTypeLabel(column.type)}
  className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-[3px] bg-[var(--workspace-panel-strong)] px-0.5 font-mono text-[8px] font-semibold text-[var(--workspace-text-muted)]"
>
  {fieldTypeSymbol(column.type)}
</span>
```

- [ ] **Step 5: Run UI source-contract test**

Run: `node --test src/components/table/TableGrid.test.mjs`

Expected: PASS.

### Task 4: Full Verification

**Files:**
- Verify all touched code.

- [ ] **Step 1: Run focused tests**

Run:

```bash
node --test src/lib/adapters/uipath/sdkNormalize.test.mjs
node --test src/lib/fieldTypeSymbols.test.mjs
node --test src/components/table/TableGrid.test.mjs
```

Expected: all PASS.

- [ ] **Step 2: Run full test suite**

Run: `npm test`

Expected: all PASS.

- [ ] **Step 3: Run production build**

Run: `npm run build`

Expected: Next.js build succeeds and `scripts/prepare-codedapp-output.mjs` completes.
