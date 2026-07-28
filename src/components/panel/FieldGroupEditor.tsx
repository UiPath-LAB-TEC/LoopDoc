'use client';

import { useState } from 'react';
import {
  findFieldGroup,
  findGroupOccurrence,
  groupDescendantComponents,
  groupOccurrenceNeedsDeleteConfirmation,
  canMutateGroupComponent,
  isFieldGroupVisible,
  isGroupComponentVisible,
  visibleGroupOccurrences,
} from '@/lib/fieldGroups';
import { useDocumentStore } from '@/store/useDocumentStore';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import type { CanonicalFieldGroup, CanonicalGroupComponent } from '@/types/canonical';
import { isUiPathReadOnly } from '@/lib/uipath/readOnly';
import FieldGroupComponentItem from './FieldGroupComponentItem';

const EMPTY_WARNINGS: never[] = [];

/** Resolves schema columns without reusing legacy duplicate FieldId components. */
function componentsBySchemaSlot(
  occurrence: CanonicalFieldGroup['occurrences'][number],
  columns: CanonicalFieldGroup['schema']
): Array<CanonicalGroupComponent | undefined> {
  const used = new Set<number>();
  return columns.map((column) => {
    let index = occurrence.children.findIndex((child, childIndex) =>
      !used.has(childIndex) && child.kind === 'component' && child.schemaSlotId === column.slotId
    );
    if (index < 0) index = occurrence.children.findIndex((child, childIndex) =>
      !used.has(childIndex) && child.kind === 'component' && child.fieldId === column.fieldId
    );
    if (index < 0) return undefined;
    used.add(index);
    return occurrence.children[index] as CanonicalGroupComponent;
  });
}

