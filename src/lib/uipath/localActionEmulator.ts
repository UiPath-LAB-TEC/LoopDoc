import {
  normalizeContentValidationData,
  type ContentValidationData,
} from './contentValidationData';
import {
  DEFAULT_LOCAL_UIPATH_ARTIFACT_BASE_URL,
  DEFAULT_LOCAL_UIPATH_PROXY_URL,
  clearLocalUiPathArtifactBaseUrl,
  clearLocalUiPathProxyUrl,
  setLocalUiPathArtifactBaseUrl,
  setLocalUiPathProxyUrl,
} from './localProxy';

const LOCAL_ACTION_STORAGE_KEY = 'loopdoc:uipath-local-action';

interface LocalActionParams {
  /** Local JSON payload served by Next.js public assets. */
  payloadUrl: string;
  /** UiPath bucket browse URL used to derive bucket and folder ids. */
  bucketUrl?: string;
  /** UiPath bucket id, when supplied directly. */
  bucketId?: number;
  /** UiPath Orchestrator folder id, when supplied directly. */
  folderId?: number;
  /** Local server-side proxy URL for bucket reads and writes. */
  proxyUrl: string;
  /** True when UiPath artifacts should be read from public local files. */
  localArtifacts: boolean;
  /** Public base URL for local downloaded UiPath artifacts. */
  localArtifactBaseUrl: string;
}

interface LocalActionCompletion {
  /** Outcome passed by LoopDoc on submit. */
  outcome: unknown;
  /** Output payload passed by LoopDoc on submit. */
  outputs: unknown;
  /** Time when the local host captured completion. */
  completedAt: string;
}

declare global {
  interface Window {
    __LOOPDOC_ACTION_COMPLETION__?: LocalActionCompletion;
  }
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function hasOwnProperty(value: Record<string, unknown>, property: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, property);
}

function localPayloadIndexCodes(payload: unknown): unknown {
  const payloadRecord = objectRecord(payload);
  const dataRecord = objectRecord(payloadRecord.data);
  const validationActionRecord = objectRecord(payloadRecord.validation_action ?? payload);
  const actionDataRecord = objectRecord(validationActionRecord.actionData ?? validationActionRecord);
  const nestedDataRecord = objectRecord(actionDataRecord.data);

  if (hasOwnProperty(nestedDataRecord, 'indexCodes')) return nestedDataRecord.indexCodes;
  if (hasOwnProperty(dataRecord, 'indexCodes')) return dataRecord.indexCodes;
  if (hasOwnProperty(payloadRecord, 'indexCodes')) return payloadRecord.indexCodes;
  return undefined;
}

function localPayloadHasIndexCodes(payload: unknown): boolean {
  const payloadRecord = objectRecord(payload);
  const validationActionRecord = objectRecord(payloadRecord.validation_action ?? payload);
  const actionDataRecord = objectRecord(validationActionRecord.actionData ?? validationActionRecord);

  return (
    hasOwnProperty(objectRecord(actionDataRecord.data), 'indexCodes') ||
    hasOwnProperty(objectRecord(payloadRecord.data), 'indexCodes') ||
    hasOwnProperty(payloadRecord, 'indexCodes')
  );
}

function isLoopbackHost(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
}

function canInstallLocalActionEmulator(): boolean {
  if (typeof window === 'undefined') return false;
  if (process.env.NODE_ENV !== 'production') return true;

  const params = new URLSearchParams(window.location.search);
  return isLoopbackHost(window.location.hostname) && params.has('uipathValidationPayload');
}

function localActionParams(): LocalActionParams | null {
  const params = new URLSearchParams(window.location.search);
  const payloadUrl = params.get('uipathValidationPayload');
  const bucketUrl = params.get('uipathBucketUrl');
  const bucketId = params.get('uipathBucketId');
  const folderId = params.get('uipathFolderId');
  const proxyUrl = params.get('uipathProxyUrl') || DEFAULT_LOCAL_UIPATH_PROXY_URL;
  const localArtifacts = ['1', 'true', 'yes'].includes(
    (params.get('uipathLocalArtifacts') ?? '').toLowerCase()
  );
  const localArtifactBaseUrl =
    params.get('uipathLocalArtifactBaseUrl') || DEFAULT_LOCAL_UIPATH_ARTIFACT_BASE_URL;

  if (payloadUrl) {
    const localParams: LocalActionParams = {
      payloadUrl,
      bucketUrl: bucketUrl || undefined,
      bucketId: bucketId ? Number(bucketId) : undefined,
      folderId: folderId ? Number(folderId) : undefined,
      proxyUrl,
      localArtifacts,
      localArtifactBaseUrl,
    };
    sessionStorage.setItem(LOCAL_ACTION_STORAGE_KEY, JSON.stringify(localParams));
    return localParams;
  }

  const stored = sessionStorage.getItem(LOCAL_ACTION_STORAGE_KEY);
  if (!stored) return null;

  try {
    return JSON.parse(stored) as LocalActionParams;
  } catch {
    sessionStorage.removeItem(LOCAL_ACTION_STORAGE_KEY);
    return null;
  }
}

