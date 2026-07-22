import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fireEvent, renderReact, textContent } from '../../test/renderReact.mjs';

const require = createRequire(import.meta.url);
const Module = require('module');
const ts = require('typescript');

if (!globalThis.__loopdocTsxTestLoader) {
  globalThis.__loopdocTsxTestLoader = true;
  const resolveFilename = Module._resolveFilename;
  Module._resolveFilename = function resolveAlias(request, parent, isMain, options) {
    return resolveFilename.call(this, request.startsWith('@/') ? path.join(process.cwd(), 'src', request.slice(2)) : request, parent, isMain, options);
  };
  for (const extension of ['.ts', '.tsx']) Module._extensions[extension] = (mod, filename) => mod._compile(ts.transpileModule(require('node:fs').readFileSync(filename, 'utf8'), { compilerOptions: { esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename }).outputText, filename);
}

globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };
globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };
globalThis.window ??= { addEventListener() {}, removeEventListener() {}, requestAnimationFrame() { return 0; }, cancelAnimationFrame() {}, setTimeout() { return 0; }, clearTimeout() {} };
globalThis.window.localStorage ??= globalThis.localStorage;
const React = require('react');
const bboxOverlayPath = require.resolve('@/components/viewer/BboxOverlay');
const bboxOverlayModule = new Module(bboxOverlayPath);
bboxOverlayModule.exports = () => React.createElement('div', { 'data-testid': 'spatial-overlay' }, 'Spatial overlay');
require.cache[bboxOverlayPath] = bboxOverlayModule;
const validationPopoverPath = require.resolve('@/components/viewer/ValidationPopover');
const validationPopoverModule = new Module(validationPopoverPath);
validationPopoverModule.exports = () => null;
require.cache[validationPopoverPath] = validationPopoverModule;
const DocumentViewer = require('./DocumentViewer.tsx').default;
const { useDocumentStore } = require('@/store/useDocumentStore');
const { useReviewPreferencesStore } = require('@/store/useReviewPreferencesStore');
const { useUiPathValidationStore } = require('@/store/useUiPathValidationStore');

const document = { documentId: 'doc-1', documentType: 'invoice', documentTypeName: 'Invoice', pageCount: 1, fields: [], tables: [], fieldGroups: [{ kind: 'group', id: 'group', fieldId: 'Group', name: 'Group', type: 'fieldGroup', repeatable: false, deletedOccurrenceIds: [], schema: [], provenance: null, verified: false, occurrences: [{ kind: 'occurrence', id: 'occurrence', groupId: 'group', origin: 'source', provenance: null, verified: false, children: [{ kind: 'component', id: 'group-leaf', fieldId: 'Leaf', name: 'Group leaf', type: 'text', isMissing: false, values: [], value: 'value', displayValue: 'value', confidence: 0.4, verified: false, bboxes: [{ page: 0, x: 0.2, y: 0.2, w: 0.1, h: 0.04 }], notes: '', provenance: null, mutation: 'unchanged' }] }] }] };

test('document viewer recognizes an active group leaf as a token-link target', () => {
  useReviewPreferencesStore.setState({ focusMode: false });
  useDocumentStore.setState({ document, mediaUrl: null, mediaType: null, currentPage: 0, activeFieldId: null, activeCell: null, activeGroupComponentId: null, tokenSelection: { tokenIds: ['token-1'], page: 0 } });
  const view = renderReact(React.createElement(DocumentViewer));
  assert.match(JSON.stringify(view.toJSON()), /Select a field, group component, or cell before linking/);

  useDocumentStore.getState().setActiveGroupComponent('group-leaf');
  assert.doesNotMatch(JSON.stringify(view.toJSON()), /Select a field, group component, or cell before linking/);
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'group-leaf');
  view.unmount();
});

