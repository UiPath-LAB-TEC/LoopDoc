import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';

test('public asset helpers use the UiPath SDK app base outside local development', () => {
  const document = { querySelector: () => null };
  const module = loadTsModule(new URL('./publicAssets.ts', import.meta.url), {
    globals: { document },
    require: {
      '@uipath/uipath-typescript': {
        getAppBase: () => '/coded-action-app',
      },
    },
  });

  assert.equal(module.appBasePath(), '/coded-action-app');
  assert.equal(module.appRoute('/review'), '/coded-action-app/review');
  assert.equal(module.publicAssetUrl('/demo/invoice.pdf'), '/coded-action-app/demo/invoice.pdf');
});
