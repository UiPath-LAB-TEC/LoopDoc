import type { DuFramework } from '@uipath/uipath-typescript/document-understanding';

export type ContentValidationData = DuFramework.ContentValidationData;

const REQUIRED_NUMBER_FIELDS = ['bucketId', 'folderId'] as const;
const CONTENT_VALIDATION_KEYS = {
  AdditionalDataPath: 'additionalDataPath',
  AutomaticExtractionResultsPath: 'automaticExtractionResultsPath',
  BucketId: 'bucketId',
  BucketName: 'bucketName',
  CustomizationInfoPath: 'customizationInfoPath',
  DocumentId: 'documentId',
  DocumentObjectModelPath: 'documentObjectModelPath',
  DocumentPath: 'documentPath',
  EncodedDocumentPath: 'encodedDocumentPath',
  ExtractorPayloadsPath: 'extractorPayloadsPath',
  FolderId: 'folderId',
  FolderKey: 'folderKey',
  OriginalDocumentFileName: 'originalDocumentFileName',
  ShowOnlyRelevantPageRange: 'showOnlyRelevantPageRange',
  TaxonomyPath: 'taxonomyPath',
  TextPath: 'textPath',
  ValidatedExtractionResultsPath: 'validatedExtractionResultsPath',
} as const;

/**
 * Converts Action Center's .NET-style ContentValidationData keys to SDK camelCase keys.
 */
export function normalizeContentValidationData(value: unknown): ContentValidationData {
  if (!value || typeof value !== 'object') return {};

  const source = value as Record<string, unknown>;
  const normalized: Record<string, unknown> = { ...source };

  Object.entries(CONTENT_VALIDATION_KEYS).forEach(([pascalKey, camelKey]) => {
    if (pascalKey in source && !(camelKey in normalized)) {
      normalized[camelKey] = source[pascalKey];
    }
    delete normalized[pascalKey];
  });

  return normalized as ContentValidationData;
}

/**
 * Returns true when a value is a usable UiPath ContentValidationData payload.
 */
export function isContentValidationData(value: unknown): value is ContentValidationData {
  const candidate = normalizeContentValidationData(value) as Record<string, unknown>;

  return REQUIRED_NUMBER_FIELDS.every((field) => typeof candidate[field] === 'number');
}

/**
 * Asserts that a value is UiPath ContentValidationData and returns it.
 */
export function assertContentValidationData(value: unknown): ContentValidationData {
  const normalized = normalizeContentValidationData(value);
  if (!isContentValidationData(normalized)) {
    throw new Error('UiPath action input is missing a valid contentValidationData object.');
  }

  return normalized;
}

/**
 * Returns a non-empty bucket artifact path or null when UiPath did not provide one.
 */
export function contentValidationPath(path: string | null | undefined): string | null {
  const trimmed = path?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Returns true when ContentValidationData includes enough bucket context for artifact IO.
 */
export function hasBucketContext(data: ContentValidationData): data is ContentValidationData & {
  bucketId: number;
  folderId: number;
} {
  return typeof data.bucketId === 'number' && typeof data.folderId === 'number';
}
