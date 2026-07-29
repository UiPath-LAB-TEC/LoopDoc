# Indexing Validation Questions

## Ground-truth Q&A

### Input and catalog

1. **What shape should upstream predicted indexing use?**  
   Use a direct JSON string array named `indexCodes`, where each entry is one index code in either parent-only (`"Replacement"`) or parent-child (`"FullSurrender > ACH Surrenders"`) format.

2. **Where should `indexCodes` be read from?**  
   In UiPath mode, read only the `indexCodes` task input property. Do not add alternate casing fallbacks such as `IndexCodes`. In local/demo mode, also support a top-level `indexCodes` array beside the local extraction payload.

3. **What does `indexCodes` represent?**  
   It represents per-document predicted indexing values requiring validation, not the full allowed catalog.

4. **How should the full allowed catalog be provided?**  
   Hard-code the supplied index list as typed product configuration in the codebase, such as `src/lib/indexing/catalog.ts`.

5. **Can parent-only entries be valid?**  
   Yes. Standalone parent lines in the supplied list are evidence that parent-only indexing can be applied without child labels.

6. **Can a reviewer apply multiple children under the same parent?**  
   Yes. Each selected entry is its own unit. A document may contain `Parent > Child A`, `Parent > Child B`, and/or `Parent` as separate selected entries.

7. **Should selecting a child automatically emit the standalone parent too?**  
   No. Output only the exact selected entries. Do not add implied parent entries.

8. **Should duplicate selected entries be allowed?**  
   Duplicate add attempts are allowed but have no effect on the selected list. If a manual add duplicates an existing unverified predicted entry, merge by marking that predicted entry verified. Exact duplicate predictions are merged on load and remain unverified until reviewer action.

9. **How should duplicate detection compare strings?**  
   Deduplicate case-insensitively after trimming and normalizing whitespace around `>`.

10. **How should malformed `indexCodes` input be handled?**  
    Missing `indexCodes` means an empty list. If `indexCodes` is present but malformed or contains non-string items, warn inline in the Indexing section but keep the app usable. Ignore unreadable/non-string items, trim strings, drop empty strings, and merge duplicates.

11. **How should case and separator whitespace be normalized?**  
    Matching is case-insensitive. Whitespace around the `>` separator is normalized for matching, so `FullSurrender>ACH Surrenders`, `FullSurrender   >   ACH Surrenders`, and `fullsurrender > ach surrenders` all match the canonical catalog entry. Preserve canonical catalog casing in display/output when a catalog match exists.

12. **Can manual additions create out-of-catalog values?**  
    No. Manual additions must use the known catalog parent list and known child list. Out-of-catalog entries can only exist if received as predictions and left untouched.

13. **Can out-of-catalog predictions be retained?**  
    Yes. Display them with a non-blocking warning. Reviewers may verify and submit them as-is, or remove them. They are not required to remove them.

14. **If an out-of-catalog prediction is removed, can it be re-added manually?**  
    No. Manual entries are restricted to the catalog.

### Verification and review flow

15. **Should indexing have one global verified flag?**  
    No. Use per-entry verification state to match the existing field/cell pattern.

16. **Which index entries need verification?**  
    Predicted entries start unverified. Manually added entries are verified immediately. Removing a predicted entry removes its review burden. Removing then re-adding the same catalog code creates a verified manual entry.

17. **Should unverified predicted index entries participate in submit guard behavior?**  
    Yes. Submit guard should include unverified predicted index entries, and auto-confirm should verify them along with fields/tables.

18. **Should index entries participate in the review queue?**  
    Yes. Unverified index entries appear before fields in the review queue. Enter on an active index entry verifies it and advances to the next review target.

19. **Should activating an index entry focus the document viewer?**  
    No. Index codes have no source attribution, so the viewer should remain unchanged.

20. **How should read-only UiPath mode affect indexing?**  
    Follow existing read-only restrictions: display indexing and warnings, but disable add/remove/verify actions and keep submit restrictions unchanged.

### UI behavior

