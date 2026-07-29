import { DuFramework } from '@uipath/uipath-typescript/document-understanding';
import type {
  CanonicalDocument,
  CanonicalField,
  CanonicalFieldGroup,
  CanonicalGroupComponent,
  CanonicalGroupOccurrence,
  CanonicalTable,
  CanonicalTableCell,
  CanonicalTokenReference,
} from '@/types/canonical';
import { groupLeafReviewability, reviewableGroupDescendants } from '@/lib/fieldGroups';
import type { GroupLeafReviewCollectionResolver, GroupLeafReviewFrame } from '@/lib/fieldGroups';
import type { SdkExtractionResult } from './sdkNormalize';

type Casing = 'camel' | 'pascal';
type Raw = Record<string, unknown>;
type Editable = CanonicalGroupComponent;

/** Deep-clones JSON-compatible extraction data before it is patched. */
function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
/** Reads a known UiPath key without touching unknown property spelling. */
function readKnown(object: Raw, camel: string, pascal: string): unknown { return object[camel] ?? object[pascal]; }
/** Writes an existing known key, using the output profile only when it is absent. */
function writeKnown(object: Raw, casing: Casing, camel: string, pascal: string, value: unknown): void {
  object[camel in object ? camel : pascal in object ? pascal : casing === 'camel' ? camel : pascal] = value;
}
/** Returns whether the source explicitly owns either spelling of a known key. */
function ownsKnown(object: Raw, camel: string, pascal: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, camel) || Object.prototype.hasOwnProperty.call(object, pascal);
}
/** Deletes both spellings of a known derived key. */
function deleteKnown(object: Raw, camel: string, pascal: string): void { delete object[camel]; delete object[pascal]; }
/** Removes stale value and review state while retaining a source node's structural metadata. */
function clearNewNodeState(object: Raw, includeValues: boolean): void {
  deleteKnown(object, 'value', 'Value');
  deleteKnown(object, 'unformattedValue', 'UnformattedValue');
  deleteKnown(object, 'reference', 'Reference');
  deleteKnown(object, 'derivedFields', 'DerivedFields');
  deleteKnown(object, 'confidence', 'Confidence');
  deleteKnown(object, 'isMissing', 'IsMissing');
  deleteKnown(object, 'operatorConfirmed', 'OperatorConfirmed');
  deleteKnown(object, 'dataSource', 'DataSource');
  deleteKnown(object, 'sourceIdentity', 'SourceIdentity');
  deleteKnown(object, 'reviewInstanceId', 'ReviewInstanceId');
  if (includeValues) deleteKnown(object, 'values', 'Values');
}
function record(value: unknown): Raw | null { return value && typeof value === 'object' && !Array.isArray(value) ? value as Raw : null; }
function array(object: Raw, camel: string, pascal: string): unknown[] { const value = readKnown(object, camel, pascal); return Array.isArray(value) ? value : []; }
type Collection = { state: 'absent' | 'null' | 'malformed' | 'array'; raw: unknown; items?: unknown[] };
/** Distinguishes a missing collection from null, malformed, and a usable array. */
function collection(object: Raw, camel: string, pascal: string): Collection {
  const key = camel in object ? camel : pascal in object ? pascal : null;
  if (!key) return { state: 'absent', raw: undefined };
  const raw = object[key];
  if (raw === null) return { state: 'null', raw };
  return Array.isArray(raw) ? { state: 'array', raw, items: raw } : { state: 'malformed', raw };
}
/** Adapts raw collection state for the shared group-route mutability decision. */
function sourceCollectionRoute(collectionState: Collection): { canMutate: boolean } {
  return { canMutate: collectionState.state !== 'malformed' };
}
/** Guards adapter-owned structural collection edits. */
function canMutateStructure(canonical: { canMutate?: boolean } | undefined, raw: Collection): boolean {
  return canonical?.canMutate !== false && raw.state !== 'malformed';
}

function sourceId(documentId: string, path: Array<string | number>): string {
  const names: Record<string, string> = { resultsDocument: 'ResultsDocument', fields: 'Fields', values: 'Values', components: 'Components' };
  return `src:${documentId}:/${path.map((part) => names[String(part)] ?? part).join('/')}`;
}

