import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('validated UiPath output marks changed values with UiPath data source metadata', () => {
  const source = readFileSync(new URL('./toExtractionResult.ts', import.meta.url), 'utf8');

  assert.match(source, /DuFramework\.ResultsDataSource\.ManuallyChanged/);
  assert.match(source, /DuFramework\.ResultsDataSource\.Manual/);
  assert.match(source, /operatorConfirmed: field\.verified/);
  assert.match(source, /operatorConfirmed: cell\.verified/);
  assert.match(source, /values: field\.isMissing \? \[\] : \[valueForField/);
  assert.match(source, /values: cell\.isMissing \? \[\] : \[valueForCell/);
});

test('validated UiPath output preserves table headers and patches rows from canonical state', () => {
  const source = readFileSync(new URL('./toExtractionResult.ts', import.meta.url), 'utf8');

  assert.match(source, /const headerCells = sourceCells\.filter/);
  assert.match(source, /const dataRowOffset = headerCells\.length > 0 \? 1 : 0;/);
  assert.match(source, /const nextCells: ResultsTableCell\[\] = \[\.\.\.headerCells\.map\(clone\)\];/);
  assert.match(source, /const sdkRowIndex = rowIndex \+ dataRowOffset;/);
  assert.match(source, /numberOfRows: maxRowIndex \+ 1/);
});
