import { act, create } from 'react-test-renderer';

/** Creates the minimal host-node API required by component refs in renderer tests. */
export function createNodeMock() {
  return {
    blur() {},
    focus() {},
    getBoundingClientRect() {
      return { bottom: 0, height: 0, left: 0, right: 0, top: 0, width: 0, x: 0, y: 0 };
    },
    scrollIntoView() {},
  };
}

/** Returns the text content rendered beneath a test-renderer node. */
export function textContent(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node.children.map(textContent).join('');
}

function implicitRole(node) {
  if (node.type === 'button') return 'button';
  if (node.type === 'th') return node.props.scope === 'row' ? 'rowheader' : 'columnheader';
  if (node.type === 'td') return 'cell';
  if (node.type === 'textarea') return 'textbox';
  if (node.type === 'select') return 'combobox';
  if (node.type === 'a' && node.props.href) return 'link';
  if (node.type === 'img') return 'img';
  if (node.type !== 'input') return undefined;

  if (node.props.type === 'checkbox') return 'checkbox';
  if (node.props.type === 'radio') return 'radio';
  if (node.props.type === 'button' || node.props.type === 'submit') return 'button';
  return 'textbox';
}

function labelledByName(root, labelledBy) {
  return labelledBy
    .split(/\s+/)
    .map((id) => root.findAll((node) => node.props.id === id).map(textContent).join(''))
    .join(' ')
    .trim();
}

function accessibleName(root, node) {
  if (node.props['aria-label']) return node.props['aria-label'];
  if (node.props['aria-labelledby']) return labelledByName(root, node.props['aria-labelledby']);
  if (node.props.id) {
    const label = root.findAll(
      (candidate) => candidate.type === 'label' && candidate.props.htmlFor === node.props.id
    )[0];
    if (label) return textContent(label);
  }
  return node.props.alt ?? node.props.title ?? textContent(node);
}

function matches(value, matcher) {
  if (matcher === undefined) return true;
  if (typeof matcher === 'string') return value === matcher;
  if (matcher instanceof RegExp) return matcher.test(value);
  return matcher(value);
}

/** Returns every node with an explicit or native role and optional accessible name. */
export function getAllByRole(root, role, { name } = {}) {
  return root.findAll(
    (node) => (node.props.role ?? implicitRole(node)) === role && matches(accessibleName(root, node), name)
  );
}

/** Returns the single node matching a role and optional accessible name. */
export function getByRole(root, role, options) {
  const matches = getAllByRole(root, role, options);
  if (matches.length !== 1) {
    throw new Error(`Expected one ${role}${options?.name ? ` named ${options.name}` : ''}; found ${matches.length}.`);
  }
  return matches[0];
}

/** Returns one matching node, or null when no node matches. */
export function queryByRole(root, role, options) {
  const matches = getAllByRole(root, role, options);
  if (matches.length > 1) throw new Error(`Expected at most one ${role}; found ${matches.length}.`);
  return matches[0] ?? null;
}

/** Invokes a React event prop inside act so state updates are flushed. */
export function fireEvent(node, eventName, event = {}) {
  const handler = node.props[eventName];
  if (typeof handler !== 'function') throw new Error(`Node has no ${eventName} handler.`);
  act(() => handler({ currentTarget: node, target: node, ...event }));
}

/** Renders a React element with deterministic ref mocks and accessibility-oriented queries. */
export function renderReact(element, options = {}) {
  let renderer;
  act(() => {
    renderer = create(element, { createNodeMock, ...options });
  });

  return {
    get root() {
      return renderer.root;
    },
    getAllByRole(role, queryOptions) {
      return getAllByRole(renderer.root, role, queryOptions);
    },
    getByRole(role, queryOptions) {
      return getByRole(renderer.root, role, queryOptions);
    },
    queryByRole(role, queryOptions) {
      return queryByRole(renderer.root, role, queryOptions);
    },
    toJSON() {
      return renderer.toJSON();
    },
    unmount() {
      act(() => renderer.unmount());
    },
    update(nextElement) {
      act(() => renderer.update(nextElement));
    },
  };
}

export { act, create };