interface SourceIndex { groups: Map<string, Raw>; occurrences: Map<string, Raw>; components: Map<string, Raw>; values: Map<string, Raw>; }
/** Indexes source group objects by immutable normalizer provenance. */
function indexSource(source: Raw, casing: Casing): SourceIndex {
  const index: SourceIndex = { groups: new Map(), occurrences: new Map(), components: new Map(), values: new Map() };
  const documentId = String(readKnown(source, 'documentId', 'DocumentId') ?? '');
  const document = record(readKnown(source, 'resultsDocument', 'ResultsDocument'));
  if (!document) return index;
  const keys = casing === 'camel' ? { document: 'resultsDocument', fields: 'fields', values: 'values', components: 'components' } : { document: 'ResultsDocument', fields: 'Fields', values: 'Values', components: 'Components' };
  const visit = (group: Raw, path: Array<string | number>): void => {
    index.groups.set(sourceId(documentId, path), group);
    array(group, 'values', 'Values').forEach((value, valueIndex) => {
      const occurrence = record(value); if (!occurrence) return;
      const occurrencePath = [...path, keys.values, valueIndex];
      const occurrenceId = sourceId(documentId, occurrencePath);
      index.occurrences.set(occurrenceId, occurrence);
      index.values.set(occurrenceId, occurrence);
      array(occurrence, 'components', 'Components').forEach((entry, componentIndex) => {
        const component = record(entry); if (!component) return;
        const componentPath = [...occurrencePath, keys.components, componentIndex];
        index.components.set(sourceId(documentId, componentPath), component);
        // Index every child because normalization may identify a group from scoped
        // taxonomy or Components even when FieldType is absent or nonstandard.
        visit(component, componentPath);
      });
    });
  };
  array(document, 'fields', 'Fields').forEach((entry, fieldIndex) => {
    const field = record(entry);
    if (field) visit(field, [keys.document, keys.fields, fieldIndex]);
  });
  return index;
}

/** Resolves cloned raw collections which must agree with canonical group routes. */
function rawGroupCollectionResolver(index: SourceIndex): GroupLeafReviewCollectionResolver {
  return (node) => {
    const id = node.provenance?.sourceId;
    const source = id && (node.kind === 'group'
      ? index.groups.get(id)
      : node.kind === 'occurrence'
        ? index.occurrences.get(id)
        : index.components.get(id));
    if (!source) return [];
    return [sourceCollectionRoute(collection(
      source,
      node.kind === 'occurrence' ? 'components' : 'values',
      node.kind === 'occurrence' ? 'Components' : 'Values',
    ))];
  };
}

function mutation(value: Editable): string {
  return value.mutation;
}
function attribution(value: Editable): CanonicalTokenReference[] | undefined { return value.attribution; }
function changed(value: Editable, target: Raw): boolean { return mutation(value) !== 'unchanged' || Boolean(readKnown(target, 'operatorConfirmed', 'OperatorConfirmed')) !== value.verified; }
/** Uses the canonical primary value when normalization leaves the convenience value empty. */
function editableValue(value: { value: unknown; displayValue?: unknown; values?: unknown[] }): { value: unknown; displayValue: unknown } {
  const primary = value.values?.[0];
  const primaryRecord = record(primary);
  const primaryValue = primaryRecord ? readKnown(primaryRecord, 'value', 'Value') : primary;
  const primaryDisplay = primaryRecord ? readKnown(primaryRecord, 'displayValue', 'DisplayValue') ?? readKnown(primaryRecord, 'unformattedValue', 'UnformattedValue') : primary;
  return {
    value: value.value ?? primaryValue,
    displayValue: value.displayValue ?? primaryDisplay ?? value.value ?? primaryValue,
  };
}
function reference(tokens: CanonicalTokenReference[] | undefined, casing: Casing): Raw {
  const mapped = (tokens ?? []).map((token) => casing === 'camel'
    ? { page: token.page, pageWidth: token.pageWidth, pageHeight: token.pageHeight, textStartIndex: token.textStartIndex, textLength: token.textLength, boxes: token.boxes }
    : { Page: token.page, PageWidth: token.pageWidth, PageHeight: token.pageHeight, TextStartIndex: token.textStartIndex, TextLength: token.textLength, Boxes: token.boxes });
  return casing === 'camel' ? { tokens: mapped } : { Tokens: mapped };
}

