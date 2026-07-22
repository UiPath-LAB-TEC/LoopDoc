/** A non-blocking diagnostic produced while deriving raw OCR page text. */
export interface RawOcrWarning {
  /** A stable description of the condition that made OCR text unavailable. */
  code: string;
  /** The affected zero-based page, when the condition can be attributed to one. */
  pageIndex?: number;
  /** A human-readable explanation of the condition. */
  message: string;
}

/** Raw OCR text that was safely derived for one document page. */
export interface RawOcrAvailablePage {
  /** Discriminant identifying a usable page. */
  status: 'available';
  /** The zero-based page index. */
  page: number;
  /** The exact, unmodified source-text slice for this page. */
  text: string;
}

/** A document page whose raw OCR text could not be safely derived. */
export interface RawOcrUnavailablePage {
  /** Discriminant identifying an unavailable page. */
  status: 'unavailable';
  /** The zero-based page index. */
  page: number;
  /** Null because no source-text slice can be safely provided. */
  text: null;
  /** The reason raw OCR text is unavailable for this page. */
  warning: RawOcrWarning;
}

/** The raw OCR state of one document page. */
export type RawOcrPage = RawOcrAvailablePage | RawOcrUnavailablePage;

/** Raw OCR page slices and their non-blocking diagnostics. */
export interface RawOcrPageSet {
  /** One result for each requested document page. */
  pages: RawOcrPage[];
  /** Diagnostics for unavailable pages and unassignable DOM data. */
  warnings: RawOcrWarning[];
}

/** Internal aggregation of the DOM data associated with one page index. */
interface PageData {
  /** Number of DOM page objects declaring this page index. */
  count: number;
  /** Whether every encountered word has a valid text index. */
  hasOnlyValidWordIndexes: boolean;
  /** Whether at least one word was encountered. */
  hasWords: boolean;
  /** The earliest valid word offset on the page. */
  start?: number;
  /** Every valid word offset associated with the page. */
  wordIndexes: number[];
}

/** A structurally valid immediate page range awaiting cross-page conflict checks. */
interface CandidatePageRange {
  /** The zero-based page index that owns the range. */
  pageIndex: number;
  /** The inclusive text offset at which the range starts. */
  start: number;
  /** The exclusive text offset at which the range ends. */
  end: number;
}