/**
 * Extracts bucket and folder identifiers from a UiPath bucket browse URL.
 */
export function bucketContextFromUrl(bucketUrl: string): Pick<ContentValidationData, 'bucketId' | 'folderId'> {
  const url = new URL(bucketUrl);
  const match = url.pathname.match(/\/buckets\/([0-9]+)\/browse/);
  const bucketId = match?.[1];
  const folderId = url.searchParams.get('fid');

  if (!bucketId || !folderId) {
    throw new Error('Local UiPath bucket URL must include /buckets/<bucketId>/browse and fid=<folderId>.');
  }

  return {
    bucketId: Number(bucketId),
    folderId: Number(folderId),
  };
}

function bucketContextFromParams(params: LocalActionParams): Partial<Pick<ContentValidationData, 'bucketId' | 'folderId'>> {
  if (typeof params.bucketId === 'number' && typeof params.folderId === 'number') {
    return {
      bucketId: params.bucketId,
      folderId: params.folderId,
    };
  }

  if (!params.bucketUrl) {
    return {};
  }

  return bucketContextFromUrl(params.bucketUrl);
}

function usableContentValidationData(
  value: unknown,
  bucketContext: Partial<Pick<ContentValidationData, 'bucketId' | 'folderId'>>
): ContentValidationData | null {
  if (!value || typeof value !== 'object') return null;

  const normalized = normalizeContentValidationData(value);
  if (
    normalized.automaticExtractionResultsPath ||
    normalized.validatedExtractionResultsPath ||
    (typeof normalized.bucketId === 'number' && typeof normalized.folderId === 'number')
  ) {
    return {
      ...normalized,
      ...bucketContext,
    };
  }

  return null;
}

/**
 * Converts a validation action payload into the ContentValidationData LoopDoc expects.
 */
export function contentValidationDataFromLocalPayload(
  payload: unknown,
  bucketContext: Partial<Pick<ContentValidationData, 'bucketId' | 'folderId'>> = {}
): ContentValidationData {
  const payloadRecord = objectRecord(payload);
  const directData = usableContentValidationData(payloadRecord, bucketContext);
  if (directData) return directData;

  const directInputData = usableContentValidationData(
    payloadRecord.contentValidationData ?? payloadRecord.ContentValidationData,
    bucketContext
  );
  if (directInputData) return directInputData;

  const appTaskDataRecord = objectRecord(payloadRecord.data);
  const appTaskInputData = usableContentValidationData(
    appTaskDataRecord.contentValidationData ?? appTaskDataRecord.ContentValidationData,
    bucketContext
  );
  if (appTaskInputData) return appTaskInputData;

  const validationActionRecord = objectRecord(payloadRecord.validation_action ?? payload);
  const actionDataRecord = objectRecord(validationActionRecord.actionData ?? validationActionRecord);
  const dataRecord = objectRecord(actionDataRecord.data);
  const nestedActionData =
    usableContentValidationData(
      dataRecord.contentValidationData ?? dataRecord.ContentValidationData,
      bucketContext
    ) ?? usableContentValidationData(dataRecord, bucketContext);

  return {
    ...(nestedActionData ?? {}),
    documentId:
      nestedActionData?.documentId ??
      (typeof actionDataRecord.title === 'string' ? actionDataRecord.title : undefined),
  };
}

/**
 * Installs a local Action Center host when the dev URL asks for one.
 */
export async function installLocalActionEmulator(): Promise<boolean> {
  if (!canInstallLocalActionEmulator()) return false;

  const params = localActionParams();
  if (!params) return false;
  if (params.localArtifacts) {
    clearLocalUiPathProxyUrl();
    setLocalUiPathArtifactBaseUrl(params.localArtifactBaseUrl);
  } else {
    clearLocalUiPathArtifactBaseUrl();
    setLocalUiPathProxyUrl(params.proxyUrl);
  }

  const response = await fetch(params.payloadUrl);
  if (!response.ok) {
    throw new Error(`Failed to load local UiPath validation payload: ${response.status}`);
  }

  const payload = await response.json();
  const contentValidationData = contentValidationDataFromLocalPayload(
    payload,
    bucketContextFromParams(params)
  );

  const rawTask = {
    data: {
      contentValidationData,
      ...(localPayloadHasIndexCodes(payload) ? { indexCodes: localPayloadIndexCodes(payload) } : {}),
    },
    isReadOnly: false,
    localPayload: payload,
  };

  window.__LOOPDOC_ACTION_TASK__ = rawTask;
  window.__LOOPDOC_ACTION_HOST__ = {
    getTask: () => rawTask,
    setTaskData: (data) => {
      window.__LOOPDOC_ACTION_COMPLETION__ = {
        outcome: 'Draft',
        outputs: data,
        completedAt: new Date().toISOString(),
      };
    },
    completeTask(outcome: unknown, outputs: unknown) {
      window.__LOOPDOC_ACTION_COMPLETION__ = {
        outcome,
        outputs,
        completedAt: new Date().toISOString(),
      };
    },
    isReadOnly: () => false,
  };

  return true;
}
