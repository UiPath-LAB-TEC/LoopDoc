import type { CanonicalIndexEntry, CanonicalIndexingState } from '@/types/canonical';
import {
  childrenForParent,
  INDEX_PARENT_CODES,
  matchCatalogCode,
  normalizeIndexCodeForMatching,
} from './catalog';

function compareCodes(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

function entryCodeKey(code: string): string {
  return normalizeIndexCodeForMatching(code);
}

function entryWithCode(code: string): CanonicalIndexEntry {
  const canonical = matchCatalogCode(code);
  const trimmedCode = code.trim();
  const finalCode = canonical ?? trimmedCode;
  return {
    id: `predicted:${entryCodeKey(finalCode)}`,
    code: finalCode,
    verified: false,
    source: 'predicted',
    warning: canonical ? undefined : 'Not in catalog',
  };
}

/** Returns an empty indexing state. */
export function emptyIndexingState(): CanonicalIndexingState {
  return { entries: [], warnings: [] };
}

/**
 * Parses upstream predicted index codes into enabled review state, or returns
 * undefined when indexing is disabled at the public input boundary.
 */
export function parsePredictedIndexCodes(input: unknown): CanonicalIndexingState | undefined {
  if (input === undefined || input === null) return undefined;

  if (!Array.isArray(input)) {
    return { entries: [], warnings: ['indexCodes must be a string array.'] };
  }

  const warnings: string[] = [];
  const entries: CanonicalIndexEntry[] = [];
  const seen = new Set<string>();
  let ignoredNonString = 0;

  input.forEach((item) => {
    if (typeof item !== 'string') {
      ignoredNonString += 1;
      return;
    }

    const trimmed = item.trim();
    if (!trimmed) return;

    const entry = entryWithCode(trimmed);
    const key = entryCodeKey(entry.code);
    if (seen.has(key)) return;
    seen.add(key);
    entries.push(entry);
  });

  if (ignoredNonString > 0) {
    warnings.push(`${ignoredNonString} non-string index code value${ignoredNonString === 1 ? '' : 's'} ignored.`);
  }

  return { entries, warnings };
}

/** Ensures a document indexing state exists and has valid arrays. */
export function ensureIndexingState(indexing: CanonicalIndexingState | undefined): CanonicalIndexingState {
  if (!indexing) return emptyIndexingState();
  return {
    entries: Array.isArray(indexing.entries) ? indexing.entries : [],
    warnings: Array.isArray(indexing.warnings) ? indexing.warnings : [],
  };
}

/** Adds a catalog-backed manual entry, verifying an existing predicted duplicate when present. */
export function addManualIndexEntry(
  indexing: CanonicalIndexingState,
  parent: string,
  child?: string
): CanonicalIndexingState {
  const canonicalParent = INDEX_PARENT_CODES.find(
    (code) => normalizeIndexCodeForMatching(code) === normalizeIndexCodeForMatching(parent)
  );
  if (!canonicalParent) return indexing;

  const childInput = child?.trim();
  const canonicalChild = childInput
    ? childrenForParent(canonicalParent).find(
        (code) => normalizeIndexCodeForMatching(code) === normalizeIndexCodeForMatching(childInput)
      )
    : null;
  if (childInput && !canonicalChild) return indexing;

  const canonical = canonicalChild ? `${canonicalParent} > ${canonicalChild}` : canonicalParent;

  const key = entryCodeKey(canonical);
  let matchedExisting = false;
  const entries = indexing.entries.map((entry) => {
    if (entryCodeKey(entry.code) !== key) return entry;
    matchedExisting = true;
    return { ...entry, code: canonical, verified: true };
  });

  if (matchedExisting) {
    return { ...indexing, entries };
  }

  return {
    ...indexing,
    entries: [
      ...indexing.entries,
      { id: `manual:${entryCodeKey(canonical)}`, code: canonical, verified: true, source: 'manual' },
    ],
  };
}

/** Removes one index entry by id. */
export function removeIndexEntry(indexing: CanonicalIndexingState, entryId: string): CanonicalIndexingState {
  return { ...indexing, entries: indexing.entries.filter((entry) => entry.id !== entryId) };
}

/** Marks one index entry verified by id. */
export function verifyIndexEntry(indexing: CanonicalIndexingState, entryId: string): CanonicalIndexingState {
  return {
    ...indexing,
    entries: indexing.entries.map((entry) =>
      entry.id === entryId ? { ...entry, verified: true } : entry
    ),
  };
}

/** Marks all current index entries verified. */
export function confirmIndexEntries(indexing: CanonicalIndexingState): CanonicalIndexingState {
  return { ...indexing, entries: indexing.entries.map((entry) => ({ ...entry, verified: true })) };
}

/** Sorts entries for display: verified alphabetized first, unverified alphabetized last. */
export function sortIndexEntriesForUi(entries: CanonicalIndexEntry[]): CanonicalIndexEntry[] {
  return [...entries].sort((a, b) => {
    if (a.verified !== b.verified) return a.verified ? -1 : 1;
    return compareCodes(a.code, b.code);
  });
}

/** Returns deduplicated final index code output sorted alphabetically. */
export function sortedFinalIndexCodes(indexing: CanonicalIndexingState | undefined): string[] {
  const codeByKey = new Map<string, string>();
  ensureIndexingState(indexing).entries.forEach((entry) => {
    if (typeof entry.code !== 'string') return;
    const code = entry.code.trim();
    if (!code) return;
    const canonical = matchCatalogCode(code) ?? code;
    codeByKey.set(entryCodeKey(canonical), canonical);
  });
  return Array.from(codeByKey.values()).sort(compareCodes);
}

/** Builds warning counts for indexing summary output. */
export function indexWarningCount(indexing: CanonicalIndexingState | undefined): number {
  const state = ensureIndexingState(indexing);
  return state.warnings.length + state.entries.filter((entry) => entry.warning).length;
}
