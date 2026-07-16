import type { DuFramework } from '@uipath/uipath-typescript/document-understanding';
import type { DocumentToken, NormalizedBBox } from '@/types/canonical';

type SdkDocumentEntity = DuFramework.DocumentEntity;
type SdkPage = DuFramework.Page;
type SdkPageSection = DuFramework.PageSection;
type SdkWordGroup = DuFramework.WordGroup;
type SdkWord = DuFramework.Word;
type SdkResultsValueTokens = DuFramework.ResultsValueTokens;

/** A normalized rectangular drag region on one document page. */
export interface TokenSelectionRect extends NormalizedBBox {}

type UiPathObject = Record<string, unknown>;

function objectValue(value: unknown): UiPathObject | null {
  return value && typeof value === 'object' ? (value as UiPathObject) : null;
}

function prop<T = unknown>(value: unknown, camelName: string, pascalName: string): T | undefined {
  const object = objectValue(value);
  if (!object) return undefined;
  return (object[camelName] ?? object[pascalName]) as T | undefined;
}

function arrayProp<T>(value: unknown, camelName: string, pascalName: string): T[] {
  const next = prop<unknown>(value, camelName, pascalName);
  return Array.isArray(next) ? (next as T[]) : [];
}

function numberProp(value: unknown, camelName: string, pascalName: string): number | undefined {
  const next = prop<unknown>(value, camelName, pascalName);
  return typeof next === 'number' && Number.isFinite(next) ? next : undefined;
}

function stringProp(value: unknown, camelName: string, pascalName: string): string | undefined {
  const next = prop<unknown>(value, camelName, pascalName);
  return typeof next === 'string' ? next : undefined;
}

function numberArrayProp(value: unknown, camelName: string, pascalName: string): number[] | null {
  const next = prop<unknown>(value, camelName, pascalName);
  if (!Array.isArray(next)) return null;
  const numbers = next.filter((item): item is number => typeof item === 'number' && Number.isFinite(item));
  return numbers.length === next.length ? numbers : null;
}

function pageSize(page: SdkPage | UiPathObject): { width: number; height: number } | null {
  const size = numberArrayProp(page, 'size', 'Size');
  const width = size && size.length >= 4 ? size[2] : size?.[0] ?? 0;
  const height = size && size.length >= 4 ? size[3] : size?.[1] ?? 0;
  return width > 0 && height > 0 ? { width, height } : null;
}

function pageNumber(page: SdkPage | UiPathObject, fallback: number): number {
  return numberProp(page, 'pageIndex', 'PageIndex') ?? fallback;
}

function normalizeWordBox(
  page: number,
  box: number[] | null,
  size: { width: number; height: number }
): NormalizedBBox | null {
  if (!box || box.length < 4) return null;
  const [top, left, width, height] = box;
  if (![top, left, width, height].every(Number.isFinite)) return null;
  if (width <= 0 || height <= 0) return null;

  return {
    page,
    x: left / size.width,
    y: top / size.height,
    w: width / size.width,
    h: height / size.height,
  };
}

function tokenFromWord(
  word: SdkWord | UiPathObject,
  page: number,
  size: { width: number; height: number },
  tokenIndex: number
): DocumentToken | null {
  const text = stringProp(word, 'text', 'Text')?.trim();
  if (!text) return null;

  const bbox = normalizeWordBox(page, numberArrayProp(word, 'box', 'Box'), size);
  if (!bbox) return null;

  const token: DocumentToken = {
    id: `p${page}-w${tokenIndex}`,
    page,
    text,
    bbox,
    indexInText: numberProp(word, 'indexInText', 'IndexInText') ?? tokenIndex,
  };

  const visualLineNumber = numberProp(word, 'visualLineNumber', 'VisualLineNumber');
  if (visualLineNumber !== undefined) token.visualLineNumber = visualLineNumber;

  const ocrConfidence = numberProp(word, 'ocrConfidence', 'OcrConfidence');
  if (ocrConfidence !== undefined) token.ocrConfidence = ocrConfidence;

  return token;
}

