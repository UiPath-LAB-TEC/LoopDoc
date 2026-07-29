import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { create as createZustandStore } from 'zustand';

import { loadTsModule } from '../../../scripts/load-ts-module.mjs';

const defaultPreferences = {
  businessRulesPanelHeight: 280,
  confidenceThresholds: { veryLow: 0.5, low: 0.75, high: 0.9 },
  spatialQueueOrder: false,
  tableColumnNames: {},
  autoConfirmPassedRuleValues: false,
  setBusinessRulesPanelHeight() {},
};

const utils = {
  cn: (...values) => values.filter(Boolean).join(' '),
  confidenceLevel(confidence, thresholds = defaultPreferences.confidenceThresholds) {
    if (confidence < 0) return 'na';
    if (confidence >= thresholds.high) return 'high';
    if (confidence >= thresholds.low) return 'medium';
    if (confidence >= thresholds.veryLow) return 'low';
    return 'very-low';
  },
};

const harnesses = new Map();

function moduleDependencies(store, fieldGroups, groupKeyboard, reviewPreferences, components = {}, readOnly = false) {
  return {
    react: React,
    'react/jsx-runtime': jsxRuntime,
    zustand: { create: createZustandStore },
    '@/store/useDocumentStore': { useDocumentStore: store },
    '@/store/useReviewPreferencesStore': { useReviewPreferencesStore: reviewPreferences },
    './useReviewPreferencesStore': { useReviewPreferencesStore: reviewPreferences },
    '@/lib/fieldGroups': fieldGroups,
    '@/lib/groupKeyboard': groupKeyboard,
    '@/lib/indexing/state': {
      addManualIndexEntry(indexing, parent, child) {
        return { ...indexing, entries: [...indexing.entries, { id: parent, code: child ? `${parent} > ${child}` : parent, verified: true, source: 'manual' }] };
      },
      confirmIndexEntries(indexing) {
        return { ...indexing, entries: indexing.entries.map((entry) => ({ ...entry, verified: true })) };
      },
      emptyIndexingState() { return { entries: [], warnings: [] }; },
      ensureIndexingState(indexing) { return indexing ?? { entries: [], warnings: [] }; },
      indexWarningCount(indexing) { return (indexing?.warnings.length ?? 0) + (indexing?.entries.filter((entry) => entry.warning).length ?? 0); },
      parsePredictedIndexCodes(indexCodes) {
        return Array.isArray(indexCodes)
          ? { entries: [], warnings: [] }
          : { entries: [], warnings: ['indexCodes must be a string array.'] };
      },
      removeIndexEntry(indexing, entryId) {
        return { ...indexing, entries: indexing.entries.filter((entry) => entry.id !== entryId) };
      },
      sortedFinalIndexCodes(indexing) { return indexing.entries.map((entry) => entry.code); },
      sortIndexEntriesForUi(entries) { return [...entries]; },
      verifyIndexEntry(indexing, entryId) {
        return { ...indexing, entries: indexing.entries.map((entry) => entry.id === entryId ? { ...entry, verified: true } : entry) };
      },
    },
    '@/lib/utils': utils,
    '@/lib/adapters/registry': { detectAndNormalize() { throw new Error('not used'); } },
    '@/lib/tableColumnPreferences': { applyTableColumnNameOverrides: (document) => document },
    '@/lib/documentPreparation': { prepareDocumentForReview: (document) => document },
    '@/lib/reviewProfile': { isReviewableTableCell: () => true },
    '@/lib/businessRules': { businessRuleNeedsReview: () => false },
    '@/lib/uipath/readOnly': { isUiPathReadOnly: () => readOnly },
    '@/lib/documentTokens': {
      assembleTokenSelectionText: (tokens) => tokens.map((token) => token.text).join(' '),
      selectedTokensById: (tokens, tokenIds) => {
        const tokenById = new Map(tokens.map((token) => [token.id, token]));
        return tokenIds.map((id) => tokenById.get(id)).filter(Boolean);
      },
    },
    ...components,
  };
}

