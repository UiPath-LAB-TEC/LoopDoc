'use client';

import type { CanonicalFieldGroup, CanonicalGroupComponent } from '@/types/canonical';
import {
  groupOccurrenceNeedsDeleteConfirmation,
  isFieldGroupVisible,
  visibleGroupOccurrences,
  isGroupComponentVisible,
} from '@/lib/fieldGroups';
import { useDocumentStore } from '@/store/useDocumentStore';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import { isUiPathReadOnly } from '@/lib/uipath/readOnly';

interface FieldGroupListProps {
  groups: CanonicalFieldGroup[];
}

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

/** Lists top-level native groups with compact occurrence overviews. */
export default function FieldGroupList({ groups }: FieldGroupListProps) {
  const addGroupOccurrence = useDocumentStore((state) => state.addGroupOccurrence);
  const openGroupOccurrence = useDocumentStore((state) => state.openGroupOccurrence);
  const deleteGroupOccurrence = useDocumentStore((state) => state.deleteGroupOccurrence);
  const showOnlyLowConfidence = useDocumentStore((state) => state.showOnlyLowConfidence);
  const thresholds = useReviewPreferencesStore((state) => state.confidenceThresholds);
  const readOnly = isUiPathReadOnly();
  const filter = { lowConfidenceOnly: showOnlyLowConfidence, thresholds };

  return (
    <div>
      {groups.filter((group) => isFieldGroupVisible(group, filter)).map((group) => {
        const occurrences = visibleGroupOccurrences(group, filter);
        const columns = group.schema
          .filter((node) => node.kind === 'component')
          .filter((node) => occurrences.some((occurrence) => {
            const schemaIndex = group.schema.indexOf(node);
            const component = componentsBySchemaSlot(occurrence, group.schema)[schemaIndex];
            return component && isGroupComponentVisible(component, filter);
          })).slice(0, 3);
        return (
        <section key={group.id} className="border-b border-[color:var(--workspace-border)]">
          <div className="flex items-center gap-2 px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">
            <button
              type="button"
              onClick={() => group.occurrences.length === 1 && !group.repeatable && openGroupOccurrence(group.id, group.occurrences[0].id)}
              className="min-w-0 flex-1 truncate text-left text-xs font-medium text-[var(--workspace-text)]"
            >
              {group.name} <span className="text-[var(--workspace-text-muted)]">({occurrences.length})</span>
            </button>
            {group.repeatable && (
               <button type="button" title={readOnly ? 'Document is read-only' : group.valuesCollection?.canMutate === false ? 'Source collection cannot be changed' : `Add ${group.name} occurrence`} aria-label={`Add ${group.name} occurrence`} disabled={readOnly || group.valuesCollection?.canMutate === false} onClick={() => addGroupOccurrence(group.id)} className="review-button review-button-quiet px-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-50">
                Add
              </button>
            )}
          </div>
          {group.repeatable ? (
            <div className="review-scroll overflow-x-auto">
              <table role="table" aria-label={`${group.name} occurrences`} className="w-full text-xs">
                <caption className="sr-only">{group.name} occurrences</caption>
                <thead className="border-t border-[color:var(--workspace-border)] text-[10px] text-[var(--workspace-text-muted)]">
                  <tr>
                    <th scope="col" className="px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-left font-medium">Occurrence</th>
                    <th scope="col" className="px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-left font-medium">Status</th>
                    {columns.map((column, index) => <th key={column.slotId || `schema:${index}`} scope="col" className="px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-left font-medium">{column.name}</th>)}
                    <th scope="col" className="px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {occurrences.map((occurrence) => {
                    const ordinal = group.occurrences.indexOf(occurrence) + 1;
                    const deleteDisabled = readOnly || group.valuesCollection?.canMutate === false || occurrence.componentsCollection?.canMutate === false;
                    return <tr key={occurrence.id} className="border-t border-[color:var(--workspace-border)]">
                      <th scope="row" className="whitespace-nowrap px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-left font-medium">{ordinal}</th>
                      <td className="whitespace-nowrap px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">{occurrence.verified ? 'Confirmed' : 'Needs review'}</td>
                      {columns.map((column, index) => {
                        const component = componentsBySchemaSlot(occurrence, group.schema)[group.schema.indexOf(column)];
                        return <td key={column.slotId || `schema:${index}`} className="max-w-40 truncate px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">{component?.value ?? (component?.isMissing ? '(missing)' : '—')}</td>;
                      })}
                      <td className="whitespace-nowrap px-[var(--workspace-row-px)] py-[var(--workspace-row-py)] text-right">
                        <button type="button" title={`Open ${group.name} occurrence ${ordinal}`} aria-label={`Open ${group.name} occurrence ${ordinal}`} onClick={() => openGroupOccurrence(group.id, occurrence.id)} className="review-button review-button-quiet px-2 text-[10px]">Open</button>
                        <button type="button" title={deleteDisabled ? readOnly ? 'Document is read-only' : 'Source collection cannot be changed' : `Delete ${group.name} occurrence ${ordinal}`} aria-label={`Delete ${group.name} occurrence ${ordinal}`} disabled={deleteDisabled} onClick={() => {
                          if (groupOccurrenceNeedsDeleteConfirmation(occurrence) && !window.confirm('Delete this occurrence?')) return;
                          deleteGroupOccurrence(group.id, occurrence.id);
                        }} className="review-button review-button-quiet ml-1 px-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-50">Delete</button>
                      </td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          ) : occurrences.map((occurrence) => (
            <div key={occurrence.id} className="border-t border-[color:var(--workspace-border)] px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]">
              <button type="button" onClick={() => openGroupOccurrence(group.id, occurrence.id)} aria-label={`Open ${group.name} occurrence ${group.occurrences.indexOf(occurrence) + 1}`} className="min-w-0 text-left text-xs text-[var(--workspace-text)]">Open occurrence {group.occurrences.indexOf(occurrence) + 1}</button>
            </div>
          ))}
        </section>
        );
      })}
    </div>
  );
}