/** Normalizes UiPath DOM words into LoopDoc OCR document tokens. */
export function normalizeDocumentTokens(documentObjectModel: SdkDocumentEntity | unknown): DocumentToken[] {
  const tokens: DocumentToken[] = [];
  let tokenIndex = 0;

  arrayProp<SdkPage | UiPathObject>(documentObjectModel, 'pages', 'Pages').forEach((page, pageIndex) => {
    const size = pageSize(page);
    if (!size) return;

    const currentPage = pageNumber(page, pageIndex);
    arrayProp<SdkPageSection | UiPathObject>(page, 'sections', 'Sections').forEach((section) => {
      arrayProp<SdkWordGroup | UiPathObject>(section, 'wordGroups', 'WordGroups').forEach((group) => {
        arrayProp<SdkWord | UiPathObject>(group, 'words', 'Words').forEach((word) => {
          const token = tokenFromWord(word, currentPage, size, tokenIndex);
          tokenIndex += 1;
          if (token) tokens.push(token);
        });
      });
    });
  });

  return tokens;
}

function rectsIntersect(a: NormalizedBBox, b: NormalizedBBox): boolean {
  if (a.page !== b.page) return false;
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Returns current-page OCR tokens intersecting a normalized drag rectangle. */
export function selectTokensInRect(
  tokens: DocumentToken[],
  currentPage: number,
  rect: TokenSelectionRect
): DocumentToken[] {
  return tokens.filter((token) => token.page === currentPage && rectsIntersect(token.bbox, rect));
}

function tokenLineKey(token: DocumentToken): string {
  return token.visualLineNumber === undefined
    ? `p:${token.page}:y:${token.bbox.y}`
    : `p:${token.page}:line:${token.visualLineNumber}`;
}

function compareTokenReadingOrder(a: DocumentToken, b: DocumentToken): number {
  if (a.page !== b.page) return a.page - b.page;

  const aLine = a.visualLineNumber;
  const bLine = b.visualLineNumber;
  if (aLine !== undefined && bLine !== undefined) {
    if (aLine !== bLine) return aLine - bLine;
    if (a.bbox.x !== b.bbox.x) return a.bbox.x - b.bbox.x;
    if (a.bbox.y !== b.bbox.y) return a.bbox.y - b.bbox.y;
    return a.indexInText - b.indexInText;
  }
  if (aLine !== undefined && bLine === undefined) return a.bbox.y - b.bbox.y;
  if (aLine === undefined && bLine !== undefined) return a.bbox.y - b.bbox.y;

  if (a.bbox.y !== b.bbox.y) return a.bbox.y - b.bbox.y;
  if (a.bbox.x !== b.bbox.x) return a.bbox.x - b.bbox.x;
  return a.indexInText - b.indexInText;
}

/** Assembles selected OCR tokens into reviewer text with visual-line breaks. */
export function assembleTokenSelectionText(tokens: DocumentToken[]): string {
  const ordered = [...tokens].sort(compareTokenReadingOrder);
  const lines: string[][] = [];
  let currentLineKey: string | null = null;

  ordered.forEach((token) => {
    const lineKey = tokenLineKey(token);
    if (lineKey !== currentLineKey) {
      lines.push([]);
      currentLineKey = lineKey;
    }
    lines[lines.length - 1].push(token.text);
  });

  return lines.map((line) => line.join(' ')).join('\n');
}

/** Returns tokens by selected id while preserving selection order. */
export function selectedTokensById(tokens: DocumentToken[], tokenIds: string[]): DocumentToken[] {
  const tokenById = new Map(tokens.map((token) => [token.id, token]));
  return tokenIds.map((id) => tokenById.get(id)).filter((token): token is DocumentToken => Boolean(token));
}