/** Patches one represented scalar or cell, retaining its secondary values and unknown metadata. */
function patchGroupComponent(
  target: Raw,
  value: Editable,
  casing: Casing,
  sourceBacked: boolean,
  index?: SourceIndex,
  frames: GroupLeafReviewFrame[] = [],
  additionalCollections?: GroupLeafReviewCollectionResolver,
): Raw {
  if (sourceBacked && !groupLeafReviewability({ frames, leaf: value }, { additionalCollections }).reviewable) return target;
  if (!changed(value, target)) {
    if (!sourceBacked) writeKnown(target, casing, 'dataSource', 'DataSource', DuFramework.ResultsDataSource.Manual);
    return target;
  }
  const action = mutation(value);
  if (action !== 'unchanged') writeKnown(target, casing, 'isMissing', 'IsMissing', value.isMissing);
  writeKnown(target, casing, 'operatorConfirmed', 'OperatorConfirmed', value.verified);
  const sourceValues = collection(target, 'values', 'Values');
  const values = sourceValues.state === 'array' ? sourceValues.items!.map(clone) : [];
  const sourcePrimary = value.primaryValueProvenance && index?.values.get(value.primaryValueProvenance.sourceId);
  const primaryIndex = sourcePrimary && sourceValues.state === 'array' ? sourceValues.items!.indexOf(sourcePrimary) : -1;
  if (action === 'unchanged') {
    if (!values.length && !sourceBacked && value.verified) values.push({});
    const confirmationIndex = primaryIndex >= 0 ? primaryIndex : sourceBacked ? -1 : 0;
    if (record(values[confirmationIndex])) writeKnown(values[confirmationIndex] as Raw, casing, 'operatorConfirmed', 'OperatorConfirmed', value.verified);
    if (sourceValues.state === 'array' || (!sourceBacked && values.length)) writeKnown(target, casing, 'values', 'Values', values);
    return target;
  }
  if (!values.length && action === 'missing') {
    writeKnown(target, casing, 'dataSource', 'DataSource', sourceBacked ? DuFramework.ResultsDataSource.ManuallyChanged : DuFramework.ResultsDataSource.Manual);
    writeKnown(target, casing, 'values', 'Values', []);
    return target;
  }
  // Normalization skips malformed Values members, so canonical primary index is not
  // necessarily source index zero.  Only replace the proven valid source slot.
  if (sourceBacked && sourceValues.state === 'array' && primaryIndex < 0 && values.length > 0) return target;
  const primary = primaryIndex >= 0 ? record(values[primaryIndex])! : {};
  const missing = action === 'missing';
  const edited = editableValue(value);
  writeKnown(primary, casing, 'value', 'Value', missing ? null : edited.value);
  writeKnown(primary, casing, 'unformattedValue', 'UnformattedValue', missing ? null : edited.displayValue);
  if (missing || action === 'attribution') deleteKnown(primary, 'reference', 'Reference');
  if (action === 'attribution') writeKnown(primary, casing, 'reference', 'Reference', reference(attribution(value), casing));
  deleteKnown(primary, 'derivedFields', 'DerivedFields');
  writeKnown(primary, casing, 'operatorConfirmed', 'OperatorConfirmed', value.verified);
  writeKnown(target, casing, 'dataSource', 'DataSource', sourceBacked ? DuFramework.ResultsDataSource.ManuallyChanged : DuFramework.ResultsDataSource.Manual);
  if (primaryIndex >= 0) values.splice(primaryIndex, 1, primary);
  else values.push(primary);
  writeKnown(target, casing, 'values', 'Values', values);
  return target;
}

