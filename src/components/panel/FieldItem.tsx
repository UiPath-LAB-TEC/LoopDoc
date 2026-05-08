'use client';

import { useRef, useEffect, KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import type { BusinessRuleRelatedTarget, CanonicalField } from '@/types/canonical';
import { useDocumentStore } from '@/store/useDocumentStore';
import { cn, confidenceLevel } from '@/lib/utils';
import { businessRuleFieldSummaries, type BusinessRuleFieldSummary } from '@/lib/businessRules';
import { fieldReviewReasons } from '@/lib/reviewReasons';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import {
  BusinessRuleBadges,
  businessRuleBadgesForField,
} from '@/components/businessRules/BusinessRuleBadges';
import FieldTypeBadge from '@/components/common/FieldTypeBadge';

interface FieldItemProps {
  field: CanonicalField;
  isActive: boolean;
}

function statusPresentation(field: CanonicalField, level: ReturnType<typeof confidenceLevel>) {
  if (field.verified) {
    return {
      rail: 'bg-[var(--workspace-success-text)]',
      label: field.autoVerifiedByBusinessRule ? 'ok' : 'confirmed',
      labelClass: 'text-[var(--workspace-success-text)]',
      metric: field.autoVerifiedByBusinessRule ? 'ok' : '✓',
      metricClass: 'text-[var(--workspace-success-text)]',
      rowBg: 'bg-[var(--workspace-hover)]',
    };
  }

  if (field.isMissing) {
    return {
      rail: 'bg-[var(--workspace-warning-text)]',
      label: 'Missing',
      labelClass: 'text-[var(--workspace-warning-text)]',
      metric: 'missing',
      metricClass: 'text-[var(--workspace-warning-text)]',
      rowBg: '',
    };
  }

  if (level === 'very-low') {
    return {
      rail: 'bg-[var(--workspace-danger-text)]',
      label: 'Very low confidence',
      labelClass: 'text-[var(--workspace-danger-text)]',
      metric: `${Math.round(field.confidence * 100)}%`,
      metricClass: 'text-[var(--workspace-danger-text)]',
      rowBg: '',
    };
  }

  if (level === 'low') {
    return {
      rail: 'bg-[var(--workspace-warning-text)]',
      label: 'Low confidence',
      labelClass: 'text-[var(--workspace-warning-text)]',
      metric: `${Math.round(field.confidence * 100)}%`,
      metricClass: 'text-[var(--workspace-warning-text)]',
      rowBg: '',
    };
  }

  return {
    rail: 'bg-[var(--workspace-accent)]',
    label: 'Unconfirmed',
    labelClass: 'text-[var(--workspace-accent-strong)]',
    metric: `${Math.round(field.confidence * 100)}%`,
    metricClass: 'text-[var(--workspace-success-text)]',
    rowBg: '',
  };
}

function ruleSummaryClasses(summary: BusinessRuleFieldSummary): {
  chip: string;
  status: string;
} {
  if (summary.status === 'failed') {
    return {
      chip: 'review-tone-danger hover:brightness-105',
      status: 'Failed',
    };
  }

  if (summary.status === 'blocked') {
    return {
      chip: 'review-tone-warning hover:brightness-105',
      status: 'Blocked',
    };
  }

  return {
    chip: 'review-tone-success hover:brightness-105',
    status: 'Passed',
  };
}

function contributionLabel(summary: BusinessRuleFieldSummary): string {
  return summary.amount ? `${summary.role}: ${summary.amount}` : `${summary.role}: not parsed`;
}

function fieldRuleTarget(
  document: ReturnType<typeof useDocumentStore.getState>['document'],
  field: CanonicalField,
  ruleId: string,
  summaries: BusinessRuleFieldSummary[]
): Extract<BusinessRuleRelatedTarget, { kind: 'field' }> | null {
  const relatedTarget = document?.businessRules
    ?.find((rule) => rule.id === ruleId)
    ?.relatedTargets.find(
      (target): target is Extract<BusinessRuleRelatedTarget, { kind: 'field' }> =>
        target.kind === 'field' && target.fieldId === field.id
    );
  if (relatedTarget) return relatedTarget;

  const summary = summaries.find((item) => item.ruleId === ruleId);
  return summary
    ? { kind: 'field', fieldId: field.id, label: field.name, role: summary.role }
    : null;
}

export default function FieldItem({ field, isActive }: FieldItemProps) {
  const setActiveField = useDocumentStore((s) => s.setActiveField);
  const activeRuleId = useDocumentStore((s) => s.activeRuleId);
  const setActiveBusinessRuleTarget = useDocumentStore((s) => s.setActiveBusinessRuleTarget);
  const verifyField = useDocumentStore((s) => s.verifyField);
  const updateFieldValue = useDocumentStore((s) => s.updateFieldValue);
  const advanceToNextField = useDocumentStore((s) => s.advanceToNextField);
  const advanceToNextReviewTarget = useDocumentStore((s) => s.advanceToNextReviewTarget);
  const activeBusinessRuleValidation = useDocumentStore((s) => s.activeBusinessRuleValidation);
  const document = useDocumentStore((s) => s.document);

  const inputRef = useRef<HTMLInputElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);

  // Scroll into view when activated
  useEffect(() => {
    if (isActive) {
      rowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      inputRef.current?.focus();
    }
  }, [isActive]);

  const thresholds = useReviewPreferencesStore((s) => s.confidenceThresholds);
  const level = confidenceLevel(field.confidence, thresholds);
  const reasons = fieldReviewReasons(field, document, field.id, thresholds);
  const ruleSummaries = document ? businessRuleFieldSummaries(document, field.id) : [];
  const ruleBadges = businessRuleBadgesForField(document, field);
  const activeScopedRuleId = activeBusinessRuleValidation?.ruleId ?? activeRuleId;
  const activeFieldRuleTarget = activeScopedRuleId
    ? fieldRuleTarget(document, field, activeScopedRuleId, ruleSummaries)
    : null;
  const status = statusPresentation(field, level);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      updateFieldValue(field.id, e.currentTarget.value);
      verifyField(field.id);
      if (activeBusinessRuleValidation) {
        advanceToNextReviewTarget();
      } else {
        advanceToNextField();
      }
    }
  };

  function handleFieldClick() {
    if (activeScopedRuleId && activeFieldRuleTarget) {
      setActiveBusinessRuleTarget(activeScopedRuleId, activeFieldRuleTarget);
      return;
    }

    setActiveField(field.id);
  }

  return (
    <div
      ref={rowRef}
      onClick={handleFieldClick}
      className={cn(
        'group relative cursor-pointer border-b border-[color:var(--workspace-border)] px-3 py-1.5 transition-colors',
        isActive ? 'bg-[var(--workspace-hover-strong)]' : status.rowBg,
        !isActive && 'hover:bg-[var(--workspace-hover)]'
      )}
    >
      <span className={cn('absolute inset-y-0 left-0 w-[3px]', status.rail)} aria-hidden="true" />

      <div className="flex min-w-0 items-center gap-1.5">
        <FieldTypeBadge type={field.type} />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--workspace-text)]">
          {field.name}
        </span>
        <span className={cn('shrink-0 text-[10px]', status.labelClass)}>
          {field.verified ? status.label : reasons[0]?.label ?? status.label}
        </span>
        <div className="ml-0.5 flex shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setActiveField(field.id);
              if (!field.verified && !field.isMissing && inputRef.current) {
                updateFieldValue(field.id, inputRef.current.value);
                verifyField(field.id);
                if (activeBusinessRuleValidation) {
                  advanceToNextReviewTarget();
                } else {
                  advanceToNextField();
                }
              }
            }}
            className={cn(
              'flex h-5 items-center justify-center rounded text-[var(--workspace-text-secondary)] transition-colors',
              ruleBadges.length > 1 ? 'min-w-[20px] px-0.5' : 'w-5',
              field.verified || field.isMissing
                ? 'opacity-85'
                : 'hover:bg-[var(--workspace-hover)] hover:text-[var(--workspace-success-text)]'
            )}
            title={
              ruleBadges.length > 0
                ? undefined
                : field.verified || field.isMissing
                ? 'Field status'
                : 'Verify field (Enter)'
            }
          >
            {ruleBadges.length > 0 ? (
              <BusinessRuleBadges rules={ruleBadges} size={12} />
            ) : (
              <Check size={12} />
            )}
          </button>
        </div>
      </div>

      {isActive ? (
        <input
          ref={inputRef}
          type="text"
          value={field.value ?? ''}
          onChange={(e) => updateFieldValue(field.id, e.currentTarget.value)}
          onBlur={(e) => updateFieldValue(field.id, e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={field.isMissing ? '(missing)' : ''}
          className={cn(
            'mt-1.5 h-8 w-full rounded-[6px] border border-[color:var(--workspace-accent)] bg-[var(--workspace-input-bg)] px-2.5 font-mono text-xs text-[var(--workspace-text)] outline-none transition-colors placeholder:text-[var(--workspace-text-dim)] focus:border-[color:var(--workspace-accent)]'
          )}
        />
      ) : (
        <div className="mt-0.5 flex min-w-0 items-center gap-1 px-0.5 font-mono text-xs leading-5">
          <span
            className={cn(
              'min-w-0 flex-1 truncate',
              field.isMissing ? 'italic text-[var(--workspace-text-muted)]' : 'text-[var(--workspace-text)]',
              field.verified && 'text-[var(--workspace-text-dim)] line-through'
            )}
          >
            {field.isMissing ? '(missing)' : field.value || '—'}
          </span>
          <BusinessRuleBadges rules={ruleBadges} size={10} />
        </div>
      )}

      {ruleSummaries.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {ruleSummaries.slice(0, 2).map((summary) => {
            const classes = ruleSummaryClasses(summary);
            return (
              <button
                key={`${summary.ruleId}:${summary.role}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveBusinessRuleTarget(summary.ruleId, {
                    kind: 'field',
                    fieldId: field.id,
                    label: field.name,
                    role: summary.role,
                  });
                }}
                title={summary.formula ?? summary.message}
                className={cn(
                  'max-w-[170px] truncate rounded-[7px] border px-2 py-0.5 text-[10px] transition-colors',
                  classes.chip,
                  (activeRuleId === summary.ruleId ||
                    activeBusinessRuleValidation?.ruleId === summary.ruleId) &&
                    'shadow-[var(--workspace-focus-ring)]'
                )}
              >
                <span>{contributionLabel(summary)}</span>
              </button>
            );
          })}
          {ruleSummaries.length > 2 && (
            <span className="rounded-[7px] border border-[color:var(--workspace-border)] px-2 py-0.5 text-[10px] text-[var(--workspace-text-muted)]">
              +{ruleSummaries.length - 2}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
