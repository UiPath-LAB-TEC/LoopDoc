import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTsModule } from '../../scripts/load-ts-module.mjs';

function key(key, options = {}) {
  const calls = [];
  return {
    key,
    calls,
    preventDefault() { calls.push('preventDefault'); },
    stopPropagation() { calls.push('stopPropagation'); },
    ...options,
  };
}

test('group key router contract consumes each local action once and leaves Ctrl/Cmd+Enter to its owner', () => {
  const { routeGroupKeyDown } = loadTsModule(new URL('./groupKeyboard.ts', import.meta.url));
  const calls = [];
  const actions = Object.fromEntries(
    ['verifyComponent', 'verifyOccurrence', 'previous', 'next', 'exit'].map((name) => [name, (...args) => calls.push([name, ...args])])
  );
  const context = { componentId: 'description', occurrenceId: 'line-2' };

  for (const [event, expected] of [
    [key('Enter'), [['verifyComponent', 'description'], ['next']]],
    [key('Enter', { shiftKey: true }), [['verifyOccurrence', 'line-2'], ['next']]],
    [key('Tab'), [['next']]],
    [key('Tab', { shiftKey: true }), [['previous']]],
    [key('Escape'), [['exit']]],
  ]) {
    calls.length = 0;
    assert.equal(routeGroupKeyDown(event, {
      ...context,
      hasTokenSelection: false,
      hasGroupContext: true,
    }, {
      ...actions,
      clearTokenSelection: () => calls.push(['clearTokenSelection']),
    }), 'handled');
    assert.deepEqual(event.calls, ['preventDefault', 'stopPropagation']);
    assert.deepEqual(calls, expected);
  }

  for (const event of [key('Enter', { ctrlKey: true }), key('Enter', { metaKey: true })]) {
    calls.length = 0;
    assert.equal(routeGroupKeyDown(event, {
      ...context,
      hasTokenSelection: false,
      hasGroupContext: true,
    }, {
      ...actions,
      clearTokenSelection: () => calls.push(['clearTokenSelection']),
    }), 'ignored');
    assert.deepEqual(event.calls, []);
    assert.deepEqual(calls, []);
  }
});

test('group key router handles link, missing, and undo commands for the focused editor', () => {
  const { routeGroupKeyDown } = loadTsModule(new URL('./groupKeyboard.ts', import.meta.url));
  const calls = [];
  const commands = {
    verifyComponent: () => calls.push('verifyComponent'), verifyOccurrence: () => calls.push('verifyOccurrence'),
    next: () => calls.push('next'), previous: () => calls.push('previous'),
    clearTokenSelection: () => calls.push('clearTokenSelection'), exit: () => calls.push('exit'),
    markMissing: (advance) => calls.push(['markMissing', advance]),
    restore: () => calls.push('restore'), applyAttribution: () => calls.push('applyAttribution'),
  };
  for (const [event, expected] of [
    [key('l', { altKey: true }), 'applyAttribution'],
    [key('m', { altKey: true }), ['markMissing', false]],
    [key('z', { ctrlKey: true }), 'restore'],
  ]) {
    calls.length = 0;
    assert.equal(routeGroupKeyDown(event, {
      componentId: 'description', occurrenceId: 'line-2', hasTokenSelection: true, hasGroupContext: true,
    }, commands), 'handled');
    assert.deepEqual(event.calls, ['preventDefault', 'stopPropagation']);
    assert.deepEqual(calls, [expected]);
  }
});

test('group key router ignores plain typing and handles Alt+M or Alt+L exactly once', () => {
  const { routeGroupKeyDown } = loadTsModule(new URL('./groupKeyboard.ts', import.meta.url));
  const calls = [];
  const commands = {
    verifyComponent() {}, verifyOccurrence() {}, next() {}, previous() {}, clearTokenSelection() {}, exit() {}, restore() {},
    markMissing: () => calls.push('missing'), applyAttribution: () => calls.push('link'),
  };
  const context = { componentId: 'description', occurrenceId: 'line-2', hasTokenSelection: true, hasGroupContext: true };

  for (const event of [key('m'), key('l')]) {
    calls.length = 0;
    assert.equal(routeGroupKeyDown(event, context, commands), 'ignored');
    assert.deepEqual(event.calls, []);
    assert.deepEqual(calls, []);
  }
  for (const [event, expected] of [[key('m', { altKey: true }), 'missing'], [key('l', { altKey: true }), 'link']]) {
    calls.length = 0;
    assert.equal(routeGroupKeyDown(event, context, commands), 'handled');
    assert.deepEqual(event.calls, ['preventDefault', 'stopPropagation']);
    assert.deepEqual(calls, [expected]);
  }
});