/** Detects an explicit leaf verification against its represented source state. */
function leafVerificationChanged(component: CanonicalGroupComponent, index: SourceIndex): boolean {
  const source = component.provenance && index.components.get(component.provenance.sourceId);
  if (!source) return component.origin === 'added';
  const baseline = component.originalGroupState?.verified ?? Boolean(readKnown(source, 'operatorConfirmed', 'OperatorConfirmed'));
  return baseline !== component.verified;
}
/** Parent confirmation changes only after explicit review, structural intent, leaf mutation, or source-backed verification. */
function occurrenceHasIntent(
  group: CanonicalFieldGroup,
  occurrence: CanonicalGroupOccurrence,
  index: SourceIndex,
  ancestorFrames: GroupLeafReviewFrame[],
  additionalCollections: GroupLeafReviewCollectionResolver,
): boolean {
  const reviewable = new Set(reviewableGroupDescendants(group, occurrence, { ancestorFrames, additionalCollections }));
  if (!reviewable.size) return false;
  return Boolean(occurrence.structurallyChanged) ||
    (Boolean(occurrence.reviewed) && reviewable.size > 0) || occurrence.children.some((child) =>
    child.kind === 'component'
      ? reviewable.has(child) && (child.mutation !== 'unchanged' || leafVerificationChanged(child, index))
      : groupHasIntent(child, index, [...ancestorFrames, { group, occurrence }], additionalCollections)
  );
}
/** Group intent includes its own controls and every represented descendant branch. */
function groupHasIntent(
  group: CanonicalFieldGroup,
  index: SourceIndex,
  ancestorFrames: GroupLeafReviewFrame[],
  additionalCollections: GroupLeafReviewCollectionResolver,
): boolean {
  const hasReviewableDescendant = group.occurrences.some((occurrence) =>
    reviewableGroupDescendants(group, occurrence, { ancestorFrames, additionalCollections }).length > 0
  );
  return hasReviewableDescendant && (Boolean(group.reviewed || group.structurallyChanged || group.deletedOccurrenceIds.length) ||
    group.occurrences.some((occurrence) => occurrenceHasIntent(group, occurrence, index, ancestorFrames, additionalCollections)));
}
function materialized(child: CanonicalGroupComponent | CanonicalFieldGroup): boolean {
  if (child.origin === 'added') return true;
  if (child.kind === 'component') return child.origin !== 'taxonomy-placeholder' || child.mutation !== 'unchanged' || child.verified;
  return child.origin !== 'taxonomy-placeholder' || child.occurrences.some((occurrence) => occurrence.origin === 'added' || occurrence.verified || occurrence.children.some(materialized));
}
/** Returns whether a provenance-less occurrence has explicit descendant intent to be emitted. */
function materializedOccurrence(occurrence: CanonicalGroupOccurrence): boolean {
  return occurrence.origin === 'added' || occurrence.verified || occurrence.children.some(materialized);
}
function newComponent(component: CanonicalGroupComponent, casing: Casing, index: SourceIndex): Raw {
  const prototype = component.prototypeSourceId ? index.components.get(component.prototypeSourceId) : undefined;
  const target = prototype ? clone(prototype) : {};
  clearNewNodeState(target, true);
  writeKnown(target, casing, 'fieldId', 'FieldId', component.fieldId);
  writeKnown(target, casing, 'fieldName', 'FieldName', component.name);
  writeKnown(target, casing, 'fieldType', 'FieldType', readKnown(prototype ?? {}, 'fieldType', 'FieldType') ?? component.sourceFieldType ?? `${component.type.charAt(0).toUpperCase()}${component.type.slice(1)}`);
  writeKnown(target, casing, 'isMissing', 'IsMissing', component.isMissing);
  writeKnown(target, casing, 'operatorConfirmed', 'OperatorConfirmed', component.verified);
  writeKnown(target, casing, 'dataSource', 'DataSource', DuFramework.ResultsDataSource.Manual);
  writeKnown(target, casing, 'values', 'Values', []);
  return patchGroupComponent(target, component, casing, false, index);
}
function newOccurrence(occurrence: CanonicalGroupOccurrence, group: CanonicalFieldGroup, casing: Casing, index: SourceIndex, ancestorFrames: GroupLeafReviewFrame[] = [], additionalCollections: GroupLeafReviewCollectionResolver = () => []): Raw {
  const prototype = group.occurrencePrototypeSourceId ? index.occurrences.get(group.occurrencePrototypeSourceId) : undefined;
  const target: Raw = {};
  for (const key of ['occurrenceExtension', 'OccurrenceExtension', 'nestedOccurrenceExtension', 'NestedOccurrenceExtension', 'occurrencePrototypeExtension', 'OccurrencePrototypeExtension']) {
    if (prototype && Object.prototype.hasOwnProperty.call(prototype, key)) target[key] = prototype[key];
  }
  const frames = [...ancestorFrames, { group, occurrence }];
  const components = occurrence.children.filter(materialized).map((child) => child.kind === 'component' ? newComponent(child, casing, index) : newGroup(child, casing, index, frames, additionalCollections));
  writeKnown(target, casing, 'components', 'Components', components);
  const leaves = reviewableGroupDescendants(group, occurrence, { ancestorFrames, additionalCollections }); const confirmed = leaves.length > 0 && leaves.every((leaf) => leaf.verified);
  writeKnown(target, casing, 'operatorConfirmed', 'OperatorConfirmed', confirmed);
  return target;
}
function newGroup(group: CanonicalFieldGroup, casing: Casing, index: SourceIndex, ancestorFrames: GroupLeafReviewFrame[] = [], additionalCollections: GroupLeafReviewCollectionResolver = () => []): Raw {
  const prototype = group.prototypeSourceId ? index.components.get(group.prototypeSourceId) : undefined;
  const target = prototype ? clone(prototype) : {};
  clearNewNodeState(target, true);
  writeKnown(target, casing, 'fieldId', 'FieldId', group.fieldId);
  writeKnown(target, casing, 'fieldName', 'FieldName', group.name);
  writeKnown(target, casing, 'fieldType', 'FieldType', group.schema.length ? 'FieldGroup' : 'FieldGroup');
  writeKnown(target, casing, 'dataSource', 'DataSource', DuFramework.ResultsDataSource.Manual);
  writeKnown(target, casing, 'values', 'Values', group.occurrences.filter(materializedOccurrence).map((occurrence) => newOccurrence(occurrence, group, casing, index, ancestorFrames, additionalCollections)));
  const leaves = group.occurrences.flatMap((occurrence) => reviewableGroupDescendants(group, occurrence, { ancestorFrames, additionalCollections }));
  writeKnown(target, casing, 'operatorConfirmed', 'OperatorConfirmed', leaves.length > 0 && leaves.every((leaf) => leaf.verified));
  return target;
}
function patchOccurrence(target: Raw, occurrence: CanonicalGroupOccurrence, group: CanonicalFieldGroup, casing: Casing, index: SourceIndex, ancestorFrames: GroupLeafReviewFrame[], additionalCollections: GroupLeafReviewCollectionResolver): Raw {
  const sourceComponents = collection(target, 'components', 'Components');
  if (!canMutateStructure(occurrence.componentsCollection, sourceComponents)) return target;
  const frames = [...ancestorFrames, { group, occurrence }];
  const children = new Map<Raw, CanonicalGroupComponent | CanonicalFieldGroup>();
  occurrence.children.forEach((child) => { const raw = child.provenance && index.components.get(child.provenance.sourceId); if (raw) children.set(raw, child); });
  const output = (sourceComponents.items ?? []).map((entry) => {
    const raw = record(entry); const child = raw && children.get(raw);
    return !raw || !child ? entry : child.kind === 'component' ? patchGroupComponent(raw, child, casing, true, index, frames, additionalCollections) : patchGroup(raw, child, casing, index, frames, additionalCollections);
  });
  const additions = occurrence.children.filter((child) => !child.provenance && materialized(child));
  if (additions.length && sourceComponents.state !== 'malformed') {
    const before = new Map<CanonicalGroupComponent | CanonicalFieldGroup, Array<CanonicalGroupComponent | CanonicalFieldGroup>>();
    const atEnd: Array<CanonicalGroupComponent | CanonicalFieldGroup> = [];
    const pending: Array<CanonicalGroupComponent | CanonicalFieldGroup> = [];
    occurrence.children.forEach((child) => {
      if (!child.provenance && materialized(child)) pending.push(child);
      else if (child.provenance && pending.length) {
        before.set(child, pending.splice(0));
      }
    });
    atEnd.push(...pending);
    const merged: unknown[] = [];
    for (const entry of output) {
      const raw = record(entry); const anchor = raw && children.get(raw);
      before.get(anchor as CanonicalGroupComponent | CanonicalFieldGroup)?.forEach((child) =>
        merged.push(child.kind === 'component' ? newComponent(child, casing, index) : newGroup(child, casing, index, frames, additionalCollections))
      );
      merged.push(entry);
    }
    atEnd.forEach((child) => merged.push(child.kind === 'component' ? newComponent(child, casing, index) : newGroup(child, casing, index, frames, additionalCollections)));
    writeKnown(target, casing, 'components', 'Components', merged);
  }
  const leaves = reviewableGroupDescendants(group, occurrence, { ancestorFrames, additionalCollections }); const confirmed = leaves.length > 0 && leaves.every((leaf) => leaf.verified);
  if (occurrenceHasIntent(group, occurrence, index, ancestorFrames, additionalCollections)) writeKnown(target, casing, 'operatorConfirmed', 'OperatorConfirmed', confirmed);
  return target;
}
function patchGroup(target: Raw, group: CanonicalFieldGroup, casing: Casing, index: SourceIndex, ancestorFrames: GroupLeafReviewFrame[] = [], additionalCollections: GroupLeafReviewCollectionResolver = () => []): Raw {
  const sourceValues = collection(target, 'values', 'Values');
  if (!canMutateStructure(group.valuesCollection, sourceValues)) return target;
  const deleted = new Set(group.deletedOccurrenceIds);
  const occurrences = new Map(group.occurrences.filter((occurrence) => occurrence.origin === 'source').map((occurrence) => [occurrence.id, occurrence]));
  const ids = new Map<Raw, string>(); index.occurrences.forEach((raw, id) => ids.set(raw, id));
  const output: unknown[] = [];
  (sourceValues.items ?? []).forEach((entry) => {
    const raw = record(entry); const id = raw && ids.get(raw);
    if (id && deleted.has(id)) return;
    const occurrence = id && occurrences.get(id);
    output.push(raw && occurrence ? patchOccurrence(raw, occurrence, group, casing, index, ancestorFrames, additionalCollections) : entry);
  });
  const additions = group.occurrences.filter((occurrence) =>
    occurrence.origin === 'added' || (occurrence.origin === 'taxonomy-placeholder' && materializedOccurrence(occurrence))
  );
  if (sourceValues.state === 'array') {
    additions.forEach((occurrence) => output.push(newOccurrence(occurrence, group, casing, index, ancestorFrames, additionalCollections)));
    if (deleted.size || additions.length) {
      writeKnown(target, casing, 'values', 'Values', output);
      writeKnown(target, casing, 'isMissing', 'IsMissing', output.length === 0);
      writeKnown(target, casing, 'dataSource', 'DataSource', DuFramework.ResultsDataSource.ManuallyChanged);
    }
  } else if (additions.length && sourceValues.state !== 'malformed') {
    const added = additions.map((occurrence) => newOccurrence(occurrence, group, casing, index, ancestorFrames, additionalCollections));
    writeKnown(target, casing, 'values', 'Values', added);
    writeKnown(target, casing, 'isMissing', 'IsMissing', added.length === 0);
    writeKnown(target, casing, 'dataSource', 'DataSource', DuFramework.ResultsDataSource.ManuallyChanged);
  }
  const retained = group.occurrences.filter((occurrence) => !deleted.has(occurrence.id));
  const reviewableOccurrences = retained.filter((occurrence) => reviewableGroupDescendants(group, occurrence, { ancestorFrames, additionalCollections }).length > 0);
  const confirmed = reviewableOccurrences.length > 0 && reviewableOccurrences.every((occurrence) =>
    reviewableGroupDescendants(group, occurrence, { ancestorFrames, additionalCollections }).every((leaf) => leaf.verified)
  );
  if (groupHasIntent(group, index, ancestorFrames, additionalCollections)) writeKnown(target, casing, 'operatorConfirmed', 'OperatorConfirmed', confirmed);
  return target;
}

