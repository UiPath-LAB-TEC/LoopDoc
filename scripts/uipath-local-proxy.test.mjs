import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  apiBaseUrl,
  cloudBaseUrl,
  tokenRequestBody,
} from './uipath-local-proxy.mjs';

test('local proxy maps UiPath cloud and api base URLs for token and SDK use', () => {
  assert.equal(cloudBaseUrl('https://api.uipath.com'), 'https://cloud.uipath.com');
  assert.equal(apiBaseUrl('https://cloud.uipath.com/'), 'https://api.uipath.com');
});

test('local proxy builds client credentials token requests without logging secrets', () => {
  const body = tokenRequestBody({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    scope: 'OR.Administration',
  });

  assert.equal(body.get('grant_type'), 'client_credentials');
  assert.equal(body.get('client_id'), 'client-id');
  assert.equal(body.get('client_secret'), 'client-secret');
  assert.equal(body.get('scope'), 'OR.Administration');

  const source = readFileSync(new URL('./uipath-local-proxy.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /console\.(log|error)\([^)]*clientSecret/);
  assert.match(source, /\/bucket\/read/);
  assert.match(source, /\/bucket\/upload/);
});
