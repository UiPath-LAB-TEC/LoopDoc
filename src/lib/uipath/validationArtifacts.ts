import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { UiPath } from '@uipath/uipath-typescript/core';
import { Buckets } from '@uipath/uipath-typescript/buckets';
import type { BucketGetUriResponse, BucketUploadResponse } from '@uipath/uipath-typescript/buckets';
import type { DuFramework } from '@uipath/uipath-typescript/document-understanding';
import {
  contentValidationPath,
  hasBucketContext,
  type ContentValidationData,
} from './contentValidationData';
import { getLocalUiPathArtifactBaseUrl, getLocalUiPathProxyUrl } from './localProxy';
import { sdkExtractionResultFromRaw } from '../adapters/uipath/sdkNormalize';

export type ExtractionResult = DuFramework.ExtractionResult;

/**
 * Extraction result accepted at the validation upload boundary.
 *
 * The SDK form is used while normalizing for review. The preserved raw form
 * is intentionally accepted for output so bare PascalCase artifacts retain
 * their original casing and unknown properties during serialization.
 */
export type UploadExtractionResult = ExtractionResult | Record<string, unknown>;

/** Casing used by the bare extraction result artifact. */
export type ExtractionResultCasing = 'camel' | 'pascal';

/** Non-blocking failures encountered while loading Action OCR artifacts. */
export type OcrArtifactIssue =
  | 'missing-ocr-text'
  | 'missing-ocr-dom'
  | 'unreadable-ocr-text'
  | 'unreadable-ocr-dom'
  /** OCR DOM downloaded and parsed successfully, but its JSON value was null. */
  | 'unusable-ocr-dom';

export interface BucketClient {
  /** Returns a signed read URI for a bucket path. */
  getReadUri(options: {
    bucketId: number;
    folderId: number;
    path: string;
    expiryInMinutes?: number;
  }): Promise<BucketGetUriResponse>;
  /** Uploads content to a bucket path. */
  uploadFile(options: {
    bucketId: number;
    folderId: number;
    path: string;
    content: Blob | Uint8Array | File;
  }): Promise<BucketUploadResponse>;
}

export interface ParsedJsonArtifact<T> {
  /** Original UiPath bucket path. */
  path: string;
  /** Parsed JSON value. */
  value: T;
  /** True when the source artifact was a zip file. */
  zipped: boolean;
  /** JSON member name inside the zip, used to preserve output shape. */
  jsonFileName: string;
}

/** Artifacts required to initialize a UiPath validation review. */
export interface LoadedValidationArtifacts {
  /** CamelCase SDK view of the extraction result used for normalization. */
  extractionResult: ExtractionResult;
  /** Untouched bare extraction result used as the output patch source. */
  sourceExtractionResult: Record<string, unknown>;
  /** Casing profile of the original bare extraction result. */
  extractionResultCasing: ExtractionResultCasing;
  /** Parsed automatic extraction artifact metadata. */
  extractionArtifact: ParsedJsonArtifact<unknown>;
  /** Optional taxonomy artifact. */
  taxonomy: unknown | null;
  /** Optional document object model artifact. */
  documentObjectModel: unknown | null;
  /** Optional OCR text artifact. */
  text: string | null;
  /** Non-blocking failures encountered while loading OCR text and DOM artifacts. */
  ocrArtifactIssues: OcrArtifactIssue[];
  /** Object URL for the document media when available. */
  documentMediaUrl: string | null;
  /** Media type inferred for the document viewer. */
  documentMediaType: 'image' | 'pdf' | null;
}

interface LoadedDocumentMedia {
  /** Object URL for the document media when available. */
  url: string | null;
  /** Media type inferred from a path or encoded data URL. */
  type: 'image' | 'pdf' | null;
}

let sdkPromise: Promise<UiPath> | null = null;

declare global {
  interface Window {
    __LOOPDOC_LOCAL_ARTIFACT_UPLOADS__?: Record<string, {
      content: Blob | Uint8Array | File;
      uploadedAt: string;
    }>;
  }
}