/** Returns explicit mutation intent, falling back to the original-value contract. */
function legacyMutation(value: CanonicalField | CanonicalTableCell): string {
  const state = (value as unknown as { sourceState?: { mutation?: string } }).sourceState;
  if (state?.mutation) return state.mutation;
  const original = value as unknown as Raw;
  if (!ownsKnown(original, 'originalValue', 'OriginalValue') &&
    !ownsKnown(original, 'originalDisplayValue', 'OriginalDisplayValue') &&
    !ownsKnown(original, 'originalIsMissing', 'OriginalIsMissing')) return 'unchanged';
  return (value.value ?? null) !== (value.originalValue ?? null) ||
    (value.displayValue ?? null) !== (value.originalDisplayValue ?? null) ||
    value.isMissing !== (value.originalIsMissing ?? false) ? 'value' : 'unchanged';
}
/** Reports explicit canonical verification intent against its retained source baseline. */
function legacyConfirmationChanged(value: CanonicalField | CanonicalTableCell, source?: Raw): boolean {
  const state = (value as unknown as { sourceState?: { mutation?: string } }).sourceState;
  if (state?.mutation && state.mutation !== 'unchanged') return true;
  if (Object.prototype.hasOwnProperty.call(value, 'originalVerified')) return value.originalVerified !== value.verified;
  return Boolean(readKnown(source ?? {}, 'operatorConfirmed', 'OperatorConfirmed')) !== value.verified;
}
/** Patches a scalar while retaining source casing, metadata, and secondary values. */
function patchLegacyField(target: Raw, field: CanonicalField, casing: Casing): Raw {
  const action = legacyMutation(field);
  const confirmationChanged = Boolean(readKnown(target, 'operatorConfirmed', 'OperatorConfirmed')) !== field.verified;
  if (action === 'unchanged' && !confirmationChanged) return target;
  const values = collection(target, 'values', 'Values');
  const output = values.state === 'array' ? values.items!.map(clone) : [];
  const missing = action === 'missing';
  if (action !== 'unchanged') {
    writeKnown(target, casing, 'isMissing', 'IsMissing', missing);
    writeKnown(target, casing, 'dataSource', 'DataSource', DuFramework.ResultsDataSource.ManuallyChanged);
    if (missing) {
      const primary = record(output[0]);
      if (primary) {
        writeKnown(primary, casing, 'value', 'Value', null);
        writeKnown(primary, casing, 'unformattedValue', 'UnformattedValue', null);
        deleteKnown(primary, 'reference', 'Reference');
        deleteKnown(primary, 'derivedFields', 'DerivedFields');
        writeKnown(primary, casing, 'operatorConfirmed', 'OperatorConfirmed', field.verified);
        output.splice(0, 1, primary);
      }
      if (values.state !== 'malformed') writeKnown(target, casing, 'values', 'Values', output);
    }
    else {
      const primary = record(output[0]) ?? {};
      const edited = editableValue(field);
      writeKnown(primary, casing, 'value', 'Value', edited.value);
      writeKnown(primary, casing, 'unformattedValue', 'UnformattedValue', edited.displayValue);
      output.splice(0, 1, primary);
      writeKnown(target, casing, 'values', 'Values', output);
    }
  }
  writeKnown(target, casing, 'operatorConfirmed', 'OperatorConfirmed', field.verified);
  if (!missing && record(output[0])) {
    writeKnown(output[0] as Raw, casing, 'operatorConfirmed', 'OperatorConfirmed', field.verified);
    if (action === 'unchanged' && values.state === 'array') writeKnown(target, casing, 'values', 'Values', output);
  }
  return target;
}

