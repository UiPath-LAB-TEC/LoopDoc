import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('./globals.css', import.meta.url), 'utf8');

test('global CSS imports Apollo Core token and font styles', () => {
  assert.match(css, /@import ['"]@uipath\/apollo-core\/fonts\/font\.css['"];/);
  assert.match(css, /@import ['"]@uipath\/apollo-core\/tokens\/css\/theme-variables\.css['"];/);
});

test('review shell aliases LoopDoc workspace tokens to Apollo semantic tokens', () => {
  assert.match(css, /--workspace-font-ui:\s*var\(--font-normal\);/);
  assert.match(css, /--workspace-font-mono:\s*var\(--font-mono\);/);
  assert.match(css, /--workspace-app-bg:\s*var\(--color-background-secondary\);/);
  assert.match(css, /--workspace-panel:\s*var\(--color-background-raised\);/);
  assert.match(css, /--workspace-border:\s*var\(--color-border-de-emp\);/);
  assert.match(css, /--workspace-document-popover-bg:\s*var\(--color-background-selected\);/);
  assert.match(css, /--workspace-document-popover-border:\s*var\(--color-selection-indicator\);/);
  assert.match(css, /--workspace-document-popover-shadow:\s*var\(--shadow-dialog-elevation\);/);
  assert.match(css, /--workspace-text:\s*var\(--color-foreground\);/);
  assert.match(css, /--workspace-accent:\s*var\(--color-primary\);/);
  assert.match(css, /--workspace-brand:\s*var\(--color-logo\);/);
});

test('light mode darkens document popovers over white documents', () => {
  const lightBlock = css.match(/\.review-shell\.light\s*\{(?<block>[\s\S]*?)\n\}/)?.groups
    ?.block ?? '';

  assert.match(
    lightBlock,
    /--workspace-document-popover-bg:\s*color-mix\(\s*in srgb,\s*var\(--color-background-selected\) 90%,\s*var\(--color-background-inverse\) 10%\s*\);/
  );
});

test('legacy custom accent and font-pairing theme selectors are removed', () => {
  assert.doesNotMatch(css, /\[data-accent=/);
  assert.doesNotMatch(css, /\[data-font-pairing=/);
  assert.doesNotMatch(css, /--workspace-accent:\s*#3b82f6/);
  assert.doesNotMatch(css, /--workspace-accent:\s*#14b8a6/);
  assert.doesNotMatch(css, /--workspace-accent:\s*#8b5cf6/);
});
