import type { ContentValidationData } from './contentValidationData';

export interface UiPathActionTask {
  /** UiPath Action Center task identifier when exposed by the host runtime. */
  id?: string | number;
  /** Raw task payload returned by the host runtime. */
  raw: unknown;
  /** Read-only input values passed by the automation. */
  inputs: Record<string, unknown>;
  /** True when the host says this action can no longer be edited. */
  readOnly: boolean;
  /** ContentValidationData passed by the UiPath workflow or agent. */
  contentValidationData: ContentValidationData;
}

export interface UiPathActionOutputs {
  /** Reviewed document identifier. */
  documentId: string;
  /** Reviewed document-level indexing codes. */
  indexCodes: string[] | null;
  /** Bucket path containing the validated extraction results artifact. */
  validatedExtractionResultsPath: string;
  /** Review counts and timing metadata. */
  reviewSummary: Record<string, unknown>;
  /** Terminal review status returned to UiPath. */
  reviewStatus: 'completed';
}

export interface UiPathActionCompletionContext {
  /** Action Center task id used by the Orchestrator task completion API. */
  taskId?: string | number;
  /** Orchestrator folder id used by the Orchestrator task completion API. */
  folderId?: number;
}

interface ActionHost {
  getTask?: () => Promise<unknown> | unknown;
  setTaskData?: (data: unknown) => Promise<unknown> | unknown;
  completeTask?: (...args: unknown[]) => Promise<unknown> | unknown;
  isReadOnly?: () => Promise<boolean> | boolean;
}

const ACTION_CENTER_EVENTS = {
  init: 'AC.init',
  loadApp: 'AC.loadApp',
  complete: 'AC.complete',
  completeResponse: 'AC.completeResponse',
} as const;

const ACTION_CENTER_MESSAGE_TIMEOUT_MS = 8000;

let actionCenterLoadPromise: Promise<unknown> | null = null;

declare global {
  interface Window {
    UiPathCodedActionApp?: ActionHost;
    uipathCodedActionApp?: ActionHost;
    __LOOPDOC_ACTION_HOST__?: ActionHost;
    __LOOPDOC_ACTION_TASK__?: unknown;
  }
}

/**
 * Finds the Action Center host bridge exposed to the browser frame.
 */
export function resolveActionHost(): ActionHost | null {
  if (typeof window === 'undefined') return null;
  return (
    window.__LOOPDOC_ACTION_HOST__ ??
    window.UiPathCodedActionApp ??
    window.uipathCodedActionApp ??
    null
  );
}

/**
 * Returns true when LoopDoc appears to be running inside an action task host.
 */
