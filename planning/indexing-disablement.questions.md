# Indexing Disablement Questions

## Ground-truth Q&A

1. **Which indexing capability is in scope?**  
   Document-level indexing supplied through the Action input `indexCodes`. Numeric table, page, and OCR indexes are unrelated and must not change.

2. **How does a workflow select its indexing mode?**  
   `indexCodes` omitted or explicitly set to `null` means indexing is disabled. A string array means indexing is enabled; this includes an empty array, which enables indexing with no predicted codes. Presence of an array is the opt-in signal.

3. **Why must omission disable indexing?**  
   Workflows created before indexing support do not supply `indexCodes` and must remain document-validation-only. Enabling indexing merely because the application gained the feature would introduce behavior those workflows neither require nor expect.

4. **Should a separate enablement flag be introduced?**  
   No. Nullable/optional `indexCodes` expresses the required modes without creating two inputs that could contradict each other.

5. **What indexing behavior remains when indexing is disabled?**  
   None. The Indexing section must be absent, and indexing must not participate in review navigation, keyboard actions, counts, warnings, submit guards, auto-confirmation, or any other review behavior. Document field and table validation must remain available and unchanged.

6. **Can a reviewer change the indexing mode within LoopDoc?**  
   No. The incoming workflow contract determines the mode. A workflow either requires indexing or prohibits it; indexing cannot be introduced into a workflow that does not expect it.

7. **What should completion return for `indexCodes`?**  
   Preserve the mode: return `null` when indexing is disabled and a string array when enabled, including `[]` for enabled indexing with no selected codes. This prevents a chained Action from converting disabled indexing into enabled-empty indexing.

8. **How should malformed non-null input behave?**  
   Preserve the existing tolerant indexing behavior. A non-null, non-array value opts into indexing but yields no predicted entries and displays a non-blocking malformed-input warning. Invalid array members are ignored with the existing warning behavior. Malformed values must not silently disable indexing.

9. **Must the public schema describe these semantics?**  
   Yes. `indexCodes` must be optional and nullable on input and nullable on output. Valid input is a string array, `null`, or omission; malformed non-null values may be tolerated at runtime but must not be schema-valid.

10. **Where must mode selection behave consistently?**  
    Across the real UiPath Action runtime, local Action emulator, local queue/persistence, legacy saved documents, reloads, and relevant export/import paths. An explicit nested `null` must not be lost through fallback behavior. The same document and configuration must not change mode for environment-specific or opaque reasons.

11. **How should legacy saved documents with no indexing state open?**  
    With indexing disabled. Absence consistently means disabled for both legacy Action inputs and legacy persisted documents.

12. **Which existing indexing behavior remains when an array enables indexing?**  
    Existing indexing validation behavior remains in force, including prediction parsing, manual additions, verification, warnings, review ordering, submission rules, and alphabetized array output. This change only governs whether that capability is active.

13. **What indexing information should appear in `reviewSummary` when indexing is disabled?**  
    Omit indexing-specific summary properties entirely. Do not emit zero-valued indexing counts. When indexing is enabled, preserve the existing indexing summary properties and behavior.
