import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

let fieldGroupsModule;

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadFieldGroupsModule() {
  fieldGroupsModule ??= loadTsModule(new URL('./fieldGroups.ts', import.meta.url));
  return fieldGroupsModule;
}

function component(id, fieldId, value, overrides = {}) {
  return {
    kind: 'component',
    id,
    fieldId,
    name: fieldId,
    type: 'text',
    isMissing: value === null,
    values: value === null ? [] : [{ value, displayValue: value, confidence: 0.5, verified: false, bboxes: [] }],
    value,
    displayValue: value,
    confidence: value === null ? -1 : 0.5,
    verified: false,
    bboxes: [],
    notes: '',
    provenance: { sourceId: `src:doc:/${id}`, sourcePath: ['ResultsDocument', id] },
    mutation: 'unchanged',
    ...overrides,
  };
}

function group(id, occurrences, overrides = {}) {
  return {
    kind: 'group',
    id,
    fieldId: id,
    name: id,
    type: 'fieldGroup',
    repeatable: true,
    occurrences,
    deletedOccurrenceIds: [],
    schema: [],
    provenance: { sourceId: `src:doc:/${id}`, sourcePath: ['ResultsDocument', id] },
    verified: false,
    ...overrides,
  };
}

function occurrence(id, groupId, children, overrides = {}) {
  return {
    kind: 'occurrence',
    id,
    groupId,
    origin: 'source',
    children,
    provenance: { sourceId: `src:doc:/${id}`, sourcePath: ['ResultsDocument', id] },
    verified: false,
    ...overrides,
  };
}

function documentWithGroups() {
  const nested = group('address-group', [
    occurrence('address-occurrence', 'address-group', [component('nested-city', 'city', 'Boston')]),
  ]);
  const invoices = group('invoices', [
    occurrence('invoice-one', 'invoices', [component('invoice-one-number', 'invoiceNumber', 'INV-1'), nested]),
    occurrence('invoice-two', 'invoices', [component('invoice-two-number', 'invoiceNumber', 'INV-2')]),
  ]);
  const untouched = group('payments', [
    occurrence('payment-one', 'payments', [component('payment-number', 'invoiceNumber', 'PAY-1')]),
  ]);

  return {
    documentId: 'doc',
    documentType: 'invoice',
    documentTypeName: 'Invoice',
    pageCount: 1,
    fields: [],
    tables: [],
    fieldGroups: [invoices, untouched],
    warnings: [],
  };
}

function deeplyNestedDocument() {
  const levelTwo = group('level-two', [
    occurrence('level-two-occurrence', 'level-two', [
      component('level-two-before', 'before', 'before'),
      group('level-three', [
        occurrence('level-three-occurrence', 'level-three', [component('deep-leaf', 'deep', 'value')]),
      ]),
    ]),
  ]);
  const root = group('root-group', [
    occurrence('root-occurrence', 'root-group', [
      component('root-before', 'before', 'before'),
      levelTwo,
      component('root-after', 'after', 'after'),
    ]),
  ]);

  return {
    ...documentWithGroups(),
    fieldGroups: [root, documentWithGroups().fieldGroups[1]],
  };
}

test('finds and maps one recursive component by canonical identity despite duplicate UiPath FieldIds', () => {
  const { findGroupComponent, mapGroupComponent } = loadFieldGroupsModule();
  const document = documentWithGroups();

  assert.equal(findGroupComponent(document, 'invoice-two-number').value, 'INV-2');
  assert.equal(findGroupComponent(document, 'missing'), null);

  const updated = mapGroupComponent(document, 'invoice-two-number', (leaf) => ({ ...leaf, value: 'INV-2A' }));

  assert.equal(findGroupComponent(updated, 'invoice-two-number').value, 'INV-2A');
  assert.equal(findGroupComponent(updated, 'invoice-one-number').value, 'INV-1');
  assert.equal(document.fieldGroups[0].occurrences[1].children[0].value, 'INV-2');
});

test('maps only the target ancestor branch and retains unrelated references', () => {
  const { mapGroupComponent } = loadFieldGroupsModule();
  const document = documentWithGroups();
  const updated = mapGroupComponent(document, 'nested-city', (leaf) => ({ ...leaf, verified: true }));

  assert.notEqual(updated, document);
  assert.notEqual(updated.fieldGroups[0], document.fieldGroups[0]);
  assert.notEqual(updated.fieldGroups[0].occurrences[0], document.fieldGroups[0].occurrences[0]);
  assert.notEqual(updated.fieldGroups[0].occurrences[0].children[1], document.fieldGroups[0].occurrences[0].children[1]);
  assert.equal(updated.fieldGroups[0].occurrences[1], document.fieldGroups[0].occurrences[1]);
  assert.equal(updated.fieldGroups[1], document.fieldGroups[1]);
  assert.equal(mapGroupComponent(document, 'unknown', (leaf) => leaf), document);
});

