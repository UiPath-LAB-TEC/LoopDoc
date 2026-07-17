import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { renderReact } from '../../test/renderReact.mjs';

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
const validationPopoverPath = require.resolve('@/components/viewer/ValidationPopover');
const validationPopoverModule = new Module(validationPopoverPath);
validationPopoverModule.exports = () => null;
require.cache[validationPopoverPath] = validationPopoverModule;
const DocumentViewer = require('./DocumentViewer.tsx').default;
const { useDocumentStore } = require('@/store/useDocumentStore');
const { useReviewPreferencesStore } = require('@/store/useReviewPreferencesStore');

const document = { documentId: 'doc-1', documentType: 'invoice', documentTypeName: 'Invoice', pageCount: 1, fields: [], tables: [], fieldGroups: [{ kind: 'group', id: 'group', fieldId: 'Group', name: 'Group', type: 'fieldGroup', repeatable: false, deletedOccurrenceIds: [], schema: [], provenance: null, verified: false, occurrences: [{ kind: 'occurrence', id: 'occurrence', groupId: 'group', origin: 'source', provenance: null, verified: false, children: [{ kind: 'component', id: 'group-leaf', fieldId: 'Leaf', name: 'Group leaf', type: 'text', isMissing: false, values: [], value: 'value', displayValue: 'value', confidence: 0.4, verified: false, bboxes: [{ page: 0, x: 0.2, y: 0.2, w: 0.1, h: 0.04 }], notes: '', provenance: null, mutation: 'unchanged' }] }] }] };

test('document viewer recognizes an active group leaf as a token-link target', () => {
  useReviewPreferencesStore.setState({ focusMode: false });
  useDocumentStore.setState({ document, mediaUrl: null, mediaType: null, currentPage: 0, activeFieldId: null, activeCell: null, activeGroupComponentId: null, tokenSelection: { tokenIds: ['token-1'], page: 0 } });
  const view = renderReact(React.createElement(DocumentViewer));
  assert.match(JSON.stringify(view.toJSON()), /Select a field, group component, or cell before linking/);

  useDocumentStore.getState().setActiveGroupComponent('group-leaf');
  assert.doesNotMatch(JSON.stringify(view.toJSON()), /Select a field, group component, or cell before linking/);
  assert.equal(useDocumentStore.getState().activeGroupComponentId, 'group-leaf');
});
