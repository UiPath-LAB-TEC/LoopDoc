# Modular HITL Web Interface for IDP (Intelligent Document Processing)

## 🎯 Goal
Build a high-performance, modern Human-In-The-Loop (HITL) interface designed to minimize cognitive load and reduce average document handling time by maximizing the efficiency of data validation and correction.

## 🚀 Core UX Principles
- **Minimize Cognitive Load**: Only surface what needs attention (confidence-driven workflow).
- **Reduce Mouse Travel**: Keyboard-first navigation and bi-directional spatial mapping.
- **Spatial Context**: Maintain a constant, synchronized link between extracted values and their source in the document.

---

## 🛠 Technical Stack
- **Framework**: Next.js 14+ (App Router) & TypeScript
- **Styling/UI**: Tailwind CSS + Shadcn UI (High-density professional layout)
- **State Management**: Zustand (Low-latency synchronization)
- **Document Rendering**: `pdfjs-dist` for PDFs, HTML5 Canvas/Img for raw images.
- **Coordinate System**: Normalized coordinate system (0-1) to ensure consistency across zoom levels and file formats.

---

## 🏗 Architecture & Modules

### 1. Unified Document Viewer ("The Source")
- **Hybrid Renderer**: Supports PDF and Image files with a consistent API.
- **SVG Overlay Layer**: Renders bounding boxes as interactive SVG elements.
    - **Color Coding**: Red (Low Confidence) $\rightarrow$ Yellow $\rightarrow$ Green (High Confidence).
    - **Interactive Handles**: Direct manipulation of bounding box coordinates on the document.
- **Focus Engine**: Automated zoom and centering logic to bring specific fields into view instantly upon selection.

### 2. Modular Extraction Panel ("The Target")
- **Dynamic Field Engine**: Renders specialized inputs based on a JSON schema (text, date, number, boolean).
- **Confidence Filtering**: Toggle to hide verified/high-confidence fields, focusing user attention only on errors.
- **Keyboard Accelerators**: `Tab` for navigation, `Enter` to verify and jump to the next low-confidence field.

### 3. Table Validation Grid ("The Matrix")
- **Cell-to-Box Mapping**: A spreadsheet-like interface where every cell is linked to a specific bounding box in the document.
- **Bi-directional Sync**: 
    - Click Cell $\rightarrow$ Document zooms to coordinates.
    - Click Document Region $\rightarrow$ Grid scrolls to and highlights corresponding cell.
- **Structural Editing**: Ability to add/delete rows and columns dynamically.

### 4. Attribution & Relationship Engine ("The Link")
- **Reference Drawing Tool**: Manual selection of document regions to assign as references for extracted fields.
- **Visual Anchors**: SVG paths (connecting lines) that visually tie an active form field to its source bounding box in the viewer.

---

## 📈 UX Optimization Goals
| Feature | Expected Impact |
| :--- | :--- |
| **Auto-Zoom** | Eliminates manual scrolling/searching for source text. |
| **Confidence Filter** | Reduces review volume by $\approx 60-80\%$. |
| **Keyboard-First** | Dramatically increases verification speed per field. |
| **Grid View** | Simplifies complex table validation vs. list-based matching. |

---