21. **Where should the indexing UI live?**  
    Add an always-visible Indexing section above Fields in the right-side `ExtractionPanel`.

22. **Should the Indexing section appear when there are no selected index codes?**  
    Yes. It must show an empty state plus picker so reviewers can manually add catalog entries.

23. **How should manual add UI work?**  
    Use a typeable parent dropdown followed by a typeable child dropdown filtered by parent. Select a parent, then immediately focus the child input. Add either parent-only or parent+child as one selected entry.

24. **How should keyboard behavior work in the typeaheads?**  
    While a dropdown is open, `Tab` moves highlight to the next option, `Shift+Tab` moves highlight to the previous option, and `Enter` selects the highlighted option. `Shift+Enter` adds the currently valid parent-only or parent+child entry. `Ctrl/Cmd+Enter` remains global submit. Existing Enter behavior outside indexing inputs remains unchanged.

25. **How does a reviewer add a parent-only entry after selecting a parent?**  
    With the child input focused and no child selected, press `Shift+Enter`, or click the Add/submit button.

26. **How should selected entries be removed?**  
    Each row has a visible remove button. `Delete` or `Backspace` removes the active index row when focus is not inside a typeahead input. No confirmation dialog is needed.

27. **Should selected entries be editable inline?**  
    No. Corrections use remove + add.

28. **Where should warnings appear?**  
    Follow existing inline warning patterns. Show row-level warning badges/icons for out-of-catalog entries and a compact section-level warning/count for malformed ignored input. Do not use global app errors and do not block submit.

### Ordering and output

29. **How should selected entries be ordered in the UI?**  
    Alphabetize selected entries case-insensitively. For validation ergonomics, group unverified predicted entries together at the bottom of the Indexing section, also alphabetized. Verified entries, including manual additions, appear alphabetized above them.

30. **How should final `indexCodes` output be ordered?**  
    The final submitted `indexCodes` array should always be alphabetized because unverified entries will have been explicitly or auto-confirmed by submit time.

31. **Where should index codes appear in final submitted output?**  
    Include a separate top-level `indexCodes` array in LoopDoc validated output and UiPath Action Center outputs. Do not put index codes inside the DU validated extraction result artifact.

32. **What should the final submitted `indexCodes` contain?**  
    Only the alphabetized string array. Do not include verification, source, warning, or malformed-input metadata in the submitted output.

33. **Should reviewers be allowed to submit with zero selected index codes?**  
    Yes. Empty final indexing is valid and should submit as `indexCodes: []`.

34. **Should UiPath outputs include `indexCodes` directly?**  
    Yes. Add `indexCodes` directly alongside `validatedExtractionResultsPath`, `reviewSummary`, and `reviewStatus`. This may be revised later if integration issues arise.

35. **Should summary/reviewSummary include index counts?**  
    Yes. Extend the existing summary with `totalIndexCodes`, `verifiedIndexCodes`, `unverifiedIndexCodes`, and `indexCodeWarnings`.

### Data model and persistence

36. **Where should index review state live internally?**  
    Add optional `indexing` state to `CanonicalDocument` so local task save/restore and canonical export persist indexing review state.

37. **What internal shape should indexing use?**  
    Store entries with at least `code`, `verified`, `source: 'predicted' | 'manual'`, and warning metadata as needed, plus section-level warnings for malformed input.

38. **If a manual duplicate verifies a predicted entry, what should its source be?**  
    Keep `source: 'predicted'` and set `verified: true`, preserving provenance while marking it validated.

39. **Should canonical export differ from submitted output?**  
    Yes. Canonical/review-state export should include full indexing review state so review can resume. Final validated submit output should include only the clean `indexCodes` array.

### Testing

40. **What tests are expected?**  
    Add minimal tests for functional units only: catalog matching/normalization, duplicate merging, predicted vs manual verification behavior, ordering, malformed input warnings where practical, and output shape.

### Planning artifacts

41. **What topic name should planning files use?**  
    Use `indexing-validation`, producing `planning/indexing-validation.questions.md` and `planning/indexing-validation.plan.md`.
