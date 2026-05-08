import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';

test('action runtime isolates host API behind LoopDoc wrapper', () => {
  const source = readFileSync(new URL('./actionRuntime.ts', import.meta.url), 'utf8');

  assert.match(source, /interface ActionHost/);
  assert.match(source, /UiPathCodedActionApp\?: ActionHost;/);
  assert.match(source, /uipathCodedActionApp\?: ActionHost;/);
  assert.match(source, /__LOOPDOC_ACTION_HOST__\?: ActionHost;/);
  assert.match(source, /export async function loadActionTask/);
  assert.match(source, /contentValidationData/);
});

test('action runtime completes with task outputs and submit outcome', () => {
  const source = readFileSync(new URL('./actionRuntime.ts', import.meta.url), 'utf8');

  assert.match(source, /export interface UiPathActionOutputs/);
  assert.match(source, /reviewStatus: 'completed';/);
  assert.match(source, /await host\.setTaskData\?\.\(\{ outputs \}\);/);
  assert.match(source, /await host\.completeTask\(outcome, outputs\);/);
  assert.match(source, /await host\.completeTask\(\{ outcome, outputs \}\);/);
});

test('action runtime loads ContentValidationData from a mocked host task', async () => {
  const module = loadTsModule(new URL('./actionRuntime.ts', import.meta.url));
  const contentValidationData = { bucketId: 10, folderId: 20 };
  const host = {
    getTask: async () => ({
      id: 123,
      data: { contentValidationData },
      readOnly: true,
    }),
  };

  const task = await module.loadActionTask(host);

  assert.equal(task.id, 123);
  assert.equal(task.readOnly, true);
  assert.equal(task.contentValidationData, contentValidationData);
});

test('action runtime accepts PascalCase ContentValidationData input keys', async () => {
  const module = loadTsModule(new URL('./actionRuntime.ts', import.meta.url));
  const contentValidationData = { BucketId: 10, FolderId: 20 };
  const host = {
    getTask: async () => ({
      taskId: 123,
      data: { ContentValidationData: contentValidationData },
    }),
  };

  const task = await module.loadActionTask(host);

  assert.equal(task.contentValidationData, contentValidationData);
});

test('action runtime fetches App Task data from Action Center proxy when host bridge is absent', async () => {
  const contentValidationData = { BucketId: 83288, FolderId: 767173 };
  const requests = [];
  const window = {
    location: {
      href:
        'https://staging.uipath.com/95baf7a2-59c4-4438-93bb-55967f104904/Growth/apps_/public' +
        '?source=ActionCenter&taskId=10697589&basedomain=https%3A%2F%2Fstaging.uipath.com',
      pathname: '/95baf7a2-59c4-4438-93bb-55967f104904/Growth/apps_/public',
      search: '?source=ActionCenter&taskId=10697589&basedomain=https%3A%2F%2Fstaging.uipath.com',
      origin: 'https://staging.uipath.com',
    },
  };
  const module = loadTsModule(new URL('./actionRuntime.ts', import.meta.url), {
    globals: {
      document: {
        querySelector: (selector) =>
          selector === 'meta[name="uipath:app-base"]' ? { content: '/95baf7a2-59c4-4438-93bb-55967f104904/Growth/apps_/public' } : null,
      },
      fetch: async (url) => {
        requests.push(url.toString());
        return {
          ok: true,
          json: async () => ({
            id: 10697589,
            data: { contentValidationData },
          }),
        };
      },
      URLSearchParams,
      window,
    },
  });

  const task = await module.loadActionTask();

  assert.equal(task.id, 10697589);
  assert.equal(task.contentValidationData, contentValidationData);
  assert.equal(
    requests[0],
    'https://staging.uipath.com/95baf7a2-59c4-4438-93bb-55967f104904/Growth/bupproxyservice_/orchestrator/tasks/AppTasks/GetAppTaskById?taskId=10697589&%24expand=TaskSlaDetails'
  );
});

test('action runtime falls back to Action Center proxy when host task lacks inputs', async () => {
  const contentValidationData = { BucketId: 83288, FolderId: 767173 };
  const requests = [];
  const host = {
    getTask: async () => ({
      id: 10697876,
      title: '"Test"',
      type: 'AppTask',
    }),
  };
  const module = loadTsModule(new URL('./actionRuntime.ts', import.meta.url), {
    globals: {
      document: {
        referrer: 'https://staging.uipath.com/95baf7a2-59c4-4438-93bb-55967f104904/Growth/actions_/tasks/10697876',
        querySelector: () => null,
      },
      fetch: async (url) => {
        requests.push(url.toString());
        return {
          ok: true,
          json: async () => ({
            id: 10697876,
            data: { contentValidationData },
          }),
        };
      },
      URLSearchParams,
      window: {
        location: {
          href: 'https://staging.uipath.com/95baf7a2-59c4-4438-93bb-55967f104904/Growth/apps_/public',
          pathname: '/95baf7a2-59c4-4438-93bb-55967f104904/Growth/apps_/public',
          search: '',
          origin: 'https://staging.uipath.com',
        },
      },
    },
  });

  const task = await module.loadActionTask(host);

  assert.equal(task.id, 10697876);
  assert.equal(task.contentValidationData, contentValidationData);
  assert.equal(
    requests[0],
    'https://staging.uipath.com/95baf7a2-59c4-4438-93bb-55967f104904/Growth/bupproxyservice_/orchestrator/tasks/AppTasks/GetAppTaskById?taskId=10697876&%24expand=TaskSlaDetails'
  );
});

