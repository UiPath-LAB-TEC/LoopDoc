# Raw OCR Text Viewer Specification

Reference ground truth: `planning/raw-ocr-text.questions.md`

## Context and Problem

UiPath Actions provide LoopDoc with:

- A source PDF or image.
- A whole-document raw OCR text artifact referenced by `TextPath`.
- A DOM artifact containing page and `IndexInText` metadata.

LoopDoc currently loads the OCR and DOM artifacts but does not let customers view the raw OCR text. Customers need an alternate document-viewer mode that displays the original OCR text for the currently selected page while retaining existing page navigation.

## Goals and Non-Goals

### Goals

- Let customers toggle between the source document and raw OCR text.
- Display only the OCR text corresponding to the current page.
- Preserve the original text artifact without reconstructing it from DOM words.
- Keep previous/next page navigation available in OCR mode.
- Handle unavailable or unusable OCR artifacts without blocking review.

### Non-Goals

- Reconstructing text from spatial DOM words.
- Correcting, normalizing, or repairing OCR text.
- Recovering missing text or DOM artifacts from alternate sources.
- Rendering OCR text spatially or reproducing source-document formatting.
- Adding OCR-text inputs to local uploads or generic canonical documents.
- Adding OCR text to review output or submission data.
- Providing split-screen or overlay presentation.
- Guaranteeing view-mode persistence across reloads or Actions.

## Functional Requirements

### Source and Page Mapping

1. The feature must use the original text loaded from the Action’s `TextPath`.
2. The displayed text must not be reconstructed from DOM word content.
3. DOM page and `IndexInText` metadata may be used only to identify page boundaries within the original text.
4. Page extraction must preserve the characters in the corresponding source-text slice without normalization or interpretation.
5. The viewer must display only the text associated with the shared current-page selection.
6. Previous-page and next-page controls must continue to update the current page in OCR mode.
7. Existing page-navigation keyboard shortcuts must continue to work in OCR mode.
8. Pages must remain zero-based internally and use the existing user-facing page numbering convention.
9. The source document must be the default presentation mode.

### OCR Presentation Mode

10. The viewer toolbar must provide a toggle between source-document and OCR-text modes.
11. OCR mode must replace the PDF/image page inside the existing viewer area.
12. OCR mode must not display source-page bounding boxes, connectors, validation popovers, or other spatial document overlays.
13. OCR content must be rendered as plain, read-only text.
14. OCR content must not be interpreted as HTML, Markdown, links, or other executable or formatted content.
15. Toggling back to source mode must restore the normal PDF/image presentation.

### Viewer Controls

16. Page navigation must remain enabled in OCR mode.
17. The following source-specific controls must be disabled in OCR mode:
    - Zoom in and out.
    - Fit-page control.
    - Rotation.
    - Focus mode.
    - Validation-overlay mode.
18. Disabling these controls must not overwrite their prior settings.
19. Returning to source mode must restore the settings that were active before OCR mode was enabled.

### Toggle Presentation and Accessibility

20. The toggle must appear in the document viewer toolbar rather than the application-wide header.
21. It must use an appropriate OCR or text-scanning icon, such as `ScanText`.
22. It must have a visually distinguishable active state.
23. It must be keyboard operable.
24. It must expose an accessible name describing the available action:
    - “Show OCR text” while source mode is active.
    - “Show source document” while OCR mode is active.
25. The same action descriptions must be available through a tooltip or equivalent visible affordance.

## Interfaces, Consumers, and Boundaries

### Inputs

The feature consumes existing UiPath Action artifacts:

- The unmodified OCR text artifact loaded from `TextPath`.
- The DOM artifact loaded from `DocumentObjectModelPath`.
- Existing canonical page count and current-page state.

No new Action input property or artifact format is required.

### Outputs

The feature is display-only. It must not:

- Modify OCR text or DOM data.
- Change extraction values or verification state.
- Add OCR content to validated extraction results.
- Change Action submission payloads.
- Affect whether a valid review may be submitted.

### Scope Boundary

