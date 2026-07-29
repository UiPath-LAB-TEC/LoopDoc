import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fireEvent, renderReact } from '../../test/renderReact.mjs';

const require = createRequire(import.meta.url);
const Module = require('module');
const ts = require('typescript');

if (!globalThis.__loopdocTsxTestLoader) {
  globalThis.__loopdocTsxTestLoader = true;
  const resolveFilename = Module._resolveFilename;
  Module._resolveFilename = function resolveAlias(request, parent, isMain, options) {
    return resolveFilename.call(this, request.startsWith('@/') ? path.join(process.cwd(), 'src', request.slice(2)) : request, parent, isMain, options);
  };
  for (const extension of ['.ts', '.tsx']) {
    Module._extensions[extension] = (mod, filename) => mod._compile(
      ts.transpileModule(require('node:fs').readFileSync(filename, 'utf8'), {
        compilerOptions: { esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        fileName: filename,
      }).outputText,
      filename
    );
  }
}

const React = require('react');
const BboxOverlay = require('./BboxOverlay.tsx').default;
const { useDocumentStore } = require('@/store/useDocumentStore');
const { useReviewPreferencesStore } = require('@/store/useReviewPreferencesStore');

const document = {
  documentId: 'doc-1', documentType: 'invoice', documentTypeName: 'Invoice', pageCount: 1,
  fields: [{ id: 'scalar-total', name: 'Total', type: 'number', isMissing: false, values: [], value: '10', displayValue: '10', confidence: 0.4, verified: false, bboxes: [{ page: 0, x: 0.1, y: 0.1, w: 0.1, h: 0.04 }], notes: '' }],
  tables: [{ id: 'line-items', name: 'Lines', columnDefs: [{ id: 'amount', name: 'Amount', type: 'number' }], rows: [{ confidence: 0.4, cells: [{ columnId: 'amount', value: '10', displayValue: '10', confidence: 0.4, verified: false, isMissing: false, bboxes: [{ page: 0, x: 0.3, y: 0.3, w: 0.1, h: 0.04 }] }] }] }],
  fieldGroups: [{ kind: 'group', id: 'tax-group', fieldId: 'Tax', name: 'Tax', type: 'fieldGroup', repeatable: false, deletedOccurrenceIds: [], schema: [], provenance: null, verified: false, occurrences: [{ kind: 'occurrence', id: 'tax-occurrence', groupId: 'tax-group', origin: 'source', provenance: null, verified: false, children: [{ kind: 'component', id: 'tax-id-component', fieldId: 'TaxId', name: 'Tax ID', type: 'text', isMissing: false, values: [], value: 'GB123', displayValue: 'GB123', confidence: 0.4, verified: false, bboxes: [{ page: 0, x: 0.5, y: 0.5, w: 0.1, h: 0.04 }], notes: '', provenance: null, mutation: 'unchanged' }] }] }],
};

function resetStore() {
  useDocumentStore.setState({ document, activeFieldId: null, activeCell: null, activeRuleId: null, activeGroupComponentId: null, currentPage: 0, focusRequestId: 0 });
  useReviewPreferencesStore.setState({ colorMode: 'light' });
}

test('group bbox has a stable accessible identity and selects its leaf by pointer and keyboard', () => {
  resetStore();
  const view = renderReact(React.createElement(BboxOverlay, { currentPage: 0 }));
  try {
    const groupBbox = view.getByRole('button', { name: 'Tax ID, region 1' });

    assert.equal(groupBbox.props.role, 'button');
    assert.equal(groupBbox.props.tabIndex, 0);
    assert.equal(groupBbox.props['data-bbox-id'], 'tax-id-component');
    assert.equal(groupBbox.props['aria-label'], 'Tax ID, region 1');

    fireEvent(groupBbox, 'onClick');
    assert.equal(useDocumentStore.getState().activeGroupComponentId, 'tax-id-component');
    assert.equal(useDocumentStore.getState().focusRequestId, 1);

    useDocumentStore.getState().setActiveGroupComponent(null);
    fireEvent(view.root.findByProps({ 'data-bbox-id': 'tax-id-component' }), 'onKeyDown', { key: 'Enter', preventDefault() {} });
    assert.equal(useDocumentStore.getState().activeGroupComponentId, 'tax-id-component');
    assert.equal(useDocumentStore.getState().focusRequestId, 2);

    useDocumentStore.getState().setActiveGroupComponent(null);
    fireEvent(view.root.findByProps({ 'data-bbox-id': 'tax-id-component' }), 'onKeyDown', { key: ' ', preventDefault() {} });
    assert.equal(useDocumentStore.getState().activeGroupComponentId, 'tax-id-component');
    assert.equal(useDocumentStore.getState().focusRequestId, 3);
  } finally {
    view.unmount();
  }
});

test('scalar fields and table cells remain clickable viewer targets', () => {
  resetStore();
  const view = renderReact(React.createElement(BboxOverlay, { currentPage: 0 }));
  try {
    const rects = view.root.findAllByType('rect');

    fireEvent(rects.find((rect) => rect.props.x === 0.1), 'onClick');
    assert.equal(useDocumentStore.getState().activeFieldId, 'scalar-total');

    fireEvent(rects.find((rect) => rect.props.x === 0.3), 'onClick');
    assert.deepEqual(useDocumentStore.getState().activeCell, { tableId: 'line-items', rowIndex: 0, colIndex: 0 });
  } finally {
    view.unmount();
  }
});
