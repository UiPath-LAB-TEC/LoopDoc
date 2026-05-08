import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UiPath } from '@uipath/uipath-typescript/core';
import { Buckets } from '@uipath/uipath-typescript/buckets';

const DEFAULT_PORT = 3100;
const LOCAL_HOST = '127.0.0.1';

let tokenCache = null;

function withoutTrailingSlash(value) {
  return value.trim().replace(/\/+$/, '');
}

export function cloudBaseUrl(value) {
  const baseUrl = withoutTrailingSlash(value);
  if (baseUrl === 'https://api.uipath.com') return 'https://cloud.uipath.com';
  if (baseUrl === 'https://staging.api.uipath.com') return 'https://staging.uipath.com';
  if (baseUrl === 'https://alpha.api.uipath.com') return 'https://alpha.uipath.com';
  return baseUrl.replace('://api.', '://cloud.');
}

export function apiBaseUrl(value) {
  const baseUrl = withoutTrailingSlash(value);
  if (baseUrl === 'https://cloud.uipath.com') return 'https://api.uipath.com';
  if (baseUrl === 'https://staging.uipath.com') return 'https://staging.api.uipath.com';
  if (baseUrl === 'https://alpha.uipath.com') return 'https://alpha.api.uipath.com';
  return baseUrl.replace('://cloud.', '://api.');
}

export function tokenRequestBody({ clientId, clientSecret, scope }) {
  const body = new URLSearchParams();
  body.set('grant_type', 'client_credentials');
  body.set('client_id', clientId);
  body.set('client_secret', clientSecret);
  if (scope) body.set('scope', scope);
  return body;
}

function parseEnvFile(content) {
  const env = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index === -1) continue;

    const key = line.slice(0, index).trim();
    const rawValue = line.slice(index + 1).trim();
    env[key] = rawValue.replace(/^['"]|['"]$/g, '');
  }
  return env;
}