test('derives and verifies confirmation only from descendants with a mutable source route', () => {
  const { deriveGroupConfirmation, findGroupOccurrence, groupReviewTargets, verifyUnchangedOccurrence } = loadFieldGroupsModule();
  const document = documentWithGroups();
  const invoices = document.fieldGroups[0];

  const unconfirmed = deriveGroupConfirmation(invoices);
  assert.equal(unconfirmed.verified, false);
  assert.equal(findGroupOccurrence({ ...document, fieldGroups: [unconfirmed] }, 'invoice-one').verified, false);

  const confirmed = deriveGroupConfirmation(group('invoices', [
    occurrence('invoice-one', 'invoices', [
      component('invoice-one-number', 'invoiceNumber', 'INV-1', { verified: true, values: [{ value: 'INV-1', displayValue: 'INV-1', confidence: 0.5, verified: true, bboxes: [] }] }),
      group('address-group', [occurrence('address-occurrence', 'wrong-address-group', [component('nested-city', 'city', 'Boston')])]),
    ]),
  ]));
  assert.equal(confirmed.verified, true);
  assert.equal(confirmed.occurrences[0].verified, true);
  assert.equal(confirmed.occurrences[0].children[1].verified, false);
  assert.ok(!groupReviewTargets({ ...document, fieldGroups: [confirmed] }).some((target) => target.componentId === 'nested-city'));
  const verified = verifyUnchangedOccurrence(confirmed.occurrences[0], confirmed, []);
  assert.equal(verified.children[0].verified, true);
  assert.equal(verified.children[1].occurrences[0].children[0].verified, false);
});

test('instantiates a recursive schema using one injected generated root and missing unverified leaves', () => {
  const { instantiateGroupOccurrence } = loadFieldGroupsModule();
  const source = group('contacts', [], {
    schema: [
      { kind: 'component', fieldId: 'name', name: 'Name', type: 'text', sourceFieldType: 'Text', prototypeSourceId: 'name-prototype' },
      { kind: 'group', fieldId: 'address', name: 'Address', type: 'fieldGroup', children: [
        { kind: 'component', fieldId: 'city', name: 'City', type: 'text', sourceFieldType: 'Text', prototypeSourceId: 'city-prototype' },
      ], repeatable: false, sourceFieldType: 'FieldGroup', prototypeSourceId: 'address-prototype', occurrencePrototypeSourceId: 'address-occurrence-prototype' },
      { kind: 'group', fieldId: 'contacts', name: 'Contacts', type: 'fieldGroup', children: [
        { kind: 'component', fieldId: 'phone', name: 'Phone', type: 'text', sourceFieldType: 'Text', prototypeSourceId: 'phone-prototype' },
      ], repeatable: true, sourceFieldType: 'FieldGroup', prototypeSourceId: 'contacts-prototype', occurrencePrototypeSourceId: 'contacts-occurrence-prototype' },
    ],
  });
  const generated = [];
  const added = instantiateGroupOccurrence(source, () => {
    generated.push('called');
    return 'test-root';
  });

  assert.equal(generated.length, 1);
  assert.equal(added.origin, 'added');
  assert.match(added.id, /^new:test-root/);
  assert.equal(added.children[0].id === added.children[1].id, false);
  assert.equal(added.children[0].isMissing, true);
  assert.equal(added.children[0].verified, false);
  assert.deepEqual(plain(added.children[0].values), []);
  assert.equal(added.children[0].value, null);
  assert.equal(added.children[0].displayValue, null);
  assert.equal(added.children[0].provenance, null);
  assert.equal(added.children[0].origin, 'added');
  assert.equal(added.children[0].sourceFieldType, 'Text');
  assert.equal(added.children[0].prototypeSourceId, 'name-prototype');
  assert.equal(added.children[1].kind, 'group');
  assert.equal(added.children[1].origin, 'added');
  assert.equal(added.children[1].schema[0].sourceFieldType, 'Text');
  assert.equal(added.children[1].schema[0].prototypeSourceId, 'city-prototype');
  assert.equal(added.children[1].occurrencePrototypeSourceId, 'address-occurrence-prototype');
  assert.equal(added.children[1].occurrences[0].children[0].isMissing, true);
  assert.equal(added.children[1].occurrences[0].children[0].origin, 'added');
  assert.equal(added.children[1].occurrences[0].children[0].provenance, null);
  assert.equal(added.children[2].kind, 'group');
  assert.equal(added.children[2].repeatable, true);
  assert.deepEqual(plain(added.children[2].occurrences), []);
});