/**
 * Creates or returns the initialized UiPath SDK instance.
 */
export async function getUiPathSdk(): Promise<UiPath> {
  if (!sdkPromise) {
    sdkPromise = (async () => {
      const sdk = new UiPath();
      await sdk.initialize();
      return sdk;
    })();
  }

  return sdkPromise;
}

/**
 * Creates a bucket service backed by either the local proxy or UiPath SDK auth.
 */
export async function getBucketClient(): Promise<BucketClient> {
  const localArtifactBaseUrl = getLocalUiPathArtifactBaseUrl();
  if (localArtifactBaseUrl) return createLocalArtifactBucketClient(localArtifactBaseUrl);
  const localProxyUrl = getLocalUiPathProxyUrl();
  if (localProxyUrl) return createLocalProxyBucketClient(localProxyUrl);
  return new Buckets(await getUiPathSdk());
}

function localArtifactUrl(baseUrl: string, path: string): string {
  const artifactPath = path.trim();
  if (/^https?:\/\//i.test(artifactPath)) return artifactPath;
  if (artifactPath.startsWith('/')) return artifactPath;

  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${normalizedBase}${artifactPath.replace(/^\/+/, '')}`;
}

/**
 * Creates an offline bucket client that reads downloaded artifacts from public local URLs.
 */
export function createLocalArtifactBucketClient(baseUrl: string): BucketClient {
  return {
    async getReadUri(options) {
      return {
        uri: localArtifactUrl(baseUrl, options.path),
        httpMethod: 'GET',
        requiresAuth: false,
        headers: {},
      };
    },
    async uploadFile(options) {
      if (typeof window !== 'undefined') {
        window.__LOOPDOC_LOCAL_ARTIFACT_UPLOADS__ ??= {};
        window.__LOOPDOC_LOCAL_ARTIFACT_UPLOADS__[options.path] = {
          content: options.content,
          uploadedAt: new Date().toISOString(),
        };
      }

      return { success: true, statusCode: 200 };
    },
  };
}

function localProxyEndpoint(
  proxyUrl: string,
  endpoint: '/bucket/read' | '/bucket/upload',
  options: {
    bucketId: number;
    folderId: number;
    path: string;
    expiryInMinutes?: number;
  }
): string {
  const url = new URL(endpoint, proxyUrl);
  url.searchParams.set('bucketId', String(options.bucketId));
  url.searchParams.set('folderId', String(options.folderId));
  url.searchParams.set('path', options.path);
  if (typeof options.expiryInMinutes === 'number') {
    url.searchParams.set('expiryInMinutes', String(options.expiryInMinutes));
  }
  return url.toString();
}

/**
 * Creates a browser-side bucket client that delegates secret-backed IO to localhost.
 */
export function createLocalProxyBucketClient(proxyUrl: string): BucketClient {
  return {
    async getReadUri(options) {
      return {
        uri: localProxyEndpoint(proxyUrl, '/bucket/read', options),
        httpMethod: 'GET',
        requiresAuth: false,
        headers: {},
      };
    },
    async uploadFile(options) {
      const response = await fetch(localProxyEndpoint(proxyUrl, '/bucket/upload', options), {
        method: 'POST',
        body: uploadBody(options.content),
      });

      if (!response.ok) {
        return { success: false, statusCode: response.status };
      }

      return response.json() as Promise<BucketUploadResponse>;
    },
  };
}

function uploadBody(content: Blob | Uint8Array | File): BodyInit {
  if (content instanceof Blob) return content;

  const bytes = new Uint8Array(content.byteLength);
  bytes.set(content);
  return new Blob([bytes.buffer as ArrayBuffer]);
}

function assertBucketContext(data: ContentValidationData): asserts data is ContentValidationData & {
  bucketId: number;
  folderId: number;
} {
  if (!hasBucketContext(data)) {
    throw new Error('ContentValidationData is missing bucketId or folderId.');
  }
}

async function blobToBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function firstJsonEntry(entries: Record<string, Uint8Array>): [string, Uint8Array] {
  const entry = Object.entries(entries).find(([name]) => name.toLowerCase().endsWith('.json'));
  if (!entry) {
    throw new Error(`Zip artifact did not contain a JSON file. Entries: ${Object.keys(entries).join(', ')}`);
  }
  return entry;
}

function firstTextEntry(entries: Record<string, Uint8Array>): [string, Uint8Array] {
  const entry =
    Object.entries(entries).find(([name]) => name.toLowerCase().endsWith('.txt')) ??
    Object.entries(entries)[0];
  if (!entry) {
    throw new Error('Zip artifact did not contain a text file.');
  }
  return entry;
}

/**
 * Parses a UiPath artifact as either plain JSON or a zip containing JSON.
 */
export function parseJsonArtifactBytes<T = unknown>(
  bytes: Uint8Array,
  fallbackFileName = 'artifact.json'
): Omit<ParsedJsonArtifact<T>, 'path'> {
  if (isZip(bytes)) {
    const [jsonFileName, jsonBytes] = firstJsonEntry(unzipSync(bytes));
    return {
      value: JSON.parse(strFromU8(jsonBytes)) as T,
      zipped: true,
      jsonFileName,
    };
  }

  return {
    value: JSON.parse(strFromU8(bytes)) as T,
    zipped: false,
    jsonFileName: fallbackFileName,
  };
}

/**
 * Parses a UiPath text artifact as plain text or a zip containing a text entry.
 */
export function parseTextArtifactBytes(bytes: Uint8Array): string {
  if (isZip(bytes)) {
    const [, textBytes] = firstTextEntry(unzipSync(bytes));
    return strFromU8(textBytes);
  }

  return strFromU8(bytes);
}

/**
 * Creates a UiPath output artifact matching the source zip/plain JSON shape.
 */
export function buildJsonArtifactBytes(value: unknown, template: Pick<ParsedJsonArtifact<unknown>, 'zipped' | 'jsonFileName'>): Uint8Array {
  const json = strToU8(JSON.stringify(value, null, 2));
  if (!template.zipped) return json;
  return zipSync({ [template.jsonFileName || 'validatedExtractionResults.json']: json });
}

/**
 * Downloads a raw bucket file as a Blob.
 */
export async function downloadBucketBlob(
  data: ContentValidationData,
  path: string,
  buckets: BucketClient
): Promise<Blob> {
  assertBucketContext(data);
  const signed = await buckets.getReadUri({
    bucketId: data.bucketId,
    folderId: data.folderId,
    path,
    expiryInMinutes: 30,
  });

  const response = await fetch(signed.uri, {
    method: signed.httpMethod || 'GET',
    headers: signed.headers,
  });

  if (!response.ok) {
    throw new Error(`Failed to download UiPath bucket artifact ${path}: ${response.status}`);
  }

  return response.blob();
}

/**
 * Downloads and parses a JSON artifact from a UiPath bucket.
 */
export async function downloadJsonArtifact<T = unknown>(
  data: ContentValidationData,
  path: string,
  buckets: BucketClient
): Promise<ParsedJsonArtifact<T>> {
  const blob = await downloadBucketBlob(data, path, buckets);
  const parsed = parseJsonArtifactBytes<T>(await blobToBytes(blob), path.split('/').pop() || 'artifact.json');
  return { path, ...parsed };
}

/**
 * Returns whether a value can serve as a UiPath results-document root.
 */
function isUsableResultsDocument(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

/**
 * Converts a bare validation extraction artifact into its SDK view and output profile.
 * Wrappers are intentionally unsupported here so validation output is always bare.
 */
function extractionResultFromArtifact(
  value: unknown
): Pick<
  LoadedValidationArtifacts,
  'extractionResult' | 'sourceExtractionResult' | 'extractionResultCasing'
> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Automatic extraction artifact did not contain a UiPath extraction result.');
  }

  const sourceExtractionResult = value as Record<string, unknown>;
  const extractionResultCasing: ExtractionResultCasing = isUsableResultsDocument(sourceExtractionResult.ResultsDocument)
    ? 'pascal'
    : isUsableResultsDocument(sourceExtractionResult.resultsDocument)
      ? 'camel'
      : (() => {
        throw new Error('Automatic extraction artifact did not contain a UiPath extraction result.');
      })();
  const extractionResult = sdkExtractionResultFromRaw(value);

  if (!extractionResult) {
    throw new Error('Automatic extraction artifact did not contain a UiPath extraction result.');
  }

  return { extractionResult, sourceExtractionResult, extractionResultCasing };
}

function mediaTypeFromPath(path: string): 'image' | 'pdf' | null {
  const lower = path.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (/\.(png|jpe?g|gif|webp|bmp|tiff?)$/.test(lower)) return 'image';
  return null;
}

function mediaTypeFromMime(mime: string): 'image' | 'pdf' | null {
  const lower = mime.toLowerCase();
  if (lower === 'application/pdf') return 'pdf';
  if (lower.startsWith('image/')) return 'image';
  return null;
}

function siblingArtifactPath(sourcePath: string, fileName: string): string {
  const lastSlash = sourcePath.lastIndexOf('/');
  if (lastSlash === -1) return fileName;
  return `${sourcePath.slice(0, lastSlash + 1)}${fileName}`;
}

function bytesFromBase64(value: string): Uint8Array {
  const binary = atob(value.replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; type: 'image' | 'pdf' } | null {
  const match = dataUrl.trim().match(/^data:([^;,]+)(;base64)?,([\s\S]*)$/);
  if (!match) return null;

  const mime = match[1];
  const type = mediaTypeFromMime(mime);
  if (!type) return null;

  if (!match[2]) {
    return { blob: new Blob([decodeURIComponent(match[3])], { type: mime }), type };
  }

  const bytes = bytesFromBase64(match[3]);
  const content = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return { blob: new Blob([content as ArrayBuffer], { type: mime }), type };
}

async function encodedDataUrlFromZipBlob(blob: Blob): Promise<string | null> {
  const entries = unzipSync(await blobToBytes(blob));
  const entry = Object.entries(entries).find(([name]) => {
    const lower = name.toLowerCase();
    return lower === 'encoded.txt' || lower.endsWith('.txt');
  });
  return entry ? strFromU8(entry[1]).trim() : null;
}

async function documentMediaFromBlob(path: string, blob: Blob): Promise<LoadedDocumentMedia> {
  if (path.toLowerCase().endsWith('.zip')) {
    const dataUrl = await encodedDataUrlFromZipBlob(blob);
    const media = dataUrl ? dataUrlToBlob(dataUrl) : null;
    return media
      ? { url: URL.createObjectURL(media.blob), type: media.type }
      : { url: null, type: null };
  }

  const type = mediaTypeFromPath(path);
  return type
    ? { url: URL.createObjectURL(blob), type }
    : { url: null, type: null };
}

async function maybeDownloadDocumentMedia(
  data: ContentValidationData,
  path: string,
  buckets: BucketClient,
  options: { optionalFallback: boolean }
): Promise<LoadedDocumentMedia> {
  try {
    return documentMediaFromBlob(path, await downloadBucketBlob(data, path, buckets));
  } catch (error) {
    if (options.optionalFallback) return { url: null, type: null };
    throw error;
  }
}

async function maybeDownloadJson<T>(
  data: ContentValidationData,
  path: string | null | undefined,
  buckets: BucketClient
): Promise<T | null> {
  const artifactPath = contentValidationPath(path);
  if (!artifactPath) return null;
  return (await downloadJsonArtifact<T>(data, artifactPath, buckets)).value;
}

async function maybeDownloadText(
  data: ContentValidationData,
  path: string | null | undefined,
  buckets: BucketClient
): Promise<string | null> {
  const artifactPath = contentValidationPath(path);
  if (!artifactPath) return null;
  return parseTextArtifactBytes(await blobToBytes(await downloadBucketBlob(data, artifactPath, buckets)));
}

/** Loads OCR text and DOM independently so either failure remains non-blocking; a null DOM is unusable. */
async function loadOcrArtifacts(
  data: ContentValidationData,
  buckets: BucketClient
): Promise<Pick<LoadedValidationArtifacts, 'documentObjectModel' | 'text' | 'ocrArtifactIssues'>> {
  const documentObjectModelPath = contentValidationPath(data.documentObjectModelPath);
  const textPath = contentValidationPath(data.textPath);
  const [documentObjectModel, text] = await Promise.all([
    documentObjectModelPath
      ? maybeDownloadJson(data, documentObjectModelPath, buckets)
        .then((value) => value === null
          ? { value, issue: 'unusable-ocr-dom' as const }
          : { value, issue: null })
        .catch(() => ({ value: null, issue: 'unreadable-ocr-dom' as const }))
      : Promise.resolve({ value: null, issue: 'missing-ocr-dom' as const }),
    textPath
      ? maybeDownloadText(data, textPath, buckets)
        .then((value) => ({ value, issue: null }))
        .catch(() => ({ value: null, issue: 'unreadable-ocr-text' as const }))
      : Promise.resolve({ value: null, issue: 'missing-ocr-text' as const }),
  ]);

  return {
    documentObjectModel: documentObjectModel.value,
    text: text.value,
    ocrArtifactIssues: [documentObjectModel.issue, text.issue].filter(
      (issue): issue is OcrArtifactIssue => issue !== null
    ),
  };
}

/**
 * Loads the UiPath validation artifacts required by LoopDoc.
 */
export async function loadValidationArtifacts(
  data: ContentValidationData,
  buckets: BucketClient
): Promise<LoadedValidationArtifacts> {
  const extractionPath = contentValidationPath(data.automaticExtractionResultsPath);
  if (!extractionPath) {
    throw new Error('ContentValidationData is missing automaticExtractionResultsPath.');
  }

  const extractionArtifact = await downloadJsonArtifact(data, extractionPath, buckets);
  const explicitDocumentPath = contentValidationPath(data.encodedDocumentPath);
  const documentPath = explicitDocumentPath ?? siblingArtifactPath(extractionPath, 'encoded.zip');
  const documentMedia = await maybeDownloadDocumentMedia(data, documentPath, buckets, {
    optionalFallback: !explicitDocumentPath,
  });

  const extractionResult = extractionResultFromArtifact(extractionArtifact.value);
  const ocrArtifacts = await loadOcrArtifacts(data, buckets);

  return {
    ...extractionResult,
    extractionArtifact,
    taxonomy: await maybeDownloadJson(data, data.taxonomyPath, buckets),
    ...ocrArtifacts,
    documentMediaUrl: documentMedia.url,
    documentMediaType: documentMedia.type,
  };
}

/**
 * Uploads the validated extraction result back to the UiPath bucket output path.
 */
export async function uploadValidatedExtractionResult(
  data: ContentValidationData,
  buckets: BucketClient,
  extractionResult: UploadExtractionResult,
  template: Pick<ParsedJsonArtifact<unknown>, 'zipped' | 'jsonFileName'>
): Promise<string> {
  assertBucketContext(data);
  const outputPath = contentValidationPath(data.validatedExtractionResultsPath);
  if (!outputPath) {
    throw new Error('ContentValidationData is missing validatedExtractionResultsPath.');
  }

  const content = buildJsonArtifactBytes(extractionResult, {
    zipped: template.zipped,
    jsonFileName: template.jsonFileName || 'validatedExtractionResults.json',
  });
  const result = await buckets.uploadFile({
    bucketId: data.bucketId,
    folderId: data.folderId,
    path: outputPath,
    content,
  });

  if (!result.success) {
    throw new Error(`Failed to upload validated extraction results: ${result.statusCode}`);
  }

  return outputPath;
}
