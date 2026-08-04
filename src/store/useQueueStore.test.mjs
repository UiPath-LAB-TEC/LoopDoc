import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

const catalog = loadTsModule(new URL('../lib/indexing/catalog.ts', import.meta.url));
const indexingState = loadTsModule(new URL('../lib/indexing/state.ts', import.meta.url), {
  require: { './catalog': catalog },
});

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function createZustandStub() {
  return {
    create: function create(initializer) {
      if (!initializer) return (innerInitializer) => create(innerInitializer);
      let state;
      const setState = (partial) => {
        const next = typeof partial === 'function' ? partial(state) : partial;
        state = { ...state, ...next };
      };
      const getState = () => state;
      const store = (selector = (value) => value) => selector(state);
      store.getState = getState;
      store.setState = setState;
      state = initializer(setState, getState);
      return store;
    },
  };
}

function createQueueStore() {
  let persistOptions;
  const module = loadTsModule(new URL('./useQueueStore.ts', import.meta.url), {
    require: {
      zustand: createZustandStub(),
      'zustand/middleware': {
        persist: (initializer, options) => {
          persistOptions = options;
          return initializer;
        },
      },
      '@/lib/adapters/registry': {
        detectAndNormalize: () => ({
          vendorId: 'test-vendor',
          vendorName: 'Test vendor',
          document: { documentId: 'doc-1', documentType: 'invoice', documentTypeName: 'Invoice', fields: [], tables: [] },
        }),
      },
      '@/lib/documentPreparation': { prepareDocumentForReview: (document) => document },
      '@/lib/tableColumnPreferences': { applyTableColumnNameOverrides: (document) => document },
      '@/lib/indexing/state': indexingState,
      './useReviewPreferencesStore': {
        useReviewPreferencesStore: {
          getState: () => ({ tableColumnNames: {}, autoConfirmPassedRuleValues: false }),
        },
      },
    },
  });
  return { store: module.useQueueStore, persistOptions };
}

function taskFor(store, raw) {
  store.getState().addTasks([raw]);
  return store.getState().tasks.at(-1);
}

test('omitted and null indexCodes create disabled document states without warnings', () => {
  const { store } = createQueueStore();
  const omitted = taskFor(store, {});
  const explicitNull = taskFor(store, { indexCodes: null });

  for (const task of [omitted, explicitNull]) {
    assert.equal(task.documentState.indexing, undefined);
    assert.deepEqual(task.documentState.warnings ?? [], []);
  }
});

test('empty and populated index-code arrays create enabled indexing states', () => {
  const { store } = createQueueStore();
  const empty = taskFor(store, { indexCodes: [] });
  const populated = taskFor(store, { indexCodes: ['Replacement'] });

  assert.deepEqual(plain(empty.documentState.indexing), { entries: [], warnings: [] });
  assert.deepEqual(plain(populated.documentState.indexing), {
    entries: [{ id: 'predicted:replacement', code: 'Replacement', verified: false, source: 'predicted' }],
    warnings: [],
  });
});

test('malformed non-null indexCodes stays enabled with a warning', () => {
  const { store } = createQueueStore();
  const task = taskFor(store, { indexCodes: 'not-an-array' });

  assert.deepEqual(plain(task.documentState.indexing), {
    entries: [],
    warnings: ['indexCodes must be a string array.'],
  });
});

test('legacy disabled state remains disabled when saved back to its task', () => {
  const { store } = createQueueStore();
  const legacyDocument = { documentId: 'legacy-doc', fields: [], tables: [] };
  store.setState({ tasks: [{ id: 'legacy-task', documentState: legacyDocument }] });

  store.getState().saveTaskState('legacy-task', { ...legacyDocument });

  assert.equal(store.getState().tasks[0].documentState.indexing, undefined);
});

test('persisted enabled-empty state retains its indexing presence', () => {
  const { store, persistOptions } = createQueueStore();
  taskFor(store, { indexCodes: [] });

  const persisted = persistOptions.partialize(store.getState());

  assert.deepEqual(plain(persisted.tasks[0].documentState.indexing), { entries: [], warnings: [] });
});

test('completion outputs can chain null as disabled and an empty array as enabled', () => {
  const { store } = createQueueStore();
  const disabled = taskFor(store, {});
  const enabledEmpty = taskFor(store, { indexCodes: [] });
  store.getState().completeTask(disabled.id, { indexCodes: null });
  store.getState().completeTask(enabledEmpty.id, { indexCodes: [] });

  const chainedDisabled = taskFor(store, store.getState().tasks[0].validatedOutput);
  const chainedEnabled = taskFor(store, store.getState().tasks[1].validatedOutput);

  assert.equal(chainedDisabled.documentState.indexing, undefined);
  assert.deepEqual(plain(chainedEnabled.documentState.indexing), { entries: [], warnings: [] });
});