/** Gets the original source position retained by normalized table rows and cells. */
function sourcePosition(value: unknown): { row?: number; column?: number } {
  const location = record((value as { sourceLocation?: unknown })?.sourceLocation);
  return { row: Number(location?.rowIndex ?? location?.RowIndex), column: Number(location?.columnIndex ?? location?.ColumnIndex) };
}

/** Reports whether a canonical cell is tied to an original source coordinate. */
function hasSourcePosition(value: unknown): boolean {
  return Boolean(record((value as { sourceLocation?: unknown })?.sourceLocation));
}
/** Matches a canonical table cell to its source position, including moved-row edits. */
function matchedSourceCell(
  cell: CanonicalTableCell,
  rowIndex: number,
  columnIndex: number,
  rowOffset: number,
  byPosition: Map<string, Raw>,
  previousCell?: CanonicalTableCell
): Raw | undefined {
  const position = sourcePosition(cell);
  const previousPosition = sourcePosition(previousCell);
  const movedPreviousSource = hasSourcePosition(previousCell) && previousPosition.row !== rowIndex - 1 + rowOffset;
  if (hasSourcePosition(cell)) return byPosition.get(`${position.row}:${position.column}`);
  if (legacyMutation(cell) === 'unchanged') return byPosition.get(`${rowIndex + rowOffset}:${columnIndex}`);
  return movedPreviousSource ? byPosition.get(`${previousPosition.row}:${previousPosition.column}`) : undefined;
}
/** Patches classic tables without rebuilding untouched cells or secondary table values. */
function patchLegacyTable(table: Raw, canonicalTable: CanonicalTable, casing: Casing): Raw {
  const values = collection(table, 'values', 'Values');
  if (values.state !== 'array' || !record(values.items![0])) return table;
  const tableValue = values.items![0] as Raw;
  const sourceCells = array(tableValue, 'cells', 'Cells').filter(record) as Raw[];
  const headers = sourceCells.filter((cell) => Boolean(readKnown(cell, 'isHeader', 'IsHeader')) || Number(readKnown(cell, 'rowIndex', 'RowIndex')) === 0);
  const rowOffset = headers.length ? 1 : 0;
  const sourceRowCount = new Set(sourceCells.filter((cell) => !headers.includes(cell)).map((cell) => readKnown(cell, 'rowIndex', 'RowIndex'))).size;
  const structuralChange = canonicalTable.rows.length !== sourceRowCount;
  const byPosition = new Map(sourceCells.map((cell) => [`${readKnown(cell, 'rowIndex', 'RowIndex')}:${readKnown(cell, 'columnIndex', 'ColumnIndex')}`, cell]));
  const hasCellIntent = canonicalTable.rows.some((row, rowIndex) => row.cells.some((cell, columnIndex) =>
    legacyMutation(cell) !== 'unchanged' || legacyConfirmationChanged(cell, matchedSourceCell(cell, rowIndex, columnIndex, rowOffset, byPosition))
  ));
  if (!hasCellIntent && !structuralChange) return table;
  const output = headers.map(clone) as Raw[];
  let dirty = false;
  canonicalTable.rows.forEach((row, rowIndex) => row.cells.forEach((cell, columnIndex) => {
    const previousCell = canonicalTable.rows[rowIndex - 1]?.cells[columnIndex];
    const source = matchedSourceCell(cell, rowIndex, columnIndex, rowOffset, byPosition, previousCell);
    const action = legacyMutation(cell); const confirmationChanged = legacyConfirmationChanged(cell, source);
    const target = source ? clone(source) : {};
    const destinationRow = rowIndex + rowOffset;
    writeKnown(target, casing, 'rowIndex', 'RowIndex', destinationRow); writeKnown(target, casing, 'columnIndex', 'ColumnIndex', columnIndex); writeKnown(target, casing, 'isHeader', 'IsHeader', false);
    if (action !== 'unchanged' || confirmationChanged || !source) {
      const cellValues = collection(target, 'values', 'Values'); const cellOutput = cellValues.state === 'array' ? cellValues.items!.map(clone) : [];
      if (!source && action === 'unchanged') {
        writeKnown(target, casing, 'isMissing', 'IsMissing', cell.isMissing);
        writeKnown(target, casing, 'dataSource', 'DataSource', DuFramework.ResultsDataSource.Manual);
        if (!cell.isMissing) {
          const primary: Raw = {};
          const edited = editableValue(cell);
          writeKnown(primary, casing, 'value', 'Value', edited.value);
          writeKnown(primary, casing, 'unformattedValue', 'UnformattedValue', edited.displayValue);
          cellOutput.push(primary);
        }
        writeKnown(target, casing, 'values', 'Values', cellOutput);
      }
      if (action !== 'unchanged') {
        const edited = editableValue(cell);
        const missing = action === 'missing';
        writeKnown(target, casing, 'isMissing', 'IsMissing', missing);
        writeKnown(target, casing, 'dataSource', 'DataSource', source ? DuFramework.ResultsDataSource.ManuallyChanged : DuFramework.ResultsDataSource.Manual);
        if (missing) {
          const primary = record(cellOutput[0]);
          if (primary) {
            writeKnown(primary, casing, 'value', 'Value', null);
            writeKnown(primary, casing, 'unformattedValue', 'UnformattedValue', null);
            deleteKnown(primary, 'reference', 'Reference');
            deleteKnown(primary, 'derivedFields', 'DerivedFields');
            writeKnown(primary, casing, 'operatorConfirmed', 'OperatorConfirmed', cell.verified);
            cellOutput.splice(0, 1, primary);
          }
          if (cellValues.state !== 'malformed') writeKnown(target, casing, 'values', 'Values', cellOutput);
        } else {
          const primary = record(cellOutput[0]) ?? {};
          writeKnown(primary, casing, 'value', 'Value', edited.value); writeKnown(primary, casing, 'unformattedValue', 'UnformattedValue', edited.displayValue);
          cellOutput.splice(0, 1, primary); writeKnown(target, casing, 'values', 'Values', cellOutput);
        }
      }
      writeKnown(target, casing, 'operatorConfirmed', 'OperatorConfirmed', cell.verified);
      if (action !== 'missing' && record(cellOutput[0])) writeKnown(cellOutput[0] as Raw, casing, 'operatorConfirmed', 'OperatorConfirmed', cell.verified);
    }
    if (!source || action !== 'unchanged' || confirmationChanged || Number(readKnown(source, 'rowIndex', 'RowIndex')) !== destinationRow) dirty = true;
    output.push(target);
  }));
  const confirmed = canonicalTable.rows.every((row) => row.cells.every((cell) => cell.verified));
  const tableConfirmationChanged = ownsKnown(table, 'operatorConfirmed', 'OperatorConfirmed') && Boolean(readKnown(table, 'operatorConfirmed', 'OperatorConfirmed')) !== confirmed;
  if (!dirty && !tableConfirmationChanged && canonicalTable.rows.length + headers.length === sourceCells.length) return table;
  const primary = clone(tableValue); writeKnown(primary, casing, 'cells', 'Cells', output); writeKnown(primary, casing, 'numberOfRows', 'NumberOfRows', output.reduce((max, cell) => Math.max(max, Number(readKnown(cell, 'rowIndex', 'RowIndex')) || 0), 0) + 1); writeKnown(primary, casing, 'operatorConfirmed', 'OperatorConfirmed', confirmed);
  const tableValues = values.items!.map(clone); tableValues[0] = primary; writeKnown(table, casing, 'isMissing', 'IsMissing', canonicalTable.rows.length === 0); writeKnown(table, casing, 'operatorConfirmed', 'OperatorConfirmed', confirmed); writeKnown(table, casing, 'values', 'Values', tableValues);
  return table;
}

