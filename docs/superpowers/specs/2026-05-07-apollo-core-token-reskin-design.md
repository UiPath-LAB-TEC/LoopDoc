# Apollo Core Token Reskin Design

Date: 2026-05-07
Status: Approved for implementation planning

## Context

LoopDoc already has a tokenized review shell in `src/app/globals.css`. Components consume internal `--workspace-*` variables for surfaces, text, borders, semantic tones, controls, topbar styling, density, and focus states. The current tokens are LoopDoc-specific and support dark/light color modes, accent choices, density choices, and font-pairing choices.

The requested restyle should preserve the current review workflow and layout while making the visual language follow UiPath Apollo Core corporate styling. Apollo Core exposes theme variables through `@uipath/apollo-core/tokens/css/theme-variables.css`, including `.apollo-design.light` and `.apollo-design.dark` scopes with semantic tokens such as `--color-background`, `--color-background-raised`, `--color-border`, `--color-foreground`, `--color-primary`, and `--color-logo`.

## Goals

- Preserve the review page layout, document viewer behavior, field validation flow, table grid behavior, and keyboard workflow.
- Use `@uipath/apollo-core` as the source for corporate color, font, and semantic theme tokens.
- Keep the existing light/dark preference, but make both modes Apollo-based.
- Keep density preferences because they affect reviewer ergonomics rather than brand identity.
- Lock brand styling by removing or neutralizing custom accent and font-pairing choices.
- Keep component changes surgical by remapping the existing `--workspace-*` token layer instead of rewriting UI components.

## Non-Goals

- Do not migrate to Tailwind CSS 4 in this pass.
- Do not adopt `@uipath/apollo-wind` components in this pass.
- Do not change document review behavior, table editing behavior, queue behavior, or validation output.
- Do not redesign the page layout, pane placement, or workflow navigation.

## Approach

Install `@uipath/apollo-core` and import its CSS theme variables from `src/app/globals.css`. Add Apollo theme classes to review shells so the active LoopDoc color mode maps to `apollo-design light` or `apollo-design dark`.

The existing workspace token API remains the contract for components. `globals.css` will remap `--workspace-*` variables to Apollo variables, using direct aliases where Apollo provides a semantic equivalent and small derived values where LoopDoc needs transparency or an overlay.

## Theme Behavior

Light mode maps to `.apollo-design.light`. Dark mode maps to `.apollo-design.dark`.

The settings panel should continue exposing light/dark mode and density. Accent and font-pairing controls should be removed from the visible UI or changed so they no longer imply unsupported brand customization. Existing stored accent/font values may remain in the preference store if removing them causes unnecessary churn, but the Apollo theme must ignore them.

## Token Mapping

Workspace surface tokens should map to Apollo semantic surfaces:

- `--workspace-app-bg`: `--color-background-secondary`
- `--workspace-canvas-bg`: `--color-background-secondary`
- `--workspace-panel`: `--color-background-raised`
- `--workspace-panel-strong`: `--color-background`
- `--workspace-panel-muted`: `--color-background-secondary`
- `--workspace-toolbar`: `color-mix(in srgb, var(--color-background-raised) 96%, transparent)`
- `--workspace-overlay`: `color-mix(in srgb, var(--color-curtain) 55%, transparent)`
- `--workspace-topbar-bg`: `--color-background`
- `--workspace-topbar-panel`: `--color-background-raised`
- `--workspace-topbar-border`: `--color-border-de-emp`
- `--workspace-topbar-text`: `--color-foreground`
- `--workspace-topbar-muted`: `--color-foreground-light`

Workspace text tokens should map to Apollo foreground tokens:

- `--workspace-text`: `--color-foreground`
- `--workspace-text-secondary`: `--color-foreground-de-emp`
- `--workspace-text-muted`: `--color-foreground-light`
- `--workspace-text-dim`: `--color-foreground-disable`

Workspace borders and interaction tokens should map to Apollo border and state tokens:

- `--workspace-border`: `--color-border-de-emp`
- `--workspace-border-strong`: `--color-border`
- `--workspace-hover`: `--color-background-hover`
- `--workspace-hover-strong`: `--color-background-pressed`
- `--workspace-focus-ring`: Apollo focus indicator based ring

Workspace accent tokens should be corporate-locked:

- Use Apollo primary blue for primary actions and interactive focus where Apollo defines that as `--color-primary`.
- Use UiPath orange through `--color-logo` for the LoopDoc brand mark and through Apollo selection/highlight tokens only where the UI is explicitly communicating source selection or brand presence.
- Remove teal and violet accent themes from effective styling.

Semantic review tones should use Apollo semantic tokens:

- Success maps to `--color-success-*`.
- Warning maps to `--color-warning-*`.
- Danger maps to `--color-error-*`.
- Informational/auto-verified states map to Apollo primary or info tokens.

## Component Impact

`src/app/globals.css` is the primary implementation surface. Most components should keep their current classes because they already reference workspace variables.

The review shell wrappers in `src/app/page.tsx`, `src/app/review/page.tsx`, and `src/components/queue/UserPrompt.tsx` should add Apollo theme classes alongside existing `data-color-mode` and `data-density` attributes.

`src/components/settings/SettingsPanel.tsx` should be adjusted so visible appearance controls match the locked corporate theme: light/dark and density only. Export and review-assist settings should remain unchanged.

`src/lib/reviewAppearance.ts` and `src/components/viewer/BboxOverlay.tsx` should stop varying overlay accent colors by teal/violet user preference. Active and linked overlay accents should resolve to Apollo primary or selection/highlight colors.

## Data Flow

The preference store continues to provide `colorMode` and `density`. Components that currently read `accent` or `fontPairing` can be left in place if removing them causes broader churn, but those values must not change the visual theme after this pass.

No document extraction data, validation data, or normalized bounding-box data changes.

## Testing

- Run `npm test` to verify existing behavior-focused tests.
- Run `npm run build` to verify type-check and production build.
- Visually inspect Apollo Light and Apollo Dark on the review page.
- Check that the settings panel no longer presents unsupported accent or font customization.
- Check that document bounding boxes and active states remain visible in both Apollo modes.

## Risks

- Apollo Core token names are stable through the package export, but the exact visual balance may differ from the current LoopDoc palette. The implementation should prefer token aliases over copied hex values so future Apollo updates can flow through.
- Some existing components contain direct light/dark alpha classes such as white or black overlays. These should be changed only where they visibly conflict with Apollo theming.
- Dark-mode document review may need careful contrast checks because Apollo dark uses different neutral surfaces than the current LoopDoc theme.