Support is required only in UiPath Action review sessions supplied with the existing OCR text and DOM artifacts. No equivalent data contract is required for local or generic canonical-document modes.

## Data, State, and Compatibility

- The loaded original text must remain distinguishable from normalized DOM tokens.
- Source/OCR mode is transient viewer state and must not become part of canonical document or submission data.
- Source and OCR presentations must use the same current-page state rather than maintaining independent page selections.
- No persistence contract is required for the selected view mode across reloads or different Actions.
- Existing PDF/image rendering, field review, table review, and Action submission behavior must remain compatible.
- No new OCR artifact version or schema is required.

### Page Boundaries

Page boundaries must be derived from coherent, page-associated DOM `IndexInText` values. The resulting page content must be sliced directly from the original text.

The implementation must not:

- Concatenate DOM words.
- Substitute DOM word text for source text.
- Infer boundaries from whitespace.
- Clamp invalid indexes into apparently valid ranges.
- Display the entire document text as a fallback for one page.

## Error and Edge Behavior

1. The text and DOM artifacts may normally be assumed present and coherent.
2. A missing or unreadable text or DOM artifact must produce a visible, non-blocking warning.
3. An inconsistency that prevents page extraction must produce a visible, non-blocking warning.
4. OCR failures must not block source-document review or Action submission.
5. The system must not attempt to repair, reconstruct, or obtain replacement OCR data.
6. If OCR text cannot be determined for the current page, the viewer must not display guessed text. It must instead communicate that OCR text is unavailable for that page.
7. Valid OCR pages may remain usable when an error is isolated to another page.

**Recommendation:** When the required OCR artifacts are unavailable, the OCR toggle should be disabled rather than allowing entry into an unusable mode.

## Non-Functional Constraints

### Security and Privacy

- OCR text must remain within the existing Action review session and data-handling boundary.
- OCR text must be rendered as inert text to prevent source content from introducing markup or executable behavior.

### Accessibility

- Disabled controls must expose their disabled state.
- The toggle must provide an accessible name and visible indication of the active mode.
- OCR text must remain readable through normal browser and assistive-technology text presentation.

### Reliability

- OCR artifact failures must be isolated from the primary source-document review workflow.
- Switching presentation modes must not mutate source-specific viewer settings.

## Assumptions and Open Questions

### Assumptions

- Action-provided text and DOM artifacts are normally coherent.
- DOM `IndexInText` values refer to offsets in the provided original text artifact.
- Existing page count and DOM page numbering identify the same document pages.
- The source media is the actual PDF or image already displayed by the viewer.

### Open Questions

None blocking approval.

## Acceptance Criteria

1. A UiPath Action with coherent text and DOM artifacts initially displays the source PDF/image.
2. The viewer toolbar contains an accessible OCR toggle with an appropriate icon and tooltip.
3. Activating the toggle replaces the current source page with plain, uninterpreted OCR text from the original artifact.
4. The displayed OCR content corresponds only to the current page.
5. Moving forward or backward changes the displayed OCR text to the selected page.
6. Page-navigation keyboard shortcuts continue to work in OCR mode.
7. Zoom, fit, rotation, focus, and validation-overlay controls are disabled in OCR mode.
8. Returning to source mode restores the source page and the previous source-view settings.
9. OCR mode does not display bounding boxes, connectors, or spatial validation overlays.
10. Source text containing markup-like content is displayed literally and is not interpreted.
11. Missing, unreadable, or incoherent OCR artifacts result in a non-blocking warning.
12. OCR artifact failures do not prevent source-document review or submission.
13. The feature does not reconstruct text from DOM words or show whole-document text as a page fallback.
14. Action submission output remains unchanged.

## References

- `planning/raw-ocr-text.questions.md`
- `src/lib/uipath/validationArtifacts.ts`
- `src/lib/documentTokens.ts`
- `src/store/useUiPathValidationStore.ts`
- `src/store/useDocumentStore.ts`
- `src/components/viewer/DocumentViewer.tsx`
- `src/components/viewer/PdfPageCanvas.tsx`
- `DESIGN.md`

**Is this specification approved, or does it require revision?**