test('action runtime uses host task id when runtime URL omits task id', async () => {
  const contentValidationData = { BucketId: 83288, FolderId: 767173 };
  const requests = [];
  const host = {
    getTask: async () => ({
      id: 10697929,
      title: '"Test"',
      type: 'AppTask',
    }),
  };
  const module = loadTsModule(new URL('./actionRuntime.ts', import.meta.url), {
    globals: {
      document: {
        querySelector: () => null,
      },
      fetch: async (url) => {
        requests.push(url.toString());
        return {
          ok: true,
          json: async () => ({
            id: 10697929,
            data: { contentValidationData },
          }),
        };
      },
      URLSearchParams,
      window: {
        location: {
          href: 'https://staging.uipath.com/95baf7a2-59c4-4438-93bb-55967f104904/Growth/apps_/public',
          pathname: '/95baf7a2-59c4-4438-93bb-55967f104904/Growth/apps_/public',
          search: '',
          origin: 'https://staging.uipath.com',
        },
      },
    },
  });

  const task = await module.loadActionTask(host);

  assert.equal(task.id, 10697929);
  assert.equal(task.contentValidationData, contentValidationData);
  assert.equal(
    requests[0],
    'https://staging.uipath.com/95baf7a2-59c4-4438-93bb-55967f104904/Growth/bupproxyservice_/orchestrator/tasks/AppTasks/GetAppTaskById?taskId=10697929&%24expand=TaskSlaDetails'
  );
});

test('action runtime loads task data from Action Center postMessage protocol', async () => {
  const contentValidationData = { BucketId: 83288, FolderId: 767173 };
  const posted = [];
  const listeners = new Set();
  const module = loadTsModule(new URL('./actionRuntime.ts', import.meta.url), {
    globals: {
      document: {
        querySelector: () => null,
      },
      URLSearchParams,
      window: {
        location: {
          href: 'https://95baf7a2-59c4-4438-93bb-55967f104904.staging.uipath.host/loopdoc?basedomain=https%3A%2F%2Fstaging.uipath.com&source=ActionCenter',
          pathname: '/loopdoc',
          search: '?basedomain=https%3A%2F%2Fstaging.uipath.com&source=ActionCenter',
          origin: 'https://95baf7a2-59c4-4438-93bb-55967f104904.staging.uipath.host',
        },
        parent: {
          postMessage: (message, origin) => {
            posted.push([message, origin]);
            setTimeout(() => {
              for (const listener of listeners) {
                listener({
                  origin: 'https://staging.uipath.com',
                  data: {
                    eventType: 'AC.loadApp',
                    content: {
                      taskId: 10698010,
                      title: '"Test"',
                      status: 0,
                      isReadOnly: false,
                      data: { contentValidationData },
                      folderId: 1082852,
                      folderName: 'Shared/LoopDoc',
                    },
                  },
                });
              }
            }, 0);
          },
        },
        addEventListener: (eventName, listener) => {
          if (eventName === 'message') listeners.add(listener);
        },
        removeEventListener: (eventName, listener) => {
          if (eventName === 'message') listeners.delete(listener);
        },
      },
    },
  });

  const task = await module.loadActionTask();

  assert.equal(task.id, 10698010);
  assert.equal(task.contentValidationData, contentValidationData);
  assert.equal(JSON.stringify(posted[0]), JSON.stringify([{ eventType: 'AC.init' }, 'https://staging.uipath.com']));
});

test('action runtime prefers runtime path over UiPath SDK org metadata for proxy URL', async () => {
  const contentValidationData = { BucketId: 83288, FolderId: 767173 };
  const meta = {
    'uipath:app-base': '/95baf7a2-59c4-4438-93bb-55967f104904/apps_/public',
    'uipath:org-name': 'uipathstgss_updated',
    'uipath:tenant-name': 'Growth',
  };
  const requests = [];
  const module = loadTsModule(new URL('./actionRuntime.ts', import.meta.url), {
    globals: {
      document: {
        querySelector: (selector) => {
          const name = selector.match(/meta\[name="([^"]+)"\]/)?.[1];
          return name && meta[name] ? { content: meta[name] } : null;
        },
      },
      fetch: async (url) => {
        requests.push(url.toString());
        return {
          ok: true,
          json: async () => ({
            id: 10697589,
            data: { contentValidationData },
          }),
        };
      },
      URLSearchParams,
      window: {
        location: {
          href:
            'https://staging.uipath.com/95baf7a2-59c4-4438-93bb-55967f104904/Growth/apps_/public' +
            '?source=ActionCenter&taskId=10697589&basedomain=https%3A%2F%2Fstaging.uipath.com',
          pathname: '/95baf7a2-59c4-4438-93bb-55967f104904/Growth/apps_/public',
          search: '?source=ActionCenter&taskId=10697589&basedomain=https%3A%2F%2Fstaging.uipath.com',
          origin: 'https://staging.uipath.com',
        },
      },
    },
  });

  await module.loadActionTask();

  assert.equal(
    requests[0],
    'https://staging.uipath.com/95baf7a2-59c4-4438-93bb-55967f104904/Growth/bupproxyservice_/orchestrator/tasks/AppTasks/GetAppTaskById?taskId=10697589&%24expand=TaskSlaDetails'
  );
});

