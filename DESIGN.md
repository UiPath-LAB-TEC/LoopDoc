# DESIGN.md — LoopDoc Global Styling Guidelines

This document is the authoritative reference for styling in LoopDoc. All new components and changes to existing ones must follow these guidelines to maintain visual consistency and theme correctness.

---

## 1. The Golden Rule: Never Use Hardcoded Colors

**All colors must use CSS variables.** Hardcoded hex values (`#273149`, `#11192a`, etc.) or Tailwind alpha utilities tied to a specific hue (`white/10`, `black/20`) break light mode, dark mode, and any future theme changes.

**Wrong:**
```tsx
<div className="bg-[#11192a] text-[#eef4ff] border-[#273149]">
```

**Right:**
```tsx
<div className="bg-[var(--workspace-panel)] text-[var(--workspace-text)] border-[color:var(--workspace-border)]">
```

> **Note on Tailwind border syntax:** When using a CSS variable for a border color, you must use the `border-[color:var(...)]` syntax (with the `color:` prefix), not `border-[var(...)]`, because Tailwind needs the type hint to emit the correct CSS property.

---

## 2. The Design Token System

All visual properties live in CSS variables defined on `.review-shell` in `src/app/globals.css`. Apollo Core is the source of truth for corporate styling. `src/app/globals.css` imports `@uipath/apollo-core/tokens/css/theme-variables.css` and aliases LoopDoc's `--workspace-*` variables to Apollo semantic variables. Components should still consume `--workspace-*` variables rather than Apollo variables directly, so the component API remains stable.

### 2.1 Color Mode

Two modes, toggled by `data-color-mode` on `.review-shell`:

| Attribute | Mode |
|---|---|
| *(default / absent)* | Dark |
| `data-color-mode='light'` | Light |

Every variable that changes between modes must be defined in Apollo's `.apollo-design.dark` and `.apollo-design.light` token scopes or in the matching `.review-shell.dark` / `.review-shell.light` alias blocks.

### 2.2 Surface / Panel Tokens

| Token | Usage |
|---|---|
| `--workspace-app-bg` | Outermost application background |
| `--workspace-canvas-bg` | Document viewer canvas area |
| `--workspace-panel` | Standard panel / card background |
| `--workspace-panel-strong` | Slightly elevated surface (e.g. badge backgrounds, type icons) |
| `--workspace-panel-muted` | Recessed / secondary surface |
| `--workspace-toolbar` | Toolbar and sticky table header backgrounds (semi-transparent) |
| `--workspace-document-popover-bg` | Validation popovers that sit over document pages; light mode darkens the selected surface so it contrasts with white documents |
| `--workspace-document-popover-border` | Border for document-attached validation popovers |
| `--workspace-document-popover-shadow` | Elevation for document-attached validation popovers |
| `--workspace-overlay` | Modal and popover backdrops |

### 2.3 Text Tokens

Use these in order of visual hierarchy — never invent a new shade:

| Token | Usage |
|---|---|
| `--workspace-text` | Primary body text, field names, values |
| `--workspace-text-secondary` | Supporting text, button labels |
| `--workspace-text-muted` | Placeholders, metadata, section labels |
| `--workspace-text-dim` | Lowest-priority text, separators, hints |

### 2.4 Border & Interactive Tokens

| Token | Usage |
|---|---|
| `--workspace-border` | Standard dividers, card outlines |
| `--workspace-border-strong` | Scrollbar thumbs, emphasized separators |
| `--workspace-hover` | Row / item hover background |
| `--workspace-hover-strong` | Active / pressed item background |
| `--workspace-focus-ring` | `box-shadow` value for focus rings |

### 2.5 Corporate Accent Tokens

The accent family is corporate-locked. Apollo primary blue powers primary actions, focus, and active controls. UiPath orange is reserved for brand marks and explicit source/selection emphasis. Do not add user-selectable accent palettes.

