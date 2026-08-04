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

globalThis.localStorage ??= { getItem() { return null; }, setItem() {}, removeItem() {} };
globalThis.window ??= { addEventListener() {}, removeEventListener() {}, setInterval() { return 0; }, clearInterval() {}, localStorage: globalThis.localStorage };
const React = require('react');
function mockModule(request, exports) {
  const filename = require.resolve(request);
  const mod = new Module(filename);
  mod.exports = exports;
  require.cache[filename] = mod;
}

// Page behavior is under test; document rendering, split-pane measurement, and routing are not.
mockModule('next/navigation', { useRouter: () => ({ push() {}, replace() {} }) });
mockModule('@/hooks/useKeyboardShortcuts', { useKeyboardShortcuts() {} });
mockModule('@/hooks/useActiveTimer', { useActiveTimer: () => false });
mockModule('@/components/layout/SplitPane', ({ left, right }) => React.createElement('div', null, left, right));
mockModule('@/components/viewer/DocumentViewer', () => null);
mockModule('@/components/panel/ExtractionPanel', () => null);
mockModule('@/components/table/TableGrid', () => null);
mockModule('@/components/settings/SettingsPanel', () => null);

const ReviewPage = require('./page.tsx').default;
const { useDocumentStore } = require('@/store/useDocumentStore');
const { useQueueStore } = require('@/store/useQueueStore');
const { useReviewPreferencesStore } = require('@/store/useReviewPreferencesStore');
const { useUiPathValidationStore } = require('@/store/useUiPathValidationStore');

const document = {
  documentId: 'doc-1', documentType: 'invoice', documentTypeName: 'Invoice', pageCount: 1, fields: [], tables: [],
  warnings: [{ id: 'projection-1', code: 'malformed-component', message: 'A source component could not be projected', sourcePath: ['Results', 0] }],
  fieldGroups: [{ kind: 'group', id: 'group', fieldId: 'Group', name: 'Group', type: 'fieldGroup', repeatable: false, deletedOccurrenceIds: [], schema: [], provenance: null, verified: false, occurrences: [{ kind: 'occurrence', id: 'occurrence', groupId: 'group', origin: 'source', provenance: null, verified: false, children: [
    { kind: 'component', id: 'malformed-group-leaf', fieldId: 'Malformed', name: 'Malformed group leaf', type: 'text', isMissing: true, values: [], value: null, displayValue: null, confidence: -1, verified: false, bboxes: [], notes: '', provenance: null, mutation: 'unchanged', valuesCollection: { state: 'array', canMutate: false } },
    { kind: 'component', id: 'group-leaf', fieldId: 'Leaf', name: 'Group leaf', type: 'text', isMissing: false, values: [], value: 'value', displayValue: 'value', confidence: 0.4, verified: false, bboxes: [], notes: '', provenance: null, mutation: 'unchanged' },
  ] }] }],
};

test('projection and OCR warnings announce separately without disabling Submit and group verification keeps progress synchronized', () => {
  useReviewPreferencesStore.setState({ confidenceThresholds: { veryLow: 0.5, low: 0.75, high: 0.9 }, colorMode: 'light', density: 'comfortable' });
  useDocumentStore.setState({ document, vendorName: null, activeFieldId: null, activeCell: null, activeGroupComponentId: null });
  useQueueStore.setState({ tasks: [], activeTaskId: null });
  useUiPathValidationStore.setState({
    mode: 'uipath',
    reviewStartedAt: null,
    readOnly: false,
    submitting: false,
    submitError: null,
    ocrWarnings: ['Raw OCR text is unavailable because the Action did not provide an OCR text artifact.'],
  });
  const view = renderReact(React.createElement(ReviewPage));

  const statuses = view.getAllByRole('status');
  assert.equal(statuses.length, 2);
  const ocrStatus = statuses.find((node) => node.props['aria-label'] === '1 non-blocking OCR warning');
  const projectionStatus = statuses.find((node) => node.props['aria-label'] === '1 non-blocking projection warning');
  assert.ok(ocrStatus);
  assert.ok(projectionStatus);
  assert.match(textContent(ocrStatus), /1 OCR warning — source review and submission remain available/);
  assert.match(textContent(projectionStatus), /1 projection warning — review and submission remain available/);
  const warningDetails = view.root.findAll(
    (node) => node.type === 'ul' && node.props['aria-label'] === 'Projection warning details'
  );
  assert.equal(warningDetails.length, 1);
  assert.equal(
    textContent(warningDetails[0]),
    'Document: A source component could not be projected'
  );
  assert.equal(view.getByRole('button', { name: 'Submit review' }).props.disabled, false);
  assert.match(JSON.stringify(view.toJSON()), /Reviewing 1 of 1/);
  fireEvent(view.getByRole('button', { name: 'Submit review' }), 'onClick');
  assert.match(textContent(view.getByRole('dialog')), /1 unconfirmed item/);

  useDocumentStore.getState().verifyGroupComponent('group-leaf');
  assert.match(JSON.stringify(view.toJSON()), /All items reviewed/);
  assert.match(JSON.stringify(view.toJSON()), /100%/);
});

test('disabled indexing excludes review copy and auto-confirm cards while field, group, and table validation remain counted', () => {
  const disabledDocument = structuredClone(document);
  disabledDocument.fields = [{
    id: 'invoice-number', name: 'Invoice number', type: 'text', isMissing: false, values: [], value: 'INV-1', displayValue: 'INV-1',
    confidence: 0.4, verified: false, bboxes: [], notes: '', provenance: null,
  }];
  disabledDocument.tables = [{
    id: 'items', name: 'Items', columnDefs: [{ id: 'amount', name: 'Amount', type: 'number' }], rows: [{
      confidence: 0.4,
      cells: [{ columnId: 'amount', value: '10', displayValue: '10', confidence: 0.4, verified: false, isMissing: false, bboxes: [] }],
    }],
  }];
  useReviewPreferencesStore.setState({ confidenceThresholds: { veryLow: 0.5, low: 0.75, high: 0.9 }, colorMode: 'light', density: 'comfortable' });
  useDocumentStore.setState({ document: disabledDocument, vendorName: null, activeFieldId: null, activeCell: null, activeGroupComponentId: null });
  useQueueStore.setState({ tasks: [], activeTaskId: null });
  useUiPathValidationStore.setState({
    mode: 'uipath', reviewStartedAt: null, readOnly: false, submitting: false, submitError: null, ocrWarnings: [],
  });
  const view = renderReact(React.createElement(ReviewPage));

  try {
    assert.match(textContent(view.root), /Reviewing 1 of 3/);
    assert.match(textContent(view.root), /Table validation/);
    fireEvent(view.getByRole('button', { name: 'Submit review' }), 'onClick');
    const dialog = view.getByRole('dialog');
    assert.match(textContent(dialog), /3 unconfirmed items/);
    assert.match(textContent(dialog), /Fields/);
    assert.match(textContent(dialog), /Table cells/);
    assert.doesNotMatch(textContent(dialog), /index code/i);
  } finally {
    view.unmount();
  }
});