/** Renders the currently focused occurrence and its immediate group children. */
export default function FieldGroupEditor() {
  const [overviewGroupId, setOverviewGroupId] = useState<string | null>(null);
  const groupContext = useDocumentStore((state) => state.groupContext);
  const document = useDocumentStore((state) => state.document);
  const groupBreadcrumb = useDocumentStore((state) => {
    if (!state.document || state.groupContext.length < 2) return null;
    return state.groupContext.map((contextFrame) => {
      const contextGroup = findFieldGroup(state.document!, contextFrame.groupId);
      const contextOccurrence = findGroupOccurrence(state.document!, contextFrame.occurrenceId);
      if (!contextGroup || !contextOccurrence) return null;
      return `${contextGroup.name} ${contextGroup.occurrences.indexOf(contextOccurrence) + 1}`;
    }).filter((label): label is string => label !== null).join(' · ') || null;
  });
  const activeGroupComponentId = useDocumentStore((state) => state.activeGroupComponentId);
  const openNestedGroup = useDocumentStore((state) => state.openNestedGroup);
  const exitGroupContext = useDocumentStore((state) => state.exitGroupContext);
  const verifyGroupOccurrence = useDocumentStore((state) => state.verifyGroupOccurrence);
  const addGroupOccurrence = useDocumentStore((state) => state.addGroupOccurrence);
  const deleteGroupOccurrence = useDocumentStore((state) => state.deleteGroupOccurrence);
  const showOnlyLowConfidence = useDocumentStore((state) => state.showOnlyLowConfidence);
  const thresholds = useReviewPreferencesStore((state) => state.confidenceThresholds);
  const frame = groupContext.at(-1);
  const group = useDocumentStore((state) =>
    state.document && frame ? findFieldGroup(state.document, frame.groupId) : null
  );
  const occurrence = useDocumentStore((state) =>
    state.document && frame ? findGroupOccurrence(state.document, frame.occurrenceId) : null
  );
  const warnings = useDocumentStore((state) => state.document?.warnings ?? EMPTY_WARNINGS);
  const readOnly = isUiPathReadOnly();
  if (!group || !occurrence || !frame) return null;

  const descendantComponents = groupDescendantComponents(occurrence);
  const descendantComponentIds = new Set(descendantComponents.map((component) => component.id));
  const hasReviewableDescendant = document !== null && descendantComponents.some((component) =>
    canMutateGroupComponent(document, component.id)
  );
  const verifyDisabled = readOnly || occurrence.componentsCollection?.canMutate === false || !hasReviewableDescendant;
  const verifyDisabledReason = readOnly
    ? 'Document is read-only'
    : occurrence.componentsCollection?.canMutate === false
      ? 'Source collection cannot be changed'
      : 'No reviewable components';
  const hasHeaderWarning = warnings.some((warning) =>
    (warning.groupId === group.id || warning.occurrenceId === occurrence.id) &&
    (!warning.componentId || !descendantComponentIds.has(warning.componentId))
  );
  const components = occurrence.children.filter(
    (child): child is CanonicalGroupComponent =>
      child.kind === 'component' && isGroupComponentVisible(child, { lowConfidenceOnly: showOnlyLowConfidence, thresholds })
  );
  const nestedGroups = occurrence.children.filter((child) => child.kind === 'group');
  const filter = { lowConfidenceOnly: showOnlyLowConfidence, thresholds };
  const visibleRepeatingGroups = nestedGroups.filter(
    (nestedGroup) => nestedGroup.repeatable && isFieldGroupVisible(nestedGroup, filter)
  );
  const overviewGroupIdToRender = visibleRepeatingGroups.some((nestedGroup) => nestedGroup.id === overviewGroupId)
    ? overviewGroupId
    : visibleRepeatingGroups[0]?.id;

  const occurrenceOrdinal = group.occurrences.indexOf(occurrence) + 1;
  return <div className="field-list review-scroll h-full overflow-y-auto">
        <div className="flex items-center gap-2 border-b border-[color:var(--workspace-border)] px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">
            <button type="button" title={`Back from ${group.name} occurrence ${occurrenceOrdinal}`} aria-label={`Back from ${group.name} occurrence ${occurrenceOrdinal}`} onClick={() => exitGroupContext()} className="review-button review-button-quiet px-2 text-[10px]">Back</button>
            <span className="min-w-0 flex-1 truncate text-xs font-medium">{groupBreadcrumb ?? group.name}</span>
           {hasHeaderWarning && <span className="review-tone-warning rounded border px-1 text-[10px]">Warning</span>}
              <button type="button" title={verifyDisabled ? verifyDisabledReason : `Verify ${group.name} occurrence ${occurrenceOrdinal}`} aria-label={`Verify ${group.name} occurrence ${occurrenceOrdinal}`} disabled={verifyDisabled} onClick={() => verifyGroupOccurrence(occurrence.id)} className="review-button review-button-quiet px-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-50">Verify occurrence</button>
        </div>
        {components.map((component) => (
          <FieldGroupComponentItem
            key={component.id}
            component={component}
            isActive={component.id === activeGroupComponentId}
            hasWarning={warnings.some((warning) => warning.componentId === component.id)}
          />
        ))}
        {nestedGroups.filter((nestedGroup) => isFieldGroupVisible(nestedGroup, filter)).map((nestedGroup) => {
          const occurrences = visibleGroupOccurrences(nestedGroup, filter);
          const columns = nestedGroup.schema
            .filter((node) => node.kind === 'component')
            .filter((node) => occurrences.some((nestedOccurrence) => {
              const schemaIndex = nestedGroup.schema.indexOf(node);
              const component = componentsBySchemaSlot(nestedOccurrence, nestedGroup.schema)[schemaIndex];
              return component && isGroupComponentVisible(component, filter);
            })).slice(0, 3);
           return (
           <section key={nestedGroup.id} className="border-b border-[color:var(--workspace-border)]">
             <div className="flex items-center gap-2 px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">
               <span className="min-w-0 flex-1 truncate text-xs">{nestedGroup.name} · {occurrences.length} occurrence{occurrences.length === 1 ? '' : 's'}</span>
                 {nestedGroup.repeatable && <button type="button" title={readOnly ? 'Document is read-only' : nestedGroup.valuesCollection?.canMutate === false ? 'Source collection cannot be changed' : `Add ${nestedGroup.name} occurrence`} aria-label={`Add ${nestedGroup.name} occurrence`} disabled={readOnly || nestedGroup.valuesCollection?.canMutate === false} onClick={() => addGroupOccurrence(nestedGroup.id)} className="review-button review-button-quiet px-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-50">Add</button>}
            </div>
            {nestedGroup.repeatable && overviewGroupIdToRender === nestedGroup.id ? (
              <div className="review-scroll overflow-x-auto">
                <table role="table" aria-label={`${nestedGroup.name} occurrences`} className="w-full text-xs">
                  <caption className="sr-only">{nestedGroup.name} occurrences</caption>
                  <thead className="border-t border-[color:var(--workspace-border)] text-[10px] text-[var(--workspace-text-muted)]">
                    <tr>
                      <th scope="col" className="px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-left font-medium">Occurrence</th>
                      <th scope="col" className="px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-left font-medium">Status</th>
                       {columns.map((column, index) => <th key={column.slotId || `schema:${index}`} scope="col" className="px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-left font-medium">{column.name}</th>)}
                      <th scope="col" className="px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                     {occurrences.map((nestedOccurrence) => {
                       const ordinal = nestedGroup.occurrences.indexOf(nestedOccurrence) + 1;
                        const deleteDisabled = readOnly || nestedGroup.valuesCollection?.canMutate === false || nestedOccurrence.componentsCollection?.canMutate === false;
                       return <tr key={nestedOccurrence.id} className="border-t border-[color:var(--workspace-border)]">
                        <th scope="row" className="whitespace-nowrap px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-left font-medium">{ordinal}</th>
                        <td className="whitespace-nowrap px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">{nestedOccurrence.verified ? 'Confirmed' : 'Needs review'}</td>
                         {columns.map((column, index) => {
                           const component = componentsBySchemaSlot(nestedOccurrence, nestedGroup.schema)[nestedGroup.schema.indexOf(column)];
                           return <td key={column.slotId || `schema:${index}`} className="max-w-40 truncate px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">{component?.value ?? (component?.isMissing ? '(missing)' : '—')}</td>;
                         })}
                        <td className="whitespace-nowrap px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-right">
                          <button type="button" title={`Open ${nestedGroup.name} occurrence ${ordinal}`} aria-label={`Open ${nestedGroup.name} occurrence ${ordinal}`} onClick={() => openNestedGroup(nestedGroup.id, nestedOccurrence.id)} className="review-button review-button-quiet px-2 text-[10px]">Open</button>
                           <button type="button" title={deleteDisabled ? readOnly ? 'Document is read-only' : 'Source collection cannot be changed' : `Delete ${nestedGroup.name} occurrence ${ordinal}`} aria-label={`Delete ${nestedGroup.name} occurrence ${ordinal}`} disabled={deleteDisabled} onClick={() => {
                            if (groupOccurrenceNeedsDeleteConfirmation(nestedOccurrence) && !window.confirm('Delete this occurrence?')) return;
                            deleteGroupOccurrence(nestedGroup.id, nestedOccurrence.id);
                          }} className="review-button review-button-quiet ml-1 px-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-50">Delete</button>
                        </td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
            ) : nestedGroup.repeatable ? (
              <>
                <div className="flex items-center justify-end border-t border-[color:var(--workspace-border)] px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">
                  <button type="button" title={`Show ${nestedGroup.name} occurrence overview`} aria-label={`Show ${nestedGroup.name} occurrence overview`} onClick={() => setOverviewGroupId(nestedGroup.id)} className="review-button review-button-quiet px-2 text-[10px]">Show overview</button>
                </div>
                {occurrences.map((nestedOccurrence) => {
                  const ordinal = nestedGroup.occurrences.indexOf(nestedOccurrence) + 1;
                  const deleteDisabled = readOnly || nestedGroup.valuesCollection?.canMutate === false || nestedOccurrence.componentsCollection?.canMutate === false;
                  return <div key={nestedOccurrence.id} className="flex items-center gap-2 border-t border-[color:var(--workspace-border)] px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">
                    <span className="min-w-0 flex-1 truncate text-xs">{nestedGroup.name} occurrence {ordinal} · {nestedOccurrence.verified ? 'Confirmed' : 'Needs review'}</span>
                    <button type="button" title={`Open ${nestedGroup.name} occurrence ${ordinal}`} aria-label={`Open ${nestedGroup.name} occurrence ${ordinal}`} onClick={() => openNestedGroup(nestedGroup.id, nestedOccurrence.id)} className="review-button review-button-quiet px-2 text-[10px]">Open</button>
                    <button type="button" title={deleteDisabled ? readOnly ? 'Document is read-only' : 'Source collection cannot be changed' : `Delete ${nestedGroup.name} occurrence ${ordinal}`} aria-label={`Delete ${nestedGroup.name} occurrence ${ordinal}`} disabled={deleteDisabled} onClick={() => {
                      if (groupOccurrenceNeedsDeleteConfirmation(nestedOccurrence) && !window.confirm('Delete this occurrence?')) return;
                      deleteGroupOccurrence(nestedGroup.id, nestedOccurrence.id);
                    }} className="review-button review-button-quiet px-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-50">Delete</button>
                  </div>;
                })}
              </>
            ) : occurrences.map((nestedOccurrence) => (
              <div key={nestedOccurrence.id} className="flex items-center gap-2 border-t border-[color:var(--workspace-border)] px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">
                <span className="min-w-0 flex-1 truncate text-xs">{nestedGroup.name} occurrence {nestedGroup.occurrences.indexOf(nestedOccurrence) + 1}</span>
                <button type="button" title={`Open ${nestedGroup.name} occurrence ${nestedGroup.occurrences.indexOf(nestedOccurrence) + 1}`} aria-label={`Open ${nestedGroup.name} occurrence ${nestedGroup.occurrences.indexOf(nestedOccurrence) + 1}`} onClick={() => openNestedGroup(nestedGroup.id, nestedOccurrence.id)} className="review-button review-button-quiet px-2 text-[10px]">Open</button>
              </div>
            ))}
          </section>
          );
        })}
        {frame?.returnComponentId && <span className="sr-only">Nested group context</span>}
      </div>;
}