function readDotEnv(cwd = process.cwd()) {
  try {
    return parseEnvFile(readFileSync(resolve(cwd, '.env'), 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return {};
    throw error;
  }
}

function envValue(env, key) {
  return process.env[key] || env[key] || '';
}

function required(value, name) {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`Missing required ${name} in .env or process environment.`);
  return trimmed;
}

function loadConfig() {
  const env = readDotEnv();
  const configuredBaseUrl = required(
    envValue(env, 'UIPATH_BASE_URL') || envValue(env, 'UIPATH_URL'),
    'UIPATH_BASE_URL'
  );

  return {
    apiBaseUrl: apiBaseUrl(configuredBaseUrl),
    cloudBaseUrl: cloudBaseUrl(configuredBaseUrl),
    orgName: required(
      envValue(env, 'UIPATH_ORG_NAME') || envValue(env, 'UIPATH_ORGANIZATION_NAME'),
      'UIPATH_ORG_NAME'
    ),
    tenantName: required(envValue(env, 'UIPATH_TENANT_NAME'), 'UIPATH_TENANT_NAME'),
    clientId: required(envValue(env, 'UIPATH_CLIENT_ID'), 'UIPATH_CLIENT_ID'),
    clientSecret: required(envValue(env, 'UIPATH_CLIENT_SECRET'), 'UIPATH_CLIENT_SECRET'),
    scope: envValue(env, 'UIPATH_SCOPE').trim(),
  };
}

async function getAccessToken(config) {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.expiresAt > now + 60) return tokenCache.accessToken;

  const response = await fetch(`${config.cloudBaseUrl}/identity_/connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenRequestBody(config),
  });

  if (!response.ok) {
    throw new Error(`UiPath token request failed: ${response.status}`);
  }

  const payload = await response.json();
  if (typeof payload.access_token !== 'string') {
    throw new Error('UiPath token response did not include access_token.');
  }

  tokenCache = {
    accessToken: payload.access_token,
    expiresAt: now + Number(payload.expires_in || 3600),
  };
  return tokenCache.accessToken;
}

async function bucketService(config) {
  const token = await getAccessToken(config);
  const sdk = new UiPath({
    baseUrl: config.apiBaseUrl,
    orgName: config.orgName,
    tenantName: config.tenantName,
    secret: token,
  });
  return new Buckets(sdk);
}

function isLoopbackOrigin(origin) {
  if (!origin) return false;

  try {
    const url = new URL(origin);
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

function corsHeaders(request) {
  const origin = request?.headers.origin;
  return {
    'Access-Control-Allow-Origin': isLoopbackOrigin(origin) ? origin : 'http://localhost:3000',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
  };
}

function sendJson(request, response, statusCode, payload) {
  response.writeHead(statusCode, {
    ...corsHeaders(request),
    'Content-Type': 'application/json',
  });
  response.end(JSON.stringify(payload));
}

function sendError(request, response, error) {
  sendJson(request, response, 500, {
    error: error instanceof Error ? error.message : String(error),
  });
}

function requireNumberParam(url, name) {
  const value = url.searchParams.get(name);
  const numberValue = value ? Number(value) : NaN;
  if (!Number.isFinite(numberValue)) throw new Error(`Missing or invalid ${name}.`);
  return numberValue;
}

function requirePathParam(url) {
  const path = url.searchParams.get('path');
  if (!path) throw new Error('Missing required path.');
  return path;
}

function bucketOptionsFromUrl(url) {
  const expiryInMinutes = url.searchParams.get('expiryInMinutes');
  return {
    bucketId: requireNumberParam(url, 'bucketId'),
    folderId: requireNumberParam(url, 'folderId'),
    path: requirePathParam(url),
    expiryInMinutes: expiryInMinutes ? Number(expiryInMinutes) : undefined,
  };
}

async function readRequestBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function handleBucketRead(request, response, config) {
  const url = new URL(request.url || '/', `http://${LOCAL_HOST}`);
  const buckets = await bucketService(config);
  const signed = await buckets.getReadUri(bucketOptionsFromUrl(url));
  const upstream = await fetch(signed.uri, {
    method: signed.httpMethod || 'GET',
    headers: signed.headers,
  });
  const bytes = new Uint8Array(await upstream.arrayBuffer());

  response.writeHead(upstream.status, {
    ...corsHeaders(request),
    'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
  });
  response.end(bytes);
}

async function handleBucketUpload(request, response, config) {
  const url = new URL(request.url || '/', `http://${LOCAL_HOST}`);
  const buckets = await bucketService(config);
  const result = await buckets.uploadFile({
    ...bucketOptionsFromUrl(url),
    content: new Uint8Array(await readRequestBody(request)),
  });
  sendJson(request, response, result.success ? 200 : 502, result);
}

export function createLocalProxyServer(config = loadConfig()) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url || '/', `http://${LOCAL_HOST}`);

      if (request.method === 'OPTIONS') {
        response.writeHead(204, corsHeaders(request));
        response.end();
        return;
      }

      if (request.method === 'GET' && url.pathname === '/health') {
        sendJson(request, response, 200, { ok: true });
        return;
      }

      if (request.method === 'GET' && url.pathname === '/bucket/read') {
        await handleBucketRead(request, response, config);
        return;
      }

      if (request.method === 'POST' && url.pathname === '/bucket/upload') {
        await handleBucketUpload(request, response, config);
        return;
      }

      sendJson(request, response, 404, { error: 'Not found' });
    } catch (error) {
      sendError(request, response, error);
    }
  });
}

function shouldStartServer() {
  return process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
}

if (shouldStartServer()) {
  const port = Number(process.env.UIPATH_PROXY_PORT || DEFAULT_PORT);
  createLocalProxyServer().listen(port, LOCAL_HOST, () => {
    console.log(`UiPath local proxy listening on http://${LOCAL_HOST}:${port}`);
  });
}
