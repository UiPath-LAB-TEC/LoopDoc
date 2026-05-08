# Apollo Core Token Reskin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle LoopDoc with UiPath Apollo Core tokens while preserving the current review workflow, pane layout, keyboard behavior, and light/dark mode preference.

**Architecture:** Keep LoopDoc's existing `--workspace-*` CSS variable contract as the component API. Import Apollo Core token and font CSS once in `src/app/globals.css`, then alias workspace variables to Apollo semantic variables. The React surface only needs Apollo theme classes, settings cleanup, and locked corporate overlay colors.

**Tech Stack:** Next.js 14 App Router, React 18, TypeScript, Tailwind CSS 3, Zustand, `@uipath/apollo-core`, Node `node:test` static source tests.

---

## File Structure

- Modify: `package.json` and `package-lock.json` for `@uipath/apollo-core`.
- Modify: `src/app/globals.css` to import Apollo Core CSS and remap workspace variables.
- Modify: `src/app/page.tsx`, `src/app/review/page.tsx`, and `src/components/queue/UserPrompt.tsx` to apply `apollo-design light|dark` classes and stop passing unused accent/font data attributes.
- Modify: `src/components/settings/SettingsPanel.tsx` to expose only Apollo light/dark and density controls.
- Modify: `src/lib/reviewAppearance.ts` to rename color mode labels and provide a locked Apollo overlay accent helper.
- Modify: `src/components/viewer/BboxOverlay.tsx` to use the locked Apollo overlay accent helper instead of user-selected accent colors.
- Modify: `DESIGN.md` to document Apollo Core as the source of theme truth and remove stale accent/font guidance.
- Create: `src/app/globals.test.mjs` for Apollo CSS contract checks.
- Modify: `src/app/page.test.mjs` and `src/app/review/page.test.mjs` for shell theme class checks.
- Create: `src/components/queue/UserPrompt.test.mjs` for shell theme class checks.
- Create: `src/components/settings/SettingsPanel.test.mjs` for appearance control checks.
- Create: `src/lib/reviewAppearance.test.mjs` for locked Apollo overlay accent checks.

---

### Task 1: Add Apollo Core Dependency

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`

- [ ] **Step 1: Install Apollo Core**

Run:

```bash
npm install @uipath/apollo-core
```

Expected:

```text
added
```

- [ ] **Step 2: Verify dependency is recorded**

Run:

```bash
node -e "const pkg=require('./package.json'); if(!pkg.dependencies['@uipath/apollo-core']) process.exit(1); console.log(pkg.dependencies['@uipath/apollo-core'])"
```

Expected:

```text
^5.9.0
```

If npm records a newer compatible version, keep npm's result unless the build fails.

- [ ] **Step 3: Commit dependency change**

Run:

```bash
git add package.json package-lock.json
git commit -m "chore: add Apollo Core dependency"
```

Expected: commit succeeds.

---

### Task 2: Write Apollo Theme Contract Tests

**Files:**
- Create: `src/app/globals.test.mjs`
- Modify: `src/app/page.test.mjs`
- Modify: `src/app/review/page.test.mjs`
- Create: `src/components/queue/UserPrompt.test.mjs`

- [ ] **Step 1: Create `src/app/globals.test.mjs`**

Add:

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('./globals.css', import.meta.url), 'utf8');

test('global CSS imports Apollo Core token and font styles', () => {
  assert.match(css, /@import ['"]@uipath\/apollo-core\/fonts\/font\.css['"];/);
  assert.match(css, /@import ['"]@uipath\/apollo-core\/tokens\/css\/theme-variables\.css['"];/);
});

test('review shell aliases LoopDoc workspace tokens to Apollo semantic tokens', () => {
  assert.match(css, /--workspace-font-ui:\s*var\(--font-normal\);/);
  assert.match(css, /--workspace-font-mono:\s*var\(--font-mono\);/);
  assert.match(css, /--workspace-app-bg:\s*var\(--color-background-secondary\);/);
  assert.match(css, /--workspace-panel:\s*var\(--color-background-raised\);/);
  assert.match(css, /--workspace-border:\s*var\(--color-border-de-emp\);/);
  assert.match(css, /--workspace-text:\s*var\(--color-foreground\);/);
  assert.match(css, /--workspace-accent:\s*var\(--color-primary\);/);
  assert.match(css, /--workspace-brand:\s*var\(--color-logo\);/);
});

test('legacy custom accent and font-pairing theme selectors are removed', () => {
  assert.doesNotMatch(css, /\[data-accent=/);
  assert.doesNotMatch(css, /\[data-font-pairing=/);
  assert.doesNotMatch(css, /--workspace-accent:\s*#3b82f6/);
  assert.doesNotMatch(css, /--workspace-accent:\s*#14b8a6/);
  assert.doesNotMatch(css, /--workspace-accent:\s*#8b5cf6/);
});
```

