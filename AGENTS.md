# AGENTS.md

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

## Task Delegation

Spawn subagents to isolate context, parallelize independent work, or offload bulk mechanical tasks. Don't spawn when the parent needs the reasoning, when synthesis requires holding things together, or when spawn overhead dominates.

Pick the cheapest model that can do the subtask well:
- gpt-5.4-mini: bulk mechanical work, no judgment
- gpt-5.3-codex: scoped research, code exploration, in-scope synthesis
- gpt-5.5: subtasks needing real planning or tradeoffs

If a subagent realizes it needs a higher tier than itself, return to the parent.

Parent owns final output and cross-spawn synthesis. User instructions override.

## Project Overview

LoopDoc is a Human-In-The-Loop (HITL) web interface for Intelligent Document Processing (IDP). The goal is a high-performance review UI that minimizes cognitive load: only surfaces low-confidence extractions, keeps extracted fields spatially linked to their source in the document, and supports keyboard-first navigation for fast verification throughput.

## Tech Stack

- **Framework**: Next.js 14+ with App Router and TypeScript
- **Styling/UI**: Tailwind CSS + Shadcn UI
- **State**: Zustand (low-latency, minimal re-renders)
- **Document Rendering**: `pdfjs-dist` for PDFs; HTML5 Canvas/`<img>` for raster images
- **Coordinate System**: Normalized (0–1) across both axes — all bounding box positions must be stored and passed in this format so they remain consistent across zoom levels and file types

## Architecture

The UI is composed of four collaborating modules:

### 1. Document Viewer ("The Source")
Hybrid renderer supporting PDF and images through a single consistent API. Renders an SVG overlay layer on top of the document for bounding boxes. Color codes boxes by confidence (red → yellow → green). Includes a Focus Engine that auto-zooms and centers on a field when it becomes active.

### 2. Extraction Panel ("The Target")
Dynamically renders form fields from a JSON schema (supports `text`, `date`, `number`, `boolean` types). Filters out high-confidence/verified fields by default, showing only fields that need attention. Keyboard navigation: `Tab` to move between fields, `Enter` to verify and advance to the next low-confidence field.

### 3. Table Validation Grid ("The Matrix")
Spreadsheet-like interface for tabular extracted data. Every grid cell is linked to a bounding box. Bi-directional sync: clicking a cell zooms the document to that cell's region; clicking a document region scrolls the grid to highlight the corresponding cell. Supports adding and deleting rows/columns.

### 4. Attribution & Relationship Engine ("The Link")
A drawing tool that lets users manually select a document region to assign as the source for a field. Renders SVG connector lines between active form fields and their linked bounding boxes in the viewer.

## Commands

```bash
npm run dev      # Start dev server (localhost:3000)
npm run build    # Production build + type-check
```

## Key source paths

| Path | Purpose |
|---|---|
| `src/lib/adapters/vendor.interface.ts` | `VendorAdapter` interface — implement to add a new IDP vendor |
| `src/lib/adapters/uipath/index.ts` | UiPath Document Understanding adapter |
| `src/lib/adapters/registry.ts` | Auto-detection + adapter registry — register new vendors here |
| `src/types/canonical.ts` | Internal normalized types shared by all components |
| `src/store/useDocumentStore.ts` | Zustand store — all document + UI state lives here |
| `src/components/viewer/BboxOverlay.tsx` | SVG bbox overlay (viewBox 0 0 1 1, preserveAspectRatio none) |
| `src/components/viewer/DocumentViewer.tsx` | Document image renderer + focus engine |
| `src/components/panel/ExtractionPanel.tsx` | Fields + Tables tab panel |
| `src/components/table/TableGrid.tsx` | Table validation grid with bi-directional sync |
| `public/demo/` | Demo JSON files served for the demo buttons on the upload page |

## Code Style
- Read `DESIGN.md` when modifying CSS files.
- TypeScript/JavaScript/CSS:
    - 2-space indent
    - Document all methods, types and interfaces with JSDoc comments
    - Keep `*.test.ts` files in same directory as corresponding `*.ts` file
- Commits: 
    - Use Conventional Commit format
    - **Commit Types:** `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`

## UiPath coordinate format

UiPath `Boxes` are `[y_top, x_left, width, height]` in absolute pixels. `PageWidth` and `PageHeight` are provided per-token. Normalization: `x = box[1]/PageWidth`, `y = box[0]/PageHeight`.