export function detectActionRuntime(host = resolveActionHost()): boolean {
  if (host) return true;
  if (typeof window === 'undefined') return false;
  if (window.__LOOPDOC_ACTION_TASK__) return true;
  if (isActionCenterFrame()) return true;
  return Boolean(document.querySelector('meta[name="uipath:app-base"]'));
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function hasContentValidationData(value: Record<string, unknown>): boolean {
  return 'contentValidationData' in value || 'ContentValidationData' in value;
}

function withContentValidationDataAlias(value: Record<string, unknown>): Record<string, unknown> {
  if ('contentValidationData' in value || !('ContentValidationData' in value)) return value;
  return {
    ...value,
    contentValidationData: value.ContentValidationData,
  };
}

function extractInputs(rawTask: unknown): Record<string, unknown> {
  const task = objectRecord(rawTask);
  const data = objectRecord(task.data);
  const inputs = objectRecord(task.inputs);
  const inputArguments = objectRecord(task.inputArguments);
  const formData = objectRecord(task.formData);

  if (hasContentValidationData(inputs)) return withContentValidationDataAlias(inputs);
  if (hasContentValidationData(data)) return withContentValidationDataAlias(data);
  if (hasContentValidationData(inputArguments)) return withContentValidationDataAlias(inputArguments);
  if (hasContentValidationData(formData)) return withContentValidationDataAlias(formData);
  return withContentValidationDataAlias(task);
}

function currentLocation(): Location | null {
  return typeof window === 'undefined' ? null : window.location;
}

function actionRuntimeSearchParams(): URLSearchParams | null {
  const location = currentLocation();
  return location ? new URLSearchParams(location.search) : null;
}

function actionCenterParentOrigin(): string {
  const configured = actionRuntimeSearchParams()?.get('basedomain') ?? '';
  if (!configured) return '';

  try {
    const url = new URL(configured);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return url.origin;
  } catch {
    return '';
  }
}

function isActionCenterFrame(): boolean {
  return actionRuntimeSearchParams()?.get('source') === 'ActionCenter' && Boolean(actionCenterParentOrigin());
}

function documentReferrer(): string {
  return typeof document === 'undefined' ? '' : document.referrer;
}

function metaContent(name: string): string {
  if (typeof document === 'undefined') return '';
  const element = document.querySelector(`meta[name="${name}"]`) as HTMLMetaElement | null;
  return element?.content ?? element?.getAttribute('content') ?? '';
}

function taskIdFromRawTask(rawTask: unknown): string {
  const task = objectRecord(rawTask);
  const id = task.id ?? task.taskId ?? task.Id ?? task.TaskId;
  return typeof id === 'string' || typeof id === 'number' ? String(id) : '';
}

function actionCenterTaskId(rawTask?: unknown): string {
  const rawTaskId = taskIdFromRawTask(rawTask);
  if (rawTaskId) return rawTaskId;

  const params = actionRuntimeSearchParams();
  if (!params) return '';

  const explicitId = params.get('taskId') ?? params.get('TaskId') ?? params.get('id');
  if (explicitId) return explicitId;

  const location = currentLocation();
  const locationMatch = location?.pathname.match(/\/tasks?\/(\d+)(?:\/|$)/i);
  if (locationMatch?.[1]) return locationMatch[1];

  try {
    const referrerMatch = new URL(documentReferrer()).pathname.match(/\/tasks?\/(\d+)(?:\/|$)/i);
    return referrerMatch?.[1] ?? '';
  } catch {
    return '';
  }
}

function actionCenterBaseDomain(): string {
  const location = currentLocation();
  const configured =
    actionRuntimeSearchParams()?.get('basedomain') ||
    (documentReferrer() ? new URL(documentReferrer()).origin : '') ||
    location?.origin ||
    '';
  if (!configured) return '';

  try {
    const url = new URL(configured);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return url.origin;
  } catch {
    return '';
  }
}

function orgTenantPathFromServicePath(path: string): string {
  const segments = path.split('/').filter(Boolean);
  const serviceIndex = segments.findIndex((segment) => segment.endsWith('_'));

  if (serviceIndex >= 2) return `/${segments.slice(serviceIndex - 2, serviceIndex).join('/')}`;
  if (serviceIndex === -1 && segments.length >= 2) return `/${segments.slice(0, 2).join('/')}`;
  return '';
}

function orgTenantPath(): string {
  const referrerPath = documentReferrer();
  if (referrerPath) {
    const pathFromReferrer = orgTenantPathFromServicePath(referrerPath);
    if (pathFromReferrer) return pathFromReferrer;
  }

  const locationPath = currentLocation()?.pathname || '';
  if (locationPath) {
    const pathFromLocation = orgTenantPathFromServicePath(locationPath);
    if (pathFromLocation) return pathFromLocation;
  }

  const redirectUri = metaContent('uipath:redirect-uri');
  if (redirectUri) {
    try {
      const pathFromRedirectUri = orgTenantPathFromServicePath(new URL(redirectUri).pathname);
      if (pathFromRedirectUri) return pathFromRedirectUri;
    } catch {
      const pathFromRedirectUri = orgTenantPathFromServicePath(redirectUri);
      if (pathFromRedirectUri) return pathFromRedirectUri;
    }
  }

  const appBase = metaContent('uipath:app-base');
  if (appBase) {
    const pathFromAppBase = orgTenantPathFromServicePath(appBase);
    if (pathFromAppBase) return pathFromAppBase;
  }

  const orgName = metaContent('uipath:org-name');
  const tenantName = metaContent('uipath:tenant-name');
  return orgName && tenantName ? `/${encodeURIComponent(orgName)}/${encodeURIComponent(tenantName)}` : '';
}

function actionCenterAppTaskUrl(rawTask?: unknown): string {
  const taskId = actionCenterTaskId(rawTask);
  const baseDomain = actionCenterBaseDomain();
  const pathPrefix = orgTenantPath();

  if (!taskId || !baseDomain || !pathPrefix) return '';

  const url = new URL(`${pathPrefix}/bupproxyservice_/orchestrator/tasks/AppTasks/GetAppTaskById`, baseDomain);
  url.searchParams.set('taskId', taskId);
  url.searchParams.set('$expand', 'TaskSlaDetails');
  return url.toString();
}

async function fetchActionCenterAppTask(rawTask?: unknown): Promise<unknown> {
  if (typeof fetch !== 'function') return undefined;

  const url = actionCenterAppTaskUrl(rawTask);
  if (!url) return undefined;

  const response = await fetch(url, { credentials: 'include' });
  if (!response.ok) {
    throw new Error(`Failed to load UiPath App Task from Action Center proxy (${response.status}).`);
  }

  return response.json();
}

function normalizeActionCenterLoadAppContent(content: unknown): unknown {
  const data = objectRecord(content);
  return {
    ...data,
    id: data.id ?? data.taskId,
    data: data.data,
    readOnly: data.readOnly ?? data.isReadOnly,
  };
}

function waitForActionCenterMessage<T>(
  outboundMessage: unknown,
  expectedEventType: string,
  mapContent: (content: unknown) => T,
  timeoutMs = ACTION_CENTER_MESSAGE_TIMEOUT_MS
): Promise<T | undefined> {
  if (typeof window === 'undefined' || !window.parent) return Promise.resolve(undefined);

  const parentOrigin = actionCenterParentOrigin();
  if (!parentOrigin) return Promise.resolve(undefined);

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', handleMessage);
      clearTimeout(timer);
    };
    const settle = (value: T | undefined) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== parentOrigin) return;
      const data = objectRecord(event.data);
      if (data.eventType !== expectedEventType) return;
      settle(mapContent(data.content));
    };
    const timer = setTimeout(() => settle(undefined), timeoutMs);

    window.addEventListener('message', handleMessage);
    try {
      window.parent.postMessage(outboundMessage, parentOrigin);
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

function loadActionCenterMessageTask(): Promise<unknown> {
  if (!isActionCenterFrame()) return Promise.resolve(undefined);
  if (!actionCenterLoadPromise) {
    actionCenterLoadPromise = waitForActionCenterMessage(
      { eventType: ACTION_CENTER_EVENTS.init },
      ACTION_CENTER_EVENTS.loadApp,
      normalizeActionCenterLoadAppContent
    );
  }
  return actionCenterLoadPromise;
}

async function completeActionCenterMessageTask(outcome: string, outputs: UiPathActionOutputs): Promise<boolean> {
  if (!isActionCenterFrame()) return false;

  const response = await waitForActionCenterMessage(
    {
      eventType: ACTION_CENTER_EVENTS.complete,
      content: {
        data: outputs,
        action: outcome,
      },
    },
    ACTION_CENTER_EVENTS.completeResponse,
    (content) => objectRecord(content)
  );

  if (!response) return false;
  if (response.success === false) {
    throw new Error(String(response.errorMessage || 'UiPath action completion failed.'));
  }

  return true;
}

function positiveInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

async function completeActionTaskByApi(
  outcome: string,
  outputs: UiPathActionOutputs,
  context?: UiPathActionCompletionContext
): Promise<boolean> {
  const taskId = positiveInteger(context?.taskId);
  const folderId = positiveInteger(context?.folderId);

  if (!taskId || !folderId) return false;

  const [{ Tasks, TaskType }, { getUiPathSdk }] = await Promise.all([
    import('@uipath/uipath-typescript/tasks'),
    import('./validationArtifacts'),
  ]);
  const tasks = new Tasks(await getUiPathSdk());

  await tasks.complete({
    type: TaskType.App,
    taskId,
    data: outputs,
    action: outcome,
  }, folderId);

  return true;
}

async function hostReadOnly(rawTask: unknown, host: ActionHost | null): Promise<boolean> {
  const task = objectRecord(rawTask);
  if (typeof task.isReadOnly === 'boolean') return task.isReadOnly;
  if (typeof task.readOnly === 'boolean') return task.readOnly;
  if (!host?.isReadOnly) return false;
  return Boolean(await host.isReadOnly());
}

/**
 * Loads the current Action Center task from the host bridge.
 */
export async function loadActionTask(host = resolveActionHost()): Promise<UiPathActionTask | null> {
  if (!detectActionRuntime(host)) return null;

  let rawTask =
    typeof window !== 'undefined' && window.__LOOPDOC_ACTION_TASK__
      ? window.__LOOPDOC_ACTION_TASK__
      : await host?.getTask?.();

  let inputs = extractInputs(rawTask);

  if (!inputs.contentValidationData) {
    rawTask = (await loadActionCenterMessageTask()) ?? (await fetchActionCenterAppTask(rawTask)) ?? rawTask;
    inputs = extractInputs(rawTask);
  }

  const contentValidationData = inputs.contentValidationData as ContentValidationData | undefined;

  if (!contentValidationData) {
    throw new Error('UiPath action task did not include contentValidationData input.');
  }

  const rawRecord = objectRecord(rawTask);
  return {
    id: rawRecord.id as string | number | undefined,
    raw: rawTask,
    inputs,
    readOnly: await hostReadOnly(rawTask, host),
    contentValidationData,
  };
}

/**
 * Writes task output data and completes the Action Center task.
 */
export async function completeActionTask(
  outcome: string,
  outputs: UiPathActionOutputs,
  host = resolveActionHost(),
  context?: UiPathActionCompletionContext
): Promise<void> {
  if (!host?.completeTask) {
    if (await completeActionCenterMessageTask(outcome, outputs)) return;
    if (await completeActionTaskByApi(outcome, outputs, context)) return;
    throw new Error('UiPath action task could not be completed by host bridge, Action Center message, or Tasks API.');
  }

  await host.setTaskData?.({ outputs });

  try {
    await host.completeTask(outcome, outputs);
  } catch (error) {
    await host.completeTask({ outcome, outputs });
  }
}
