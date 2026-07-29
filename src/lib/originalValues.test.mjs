import assert from 'node:assert/strict';
import test from 'node:test';

import { loadTsModule } from '../../scripts/load-ts-module.mjs';

function loadOriginalValuesModule() {
  return loadTsModule(new URL('./originalValues.ts', import.meta.url));
}

test('snapshots complete restorable state for group leaves recursively without changing scalar snapshot behavior', () => {
  const { withOriginalValueSnapshots } = loadOriginalValuesModule();
  const bbox = { page: 0, x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
  const leaf = {
    kind: 'component', id: 'city', fieldId: 'city', name: 'City', type: 'text',
    isMissing: false, values: [{ value: 'Boston', displayValue: 'Boston', confidence: 0.6, verified: false, bboxes: [bbox] }],
    value: 'Boston', displayValue: 'Boston', confidence: 0.6, verified: false, bboxes: [bbox], notes: '',
    provenance: null, mutation: 'attribution', attribution: [{ page: 0, boxes: [[20, 10, 30, 40]] }],
  };
  const document = {
    documentId: 'doc', documentType: 'invoice', documentTypeName: 'Invoice', pageCount: 1,
    fields: [], tables: [], warnings: [],
    fieldGroups: [{ kind: 'group', id: 'address', fieldId: 'address', name: 'Address', type: 'fieldGroup', repeatable: false,
      deletedOccurrenceIds: [], schema: [], provenance: null, verified: false,
      occurrences: [{ kind: 'occurrence', id: 'address-1', groupId: 'address', origin: 'source', provenance: null, verified: false, children: [{
        kind: 'group', id: 'location', fieldId: 'location', name: 'Location', type: 'fieldGroup', repeatable: false,
        deletedOccurrenceIds: [], schema: [], provenance: null, verified: false,
        occurrences: [{ kind: 'occurrence', id: 'location-1', groupId: 'location', origin: 'source', provenance: null, verified: false, children: [leaf] }],
      }] }],
    }],
  };

  const snapshotted = withOriginalValueSnapshots(document);
  const snapshottedLeaf = snapshotted.fieldGroups[0].occurrences[0].children[0].occurrences[0].children[0];
  const snapshot = snapshottedLeaf.originalGroupState;

  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), {
    values: leaf.values, value: 'Boston', displayValue: 'Boston', confidence: 0.6,
    verified: false, isMissing: false, bboxes: [bbox],
  });
  assert.notEqual(snapshot.values, leaf.values);
  assert.notEqual(snapshot.bboxes, leaf.bboxes);
  assert.equal(snapshottedLeaf.mutation, 'attribution');
  assert.deepEqual(snapshottedLeaf.attribution, leaf.attribution);
});
