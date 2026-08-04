import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('action schema exposes nullable lowercase indexing input and required nullable output', () => {
  const schema = JSON.parse(readFileSync(new URL('../action-schema.json', import.meta.url), 'utf8'));

  assert.equal(schema.inputs.properties.indexCodes.type, 'array');
  assert.equal(schema.inputs.properties.indexCodes.required, false);
  assert.equal(schema.inputs.properties.indexCodes.nullable, true);
  assert.equal(schema.inputs.properties.indexCodes.items.type, 'string');
  assert.equal(Object.hasOwn(schema.inputs.properties, 'IndexCodes'), false);
  assert.equal(schema.outputs.properties.indexCodes.type, 'array');
  assert.equal(schema.outputs.properties.indexCodes.required, true);
  assert.equal(schema.outputs.properties.indexCodes.nullable, true);
  assert.equal(schema.outputs.properties.indexCodes.items.type, 'string');
});
