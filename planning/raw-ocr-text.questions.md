# Raw OCR Text Viewer Questions

## Ground-truth Q&A

### Source data and scope

1. **What content constitutes “raw OCR text”?**  
   Use the original whole-document text artifact referenced by the UiPath Action's `TextPath`. Preserve that artifact's text rather than reconstructing content from DOM words.

2. **How should the whole-document text be separated by page?**  
   Use the DOM words' `IndexInText` metadata only to locate page boundaries in the original text. DOM content must not be used to reconstruct, normalize, or substitute for the source text.

3. **Which review contexts must support OCR text?**  
   Only UiPath Action reviews that provide the existing text and DOM artifacts. Do not add OCR inputs or recovery behavior for local uploads or generic canonical documents.

4. **May the feature repair or compensate for missing artifacts?**  
   No. The text and DOM artifacts are expected Action inputs. Make no effort to reconstruct, infer, fetch from an alternate source, or otherwise correct missing artifacts.

### Viewer behavior

5. **Where should the OCR toggle appear?**  
   In the document viewer toolbar, not the application-wide header.

6. **What does OCR mode replace?**  
   It replaces the currently rendered PDF/image page within the viewer. It is not an overlay or split view. Document bounding boxes, connectors, and other source-page interactions are not displayed in OCR mode.

7. **Which page's OCR text should be displayed?**  
   Only the current page's original text slice. Existing previous/next page controls and page keyboard shortcuts continue to select the displayed OCR page.

8. **How should OCR text be rendered?**  
   As plain, uninterpreted, read-only text. It must not be processed as HTML, Markdown, links, or spatial DOM content.

9. **What is the default mode?**  
   The actual PDF/source document is the default view.

10. **Must view mode or current-page state follow a special persistence/reset lifecycle?**  
    No. Preserving the current page when toggling or resetting mode when another document loads is acceptable incidental behavior, but no implementation effort or contract is required for it beyond the source view being the default.

### Controls and accessibility

11. **What happens to source-specific viewer controls in OCR mode?**  
    Disable zoom, fit, rotation, focus mode, and validation-overlay controls. Retain their prior settings so they are restored when OCR mode is turned off. Keep page navigation enabled.

12. **How should the toggle communicate its purpose and state?**  
    Use an icon-only toolbar button with a recognizable OCR/text-scanning icon, such as `ScanText`. It must have a clear active state, a tooltip, and accessible labels that communicate “Show OCR text” and “Show source document” as appropriate.

### Failure behavior

13. **What happens when text or DOM input is missing or unreadable?**  
    Show a non-blocking warning. The source-document review and submission workflow remains available; no missing-data recovery is required.

14. **What happens if provided artifacts are incoherent?**  
    Artifact coherence may be assumed. If incoherence nevertheless causes an OCR display error, show a non-blocking warning rather than blocking the review. Do not guess, repair offsets, reconstruct text, or display the whole document as a page fallback.

## Relevant project evidence

- Action artifact loading already exposes the original OCR artifact as `LoadedValidationArtifacts.text` and the DOM as `LoadedValidationArtifacts.documentObjectModel` in `src/lib/uipath/validationArtifacts.ts`.
- DOM normalization already recognizes page numbers and `IndexInText` metadata in `src/lib/documentTokens.ts`.
- The shared zero-based current page and page count are managed by `src/store/useDocumentStore.ts`; viewer page navigation and the inline viewer toolbar are in `src/components/viewer/DocumentViewer.tsx`.
- Only the current PDF page is rendered by `src/components/viewer/PdfPageCanvas.tsx`.