test('requires delete confirmation only for content, review state, or mutation', () => {
  const { groupOccurrenceHasContent, groupOccurrenceNeedsDeleteConfirmation } = loadFieldGroupsModule();
  const emptyAdded = occurrence('new-empty', 'invoices', [component('new-empty-leaf', 'number', null, { provenance: null })], { origin: 'added' });
  const valued = occurrence('valued', 'invoices', [component('valued-leaf', 'number', 'INV-3')]);
  const attributed = occurrence('attributed', 'invoices', [component('attributed-leaf', 'number', null, { attribution: [{ page: 0 }], mutation: 'attribution' })]);
  const reviewed = occurrence('reviewed', 'invoices', [component('reviewed-leaf', 'number', null, { verified: true })]);
  const sourceGeometryOnly = occurrence('geometry-only', 'invoices', [component('geometry-only-leaf', 'number', null, { bboxes: [{ page: 0, x: 0, y: 0, w: 1, h: 1 }] })]);
  const missing = occurrence('missing', 'invoices', [component('missing-leaf', 'number', null, { mutation: 'missing' })]);

  assert.equal(groupOccurrenceHasContent(emptyAdded), false);
  assert.equal(groupOccurrenceNeedsDeleteConfirmation(emptyAdded), false);
  assert.equal(groupOccurrenceHasContent(valued), true);
  assert.equal(groupOccurrenceNeedsDeleteConfirmation(valued), true);
  assert.equal(groupOccurrenceNeedsDeleteConfirmation(attributed), true);
  assert.equal(groupOccurrenceNeedsDeleteConfirmation(reviewed), true);
  assert.equal(groupOccurrenceNeedsDeleteConfirmation(sourceGeometryOnly), false);
  assert.equal(groupOccurrenceNeedsDeleteConfirmation(missing), true);
});

test('builds nested component routes with the parent return component', () => {
  const { findGroupComponentRoute } = loadFieldGroupsModule();
  const route = findGroupComponentRoute(documentWithGroups(), 'nested-city');

  assert.deepEqual(plain(route), [
    { groupId: 'invoices', occurrenceId: 'invoice-one', returnComponentId: null },
    { groupId: 'address-group', occurrenceId: 'address-occurrence', returnComponentId: 'invoice-one-number' },
  ]);
  assert.equal(findGroupComponentRoute(documentWithGroups(), 'unknown'), null);
});

test('uses every collection on a nested leaf route independently of confidence visibility', () => {
  const {
    deriveGroupConfirmation, findGroupLeafReviewRoute, groupLeafReviewability,
    groupReviewTargets, reviewableGroupDescendants, verifyUnchangedOccurrence,
  } = loadFieldGroupsModule();
  const blockedCollections = [
    ['outer group Values', (route) => route.frames[0].group.valuesCollection],
    ['outer occurrence Components', (route) => route.frames[0].occurrence.componentsCollection],
    ['nested group Values', (route) => route.frames[1].group.valuesCollection],
    ['nested occurrence Components', (route) => route.frames[1].occurrence.componentsCollection],
    ['leaf Values', (route) => route.leaf.valuesCollection],
  ];
  const makeDocument = () => {
    const leaf = component('route-leaf', 'leaf', 'value', {
      confidence: 0.95, valuesCollection: { canMutate: true },
    });
    const nested = group('route-nested', [occurrence('route-nested-occurrence', 'route-nested', [leaf], {
      componentsCollection: { canMutate: true },
    })], { valuesCollection: { canMutate: true } });
    const outer = group('route-outer', [occurrence('route-outer-occurrence', 'route-outer', [nested], {
      componentsCollection: { canMutate: true },
    })], { valuesCollection: { canMutate: true } });
    return { ...documentWithGroups(), fieldGroups: [outer] };
  };
  const filter = { lowConfidenceOnly: true, thresholds: { veryLow: 0.5, low: 0.75, high: 0.9 } };
  const document = makeDocument();
  const route = findGroupLeafReviewRoute(document, 'route-leaf');

  assert.ok(route);
  assert.equal(groupLeafReviewability(route).reviewable, true);
  assert.deepEqual(plain(reviewableGroupDescendants(route.frames[0].group, route.frames[0].occurrence).map((leaf) => leaf.id)), ['route-leaf']);
  assert.ok(!groupReviewTargets(document, filter).some((target) => target.componentId === 'route-leaf'));

  for (const [name, select] of blockedCollections) {
    const blockedDocument = makeDocument();
    const blockedRoute = findGroupLeafReviewRoute(blockedDocument, 'route-leaf');
    select(blockedRoute).canMutate = false;
    const outer = blockedRoute.frames[0].group;

    const reviewability = groupLeafReviewability(blockedRoute);
    assert.equal(reviewability.reviewable, false, name);
    assert.equal(reviewability.reason, 'blocked-source-collection', name);
    assert.deepEqual(plain(reviewableGroupDescendants(outer, outer.occurrences[0])), [], name);
    assert.equal(verifyUnchangedOccurrence(outer.occurrences[0], outer, []).children[0].occurrences[0].children[0].verified, false, name);
    assert.equal(deriveGroupConfirmation(outer).verified, false, name);
  }
});

