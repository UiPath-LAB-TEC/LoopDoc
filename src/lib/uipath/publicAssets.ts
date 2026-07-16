import { getAppBase } from '@uipath/uipath-typescript';

/**
 * Resolves public assets and app routes across local Next.js and UiPath-hosted apps.
 */
function metaContent(name: string): string | null {
  if (typeof document === 'undefined') return null;
  return document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? null;
}

function trimTrailingSlash(value: string): string {
  return value.endsWith('/') ? value.slice(0, -1) : value;
}

function normalizePath(path: string): string {
  if (!path) return '/';
  return path.startsWith('/') ? path : `/${path}`;
}

function joinBase(base: string, path: string): string {
  const normalizedBase = trimTrailingSlash(base);
  const normalizedPath = normalizePath(path);
  if (!normalizedBase || normalizedBase === '/') return normalizedPath;
  return `${normalizedBase}${normalizedPath}`;
}

/**
 * Returns the UiPath app base path, or `/` for local development.
 */
export function appBasePath(): string {
  return getAppBase() || '/';
}

/**
 * Resolves a file from Next.js `public/`, preferring UiPath CDN metadata when present.
 */
export function publicAssetUrl(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('blob:')) {
    return path;
  }

  const cdnBase = metaContent('uipath:cdn-base');
  if (cdnBase) return joinBase(cdnBase, path);

  return joinBase(appBasePath(), path);
}

/**
 * Resolves an app route under the UiPath app base path.
 */
export function appRoute(path: string): string {
  return joinBase(appBasePath(), path);
}
