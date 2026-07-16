import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('root page loads only the UiPath action task entry flow', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

  assert.doesNotMatch(source, /UserPrompt/);
  assert.doesNotMatch(source, /TaskList/);
  assert.doesNotMatch(source, /useQueueStore/);
  assert.doesNotMatch(source, /Review Queue/);
  assert.doesNotMatch(source, /useRouter/);
  assert.doesNotMatch(source, /router\.replace/);
  assert.doesNotMatch(source, /appRoute/);
  assert.match(source, /installLocalActionEmulator\(\)/);
  assert.match(source, /activateUiPathTask\(\)/);
  assert.match(source, /import ReviewPage from '\.\/review\/page';/);
});

test('root page renders review in-place after UiPath activation', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

  assert.match(source, /const \[reviewReady, setReviewReady\] = useState\(false\);/);
  assert.match(source, /setReviewReady\(true\);/);
  assert.match(source, /if \(reviewReady\) return <ReviewPage \/>;/);
});

test('root page applies Apollo theme classes from the color mode preference', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

  assert.match(source, /review-shell apollo-design \$\{colorMode\}/);
  assert.doesNotMatch(source, /data-font-pairing/);
  assert.doesNotMatch(source, /data-accent/);
  assert.doesNotMatch(source, /const fontPairing = useReviewPreferencesStore/);
  assert.doesNotMatch(source, /const accent = useReviewPreferencesStore/);
});
