# UiPath Field Type Symbols Design

## Context

UiPath TypeScript SDK `@uipath/uipath-typescript@1.3.6` declares `DuFramework.FieldType` in `@uipath/uipath-typescript/document-understanding`. The enum includes `Text`, `Number`, `Date`, `Name`, `Address`, `Keyword`, `Set`, `Boolean`, `Table`, `Internal`, `FieldGroup`, and `MonetaryQuantity`.

UiPath extraction results carry this type metadata on:

- `ResultsDataPoint.fieldType` for scalar fields.
- `ResultsTableColumnInfo.fieldType` for table columns.

LoopDoc already reads `fieldType` in the UiPath SDK normalizer, but its canonical `FieldType` union only preserves `text`, `date`, `number`, `boolean`, `table`, and `unknown`. Existing UI badges also collapse unknown SDK types to the same `Aa` text symbol.

## Goal

Preserve UiPath field types in canonical document state and show type-specific symbols in the field validation pane and table validation column headers.

## Assumptions

- Table symbols should appear once in each column header, not repeated in every table cell.
- Existing review behavior, filtering, keyboard navigation, validation, and output patching must not change.
- Unsupported or unexpected SDK field types should continue to render as `unknown` rather than throwing.
- Canonical field types can be expanded without changing the underlying review data model shape.

## Approach

Add the missing UiPath field types to `src/types/canonical.ts`, update UiPath normalizers to map SDK field type strings into those canonical values, and introduce shared display helpers under `src/lib/fieldTypeSymbols.ts` and `src/components/common/FieldTypeBadge.tsx`.

Action Center loading passes the downloaded taxonomy into normalization. If the extraction result reports generic `Text` but taxonomy reports a richer SDK type, the taxonomy type wins. If UiPath still reports generic `Text` for an obvious address field such as `IDCards.address`, LoopDoc treats it as `address` for canonical review display so the reviewer sees the expected address symbol.

`FieldItem` will replace its local `fieldTypeBadge()` with a shared icon badge. `TableGrid` will show the same compact icon badge beside the editable column name in each table column header.

## Symbol Mapping

| Canonical type | Symbol | Notes |
|---|---:|---|
| `text` | `Aa` | Existing text symbol |
| `name` | `Nm` | Person/name-specific type |
| `address` | map-pin icon | Address-specific type |
| `keyword` | `Kw` | Keyword extraction |
| `set` | `Set` | Fixed option/list field |
| `number` | `01` | Existing number symbol |
| `monetaryQuantity` | `$` | Amount/currency-like numeric field |
| `date` | `Dt` | Existing date symbol |
| `boolean` | `Yn` | Existing yes/no symbol |
| `table` | `Tbl` | Retained for completeness |
| `fieldGroup` | `Grp` | Retained for SDK completeness |
| `internal` | `Int` | Retained for SDK completeness |
| `unknown` | `?` | Explicit fallback |

## Files

- `src/types/canonical.ts`: expand `FieldType`.
- `src/lib/adapters/uipath/sdkNormalize.ts`: preserve SDK field types from camelCase/PascalCase extraction artifacts.
- `src/lib/adapters/uipath/index.ts`: preserve the same types in the legacy PascalCase fallback adapter.
- `src/lib/fieldTypeSymbols.ts`: shared symbol and label helper.
- `src/components/common/FieldTypeBadge.tsx`: shared visible icon badge.
- `src/components/panel/FieldItem.tsx`: use shared helper for field rows.
- `src/components/table/TableGrid.tsx`: render type symbol in column headers.
- `src/lib/adapters/uipath/sdkNormalize.test.mjs`: verify normalizer mapping.
- `src/lib/fieldTypeSymbols.test.mjs`: verify symbol mapping.
- `src/components/common/FieldTypeBadge.test.mjs`: verify shared visible badge contract.
- `src/components/table/TableGrid.test.mjs`: verify header integration source contract.

## Testing

Use test-first changes:

1. Add a failing test proving SDK field type mappings include the new UiPath enum values.
2. Add a failing test for the shared symbol helper.
3. Add a failing source-contract test proving `TableGrid` renders type symbols in `TableColumnHeader`.
4. Implement the smallest production changes to make those tests pass.
5. Run `npm test`.
6. Run `npm run build` to verify TypeScript and Next.js build output.

## Non-Goals

- No new field editor controls by type.
- No cell-level table symbols.
- No changes to validation behavior or saved UiPath output format.
- No dependency upgrades.