- [ ] **Step 2: Add root shell assertions to `src/app/page.test.mjs`**

Append:

```js
test('root page applies Apollo theme classes from the color mode preference', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

  assert.match(source, /review-shell apollo-design \$\{colorMode\}/);
  assert.doesNotMatch(source, /data-font-pairing/);
  assert.doesNotMatch(source, /data-accent/);
  assert.doesNotMatch(source, /const fontPairing = useReviewPreferencesStore/);
  assert.doesNotMatch(source, /const accent = useReviewPreferencesStore/);
});
```

- [ ] **Step 3: Add review shell assertions to `src/app/review/page.test.mjs`**

Append:

```js
test('review page applies Apollo theme classes from the color mode preference', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

  assert.match(source, /review-shell apollo-design \$\{colorMode\}/);
  assert.doesNotMatch(source, /data-font-pairing/);
  assert.doesNotMatch(source, /data-accent/);
  assert.doesNotMatch(source, /const fontPairing = useReviewPreferencesStore/);
  assert.doesNotMatch(source, /const accent = useReviewPreferencesStore/);
});
```

- [ ] **Step 4: Create `src/components/queue/UserPrompt.test.mjs`**

Add:

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('user prompt applies Apollo theme classes from the color mode preference', () => {
  const source = readFileSync(new URL('./UserPrompt.tsx', import.meta.url), 'utf8');

  assert.match(source, /review-shell apollo-design \$\{colorMode\}/);
  assert.doesNotMatch(source, /data-font-pairing/);
  assert.doesNotMatch(source, /data-accent/);
  assert.doesNotMatch(source, /const fontPairing = useReviewPreferencesStore/);
  assert.doesNotMatch(source, /const accent = useReviewPreferencesStore/);
});
```

- [ ] **Step 5: Run new tests and verify they fail**

Run:

```bash
node --test src/app/globals.test.mjs src/app/page.test.mjs src/app/review/page.test.mjs src/components/queue/UserPrompt.test.mjs
```

Expected: FAIL because Apollo imports, shell classes, and removed attributes are not implemented yet.

- [ ] **Step 6: Commit failing tests**

Run:

```bash
git add src/app/globals.test.mjs src/app/page.test.mjs src/app/review/page.test.mjs src/components/queue/UserPrompt.test.mjs
git commit -m "test: cover Apollo review shell theme contract"
```

Expected: commit succeeds with failing tests intentionally added before implementation.

---

### Task 3: Map Global Workspace Tokens to Apollo Core

**Files:**
- Modify: `src/app/globals.css`
- Modify: `DESIGN.md`

- [ ] **Step 1: Update CSS imports**

At the top of `src/app/globals.css`, replace the first three lines with:

```css
@import '@uipath/apollo-core/fonts/font.css';
@import '@uipath/apollo-core/tokens/css/theme-variables.css';

