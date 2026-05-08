import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('layout does not inject local UiPath SDK meta tags from env', () => {
  const source = readFileSync(new URL('./layout.tsx', import.meta.url), 'utf8');

  assert.doesNotMatch(source, /function localUiPathSdkMetaTags/);
  assert.doesNotMatch(source, /uipath:client-id/);
  assert.doesNotMatch(source, /uipath:redirect-uri/);
});

test('layout does not expose the UiPath client secret', () => {
  const source = readFileSync(new URL('./layout.tsx', import.meta.url), 'utf8');

  assert.doesNotMatch(source, /UIPATH_CLIENT_SECRET/);
  assert.doesNotMatch(source, /uipath:client-secret/);
});