| Token | Usage |
|---|---|
| `--workspace-accent` | Primary action backgrounds, active indicators |
| `--workspace-accent-strong` | Hover-state accent, readable text on dark |
| `--workspace-accent-soft` | Subtle accent fill (chips, active rows) |
| `--workspace-accent-soft-strong` | Stronger accent fill (drop targets) |
| `--workspace-accent-border` | Accent-colored borders |
| `--workspace-accent-text` | Readable accent text (adapts per mode) |
| `--workspace-accent-contrast` | Readable text on accent backgrounds |
| `--workspace-accent-rgb` | Raw R,G,B for use in `rgba()` expressions |
| `--workspace-brand` | UiPath brand mark color |
| `--workspace-brand-contrast` | Readable text/icon color on brand backgrounds |

### 2.6 Semantic Tone Tokens

| Group | Soft fill | Border | Text |
|---|---|---|---|
| Success (verified) | `--workspace-success-soft` | `--workspace-success-border` | `--workspace-success-text` |
| Warning (review / missing) | `--workspace-warning-soft` | `--workspace-warning-border` | `--workspace-warning-text` |
| Danger (failed rule) | `--workspace-danger-soft` | `--workspace-danger-border` | `--workspace-danger-text` |

### 2.7 Form / Input Tokens

| Token | Usage |
|---|---|
| `--workspace-input-bg` | Input and textarea background |
| `--workspace-input-border` | Input default border color |

### 2.8 Topbar Tokens

The topbar sits outside the normal panel hierarchy and has its own token family. Use these exclusively for the top header bar — do not use `white/10` or other hardcoded alpha values.

| Token | Usage |
|---|---|
| `--workspace-topbar-bg` | Topbar background |
| `--workspace-topbar-border` | Topbar bottom border |
| `--workspace-topbar-text` | Primary topbar text |
| `--workspace-topbar-muted` | Secondary topbar text / icons |
| `--workspace-topbar-button-border` | Topbar icon/ghost button border |
| `--workspace-topbar-button-bg` | Topbar icon/ghost button background |
| `--workspace-topbar-button-hover-border` | Topbar button hover border |
| `--workspace-topbar-button-hover-bg` | Topbar button hover background |

### 2.9 Shadow & Radius Tokens

| Token | Usage |
|---|---|
| `--workspace-shadow` | Panel drop shadows |
| `--workspace-radius-lg` | Large panels and cards |
| `--workspace-radius-md` | Medium containers, modals |
| `--workspace-radius-sm` | Buttons, inputs, small chips |

---

## 3. Density System

Controlled by `data-density` on `.review-shell` (compact / comfortable). These tokens handle spacing and sizing — never hardcode `px-4 py-3` on a panel header; use the density tokens instead.

| Token | Usage |
|---|---|
| `--workspace-panel-px` | Horizontal padding for panel headers and rows |
| `--workspace-panel-py` | Vertical padding for panel headers |
| `--workspace-row-px` | Horizontal padding inside list rows |
| `--workspace-row-py` | Vertical padding inside list rows |
| `--workspace-toolbar-px` / `--workspace-toolbar-py` | Toolbar padding |
| `--workspace-control-height` | Standard button / input height |
| `--workspace-icon-button` | Square icon button size |
| `--workspace-shell-gap` | Gap between top-level layout regions |
| `--workspace-label-size` | Small label font size |
| `--workspace-body-size` | Standard body font size |

**Tailwind usage with density tokens:**
```tsx
// Panel header padding
<div className="px-[var(--workspace-panel-px)] py-[var(--workspace-panel-py)]">

// Slightly reduced vertical padding (e.g. sub-headers)
<div className="py-[calc(var(--workspace-panel-py)-3px)]">
```

---

## 4. Font System

The font system is corporate-locked to Apollo Core font variables. Components should use `--workspace-font-ui` and `--workspace-font-mono`; do not add user-selectable font pairings.

