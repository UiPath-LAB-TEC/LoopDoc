import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('review submit asks before auto-confirming unvalidated review items', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

  assert.match(source, /const confirmUnverifiedReviewTargets = useDocumentStore\(\(s\) => s\.confirmUnverifiedReviewTargets\);/);
  assert.match(source, /const \[showAutoConfirmSubmit, setShowAutoConfirmSubmit\] = useState\(false\);/);
  assert.match(source, /unconfirmedSubmitCount: unconfirmedIndexCount \+ unconfirmedFieldCount \+ groupComponents\.filter\(\(component\) => !component\.verified\)\.length \+ unconfirmedCellCount,/);
  assert.match(source, /const currentUnconfirmedSubmitCount = currentDocument\s*\? \(currentDocument\.indexing\?\.entries \?\? \[\]\)\.filter\(\(entry\) => !entry\.verified\)\.length \+/);
  assert.match(source, /if \(!skipUnconfirmedGuard && currentUnconfirmedSubmitCount > 0\) \{\s*setShowAutoConfirmSubmit\(true\);\s*return;\s*\}/);
  assert.match(source, /confirmUnverifiedReviewTargets\(\);\s*setShowAutoConfirmSubmit\(false\);\s*await submitReview\(\{ skipUnconfirmedGuard: true \}\);/);
  assert.match(source, /Do you want to auto-confirm items that aren't validated\?/);
});

test('review topbar keeps a timer visible for UiPath reviews', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

  assert.match(source, /const uiPathReviewStartedAt = useUiPathValidationStore\(\(s\) => s\.reviewStartedAt\);/);
  assert.match(source, /const \[uiPathActiveSeconds, setUiPathActiveSeconds\] = useState\(0\);/);
  assert.match(source, /window\.setInterval\(updateUiPathTimer, 1000\);/);
  assert.match(source, /const showReviewTimer = Boolean\(activeTask \|\| \(isUiPathMode && uiPathReviewStartedAt !== null\)\);/);
  assert.match(source, /\{showReviewTimer && \(/);
});

test('review page applies Apollo theme classes from the color mode preference', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

  assert.match(source, /review-shell apollo-design \$\{colorMode\}/);
  assert.doesNotMatch(source, /data-font-pairing/);
  assert.doesNotMatch(source, /data-accent/);
  assert.doesNotMatch(source, /const fontPairing = useReviewPreferencesStore/);
  assert.doesNotMatch(source, /const accent = useReviewPreferencesStore/);
});