test('maps nested groups and occurrences at arbitrary depth without replacing sibling branches', () => {
  const { mapFieldGroup, mapGroupOccurrence, findFieldGroup, findGroupOccurrence } = loadFieldGroupsModule();
  const document = deeplyNestedDocument();
  const root = document.fieldGroups[0];
  const levelTwo = root.occurrences[0].children[1];
  const levelThree = levelTwo.occurrences[0].children[1];

  const groupUpdated = mapFieldGroup(document, 'level-three', (target) => ({ ...target, name: 'Level three updated' }));
  assert.equal(findFieldGroup(groupUpdated, 'level-three').name, 'Level three updated');
  assert.notEqual(groupUpdated.fieldGroups[0], root);
  assert.notEqual(groupUpdated.fieldGroups[0].occurrences[0], root.occurrences[0]);
  assert.notEqual(groupUpdated.fieldGroups[0].occurrences[0].children[1], levelTwo);
  assert.notEqual(findFieldGroup(groupUpdated, 'level-three'), levelThree);
  assert.equal(groupUpdated.fieldGroups[0].occurrences[0].children[0], root.occurrences[0].children[0]);
  assert.equal(groupUpdated.fieldGroups[1], document.fieldGroups[1]);

  const occurrenceUpdated = mapGroupOccurrence(document, 'level-three-occurrence', (target) => ({ ...target, verified: true }));
  assert.equal(findGroupOccurrence(occurrenceUpdated, 'level-three-occurrence').verified, true);
  assert.notEqual(findGroupOccurrence(occurrenceUpdated, 'level-three-occurrence'), levelThree.occurrences[0]);
  assert.equal(occurrenceUpdated.fieldGroups[0].occurrences[0].children[0], root.occurrences[0].children[0]);
  assert.equal(occurrenceUpdated.fieldGroups[1], document.fieldGroups[1]);
  assert.equal(mapFieldGroup(document, 'unknown', (target) => target), document);
  assert.equal(mapGroupOccurrence(document, 'unknown', (target) => target), document);
});

test('verifies unchanged descendants once and derives confirmation through every nested group', () => {
  const { verifyUnchangedOccurrence } = loadFieldGroupsModule();
  const document = deeplyNestedDocument();
  const target = document.fieldGroups[0].occurrences[0];
  target.children[0].verified = false;
  target.children[1].occurrences[0].children[0].verified = false;
  target.children[1].occurrences[0].children[1].occurrences[0].children[0].mutation = 'value';
  target.children[1].occurrences[0].children[1].occurrences[0].children[0].verified = false;

  const verified = verifyUnchangedOccurrence(target, document.fieldGroups[0], []);
  const deepLeaf = verified.children[1].occurrences[0].children[1].occurrences[0].children[0];
  assert.equal(verified.children[0].verified, true);
  assert.equal(verified.children[1].occurrences[0].children[0].verified, true);
  assert.equal(deepLeaf.verified, false);
  assert.equal(verified.children[1].occurrences[0].children[1].occurrences[0].verified, false);
  assert.equal(verified.children[1].occurrences[0].verified, false);
  assert.equal(verified.verified, false);
});