| Token | Usage |
|---|---|
| `--workspace-font-ui` | All UI text |
| `--workspace-font-mono` | All monospaced text (values, metrics, code) |

The `.font-mono` utility class within `.review-shell` automatically applies `--workspace-font-mono`.

---

## 5. CSS Utility Classes

Prefer these predefined classes over reinventing the same patterns inline.

### Surfaces
| Class | Effect |
|---|---|
| `review-surface` | Panel bg + border + radius-lg + shadow |
| `review-surface-muted` | Muted panel bg + border + radius-md |
| `review-toolbar-surface` | Toolbar bg + border color |

### Buttons
| Class | Effect |
|---|---|
| `review-button` | Base button (bg, border, height, transitions) |
| `review-button-primary` | Accent-filled CTA |
| `review-button-quiet` | Transparent / ghost |
| `review-button-active` | Accent-outlined active state |
| `review-icon-button` | Square icon button modifier |

### Semantic Tones (chips, badges, rule tags)
| Class | Tone |
|---|---|
| `review-tone-success` | Green — verified / passed |
| `review-tone-warning` | Amber — needs review / blocked |
| `review-tone-danger` | Red — failed rule / error |
| `review-tone-accent` | Accent — informational |

All tone classes set `border-color`, `background`, and `color` together. Use them on elements that already have `border` set.

### Inputs
| Class | Effect |
|---|---|
| `review-input` | Styled text input (bg, border, focus ring) |
| `review-textarea` | Same as above for `<textarea>` |

### Segmented Controls
| Class | Effect |
|---|---|
| `review-segmented` | Container |
| `review-segment` | Individual option button |
| `review-segment[data-active='true']` | Active segment (set via prop) |

### Scrollable Regions
Add `review-scroll` (or `field-list`) to any scrollable container to get consistent thin scrollbars that respect the theme.

```tsx
<div className="review-scroll overflow-y-auto">
```

Alternatively, set `data-review-scroll="true"` on the element.

### Resize Handles
| Class | Effect |
|---|---|
| `split-handle` | Vertical (column) drag handle |
| `review-resize-handle` | Horizontal (row) drag handle |

---

## 6. Adding a New Component: Checklist

1. **No hardcoded colors.** Run a search for `#` hex values and `rgba(` raw values before committing.
2. **No hardcoded `white/` or `black/` Tailwind alpha utilities** in theme-sensitive contexts. Use topbar tokens or standard workspace tokens instead.
3. **Use density tokens for spacing** on any element that appears in a panel header, row, or toolbar.
4. **Use semantic tone classes** for status indicators — don't reach for fixed green/amber/red hex values.
5. **Prefer `review-surface`** for new card/panel containers rather than manually composing `bg-[var(--workspace-panel)] border ...`.
6. **Add `review-scroll`** to any container with `overflow-y-auto` or `overflow-x-auto`.
7. **Test in both color modes** (dark and light) before considering the component done.

---

## 7. Adding a New Theme Variable

If a component needs a color that none of the existing tokens cover:

1. Add the variable to the base `.review-shell` block (dark default).
2. Add the light-mode override to `.review-shell[data-color-mode='light']`.
3. Document it in this file under the appropriate section.

Never introduce a variable in only one mode — it will silently fall back to `initial` in the other.

---

## 8. Font Sizes Reference

The design uses a tight, compact scale. Stick to these sizes:

| Use | Size |
|---|---|
| Section / column labels (uppercase) | `text-[10px]` or `text-[11px]` |
| Standard UI text, panel headers, field names | `text-xs` (12px) |
| Monospaced values, metrics | `text-xs` |
| Table cell content | `text-xs` |
| Topbar document name | `text-[16px]` |
| Topbar metrics / secondary | `text-[15px]` / `text-[14px]` |

Avoid `text-sm` (14px) or larger for panel interior content — it creates density mismatches between panes.