/** Loads the actual panel components against one real Zustand document store. */
export function createPanelHarness(preferenceOverrides = {}, { readOnly = false } = {}) {
  const cacheKey = JSON.stringify({ preferenceOverrides, readOnly });
  const cached = harnesses.get(cacheKey);
  if (cached) {
    cached.reset();
    return cached;
  }
  const preferences = {
    ...defaultPreferences,
    ...preferenceOverrides,
    confidenceThresholds: {
      ...defaultPreferences.confidenceThresholds,
      ...preferenceOverrides.confidenceThresholds,
    },
  };
  const reviewPreferences = Object.assign((selector) => selector(preferences), {
    getState: () => preferences,
  });
  const window = {
    addEventListener() {},
    removeEventListener() {},
    confirm: () => true,
    document: { body: { style: {} } },
    innerHeight: 900,
  };
  const globals = {
    crypto: globalThis.crypto,
    ResizeObserver: class { observe() {} disconnect() {} },
    window,
  };
  const fieldGroups = loadTsModule(new URL('../../lib/fieldGroups.ts', import.meta.url), { globals });
  const groupKeyboard = loadTsModule(new URL('../../lib/groupKeyboard.ts', import.meta.url), { globals });
  const storeModule = loadTsModule(new URL('../../store/useDocumentStore.ts', import.meta.url), {
    globals,
    require: moduleDependencies(null, fieldGroups, groupKeyboard, reviewPreferences, {}, readOnly),
  });
  const store = storeModule.useDocumentStore;
  const dependencies = moduleDependencies(store, fieldGroups, groupKeyboard, reviewPreferences, {}, readOnly);
  const item = loadTsModule(new URL('./FieldGroupComponentItem.tsx', import.meta.url), {
    globals,
    require: dependencies,
  }).default;
  const list = loadTsModule(new URL('./FieldGroupList.tsx', import.meta.url), {
    globals,
    require: dependencies,
  }).default;
  const editor = loadTsModule(new URL('./FieldGroupEditor.tsx', import.meta.url), {
    globals,
    require: moduleDependencies(store, fieldGroups, groupKeyboard, reviewPreferences, { './FieldGroupComponentItem': { __esModule: true, default: item } }, readOnly),
  }).default;
  const FieldItem = ({ field }) => React.createElement('label', { htmlFor: `scalar-${field.id}` },
    field.name,
    React.createElement('input', { id: `scalar-${field.id}`, value: field.value ?? '', readOnly: true })
  );
  const IndexingPanel = loadTsModule(new URL('./IndexingPanel.tsx', import.meta.url), {
    globals,
    require: moduleDependencies(store, fieldGroups, groupKeyboard, reviewPreferences, {
      'lucide-react': { AlertTriangle: () => null, Check: () => null, Plus: () => null, Trash2: () => null },
      '@/lib/indexing/catalog': {
        INDEX_PARENT_CODES: [],
        childrenForParent: () => [],
        matchCatalogCode: () => false,
        normalizeIndexCodeForMatching: (code) => code,
      },
      '@/lib/indexing/state': { sortIndexEntriesForUi: (entries) => entries },
    }, readOnly),
  }).default;
  const panel = loadTsModule(new URL('./ExtractionPanel.tsx', import.meta.url), {
    globals,
    require: moduleDependencies(store, fieldGroups, groupKeyboard, reviewPreferences, {
      'lucide-react': { CheckCheck: () => null, ShieldCheck: () => null },
      './FieldItem': { __esModule: true, default: FieldItem },
      './BusinessRulesPanel': { __esModule: true, default: () => React.createElement('div', null, 'Business rules') },
      './FieldGroupList': { __esModule: true, default: list },
      './FieldGroupEditor': { __esModule: true, default: editor },
      './IndexingPanel': { __esModule: true, default: IndexingPanel },
    }, readOnly),
  }).default;

  const harness = {
    FieldGroupComponentItem: item,
    FieldGroupEditor: editor,
    FieldGroupList: list,
    ExtractionPanel: panel,
    IndexingPanel,
    store,
    window,
    initialState: store.getState(),
    reset() {
      store.setState({ ...this.initialState }, true);
      window.confirm = () => true;
      window.document.body.style = {};
    },
  };
  harnesses.set(cacheKey, harness);
  return harness;
}

function component(id, name, value, confidence, overrides = {}) {
  return {
    kind: 'component', id, fieldId: id, name, type: 'text', value,
    displayValue: value, confidence, verified: false, isMissing: value === null,
    values: value === null ? [] : [{ value, displayValue: value, confidence, verified: false, bboxes: [] }],
    bboxes: [], notes: '', provenance: { sourceId: `source:${id}`, sourcePath: ['ResultsDocument', id] },
    origin: 'source', mutation: 'unchanged', ...overrides,
  };
}

/** A canonical document shaped from the API-v2 field-group fixture's source semantics. */
export function normalizedFieldGroupFixture() {
  const address = {
    kind: 'group', id: 'address-group', fieldId: 'address-group', name: 'Address', type: 'fieldGroup',
    repeatable: true, deletedOccurrenceIds: [], schema: [], provenance: { sourceId: 'source:address', sourcePath: [] },
    origin: 'source', verified: false,
    occurrences: [{
      kind: 'occurrence', id: 'address-one', groupId: 'address-group', origin: 'source', verified: false,
      provenance: { sourceId: 'source:address-one', sourcePath: [] },
      children: [component('city', 'City', 'Boston', 0.6)],
    }],
  };
  const occurrence = (id, children) => ({
    kind: 'occurrence', id, groupId: 'documents', origin: 'source', verified: false,
    provenance: { sourceId: `source:${id}`, sourcePath: [] }, children,
  });
  return {
    documentId: 'synthetic-field-group-document', documentType: 'packet', documentTypeName: 'Insurance packet', pageCount: 2,
    fields: [component('policy-number', 'Policy number', 'PL-100', 0.4)],
    tables: [{ id: 'coverage-table', name: 'Coverage', columnDefs: [{ id: 'amount', name: 'Amount', type: 'number' }], rows: [] }],
    warnings: [{ id: 'warn-city', code: 'malformed-component', message: 'City reference was incomplete', componentId: 'city', sourcePath: [] }],
    fieldGroups: [{
      kind: 'group', id: 'documents', fieldId: 'documents', name: 'Documents', type: 'fieldGroup', repeatable: true,
      deletedOccurrenceIds: [], schema: [], provenance: { sourceId: 'source:documents', sourcePath: [] }, origin: 'source', verified: false,
      occurrences: [
        occurrence('document-one', [component('document-index', 'Document index', '1', 0.99), component('document-type', 'Document type', null, -1), address]),
        occurrence('document-two', [component('document-index-two', 'Document index', '2', 0.4)]),
      ],
    }],
  };
}