### Completed Improvements
- [x] **Table validation metrics**: Added table-level and table-field-level stats next to Table validation: total, verified, and to-review counts.
- [x] **Table row highlighting**: Selecting a table row or cell highlights the whole row in the grid and highlights all row fields on the document.
- [x] **Smart whitespace row highlight**: The document only highlights whitespace between table values when the extracted boxes are horizontally aligned. If row values are staggered or multiline, only individual fields are highlighted.
- [x] **Document auto-scroll**: Clicking or advancing to a field or table cell scrolls the document so the active extraction is visible.
- [x] **Popup-aware document scroll**: Field focus now also scrolls the validation popup fully into view after it renders, so off-screen fields do not leave the popup clipped.
- [x] **Floating validation popout**: Added an on-document validation card near the selected field or cell with value editing, confidence, verify, Enter to confirm, and Esc to close.
- [x] **Popover positioning refinements**: Moved the popout below the extraction with a larger gap so it does not cover the source value.
- [x] **Aligned table row popup**: For table rows that are a horizontal line, the popup shows all fields in that row. Enter walks through unconfirmed fields in that row, including missing ones.
- [x] **Unified review queue**: Fields and table cells now share one review queue. Enter accepts the current item, while Tab and Shift+Tab move through unverified regular fields and table fields.
- [x] **Auto-select first review item**: Loading or restoring a document now selects the first unverified item automatically.
- [x] **Adaptive validation zoom**: Selecting a field or table cell exits Fit mode and zooms in automatically for validation, capped at 225%.
- [x] **Long value readability**: Autosized the validation popup and editable value area for long field and table-cell values, with monospace text and cursor placement at the end of the value.
- [x] **Multi-line extraction placement**: Used the full page-level extraction bounds for focus and popup placement so multi-line values remain visible and the popup does not cover later lines.
- [x] **Wrapped value expansion**: Resized popup textareas from rendered content height so word-wrapped field and table-cell values are not clipped.
- [x] **Dynamic context-column inference**: Added a task-time review profile that detects repeated relationship/context columns, hides them from normal row validation, and shows them as table context.
- [x] **Editable row context**: Included inferred context fields in the row popup so account/entity relationship values can be corrected quickly without reintroducing them to the main row review queue.
- [x] **Original-value undo**: Added Ctrl+Z/Cmd+Z to restore the active field or table cell to its original extracted value, including undoing accidental missing marks.
- [x] **Persistent table column widths**: Added adjustable table columns with saved per-document-type/table/column widths so future tasks reuse the reviewer's layout.
- [x] **Table row deletion**: Added a row-level delete action for accidental rows, with confirmation when the row already contains review data or source-backed values.
- [x] **Draggable validation popup**: Made the popup header movable within the document page so reviewers can reveal nearby source fields when the popup covers useful context.
- [x] **Queue-first submit flow**: Submit now completes the current task and advances directly to the next queue item without downloading JSON; manual export remains available separately.
- [x] **One-key accept/correct flow**: Kept the validation popout focused with Enter to accept, typing to edit the draft, Tab and Shift+Tab to move through unconfirmed items without committing changes, M to mark missing, and Esc to close.
- [x] **Clear table validation metrics**: Clarified table summary counts by separating table-level totals from table-cell totals and marking aggregate counts as applying across all tables.
- [x] **Mark missing workflow**: Added field and table-cell missing actions that clear the value, set the item missing, verify it, and optionally advance.
- [x] **Whole-row confirmation**: Added Shift+Enter and a row-level confirm button to commit every visible row draft, verify the entire row, and advance.
- [x] **Persist review preferences**: Validation zoom level, focus mode, and popup mode are persisted in localStorage via Zustand and restored on reload.
- [x] **Focus mode toggle**: Added a Crosshair toggle in the viewer toolbar to enable/disable the auto-zoom and auto-scroll focus engine. Blue = on, dimmed = off.
- [x] **Popup mode toggle**: Added a Rows2 toggle in the viewer toolbar with three modes — `row` (row-group popup, all cells in a horizontal row shown together), `cell` (single-cell popup only), and `off` (no validation popup). Mode label shown inline next to the icon.

### Next Steps
- [x] **Review progress indicator**: Show `Reviewing 7 of 42` in the popout and maybe in the top bar.
- [ ] **Batch accept high-confidence values**: Add a command to verify all high-confidence, non-missing items so humans only review risky values.
- [x] **Reason labels**: Show why the item is in the queue, such as `Missing`, `Low confidence`, or `Unconfirmed`.
- [x] **Queue filtering**: Toggle between `Needs review only` and `All unconfirmed`.
- [x] **Better missing-value UX**: Make missing fields visually distinct in the popup, with clearer empty-state styling and quick skip/confirm behavior.
- [x] **Persist review preferences**: Remember validation zoom, focus mode, and whether the user prefers row-group popups.
- [x] **Field type symbols**: Add compact symbols or icons indicating field type.