test('routes direct nested targets using parent-occurrence return components at every depth', () => {
  const { findGroupComponentRoute, findGroupOccurrenceReviewRoute } = loadFieldGroupsModule();
  const document = deeplyNestedDocument();

  assert.deepEqual(plain(findGroupComponentRoute(document, 'level-two-before')), [
    { groupId: 'root-group', occurrenceId: 'root-occurrence', returnComponentId: null },
    { groupId: 'level-two', occurrenceId: 'level-two-occurrence', returnComponentId: 'root-before' },
  ]);
  assert.deepEqual(plain(findGroupComponentRoute(document, 'deep-leaf')), [
    { groupId: 'root-group', occurrenceId: 'root-occurrence', returnComponentId: null },
    { groupId: 'level-two', occurrenceId: 'level-two-occurrence', returnComponentId: 'root-before' },
    { groupId: 'level-three', occurrenceId: 'level-three-occurrence', returnComponentId: 'level-two-before' },
  ]);
  const occurrenceRoute = findGroupOccurrenceReviewRoute(document, 'level-three-occurrence');
  assert.deepEqual(plain({
    groupId: occurrenceRoute.group.id,
    occurrenceId: occurrenceRoute.occurrence.id,
    ancestorFrames: occurrenceRoute.ancestorFrames.map(({ group, occurrence }) => ({ groupId: group.id, occurrenceId: occurrence.id })),
  }), {
    groupId: 'level-three',
    occurrenceId: 'level-three-occurrence',
    ancestorFrames: [
      { groupId: 'root-group', occurrenceId: 'root-occurrence' },
      { groupId: 'level-two', occurrenceId: 'level-two-occurrence' },
    ],
  });
  assert.equal(findGroupOccurrenceReviewRoute(document, 'unknown'), null);
  document.fieldGroups[0].occurrences[0].groupId = 'wrong-root-group';
  assert.equal(findGroupOccurrenceReviewRoute(document, 'level-three-occurrence'), null);
});

test('retains taxonomy-placeholder nested groups as reviewable nested targets', () => {
  const { findGroupComponent, groupReviewTargets, mapGroupComponent } = loadFieldGroupsModule();
  const document = documentWithGroups();
  const placeholderGroup = group('tax-address', [
    occurrence('tax-address-placeholder', 'tax-address', [
      component('tax-city', 'city', null, { origin: 'taxonomy-placeholder', provenance: null }),
    ], { origin: 'taxonomy-placeholder', provenance: null }),
  ], { origin: 'taxonomy-placeholder', provenance: null });
  document.fieldGroups[0].occurrences[1].children.push(placeholderGroup);

  assert.equal(findGroupComponent(document, 'tax-city').origin, 'taxonomy-placeholder');
  assert.deepEqual(plain(groupReviewTargets(document).find((target) => target.componentId === 'tax-city').route), [
    { groupId: 'invoices', occurrenceId: 'invoice-two', returnComponentId: null },
    { groupId: 'tax-address', occurrenceId: 'tax-address-placeholder', returnComponentId: 'invoice-two-number' },
  ]);
  const updated = mapGroupComponent(document, 'tax-city', (leaf) => ({ ...leaf, verified: true }));
  assert.equal(findGroupComponent(updated, 'tax-city').verified, true);
  assert.equal(findGroupComponent(updated, 'tax-city').origin, 'taxonomy-placeholder');
});

