'use client';

import { memo } from 'react';
import type { CanonicalGroupComponent } from '@/types/canonical';
import { useDocumentStore } from '@/store/useDocumentStore';
import { groupComponentLabel, groupComponentMutationBlockReason } from '@/lib/fieldGroups';
import { cn, confidenceLevel } from '@/lib/utils';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import { routeGroupKeyDown } from '@/lib/groupKeyboard';
import { isUiPathReadOnly } from '@/lib/uipath/readOnly';

interface FieldGroupComponentItemProps {
  component: CanonicalGroupComponent;
  isActive: boolean;
  hasWarning: boolean;
  controlName?: string;
}

/** Renders one editable, reviewable leaf in a focused field-group occurrence. */
const FieldGroupComponentItem = memo(function FieldGroupComponentItem({
  component,
  isActive,
  hasWarning,
  controlName: providedControlName,
}: FieldGroupComponentItemProps) {
  const setActiveGroupComponent = useDocumentStore((state) => state.setActiveGroupComponent);
  const draft = useDocumentStore((state) => state.groupComponentDrafts[component.id]);
  const setGroupComponentDraft = useDocumentStore((state) => state.setGroupComponentDraft);
  const clearGroupComponentDraft = useDocumentStore((state) => state.clearGroupComponentDraft);
  const markGroupComponentMissing = useDocumentStore((state) => state.markGroupComponentMissing);
  const restoreGroupComponentOriginal = useDocumentStore((state) => state.restoreGroupComponentOriginal);
  const applyTokenSelectionToActiveTarget = useDocumentStore((state) => state.applyTokenSelectionToActiveTarget);
  const verifyGroupComponent = useDocumentStore((state) => state.verifyGroupComponent);
  const verifyGroupOccurrence = useDocumentStore((state) => state.verifyGroupOccurrence);
  const advanceToNextReviewTarget = useDocumentStore((state) => state.advanceToNextReviewTarget);
  const advanceToPrevReviewTarget = useDocumentStore((state) => state.advanceToPrevReviewTarget);
  const clearTokenSelection = useDocumentStore((state) => state.clearTokenSelection);
  const exitGroupContext = useDocumentStore((state) => state.exitGroupContext);
  const occurrenceId = useDocumentStore((state) => state.groupContext.at(-1)?.occurrenceId ?? null);
  const hasTokenSelection = useDocumentStore((state) => state.tokenSelection.tokenIds.length > 0);
  const hasGroupContext = useDocumentStore((state) => state.groupContext.length > 0);
  const groupControlName = useDocumentStore((state) =>
    state.document ? groupComponentLabel(state.document, component.id) ?? component.name : component.name
  );
  const mutationBlockReason = useDocumentStore((state) =>
    state.document ? groupComponentMutationBlockReason(state.document, component.id) : 'Group component is unavailable'
  );
  const thresholds = useReviewPreferencesStore((state) => state.confidenceThresholds);
  const confidence = confidenceLevel(component.confidence, thresholds);
  const status = component.verified
    ? 'Confirmed'
    : component.isMissing
      ? 'Missing'
      : confidence === 'high'
        ? 'Unconfirmed'
        : 'Needs review';
  const inputId = `panel-group-component-input-${component.id}`;
  const statusId = `panel-group-component-status-${component.id}`;
  const warningId = `panel-group-component-warning-${component.id}`;
  const controlName = providedControlName ?? groupControlName;
  const canonicalValue = component.value ?? '';
  const readOnly = isUiPathReadOnly();
  const mutationDisabled = readOnly || mutationBlockReason !== null;
  const mutationDisabledReason = readOnly ? 'Document is read-only' : mutationBlockReason ?? '';
  const displayedValue = mutationDisabled ? canonicalValue : draft ?? canonicalValue;

  return (
    <div
      className={cn(
        'border-b border-[color:var(--workspace-border)] px-[var(--workspace-row-px)] py-[var(--workspace-row-py)]',
        isActive && 'bg-[var(--workspace-hover-strong)]'
      )}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveGroupComponent(component.id)}
          className="min-w-0 flex-1 truncate text-left text-xs font-medium text-[var(--workspace-text)]"
        >
          {component.name}
        </button>
        {hasWarning && <span id={warningId} className="review-tone-warning rounded border px-1 text-[10px]">Warning</span>}
        <span id={statusId} className="text-[10px] text-[var(--workspace-text-muted)]">{status}</span>
        <button
          type="button"
          title={mutationDisabled ? mutationDisabledReason : `Verify ${controlName}`}
          aria-label={`Verify ${controlName}`}
          disabled={mutationDisabled}
          onClick={() => verifyGroupComponent(component.id)}
          className="review-button review-button-quiet px-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Verify
        </button>
      </div>
      <div className="mt-1 flex gap-1.5">
        <label htmlFor={inputId} className="sr-only">{controlName}</label>
        <input
          id={inputId}
          type="text"
          value={displayedValue}
          placeholder={component.isMissing ? '(missing)' : ''}
          readOnly={mutationDisabled}
          title={mutationDisabled ? mutationDisabledReason : undefined}
          onFocus={() => setActiveGroupComponent(component.id)}
          onChange={(event) => {
            if (mutationDisabled) return;
            const nextValue = event.currentTarget.value;
            setGroupComponentDraft(component.id, nextValue);
          }}
          onKeyDown={(event) => {
            routeGroupKeyDown(event, {
              componentId: component.id,
              occurrenceId,
              hasTokenSelection,
              hasGroupContext,
            }, {
              verifyComponent: (componentId) => {
                if (!mutationDisabled) verifyGroupComponent(componentId);
              },
              verifyOccurrence: (occurrenceId) => {
                if (!mutationDisabled) verifyGroupOccurrence(occurrenceId);
              },
              next: advanceToNextReviewTarget,
              previous: advanceToPrevReviewTarget,
              clearTokenSelection,
              exit: exitGroupContext,
              markMissing: (advance) => {
                if (!mutationDisabled) {
                  clearGroupComponentDraft(component.id);
                  markGroupComponentMissing(component.id);
                }
                if (advance) advanceToNextReviewTarget();
              },
              restore: () => {
                if (!mutationDisabled) restoreGroupComponentOriginal(component.id);
              },
                applyAttribution: () => !mutationDisabled && applyTokenSelectionToActiveTarget(),
            });
          }}
          aria-describedby={[statusId, hasWarning ? warningId : null].filter(Boolean).join(' ')}
          className="review-input min-w-0 flex-1 px-2 font-mono text-xs"
        />
        <button
          type="button"
          title={mutationDisabled ? mutationDisabledReason : `Mark ${controlName} missing`}
          aria-label={`Mark ${controlName} missing`}
          disabled={mutationDisabled}
          onClick={() => {
            clearGroupComponentDraft(component.id);
            markGroupComponentMissing(component.id);
          }}
          className="review-button review-button-quiet px-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Missing
        </button>
        <button
          type="button"
          title={mutationDisabled ? mutationDisabledReason : `Restore ${controlName} to its original state`}
          aria-label={`Restore ${controlName} to its original state`}
          disabled={mutationDisabled || !component.originalGroupState}
          onClick={() => {
            const original = component.originalGroupState;
            if (!original) return;
            restoreGroupComponentOriginal(component.id);
          }}
          className="review-button review-button-quiet px-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Restore
        </button>
        <button
          type="button"
          title={mutationDisabled ? mutationDisabledReason : `Apply selected tokens to ${controlName}`}
          aria-label={`Apply selected tokens to ${controlName}`}
          disabled={mutationDisabled || !hasTokenSelection}
          onClick={() => {
            setActiveGroupComponent(component.id);
            applyTokenSelectionToActiveTarget();
          }}
          className="review-button review-button-quiet px-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Apply selected tokens
        </button>
      </div>
      {component.bboxes.length === 0 && (
        <button
          type="button"
          title={mutationDisabled ? mutationDisabledReason : `Attribute ${controlName} from document`}
          aria-label={`Attribute ${controlName} from document`}
          disabled={mutationDisabled}
          onClick={() => setActiveGroupComponent(component.id)}
          className="mt-1 text-[10px] text-[var(--workspace-accent-strong)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Attribute from document
        </button>
      )}
    </div>
  );
});

export default FieldGroupComponentItem;