@tailwind base;
@tailwind components;
@tailwind utilities;
```

- [ ] **Step 2: Replace the `:root`, `body`, `.review-shell`, light-mode, font-pairing, and accent blocks**

Replace everything from the opening `:root {` block through the closing brace of the `.review-shell[data-accent='violet']` block with:

```css
:root {
  --panel-split: 60%;
  --app-font-ui: var(--font-normal);
  --app-font-mono: var(--font-mono);
}

* {
  box-sizing: border-box;
}

html,
body {
  height: 100%;
}

body {
  @apply overflow-hidden antialiased;
  background: Canvas;
  color: CanvasText;
  font-family: var(--app-font-ui);
}

.review-shell {
  --workspace-font-ui: var(--font-normal);
  --workspace-font-mono: var(--font-mono);
  --workspace-app-bg: var(--color-background-secondary);
  --workspace-canvas-bg: var(--color-background-secondary);
  --workspace-panel: var(--color-background-raised);
  --workspace-panel-strong: var(--color-background);
  --workspace-panel-muted: var(--color-background-secondary);
  --workspace-toolbar: color-mix(in srgb, var(--color-background-raised) 96%, transparent);
  --workspace-overlay: color-mix(in srgb, var(--color-curtain) 55%, transparent);
  --workspace-hover: var(--color-background-hover);
  --workspace-hover-strong: var(--color-background-pressed);
  --workspace-border: var(--color-border-de-emp);
  --workspace-border-strong: var(--color-border);
  --workspace-text: var(--color-foreground);
  --workspace-text-secondary: var(--color-foreground-de-emp);
  --workspace-text-muted: var(--color-foreground-light);
  --workspace-text-dim: var(--color-foreground-disable);
  --workspace-input-bg: var(--color-background-edit);
  --workspace-input-border: var(--color-border-de-emp);
  --workspace-canvas-grid: color-mix(in srgb, var(--color-border-grid) 80%, transparent);
  --workspace-shadow: var(--shadow-card-elevation);
  --workspace-danger-soft: var(--color-error-background);
  --workspace-danger-border: var(--color-error-icon);
  --workspace-danger-text: var(--color-error-text);
  --workspace-warning-soft: var(--color-warning-background);
  --workspace-warning-border: var(--color-warning-icon);
  --workspace-warning-text: var(--color-warning-text);
  --workspace-success-soft: var(--color-success-background);
  --workspace-success-border: var(--color-success-icon);
  --workspace-success-text: var(--color-success-text);
  --workspace-accent-rgb: 0, 103, 223;
  --workspace-accent: var(--color-primary);
  --workspace-accent-strong: var(--color-primary-hover);
  --workspace-accent-soft: var(--color-toggle-on-hover);
  --workspace-accent-soft-strong: var(--color-toggle-on-pressed);
  --workspace-accent-border: var(--color-primary);
  --workspace-accent-text: var(--color-foreground-link);
  --workspace-brand: var(--color-logo);
  --workspace-brand-contrast: var(--color-orange-500-contrast);
  --workspace-button-text: var(--workspace-text-secondary);
  --workspace-button-bg: var(--workspace-panel-muted);
  --workspace-button-hover: var(--workspace-hover);
  --workspace-focus-ring: 0 0 0 2px color-mix(in srgb, var(--color-focus-indicator) 38%, transparent);
  --workspace-topbar-bg: var(--color-background);
  --workspace-topbar-panel: var(--color-background-raised);
  --workspace-topbar-border: var(--color-border-de-emp);
  --workspace-topbar-text: var(--color-foreground);
  --workspace-topbar-muted: var(--color-foreground-light);
  --workspace-topbar-button-border: var(--color-border-de-emp);
  --workspace-topbar-button-bg: var(--color-background-secondary);
  --workspace-topbar-button-hover-border: var(--color-border);
  --workspace-topbar-button-hover-bg: var(--color-background-hover);
  background: var(--workspace-app-bg);
  color: var(--workspace-text);
  color-scheme: dark;
  font-family: var(--workspace-font-ui);
}

.review-shell.light {
  --workspace-accent-rgb: 0, 103, 223;
  color-scheme: light;
}

.review-shell.dark {
  --workspace-accent-rgb: 102, 173, 255;
  color-scheme: dark;
}
```

Keep the existing density blocks after this replacement.

- [ ] **Step 3: Update brand mark usage**

In `src/app/review/page.tsx`, change the LoopDoc icon container class from:

```tsx
bg-[var(--workspace-accent)]/20 text-[var(--workspace-accent-strong)]
```

to:

```tsx
bg-[var(--workspace-brand)] text-[var(--workspace-brand-contrast)]
```

- [ ] **Step 4: Update `DESIGN.md` token guidance**

In `DESIGN.md`, add this note after "## 2. The Design Token System":

```md
Apollo Core is the source of truth for corporate styling. `src/app/globals.css` imports `@uipath/apollo-core/tokens/css/theme-variables.css` and aliases LoopDoc's `--workspace-*` variables to Apollo semantic variables. Components should still consume `--workspace-*` variables rather than Apollo variables directly, so the component API remains stable.
```

Replace the accent section with:

```md
### 2.5 Corporate Accent Tokens

The accent family is corporate-locked. Apollo primary blue powers primary actions, focus, and active controls. UiPath orange is reserved for brand marks and explicit source/selection emphasis. Do not add user-selectable accent palettes.
```

Replace the font system opening paragraph with:

```md
The font system is corporate-locked to Apollo Core font variables. Components should use `--workspace-font-ui` and `--workspace-font-mono`; do not add user-selectable font pairings.
```

- [ ] **Step 5: Run Apollo CSS contract tests**

Run:

```bash
node --test src/app/globals.test.mjs
```

Expected: PASS.

- [ ] **Step 6: Commit CSS token mapping**

Run:

```bash
git add src/app/globals.css src/app/globals.test.mjs src/app/review/page.tsx DESIGN.md
git commit -m "feat: map workspace theme to Apollo Core tokens"
```

Expected: commit succeeds.

---

### Task 4: Apply Apollo Theme Classes to Review Shells

**Files:**
- Modify: `src/app/page.tsx`
- Modify: `src/app/review/page.tsx`
- Modify: `src/components/queue/UserPrompt.tsx`

- [ ] **Step 1: Update `src/app/page.tsx`**

Remove these selectors:

```tsx
const fontPairing = useReviewPreferencesStore((s) => s.fontPairing);
const accent = useReviewPreferencesStore((s) => s.accent);
```

Change the wrapper opening from:

```tsx
<div
  className="review-shell flex h-full items-center justify-center px-6"
  data-color-mode={colorMode}
  data-density={density}
  data-font-pairing={fontPairing}
  data-accent={accent}
>
```

to:

```tsx
<div
  className={`review-shell apollo-design ${colorMode} flex h-full items-center justify-center px-6`}
  data-color-mode={colorMode}
  data-density={density}
>
```

- [ ] **Step 2: Update `src/app/review/page.tsx`**

Remove these selectors:

```tsx
const fontPairing = useReviewPreferencesStore((s) => s.fontPairing);
const accent = useReviewPreferencesStore((s) => s.accent);
```

Change the wrapper opening from:

```tsx
<div
  className="review-shell flex h-full flex-col"
  data-color-mode={colorMode}
  data-density={density}
  data-font-pairing={fontPairing}
  data-accent={accent}
>
```

to:

```tsx
<div
  className={`review-shell apollo-design ${colorMode} flex h-full flex-col`}
  data-color-mode={colorMode}
  data-density={density}
>
```

- [ ] **Step 3: Update `src/components/queue/UserPrompt.tsx`**

Remove these selectors:

```tsx
const fontPairing = useReviewPreferencesStore((s) => s.fontPairing);
const accent = useReviewPreferencesStore((s) => s.accent);
```

Change the wrapper opening from:

```tsx
<div
  className="review-shell fixed inset-0 z-50 flex items-center justify-center bg-[var(--workspace-overlay)] backdrop-blur-sm"
  data-color-mode={colorMode}
  data-density={density}
  data-font-pairing={fontPairing}
  data-accent={accent}
>
```

to:

```tsx
<div
  className={`review-shell apollo-design ${colorMode} fixed inset-0 z-50 flex items-center justify-center bg-[var(--workspace-overlay)] backdrop-blur-sm`}
  data-color-mode={colorMode}
  data-density={density}
>
```

- [ ] **Step 4: Run shell theme tests**

Run:

```bash
node --test src/app/page.test.mjs src/app/review/page.test.mjs src/components/queue/UserPrompt.test.mjs
```

Expected: PASS.

- [ ] **Step 5: Commit shell theme classes**

Run:

```bash
git add src/app/page.tsx src/app/page.test.mjs src/app/review/page.tsx src/app/review/page.test.mjs src/components/queue/UserPrompt.tsx src/components/queue/UserPrompt.test.mjs
git commit -m "feat: apply Apollo theme classes to review shells"
```

Expected: commit succeeds.

---

### Task 5: Lock Settings Panel to Apollo Mode and Density

**Files:**
- Modify: `src/components/settings/SettingsPanel.tsx`
- Create: `src/components/settings/SettingsPanel.test.mjs`
- Modify: `src/lib/reviewAppearance.ts`

- [ ] **Step 1: Create settings panel test**

Add `src/components/settings/SettingsPanel.test.mjs`:

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('settings panel exposes Apollo mode and density but not custom brand controls', () => {
  const source = readFileSync(new URL('./SettingsPanel.tsx', import.meta.url), 'utf8');

  assert.match(source, /REVIEW_COLOR_MODES/);
  assert.match(source, /REVIEW_DENSITIES/);
  assert.match(source, /title="Apollo theme"/);
  assert.match(source, /title="Density"/);
  assert.doesNotMatch(source, /REVIEW_FONT_PAIRINGS/);
  assert.doesNotMatch(source, /REVIEW_ACCENTS/);
  assert.doesNotMatch(source, /setFontPairing/);
  assert.doesNotMatch(source, /setAccent/);
  assert.doesNotMatch(source, /Font Pairing/);
  assert.doesNotMatch(source, /title="Accent"/);
});
```

- [ ] **Step 2: Update color mode labels in `src/lib/reviewAppearance.ts`**

Change `REVIEW_COLOR_MODES` to:

```ts
export const REVIEW_COLOR_MODES: Array<{
  value: ReviewColorMode;
  label: string;
  description: string;
}> = [
  {
    value: 'dark',
    label: 'Apollo Dark',
    description: 'Apollo dark surfaces for low-glare document review.',
  },
  {
    value: 'light',
    label: 'Apollo Light',
    description: 'Apollo light surfaces for a brighter corporate workspace.',
  },
];
```

- [ ] **Step 3: Remove custom brand controls from `SettingsPanel.tsx` imports and selectors**

Change the imports from:

```tsx
import { Download, Moon, Rows3, Sun, Type, X } from 'lucide-react';
import {
  REVIEW_ACCENTS,
  REVIEW_COLOR_MODES,
  REVIEW_DENSITIES,
  REVIEW_FONT_PAIRINGS,
} from '@/lib/reviewAppearance';
```

to:

```tsx
import { Download, Moon, Rows3, Sun, X } from 'lucide-react';
import {
  REVIEW_COLOR_MODES,
  REVIEW_DENSITIES,
} from '@/lib/reviewAppearance';
```

Remove these store selectors:

```tsx
const fontPairing = useReviewPreferencesStore((s) => s.fontPairing);
const accent = useReviewPreferencesStore((s) => s.accent);
const setFontPairing = useReviewPreferencesStore((s) => s.setFontPairing);
const setAccent = useReviewPreferencesStore((s) => s.setAccent);
```

- [ ] **Step 4: Update settings panel copy**

Change:

```tsx
<span className="text-sm font-medium text-[var(--workspace-text)]">Workspace style</span>
<p className="mt-1 text-[11px] text-[var(--workspace-text-muted)]">
  Tune contrast, density, and emphasis without changing review behavior.
</p>
```

to:

```tsx
<span className="text-sm font-medium text-[var(--workspace-text)]">Workspace style</span>
<p className="mt-1 text-[11px] text-[var(--workspace-text-muted)]">
  Switch Apollo theme mode and review density without changing review behavior.
</p>
```

Change the first `SectionHeader` from:

```tsx
<SectionHeader
  title="Mode"
  description="Switch the workspace between low-glare and high-separation surfaces."
/>
```

to:

```tsx
<SectionHeader
  title="Apollo theme"
  description="Switch between Apollo Light and Apollo Dark corporate surfaces."
/>
```

- [ ] **Step 5: Remove the Font Pairing and Accent sections**

Delete the full `<section>` blocks whose `SectionHeader` titles are `Font Pairing` and `Accent`. Do not change the Business Rules, Table Validation, Confidence Thresholds, or Export sections.

- [ ] **Step 6: Run settings test**

Run:

```bash
node --test src/components/settings/SettingsPanel.test.mjs
```

Expected: PASS.

- [ ] **Step 7: Commit settings cleanup**

Run:

```bash
git add src/components/settings/SettingsPanel.tsx src/components/settings/SettingsPanel.test.mjs src/lib/reviewAppearance.ts
git commit -m "feat: lock appearance settings to Apollo themes"
```

Expected: commit succeeds.

---

### Task 6: Lock Document Overlay Accent to Apollo

**Files:**
- Modify: `src/lib/reviewAppearance.ts`
- Create: `src/lib/reviewAppearance.test.mjs`
- Modify: `src/components/viewer/BboxOverlay.tsx`

- [ ] **Step 1: Create `src/lib/reviewAppearance.test.mjs`**

Add:

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./reviewAppearance.ts', import.meta.url), 'utf8');

test('review appearance exposes locked Apollo overlay accent palettes', () => {
  assert.match(source, /export function apolloAccentPalette\(colorMode: ReviewColorMode\)/);
  assert.match(source, /stroke: '#0067df'/);
  assert.match(source, /stroke: '#66adff'/);
  assert.doesNotMatch(source, /export const REVIEW_ACCENTS/);
  assert.doesNotMatch(source, /export const REVIEW_FONT_PAIRINGS/);
  assert.doesNotMatch(source, /accent === 'teal'/);
  assert.doesNotMatch(source, /accent === 'violet'/);
});
```

- [ ] **Step 2: Replace custom accent exports in `src/lib/reviewAppearance.ts`**

Delete `REVIEW_FONT_PAIRINGS`, `REVIEW_ACCENTS`, `accentColorHex`, and `accentPalette`.

Add after `REVIEW_APPEARANCE_DEFAULTS`:

```ts
/** Returns Apollo primary accent colors for SVG overlays. */
export function apolloAccentPalette(colorMode: ReviewColorMode): {
  stroke: string;
  fill: string;
  fillStrong: string;
} {
  if (colorMode === 'dark') {
    return {
      stroke: '#66adff',
      fill: 'rgba(102,173,255,0.18)',
      fillStrong: 'rgba(102,173,255,0.28)',
    };
  }

  return {
    stroke: '#0067df',
    fill: 'rgba(0,103,223,0.18)',
    fillStrong: 'rgba(0,103,223,0.28)',
  };
}
```

Keep `ReviewFontPairing`, `ReviewAccent`, `fontPairing`, `accent`, `setFontPairing`, and `setAccent` in the store for persisted-state compatibility. They should no longer affect visible styling.

- [ ] **Step 3: Update `src/components/viewer/BboxOverlay.tsx`**

Change:

```tsx
import { accentPalette } from '@/lib/reviewAppearance';
```

to:

```tsx
import { apolloAccentPalette } from '@/lib/reviewAppearance';
```

Change:

```tsx
const accent = useReviewPreferencesStore((s) => s.accent);
const accentColors = accentPalette(accent);
```

to:

```tsx
const colorMode = useReviewPreferencesStore((s) => s.colorMode);
const accentColors = apolloAccentPalette(colorMode);
```

- [ ] **Step 4: Run overlay tests**

Run:

```bash
node --test src/lib/reviewAppearance.test.mjs src/components/viewer/DocumentViewer.test.mjs
```

Expected: PASS.

- [ ] **Step 5: Commit overlay accent lock**

Run:

```bash
git add src/lib/reviewAppearance.ts src/lib/reviewAppearance.test.mjs src/components/viewer/BboxOverlay.tsx
git commit -m "feat: lock document overlay accents to Apollo"
```

Expected: commit succeeds.

---

### Task 7: Full Verification and Visual Check

**Files:**
- No new files expected.

- [ ] **Step 1: Run full test suite**

Run:

```bash
npm test
```

Expected: all tests PASS.

- [ ] **Step 2: Run production build**

Run:

```bash
npm run build
```

Expected: Next.js build succeeds and `scripts/prepare-codedapp-output.mjs` completes.

- [ ] **Step 3: Start local dev server**

Run:

```bash
npm run dev
```

Expected:

```text
Local: http://localhost:3000
```

If port 3000 is occupied, use the alternate port printed by Next.js.

- [ ] **Step 4: Visually verify Apollo Light and Apollo Dark**

Open the local app and inspect:

- Root loading/unavailable state uses Apollo surfaces.
- Review page topbar, field panel, document viewer, table panel, and settings panel retain their layout.
- Settings panel exposes Apollo Light, Apollo Dark, Compact, and Comfortable controls.
- Settings panel no longer exposes custom accent or font-pairing controls.
- Bounding boxes and active row/field highlights remain visible in both modes.
- Primary submit controls use Apollo primary blue.
- LoopDoc brand mark uses UiPath orange in light mode and remains readable in dark mode.

- [ ] **Step 5: Stop dev server**

Stop the running `npm run dev` process with `Ctrl+C` in its terminal session.

- [ ] **Step 6: Inspect changed files**

Run:

```bash
git status --short
git diff --stat
```

Expected: only files from this plan are modified. Unrelated pre-existing untracked files may still appear; do not stage them.

- [ ] **Step 7: Final commit if verification required small fixes**

If Step 1, Step 2, or Step 4 required fixes after the previous task commits, commit only those fixes. Replace the file list below with the files changed by those verification fixes:

```bash
git add src/app/globals.css src/app/page.tsx src/app/review/page.tsx src/components/queue/UserPrompt.tsx src/components/settings/SettingsPanel.tsx src/lib/reviewAppearance.ts src/components/viewer/BboxOverlay.tsx DESIGN.md
git commit -m "fix: polish Apollo Core theme integration"
```

Expected: commit succeeds or no commit is needed because no verification fixes were made.

---

## Completion Criteria

- `@uipath/apollo-core` is installed and imported.
- Apollo Light and Apollo Dark both work through the existing color mode preference.
- Density remains configurable.
- Custom accent and font-pairing controls no longer appear in settings.
- Existing review workflow and layout are unchanged.
- `npm test` passes.
- `npm run build` passes.
- Visual review confirms Apollo Light and Apollo Dark are usable for document validation.