test('action runtime completes through Action Center postMessage protocol when no host bridge exists', async () => {
  const posted = [];
  const listeners = new Set();
  const module = loadTsModule(new URL('./actionRuntime.ts', import.meta.url), {
    globals: {
      document: {
        querySelector: () => null,
      },
      URLSearchParams,
      window: {
        location: {
          href: 'https://95baf7a2-59c4-4438-93bb-55967f104904.staging.uipath.host/loopdoc?basedomain=https%3A%2F%2Fstaging.uipath.com&source=ActionCenter',
          pathname: '/loopdoc',
          search: '?basedomain=https%3A%2F%2Fstaging.uipath.com&source=ActionCenter',
          origin: 'https://95baf7a2-59c4-4438-93bb-55967f104904.staging.uipath.host',
        },
        parent: {
          postMessage: (message, origin) => {
            posted.push([message, origin]);
            setTimeout(() => {
              for (const listener of listeners) {
                listener({
                  origin: 'https://staging.uipath.com',
                  data: {
                    eventType: 'AC.completeResponse',
                    content: { success: true, errorCode: null, errorMessage: null },
                  },
                });
              }
            }, 0);
          },
        },
        addEventListener: (eventName, listener) => {
          if (eventName === 'message') listeners.add(listener);
        },
        removeEventListener: (eventName, listener) => {
          if (eventName === 'message') listeners.delete(listener);
        },
      },
    },
  });
  const outputs = {
    documentId: 'doc-1',
    validatedExtractionResultsPath: '/validated.zip',
    reviewSummary: {},
    reviewStatus: 'completed',
  };

  await module.completeActionTask('Submit', outputs, null);

  assert.equal(JSON.stringify(posted[0]), JSON.stringify([
    {
      eventType: 'AC.complete',
      content: {
        data: outputs,
        action: 'Submit',
      },
    },
    'https://staging.uipath.com',
  ]));
});

test('action runtime falls back to Tasks API completion when host and postMessage completion are unavailable', async () => {
  const completions = [];
  const outputs = {
    documentId: 'doc-1',
    validatedExtractionResultsPath: '/validated.zip',
    reviewSummary: {},
    reviewStatus: 'completed',
  };
  class Tasks {
    constructor(sdk) {
      this.sdk = sdk;
    }

    async complete(options, folderId) {
      completions.push({ sdk: this.sdk, options, folderId });
      return { success: true, data: options };
    }
  }
  const module = loadTsModule(new URL('./actionRuntime.ts', import.meta.url), {
    require: {
      '@uipath/uipath-typescript/tasks': {
        TaskType: { App: 'AppTask' },
        Tasks,
      },
      './validationArtifacts': {
        getUiPathSdk: async () => ({ sdk: true }),
      },
    },
    globals: {
      document: {
        querySelector: () => null,
      },
      URLSearchParams,
      window: {
        location: {
          href: 'https://95baf7a2-59c4-4438-93bb-55967f104904.staging.uipath.host/loopdoc',
          pathname: '/loopdoc',
          search: '',
          origin: 'https://95baf7a2-59c4-4438-93bb-55967f104904.staging.uipath.host',
        },
      },
    },
  });

  await module.completeActionTask('Submit', outputs, null, { taskId: '10698153', folderId: 767173 });

  assert.equal(completions.length, 1);
  assert.equal(JSON.stringify(completions[0].sdk), JSON.stringify({ sdk: true }));
  assert.equal(completions[0].folderId, 767173);
  assert.equal(completions[0].options.type, 'AppTask');
  assert.equal(completions[0].options.taskId, 10698153);
  assert.equal(completions[0].options.action, 'Submit');
  assert.equal(completions[0].options.data, outputs);
});

test('action runtime writes outputs before completing with Submit outcome', async () => {
  const module = loadTsModule(new URL('./actionRuntime.ts', import.meta.url));
  const calls = [];
  const outputs = {
    documentId: 'doc-1',
    validatedExtractionResultsPath: '/validated.zip',
    reviewSummary: {},
    reviewStatus: 'completed',
  };
  const host = {
    setTaskData: async (data) => calls.push(['setTaskData', data]),
    completeTask: async (...args) => calls.push(['completeTask', ...args]),
  };

  await module.completeActionTask('Submit', outputs, host);

  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], 'setTaskData');
  assert.equal(calls[0][1].outputs, outputs);
  assert.equal(calls[1][0], 'completeTask');
  assert.equal(calls[1][1], 'Submit');
  assert.equal(calls[1][2], outputs);
});