test('applies the same low-confidence visibility and unverified review-target predicates', () => {
  const { isGroupComponentVisible, isGroupComponentReviewTarget, groupReviewTargets } = loadFieldGroupsModule();
  const filter = { lowConfidenceOnly: true, thresholds: { veryLow: 0.5, low: 0.75, high: 0.9 } };
  const low = component('low', 'low', 'low', { confidence: 0.5 });
  const high = component('high', 'high', 'high', { confidence: 0.95 });
  const missing = component('missing', 'missing', null, { confidence: -1 });
  const verified = component('verified', 'verified', 'verified', { confidence: 0.5, verified: true });

  assert.equal(isGroupComponentVisible(low, filter), true);
  assert.equal(isGroupComponentReviewTarget(low, filter), true);
  assert.equal(isGroupComponentVisible(high, filter), false);
  assert.equal(isGroupComponentReviewTarget(high, filter), false);
  assert.equal(isGroupComponentVisible(missing, filter), true);
  assert.equal(isGroupComponentReviewTarget(missing, filter), true);
  assert.equal(isGroupComponentVisible(verified, filter), false);
  assert.equal(isGroupComponentReviewTarget(verified, filter), false);
  assert.equal(isGroupComponentVisible(high, { ...filter, lowConfidenceOnly: false }), true);
  assert.equal(isGroupComponentVisible(verified, { ...filter, lowConfidenceOnly: false }), true);
  assert.equal(isGroupComponentReviewTarget(verified, { ...filter, lowConfidenceOnly: false }), false);
  assert.equal(isGroupComponentReviewTarget(high, { ...filter, lowConfidenceOnly: false }), true);

  const document = documentWithGroups();
  document.fieldGroups[0].occurrences[0].children = [low, high, missing, verified];
  assert.deepEqual(plain(groupReviewTargets(document, filter).map((target) => target.componentId)), [
    'low', 'missing', 'invoice-two-number', 'payment-number',
  ]);
  assert.deepEqual(plain(groupReviewTargets(document, { ...filter, lowConfidenceOnly: false }).map((target) => target.componentId)), [
    'low', 'high', 'missing', 'invoice-two-number', 'payment-number',
  ]);
});

test('lists group review targets depth first and spatially orders positioned leaves before schema fallbacks', () => {
  const { groupReviewTargets } = loadFieldGroupsModule();
  const document = documentWithGroups();
  document.fieldGroups[0].occurrences[0].children[0].bboxes = [{ page: 0, x: 0.8, y: 0.8, w: 0.1, h: 0.1 }];
  document.fieldGroups[0].occurrences[1].children[0].bboxes = [{ page: 0, x: 0.1, y: 0.1, w: 0.1, h: 0.1 }];

  assert.deepEqual(plain(groupReviewTargets(document).map((target) => target.componentId)), [
    'invoice-one-number', 'nested-city', 'invoice-two-number', 'payment-number',
  ]);
  assert.deepEqual(plain(groupReviewTargets(document, { spatialOrder: true }).map((target) => target.componentId)), [
    'invoice-two-number', 'invoice-one-number', 'nested-city', 'payment-number',
  ]);
});

test('retains all-target source order when eligibility filtering removes intervening leaves', () => {
  const { groupReviewTargets } = loadFieldGroupsModule();
  const document = documentWithGroups();
  document.fieldGroups = [group('review-group', [
    occurrence('review-occurrence', 'review-group', [
      component('first-low', 'first', 'first', { confidence: 0.4 }),
      component('hidden-high', 'hidden', 'hidden', { confidence: 0.95 }),
      component('last-low', 'last', 'last', { confidence: 0.4 }),
    ]),
  ])];

  const filter = { lowConfidenceOnly: true, thresholds: { veryLow: 0.5, low: 0.75, high: 0.9 } };
  const targets = groupReviewTargets(document, filter);

  assert.deepEqual(plain(targets.map((target) => target.componentId)), ['first-low', 'last-low']);
  assert.deepEqual(plain(targets.map((target) => target.order)), [0, 2]);
});

test('keeps plain group targets separate from eligibility filtering while retaining a nested-only route', () => {
  const { allGroupReviewTargets, eligibleGroupReviewTargets, findGroupComponentRoute } = loadFieldGroupsModule();
  const document = documentWithGroups();
  document.fieldGroups[0].occurrences[0].children = [group('nested-only', [
    occurrence('nested-only-occurrence', 'nested-only', [component('nested-only-leaf', 'nested', 'value', { confidence: 0.4 })]),
  ], { repeatable: true })];
  const filter = { lowConfidenceOnly: true, thresholds: { veryLow: 0.5, low: 0.75, high: 0.9 } };

  const allTargets = allGroupReviewTargets(document, { spatialOrder: false });
  assert.deepEqual(plain(allTargets.map((target) => target.componentId)), [
    'nested-only-leaf', 'invoice-two-number', 'payment-number',
  ]);
  assert.deepEqual(plain(eligibleGroupReviewTargets(document, allTargets, filter).map((target) => target.componentId)), [
    'nested-only-leaf', 'invoice-two-number', 'payment-number',
  ]);
  assert.deepEqual(plain(findGroupComponentRoute(document, 'nested-only-leaf')), [
    { groupId: 'invoices', occurrenceId: 'invoice-one', returnComponentId: null },
    { groupId: 'nested-only', occurrenceId: 'nested-only-occurrence', returnComponentId: null },
  ]);
});