/** Returns an object record when a value can expose UiPath DOM properties. */
function objectValue(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/** Reads a UiPath property in camelCase or PascalCase form. */
function property(value: unknown, camelName: string, pascalName: string): unknown {
  const object = objectValue(value);
  return object ? object[camelName] ?? object[pascalName] : undefined;
}

/** Reads a UiPath array property, treating absent or malformed properties as empty. */
function arrayProperty(value: unknown, camelName: string, pascalName: string): unknown[] {
  const result = property(value, camelName, pascalName);
  return Array.isArray(result) ? result : [];
}

/** Returns whether a value is an integer within the specified half-open interval. */
function isIndexInRange(value: unknown, upperBound: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0 && value < upperBound;
}

/** Visits every word nested beneath a UiPath DOM page. */
function forEachWord(page: unknown, visit: (word: unknown) => void): void {
  arrayProperty(page, 'sections', 'Sections').forEach((section) => {
    arrayProperty(section, 'wordGroups', 'WordGroups').forEach((wordGroup) => {
      arrayProperty(wordGroup, 'words', 'Words').forEach(visit);
    });
  });
}

/** Creates a diagnostic and adds it to the result-wide warning collection. */
function unavailable(
  warnings: RawOcrWarning[],
  pageIndex: number | undefined,
  code: string,
  message: string
): RawOcrWarning {
  const warning = { code, ...(pageIndex === undefined ? {} : { pageIndex }), message };
  warnings.push(warning);
  return warning;
}

/**
 * Slices original OCR text into strict, page-associated ranges from UiPath DOM offsets.
 *
 * A page is available only when its DOM page index is unique and valid, all of its words
 * have valid offsets, and its direct next page supplies a valid end boundary.
 */
export function sliceRawOcrTextByPage(
  text: string,
  documentObjectModel: unknown,
  pageCount: number
): RawOcrPageSet {
  const warnings: RawOcrWarning[] = [];
  if (!Number.isInteger(pageCount) || pageCount < 0) {
    unavailable(warnings, undefined, 'invalid-page-count', 'Document page count must be a non-negative integer.');
    return { pages: [], warnings };
  }

  const pageData = Array.from({ length: pageCount }, (): PageData => ({
    count: 0,
    hasOnlyValidWordIndexes: true,
    hasWords: false,
    wordIndexes: [],
  }));

  arrayProperty(documentObjectModel, 'pages', 'Pages').forEach((page) => {
    const pageIndex = property(page, 'pageIndex', 'PageIndex');
    if (!isIndexInRange(pageIndex, pageCount)) {
      unavailable(warnings, undefined, 'invalid-page-index', 'A DOM page has no valid in-range page index.');
      return;
    }

    const data = pageData[pageIndex];
    data.count += 1;
    forEachWord(page, (word) => {
      data.hasWords = true;
      const indexInText = property(word, 'indexInText', 'IndexInText');
      if (!isIndexInRange(indexInText, text.length)) {
        data.hasOnlyValidWordIndexes = false;
        return;
      }
      data.start = data.start === undefined ? indexInText : Math.min(data.start, indexInText);
      data.wordIndexes.push(indexInText);
    });
  });

  const starts = pageData.map((data) =>
    data.count === 1 && data.hasWords && data.hasOnlyValidWordIndexes ? data.start : undefined
  );
  const candidateRanges = new Map<number, CandidatePageRange>();

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const data = pageData[pageIndex];
    const start = starts[pageIndex];
    const end = pageIndex === pageCount - 1 ? text.length : starts[pageIndex + 1];
    if (
      data.count === 1 &&
      data.hasWords &&
      data.hasOnlyValidWordIndexes &&
      start !== undefined &&
      end !== undefined &&
      start < end &&
      !data.wordIndexes.some((wordIndex) => wordIndex < start || wordIndex >= end)
    ) {
      candidateRanges.set(pageIndex, { pageIndex, start, end });
    }
  }

  const conflictingPageIndexes = new Set<number>();
  candidateRanges.forEach(({ pageIndex, start, end }) => {
    pageData.forEach((otherData, otherPageIndex) => {
      if (otherPageIndex !== pageIndex && otherData.wordIndexes.some((wordIndex) => wordIndex >= start && wordIndex < end)) {
        conflictingPageIndexes.add(pageIndex);
        conflictingPageIndexes.add(otherPageIndex);
      }
    });
  });

  const pages: RawOcrPage[] = [];

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const data = pageData[pageIndex];
    const start = starts[pageIndex];
    if (data.count !== 1) {
      const message = data.count === 0 ? 'No DOM page exists for this page index.' : 'Multiple DOM pages use this page index.';
      pages.push({ status: 'unavailable', page: pageIndex, text: null, warning: unavailable(warnings, pageIndex, 'invalid-page-index', message) });
      continue;
    }
    if (!data.hasWords) {
      pages.push({ status: 'unavailable', page: pageIndex, text: null, warning: unavailable(warnings, pageIndex, 'no-words', 'The DOM page has no words.') });
      continue;
    }
    if (!data.hasOnlyValidWordIndexes || start === undefined) {
      pages.push({ status: 'unavailable', page: pageIndex, text: null, warning: unavailable(warnings, pageIndex, 'invalid-word-index', 'The DOM page has a word without a valid text index.') });
      continue;
    }

    const end = pageIndex === pageCount - 1 ? text.length : starts[pageIndex + 1];
    if (end === undefined) {
      pages.push({ status: 'unavailable', page: pageIndex, text: null, warning: unavailable(warnings, pageIndex, 'missing-next-page-boundary', 'The next page has no valid text boundary.') });
      continue;
    }
    if (start >= end) {
      pages.push({ status: 'unavailable', page: pageIndex, text: null, warning: unavailable(warnings, pageIndex, 'invalid-page-boundary', 'The page text boundary is empty or out of order.') });
      continue;
    }
    if (data.wordIndexes.some((wordIndex) => wordIndex < start || wordIndex >= end)) {
      pages.push({ status: 'unavailable', page: pageIndex, text: null, warning: unavailable(warnings, pageIndex, 'word-index-crosses-page-boundary', 'A page word index falls outside its derived text boundary.') });
      continue;
    }
    if (conflictingPageIndexes.has(pageIndex)) {
      pages.push({ status: 'unavailable', page: pageIndex, text: null, warning: unavailable(warnings, pageIndex, 'cross-page-word-index-conflict', 'Page word indexes overlap another page’s derived text boundary.') });
      continue;
    }
    pages.push({ status: 'available', page: pageIndex, text: text.slice(start, end) });
  }

  return { pages, warnings };
}
