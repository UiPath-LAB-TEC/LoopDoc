import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('review submit asks before auto-confirming unvalidated fields', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

  assert.match(source, /const confirmUnverifiedReviewTargets = useDocumentStore\(\(s\) => s\.confirmUnverifiedReviewTargets\);/);
  assert.match(source, /const \[showAutoConfirmSubmit, setShowAutoConfirmSubmit\] = useState\(false\);/);
  assert.match(source, /const unconfirmedSubmitCount = unconfirmedFieldCount \+ unconfirmedCellCount;/);
  assert.match(source, /if \(!skipUnconfirmedGuard && unconfirmedSubmitCount > 0\) \{\s*setShowAutoConfirmSubmit\(true\);\s*return;\s*\}/);
  assert.match(source, /confirmUnverifiedReviewTargets\(\);\s*setShowAutoConfirmSubmit\(false\);\s*await submitReview\(\{ skipUnconfirmedGuard: true \}\);/);
  assert.match(source, /Do you want to auto-confirm fields that aren't validated\?/);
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

test('review page can place the validation pane on either side of the document', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

  assert.match(source, /const validationPaneSide = useReviewPreferencesStore\(\(s\) => s\.validationPaneSide\);/);
  assert.match(source, /const validationPaneOnLeft = validationPaneSide === 'left';/);
  assert.match(source, /const mainSplit = validationPaneOnLeft \? 1 - viewerFieldsSplit : viewerFieldsSplit;/);
  assert.match(source, /setViewerFieldsSplit\(validationPaneOnLeft \? 1 - nextSplit : nextSplit\);/);
  assert.match(source, /left=\{validationPaneOnLeft \? <ExtractionPanel \/> : <DocumentViewer \/>\}/);
  assert.match(source, /right=\{validationPaneOnLeft \? <DocumentViewer \/> : <ExtractionPanel \/>\}/);
  assert.match(source, /minLeft=\{validationPaneOnLeft \? 280 : 300\}/);
  assert.match(source, /minRight=\{validationPaneOnLeft \? 300 : 280\}/);
});
