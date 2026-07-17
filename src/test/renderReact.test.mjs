import assert from 'node:assert/strict';
import test from 'node:test';
import React, { useState } from 'react';
import { fireEvent, renderReact } from './renderReact.mjs';

test('renderReact queries accessible controls and flushes event updates', () => {
  function Counter() {
    const [count, setCount] = useState(0);
    return React.createElement('button', { 'aria-label': 'Increment', onClick: () => setCount((n) => n + 1) }, count);
  }

  const view = renderReact(React.createElement(Counter));
  const button = view.getByRole('button', { name: 'Increment' });

  fireEvent(button, 'onClick');

  assert.equal(view.getByRole('button', { name: 'Increment' }).children[0], '1');
});
