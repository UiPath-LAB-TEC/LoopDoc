import { create } from 'zustand';
import { normalizeSdkExtractionResult } from '@/lib/adapters/uipath/sdkNormalize';
import { createDocumentTokenWarningCollector, normalizeDocumentTokens } from '@/lib/documentTokens';
import { toValidatedExtractionResult } from '@/lib/adapters/uipath';
import {
  completeActionTask,
  detectActionRuntime,
  loadActionTask,
  type UiPathActionTask,
  type UiPathActionOutputs,
} from '@/lib/uipath/actionRuntime';
import { assertContentValidationData, type ContentValidationData } from '@/lib/uipath/contentValidationData';
import { setUiPathReadOnly } from '@/lib/uipath/readOnly';
import {
  getBucketClient,
  loadValidationArtifacts,
  uploadValidatedExtractionResult,
  type ExtractionResultCasing,
  type LoadedValidationArtifacts,
} from '@/lib/uipath/validationArtifacts';
import { sliceRawOcrTextByPage, type RawOcrPage } from '@/lib/rawOcrText';
import { useDocumentStore } from './useDocumentStore';
import type { CanonicalDocument } from '@/types/canonical';

type UiPathValidationMode = 'local' | 'uipath';

interface UiPathValidationStore {
  /** Current runtime mode. */
  mode: UiPathValidationMode;
  /** Action Center task loaded from the host runtime. */
  actionTask: UiPathActionTask | null;
  /** UiPath ContentValidationData input. */
  contentValidationData: ContentValidationData | null;
  /** Untouched automatic extraction result used as the patch source. */
  sourceExtractionResult: Record<string, unknown> | null;
  /** Casing profile for the automatic extraction result. */
  extractionResultCasing: ExtractionResultCasing | null;
  /** Downloaded validation artifact metadata and optional auxiliary artifacts. */
  artifacts: LoadedValidationArtifacts | null;
  /** Raw OCR source-text slices by zero-based canonical page, available only for UiPath Actions. */
  rawOcrPages: RawOcrPage[];
  /** User-presentable, non-blocking diagnostics from Action OCR artifacts and page slicing. */
  ocrWarnings: string[];
  /** True while LoopDoc is loading UiPath task data. */
  loading: boolean;
  /** True while LoopDoc is submitting validated output to UiPath. */
  submitting: boolean;
  /** True when the Action Center task is read-only. */
  readOnly: boolean;
  /** Load-time error message, if any. */
  error: string | null;
  /** Submit-time error message, if any. */
  submitError: string | null;
  /** Wall-clock timestamp used for action review duration. */
  reviewStartedAt: number | null;
  /** Load UiPath artifacts into LoopDoc when running inside Action Center. */
  activateUiPathTask(): Promise<boolean>;
  /** Upload reviewed extraction output and complete the action task. */
  submitUiPathReview(): Promise<void>;
  /** Clear UiPath integration state. */
  resetUiPath(): void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reviewedSummary(document: CanonicalDocument, activeSeconds: number): Record<string, unknown> {
  const output = JSON.parse(useDocumentStore.getState().buildValidatedOutput()) as {
    summary?: Record<string, unknown>;
  };

  return {
    ...(output.summary ?? {}),
    activeSeconds,
    submittedAt: new Date().toISOString(),
    documentId: document.documentId,
  };
}

/**
 * Stores UiPath Action Center validation task state separately from local demo queue state.
 */
export const useUiPathValidationStore = create<UiPathValidationStore>((set, get) => ({
  mode: 'local',
  actionTask: null,
  contentValidationData: null,
  sourceExtractionResult: null,
  extractionResultCasing: null,
  artifacts: null,
  rawOcrPages: [],
  ocrWarnings: [],
  loading: false,
  submitting: false,
  readOnly: false,
  error: null,
  submitError: null,
  reviewStartedAt: null,

  async activateUiPathTask() {
    if (!detectActionRuntime()) return false;

    set({
      mode: 'uipath',
      loading: true,
      error: null,
      submitError: null,
      rawOcrPages: [],
      ocrWarnings: [],
    });

    try {
      const actionTask = await loadActionTask();
      if (!actionTask) {
        set({ mode: 'local', loading: false });
        return false;
      }

      const contentValidationData = assertContentValidationData(actionTask.contentValidationData);
      const buckets = await getBucketClient();
      const artifacts = await loadValidationArtifacts(contentValidationData, buckets);
      const normalizedDocument = normalizeSdkExtractionResult(artifacts.extractionResult, {
        taxonomy: artifacts.taxonomy,
        sourceExtractionResult: artifacts.sourceExtractionResult,
        sourceCasing: artifacts.extractionResultCasing,
      });
      const tokenWarnings = createDocumentTokenWarningCollector();
      const documentTokens = normalizeDocumentTokens(artifacts.documentObjectModel, tokenWarnings);
      const canonicalDocument: CanonicalDocument = tokenWarnings.warnings.length > 0
        ? {
            ...normalizedDocument,
            warnings: [...(normalizedDocument.warnings ?? []), ...tokenWarnings.warnings],
          }
        : normalizedDocument;
      const ocrWarnings: string[] = artifacts.ocrArtifactIssues.map((issue) => {
        switch (issue) {
          case 'missing-ocr-text':
            return 'Raw OCR text is unavailable because the Action did not provide an OCR text artifact.';
          case 'missing-ocr-dom':
            return 'Raw OCR text is unavailable because the Action did not provide an OCR DOM artifact.';
          case 'unreadable-ocr-text':
            return 'Raw OCR text is unavailable because the OCR text artifact could not be read.';
          case 'unreadable-ocr-dom':
            return 'Raw OCR text is unavailable because the OCR DOM artifact could not be read.';
          case 'unusable-ocr-dom':
            return 'Raw OCR text is unavailable because the OCR DOM artifact could not be used.';
        }
      });
      let rawOcrPages: RawOcrPage[];

      if (artifacts.text !== null && artifacts.documentObjectModel !== null) {
        try {
          const rawOcrPageSet = sliceRawOcrTextByPage(
            artifacts.text,
            artifacts.documentObjectModel,
            canonicalDocument.pageCount
          );
          rawOcrPages = rawOcrPageSet.pages;
          ocrWarnings.push(...rawOcrPageSet.warnings.map((warning) => warning.message));
        } catch {
          const message = 'Raw OCR text is unavailable because page text could not be prepared.';
          rawOcrPages = Array.from({ length: canonicalDocument.pageCount }, (_, page) => ({
            status: 'unavailable',
            page,
            text: null,
            warning: { code: 'page-slicing-failed', pageIndex: page, message },
          }));
          ocrWarnings.push(message);
        }
      } else {
        const message = 'Raw OCR text is unavailable because required OCR artifacts could not be loaded.';
        rawOcrPages = Array.from({ length: canonicalDocument.pageCount }, (_, page) => ({
          status: 'unavailable',
          page,
          text: null,
          warning: { code: 'ocr-artifacts-unavailable', pageIndex: page, message },
        }));
      }

      setUiPathReadOnly(actionTask.readOnly);
      useDocumentStore.getState().loadCanonicalDocument(canonicalDocument, {
        vendorId: 'uipath',
        vendorName: 'UiPath Document Understanding',
        rawJson: artifacts.sourceExtractionResult,
      }, {
        ...(Object.hasOwn(actionTask.inputs, 'indexCodes')
          ? { indexCodes: actionTask.inputs.indexCodes }
          : {}),
      });
      useDocumentStore
        .getState()
        .loadDocumentTokens(documentTokens);

      if (artifacts.documentMediaUrl && artifacts.documentMediaType) {
        useDocumentStore.getState().setMedia(artifacts.documentMediaUrl, artifacts.documentMediaType);
      } else {
        useDocumentStore.getState().clearMedia();
      }

      set({
        mode: 'uipath',
        actionTask,
        contentValidationData,
        sourceExtractionResult: artifacts.sourceExtractionResult,
        extractionResultCasing: artifacts.extractionResultCasing,
        artifacts,
        rawOcrPages,
        ocrWarnings,
        loading: false,
        readOnly: actionTask.readOnly,
        reviewStartedAt: Date.now(),
      });
      return true;
    } catch (error) {
      set({
        loading: false,
        error: errorMessage(error),
        rawOcrPages: [],
        ocrWarnings: [],
      });
      return true;
    }
  },

  async submitUiPathReview() {
    useDocumentStore.getState().commitAllGroupComponentDrafts();
    const {
      actionTask,
      contentValidationData,
      sourceExtractionResult,
      extractionResultCasing,
      artifacts,
      readOnly,
      reviewStartedAt,
    } = get();
    const document = useDocumentStore.getState().document;

    if (readOnly) throw new Error('This UiPath action task is read-only.');
    if (!contentValidationData || !sourceExtractionResult || !extractionResultCasing || !artifacts || !document) {
      throw new Error('UiPath validation state is not ready to submit.');
    }

    set({ submitting: true, submitError: null });

    try {
      const buckets = await getBucketClient();
      const validatedExtractionResult = toValidatedExtractionResult(sourceExtractionResult, document, {
        casing: extractionResultCasing,
      });
      const outputPath = await uploadValidatedExtractionResult(
        contentValidationData,
        buckets,
        validatedExtractionResult,
        artifacts.extractionArtifact
      );
      const activeSeconds = reviewStartedAt
        ? Math.round((Date.now() - reviewStartedAt) / 1000)
        : 0;
      const validatedOutput = JSON.parse(useDocumentStore.getState().buildValidatedOutput()) as {
        indexCodes?: unknown;
      };
      const outputs: UiPathActionOutputs = {
        documentId: document.documentId,
        indexCodes: document.indexing === undefined
          ? null
          : Array.isArray(validatedOutput.indexCodes)
            ? validatedOutput.indexCodes.filter((item): item is string => typeof item === 'string')
            : [],
        validatedExtractionResultsPath: outputPath,
        reviewSummary: reviewedSummary(document, activeSeconds),
        reviewStatus: 'completed',
      };

      await completeActionTask('Submit', outputs, undefined, {
        taskId: actionTask?.id,
        folderId: contentValidationData.folderId,
      });
      set({ submitting: false });
    } catch (error) {
      set({
        submitting: false,
        submitError: errorMessage(error),
      });
      throw error;
    }
  },

  resetUiPath() {
    useDocumentStore.getState().commitAllGroupComponentDrafts();
    setUiPathReadOnly(false);
    set({
      mode: 'local',
      actionTask: null,
      contentValidationData: null,
      sourceExtractionResult: null,
      extractionResultCasing: null,
      artifacts: null,
      rawOcrPages: [],
      ocrWarnings: [],
      loading: false,
      submitting: false,
      readOnly: false,
      error: null,
      submitError: null,
      reviewStartedAt: null,
    });
  },
}));