test('document viewer switches between source and inert current-page OCR text without changing source settings', () => {
  useReviewPreferencesStore.setState({ focusMode: false, rowGroupPopupMode: 'group', validationZoomMode: 'manual', validationZoomScale: 1.5 });
  useDocumentStore.setState({ document: { ...document, pageCount: 2 }, mediaUrl: 'source.png', mediaType: 'image', currentPage: 0, activeFieldId: null, activeCell: null, activeGroupComponentId: null, tokenSelection: { tokenIds: [], page: 0 } });
  useUiPathValidationStore.setState({ rawOcrPages: [{ status: 'available', page: 0, text: '<em>first page</em>' }, { status: 'available', page: 1, text: 'second page' }] });
  const view = renderReact(React.createElement(DocumentViewer));
  fireEvent(view.getByRole('img', { name: 'Source document' }), 'onLoad', { currentTarget: { naturalWidth: 100, naturalHeight: 200 } });

  const ocrToggle = view.getByRole('button', { name: 'Show OCR text' });
  assert.equal(ocrToggle.props['aria-pressed'], false);
  assert.equal(ocrToggle.props.disabled, false);
  assert.equal(view.root.findAll((node) => node.props['data-testid'] === 'spatial-overlay').length, 1);
  fireEvent(view.getByRole('button', { name: 'Rotate clockwise' }), 'onClick');
  assert.equal(view.root.findAll((node) => node.props.style?.transform === 'rotate(90deg)').length, 1);

  fireEvent(view.getByRole('button', { name: 'Show OCR text' }), 'onClick');
  assert.equal(view.getByRole('button', { name: 'Show source document' }).props['aria-pressed'], true);
  assert.equal(textContent(view.root.findByType('pre')), '<em>first page</em>');
  assert.equal(view.queryByRole('img', { name: 'Source document' }), null);
  assert.equal(view.root.findAll((node) => node.props['data-testid'] === 'spatial-overlay').length, 0);
  assert.equal(view.root.findAll((node) => node.type === 'em').length, 0);
  for (const name of ['Focus mode off — click to enable auto-zoom', 'Popup: row group — click for single cell', 'Zoom out', 'Autofit page', 'Zoom in', 'Rotate clockwise']) {
    assert.equal(view.getByRole('button', { name }).props.disabled, true);
  }
  assert.equal(useReviewPreferencesStore.getState().focusMode, false);
  assert.equal(useReviewPreferencesStore.getState().rowGroupPopupMode, 'group');
  assert.deepEqual([useReviewPreferencesStore.getState().validationZoomMode, useReviewPreferencesStore.getState().validationZoomScale], ['manual', 1.5]);

  fireEvent(view.getByRole('button', { name: 'Next page' }), 'onClick');
  assert.equal(useDocumentStore.getState().currentPage, 1);
  assert.equal(textContent(view.root.findByType('pre')), 'second page');

  fireEvent(view.getByRole('button', { name: 'Show source document' }), 'onClick');
  assert.ok(view.getByRole('img', { name: 'Source document' }));
  assert.equal(view.root.findAll((node) => node.props['data-testid'] === 'spatial-overlay').length, 1);
  assert.equal(view.root.findAll((node) => node.props.style?.transform === 'rotate(90deg)').length, 1);
  assert.equal(textContent(view.getByRole('button', { name: 'Autofit page' }).parent), '150%');
  view.unmount();
});

test('document viewer disables the OCR action when no OCR page is available', () => {
  useDocumentStore.setState({ document, mediaUrl: null, mediaType: null, currentPage: 0, tokenSelection: { tokenIds: [], page: 0 } });
  useUiPathValidationStore.setState({ rawOcrPages: [{ status: 'unavailable', page: 0, text: null, warning: { code: 'no-words', pageIndex: 0, message: 'The DOM page has no words.' } }] });
  const view = renderReact(React.createElement(DocumentViewer));

  const toggle = view.getByRole('button', { name: 'Show OCR text' });
  assert.equal(toggle.props.title, 'Show OCR text');
  assert.equal(toggle.props['aria-pressed'], false);
  assert.equal(toggle.props.disabled, true);
  view.unmount();
});
