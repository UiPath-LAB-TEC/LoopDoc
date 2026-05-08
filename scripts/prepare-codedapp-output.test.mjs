import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  buildUiPathConfig,
  prepareCodedAppOutput,
} from './prepare-codedapp-output.mjs';

test('buildUiPathConfig maps SDK env into public coded app config', () => {
  const config = buildUiPathConfig({
    UIPATH_BASE_URL: 'https://api.uipath.com',
    UIPATH_CLIENT_ID: 'client-id',
    UIPATH_CLIENT_SECRET: 'must-not-be-written',
    UIPATH_ORG_NAME: 'growthuipath',
    UIPATH_SCOPE: 'OR.Folders OR.Storage',
    UIPATH_TENANT_NAME: 'Workshops',
  });

  assert.deepEqual(config, {
    scope: 'OR.Folders OR.Storage',
    clientId: 'client-id',
    orgName: 'growthuipath',
    tenantName: 'Workshops',
    baseUrl: 'https://api.uipath.com',
    redirectUri: 'https://cloud.uipath.com/growthuipath/Workshops/actions_',
  });
  assert.equal('secret' in config, false);
  assert.equal('clientSecret' in config, false);
});

test('prepareCodedAppOutput copies action schema and SDK config into static export', () => {
  const rootDir = mkdtempSync(join(tmpdir(), 'loopdoc-codedapp-'));
  const outDir = join(rootDir, 'out');
  const schema = { inputs: { type: 'object', properties: {} } };
  writeFileSync(join(rootDir, 'action-schema.json'), JSON.stringify(schema));

  prepareCodedAppOutput({
    env: {
      UIPATH_BASE_URL: 'https://cloud.uipath.com',
      UIPATH_CLIENT_ID: 'client-id',
      UIPATH_ORG_NAME: 'growthuipath',
      UIPATH_SCOPE: 'OR.Folders',
      UIPATH_TENANT_NAME: 'Workshops',
    },
    outDir,
    rootDir,
  });

  assert.deepEqual(JSON.parse(readFileSync(join(outDir, 'action-schema.json'), 'utf8')), schema);
  assert.deepEqual(JSON.parse(readFileSync(join(outDir, 'uipath.json'), 'utf8')), {
    scope: 'OR.Folders',
    clientId: 'client-id',
    orgName: 'growthuipath',
    tenantName: 'Workshops',
    baseUrl: 'https://api.uipath.com',
    redirectUri: 'https://cloud.uipath.com/growthuipath/Workshops/actions_',
  });
});