/** Converts reviewed canonical state to a bare extraction result without global key recasing. */
export function toValidatedExtractionResult(source: Record<string, unknown> | SdkExtractionResult, document: CanonicalDocument, options: { casing?: Casing } = {}): Record<string, unknown> {
  const result = clone(source as Raw); const casing = options.casing ?? ('ResultsDocument' in result ? 'pascal' : 'camel'); const index = indexSource(result, casing); const additionalCollections = rawGroupCollectionResolver(index);
  const documentResult = record(readKnown(result, 'resultsDocument', 'ResultsDocument')); if (!documentResult) return result;
  const fieldsCollection = collection(documentResult, 'fields', 'Fields');
  const fields = fieldsCollection.state === 'array' ? fieldsCollection.items! : [];
  const fieldById = new Map(document.fields.map((field) => [field.id, field]));
  const patchedFields = (document.fieldGroups?.length ?? 0) === 0
    ? fields.map((entry) => {
        const raw = record(entry); const field = raw && fieldById.get(String(readKnown(raw, 'fieldId', 'FieldId') ?? ''));
        return raw && field ? patchLegacyField(raw, field, casing) : entry;
      })
    : fields.map((entry, fieldIndex) => {
        const raw = record(entry);
        if (!raw || (document.fieldGroups ?? []).some((group) => group.provenance?.sourceId === sourceId(document.documentId, [casing === 'camel' ? 'resultsDocument' : 'ResultsDocument', casing === 'camel' ? 'fields' : 'Fields', fieldIndex]))) return entry;
        const field = fieldById.get(String(readKnown(raw, 'fieldId', 'FieldId') ?? ''));
        return field ? patchLegacyField(raw, field, casing) : entry;
      });
  if (fieldsCollection.state === 'array') writeKnown(documentResult, casing, 'fields', 'Fields', patchedFields);
  const tablesCollection = collection(documentResult, 'tables', 'Tables');
  const tables = tablesCollection.state === 'array' ? tablesCollection.items! : [];
  const patchedTables = tables.map((entry) => {
    const raw = record(entry); const table = raw && document.tables.find((candidate) => candidate.id === String(readKnown(raw, 'fieldId', 'FieldId') ?? ''));
    return raw && table ? patchLegacyTable(raw, table, casing) : entry;
  });
  if (tablesCollection.state === 'array') writeKnown(documentResult, casing, 'tables', 'Tables', patchedTables);
  for (const group of document.fieldGroups ?? []) { const target = group.provenance && index.groups.get(group.provenance.sourceId); if (target) patchGroup(target, group, casing, index, [], additionalCollections); }
  if (readKnown(result, 'documentId', 'DocumentId') === undefined) writeKnown(result, casing, 'documentId', 'DocumentId', document.documentId);
  return result;
}
