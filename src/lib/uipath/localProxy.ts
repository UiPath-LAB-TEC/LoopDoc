const LOCAL_PROXY_STORAGE_KEY = 'loopdoc:uipath-local-proxy-url';
const LOCAL_ARTIFACT_STORAGE_KEY = 'loopdoc:uipath-local-artifact-base-url';

export const DEFAULT_LOCAL_UIPATH_PROXY_URL = 'http://127.0.0.1:3100';
export const DEFAULT_LOCAL_UIPATH_ARTIFACT_BASE_URL = '/local/';

/**
 * Stores the local UiPath proxy URL for browser-side bucket artifact calls.
 */
export function setLocalUiPathProxyUrl(proxyUrl: string): void {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(LOCAL_PROXY_STORAGE_KEY, proxyUrl);
}

/**
 * Clears browser-side local proxy mode.
 */
export function clearLocalUiPathProxyUrl(): void {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(LOCAL_PROXY_STORAGE_KEY);
}

/**
 * Returns the configured local UiPath proxy URL, if local proxy mode is active.
 */
export function getLocalUiPathProxyUrl(): string | null {
  if (typeof window === 'undefined') return null;
  return sessionStorage.getItem(LOCAL_PROXY_STORAGE_KEY);
}

/**
 * Stores a local public artifact base URL for offline Action Center emulation.
 */
export function setLocalUiPathArtifactBaseUrl(baseUrl = DEFAULT_LOCAL_UIPATH_ARTIFACT_BASE_URL): void {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(LOCAL_ARTIFACT_STORAGE_KEY, baseUrl);
}

/**
 * Clears browser-side local public artifact mode.
 */
export function clearLocalUiPathArtifactBaseUrl(): void {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(LOCAL_ARTIFACT_STORAGE_KEY);
}

/**
 * Returns the configured local public artifact base URL, if offline mode is active.
 */
export function getLocalUiPathArtifactBaseUrl(): string | null {
  if (typeof window === 'undefined') return null;
  return sessionStorage.getItem(LOCAL_ARTIFACT_STORAGE_KEY);
}
