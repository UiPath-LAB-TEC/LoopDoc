'use client';

import { useEffect } from 'react';
import { AlertTriangle, Check, ShieldCheck, X } from 'lucide-react';
import type {
  BusinessRuleRelatedTarget,
  BusinessRuleResult,
  CanonicalDocument,
} from '@/types/canonical';
import { useDocumentStore } from '@/store/useDocumentStore';
import { businessRuleNeedsReview } from '@/lib/businessRules';
import { cn } from '@/lib/utils';

function statusClasses(rule: BusinessRuleResult): {
  card: string;
  badge: string;
  icon: string;
  statusText: string;
} {
  if (rule.status === 'failed') {
    return {
      card: 'review-tone-danger',
      badge: 'review-tone-danger',
      icon: 'text-[var(--workspace-danger-text)]',
      statusText: 'Failed',
    };
  }

  if (rule.status === 'blocked') {
    return {
      card: 'review-tone-warning',
      badge: 'review-tone-warning',
      icon: 'text-[var(--workspace-warning-text)]',
      statusText: 'Blocked',
    };
  }

  return {
    card: 'review-tone-success',
    badge: 'review-tone-success',
    icon: 'text-[var(--workspace-success-text)]',
    statusText: 'Passed',
  };
}

function StatusIcon({ rule }: { rule: BusinessRuleResult }) {
  if (rule.status === 'passed') return <Check size={13} />;
  if (rule.status === 'failed') return <X size={13} />;
  return <AlertTriangle size={13} />;
}

function targetKey(target: BusinessRuleRelatedTarget): string {
  if (target.kind === 'field') return `field:${target.fieldId}`;
  if (target.kind === 'cell') return `cell:${target.tableId}:${target.rowIndex}:${target.colIndex}`;
  return `table:${target.tableId}`;
}

interface TargetChip {
  key: string;
  label: string;
  title: string;
  targets: BusinessRuleRelatedTarget[];
}

interface TargetChipProgress {
  total: number;
  validated: number;
  complete: boolean;
}

function targetDisplayLabel(target: BusinessRuleRelatedTarget): string {
  return target.label ?? target.role ?? target.kind;
}

function targetGroupKey(target: BusinessRuleRelatedTarget): string | null {
  if (target.kind !== 'cell' || !target.role) return null;
  return `cell-group:${target.tableId}:${target.role}`;
}

function uniqueRowCount(targets: BusinessRuleRelatedTarget[]): number {
  const rowIndexes = new Set(
    targets.flatMap((target) => (target.kind === 'cell' ? [target.rowIndex] : []))
  );
  return rowIndexes.size;
}

function targetChips(rule: BusinessRuleResult): TargetChip[] {
  const groups = new Map<string, BusinessRuleRelatedTarget[]>();

  rule.relatedTargets.forEach((target) => {
    const groupKey = targetGroupKey(target) ?? targetKey(target);
    groups.set(groupKey, [...(groups.get(groupKey) ?? []), target]);
  });

  return Array.from(groups.entries()).map(([key, targets]) => {
    const firstTarget = targets[0];
    const rowCount = uniqueRowCount(targets);
    const isSummedGroup = rowCount > 1 && firstTarget.kind === 'cell' && Boolean(firstTarget.role);
    const baseLabel = firstTarget.role ?? targetDisplayLabel(firstTarget);
    const label = isSummedGroup ? `${baseLabel} (${rowCount} rows)` : targetDisplayLabel(firstTarget);

    return {
      key,
      label,
      title: isSummedGroup ? `Review ${rowCount} rows included in ${baseLabel}` : label,
      targets,
    };
  });
}

function sortedCellTargets(targets: BusinessRuleRelatedTarget[]): Extract<BusinessRuleRelatedTarget, { kind: 'cell' }>[] {
  return targets
    .filter((target): target is Extract<BusinessRuleRelatedTarget, { kind: 'cell' }> => target.kind === 'cell')
    .sort((a, b) => a.rowIndex - b.rowIndex || a.colIndex - b.colIndex);
}

function actionableTargets(
  targets: BusinessRuleRelatedTarget[]
): Array<Extract<BusinessRuleRelatedTarget, { kind: 'field' | 'cell' }>> {
  const seen = new Set<string>();
  return targets.filter(
    (target): target is Extract<BusinessRuleRelatedTarget, { kind: 'field' | 'cell' }> => {
      if (target.kind !== 'field' && target.kind !== 'cell') return false;

      const key = targetKey(target);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }
  );
}

function targetIsHumanValidated(document: CanonicalDocument, target: BusinessRuleRelatedTarget): boolean {
  if (target.kind === 'field') {
    const field = document.fields.find((item) => item.id === target.fieldId);
    return Boolean(field?.verified && !field.autoVerifiedByBusinessRule);
  }

  if (target.kind === 'cell') {
    const cell = document.tables
      .find((table) => table.id === target.tableId)
      ?.rows[target.rowIndex]?.cells[target.colIndex];
    return Boolean(cell?.verified && !cell.autoVerifiedByBusinessRule);
  }

  return false;
}

function chipProgress(document: CanonicalDocument | null, chip: TargetChip): TargetChipProgress {
  if (!document) return { total: 0, validated: 0, complete: false };

  const targets = actionableTargets(chip.targets);
  const validated = targets.filter((target) => targetIsHumanValidated(document, target)).length;

  return {
    total: targets.length,
    validated,
    complete: targets.length > 0 && validated === targets.length,
  };
}

function chipContainsTarget(chip: TargetChip, targetKeyToMatch: string | null): boolean {
  return Boolean(targetKeyToMatch && chip.targets.some((target) => targetKey(target) === targetKeyToMatch));
}

function visibleTargetChips(chips: TargetChip[], activeTargetKey: string | null): TargetChip[] {
  const firstChips = chips.slice(0, 4);
  if (!activeTargetKey || firstChips.some((chip) => chipContainsTarget(chip, activeTargetKey))) {
    return firstChips;
  }

  const activeChip = chips.find((chip) => chipContainsTarget(chip, activeTargetKey));
  if (!activeChip) return firstChips;

  return [...firstChips.slice(0, 3), activeChip];
}

function targetChipClasses(isActive: boolean, progress: TargetChipProgress): string {
  if (progress.complete) {
    return cn(
      'review-tone-success hover:brightness-105',
      isActive && 'shadow-[var(--workspace-focus-ring)]'
    );
  }

  if (isActive) {
    return 'review-tone-accent shadow-[var(--workspace-focus-ring)]';
  }

  if (progress.validated > 0) {
    return 'review-tone-accent hover:brightness-105';
  }

  return 'border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] text-[var(--workspace-text-dim)] hover:border-[color:var(--workspace-accent-border)] hover:text-[var(--workspace-accent-strong)]';
}

function sortRules(a: BusinessRuleResult, b: BusinessRuleResult): number {
  const statusOrder = { failed: 0, blocked: 1, passed: 2 };
  const reviewOrderA = businessRuleNeedsReview(a) ? 0 : 1;
  const reviewOrderB = businessRuleNeedsReview(b) ? 0 : 1;
  return (
    reviewOrderA - reviewOrderB ||
    statusOrder[a.status] - statusOrder[b.status] ||
    a.label.localeCompare(b.label)
  );
}

export default function BusinessRulesPanel() {
  const document = useDocumentStore((s) => s.document);
  const activeRuleId = useDocumentStore((s) => s.activeRuleId);
  const activeBusinessRuleValidation = useDocumentStore((s) => s.activeBusinessRuleValidation);
  const setActiveRule = useDocumentStore((s) => s.setActiveRule);
  const setActiveBusinessRuleTarget = useDocumentStore((s) => s.setActiveBusinessRuleTarget);

  const rules = [...(document?.businessRules ?? [])].sort(sortRules);
  const stats = {
    total: rules.length,
    passed: rules.filter((rule) => rule.status === 'passed').length,
    failed: rules.filter((rule) => rule.status === 'failed').length,
    blocked: rules.filter((rule) => rule.status === 'blocked').length,
    needsReview: rules.filter(businessRuleNeedsReview).length,
  };
  const activeTargetKey = activeBusinessRuleValidation?.targetKey ?? null;

  useEffect(() => {
    if (!activeBusinessRuleValidation) return;

    window.requestAnimationFrame(() => {
      window.document
        .querySelector('[data-active-business-rule-target="true"]')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, [activeBusinessRuleValidation]);

  function selectChip(ruleId: string, chip: TargetChip) {
    if (chip.targets.length === 1) {
      setActiveBusinessRuleTarget(ruleId, chip.targets[0]);
      return;
    }

    const firstCellTarget = sortedCellTargets(chip.targets)[0];
    if (!firstCellTarget) {
      setActiveBusinessRuleTarget(ruleId, chip.targets[0]);
      return;
    }

    setActiveBusinessRuleTarget(ruleId, firstCellTarget);
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--workspace-panel)]">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--workspace-border)] px-[var(--workspace-panel-px)] py-[calc(var(--workspace-panel-py)-1px)]">
        <div className="flex min-w-0 items-center gap-2">
          <ShieldCheck size={13} className="shrink-0 text-[var(--workspace-text-muted)]" />
          <span className="truncate text-xs text-[var(--workspace-text)]">Business rules</span>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums">
          <span className="text-[var(--workspace-text-muted)]">{stats.total} total</span>
          {stats.failed > 0 && <span className="text-[var(--workspace-danger-text)]">{stats.failed} failed</span>}
          {stats.blocked > 0 && <span className="text-[var(--workspace-warning-text)]">{stats.blocked} blocked</span>}
          {stats.passed > 0 && (
            <span className={cn('flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]', 'review-tone-success')}>
              <ShieldCheck size={10} />
              {stats.passed}
            </span>
          )}
        </div>
      </div>

      <div className="review-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {rules.length === 0 ? (
          <div className="flex h-24 items-center justify-center text-xs text-[var(--workspace-text-dim)]">
            No business rules
          </div>
        ) : (
          <div className="space-y-2">
            {rules.map((rule) => {
              const classes = statusClasses(rule);
              const isActive =
                activeRuleId === rule.id || activeBusinessRuleValidation?.ruleId === rule.id;
              const needsReview = businessRuleNeedsReview(rule);
              const chips = targetChips(rule);
              const visibleChips = visibleTargetChips(
                chips,
                activeBusinessRuleValidation?.ruleId === rule.id ? activeTargetKey : null
              );
              const hiddenChipCount = chips.filter(
                (chip) => !visibleChips.some((visibleChip) => visibleChip.key === chip.key)
              ).length;

              return (
                <div
                  key={rule.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveRule(rule.id)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    setActiveRule(rule.id);
                  }}
                  className={cn(
                    'block w-full cursor-pointer rounded-md border px-2 py-2 text-left transition-colors',
                    classes.card,
                    isActive && 'shadow-[var(--workspace-focus-ring)]',
                    !isActive && 'hover:bg-[var(--workspace-hover)]'
                  )}
                >
                  <div className="mb-1 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className={cn('shrink-0', classes.icon)}>
                          <StatusIcon rule={rule} />
                        </span>
                        <span className="truncate text-xs font-medium text-[var(--workspace-text)]">
                          {rule.label}
                        </span>
                      </div>
                      <div className="mt-0.5 max-h-8 overflow-hidden text-[11px] leading-4 text-[var(--workspace-text-muted)]">
                        {rule.message}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className={cn('flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]', classes.badge, classes.icon)}>
                        <ShieldCheck size={10} />
                        {classes.statusText}
                      </span>
                    </div>
                  </div>

                  {rule.formula && (
                    <div className="mb-1 truncate rounded border border-[color:var(--workspace-border)] bg-[var(--workspace-input-bg)] px-1.5 py-1 text-[11px] text-[var(--workspace-text-secondary)]">
                      {rule.formula}
                    </div>
                  )}

                  {(rule.expected || rule.actual || rule.delta) && rule.status !== 'passed' && (
                    <div className="mb-1 flex flex-wrap gap-x-2 gap-y-1 text-[11px] text-[var(--workspace-text-muted)]">
                      {rule.expected && <span>Expected {rule.expected}</span>}
                      {rule.actual && <span>Actual {rule.actual}</span>}
                      {rule.delta && <span>Delta {rule.delta}</span>}
                    </div>
                  )}

                  {visibleChips.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {visibleChips.map((chip) => (
                        (() => {
                          const progress = chipProgress(document, chip);
                          const isActiveChip =
                            activeBusinessRuleValidation?.ruleId === rule.id &&
                            chipContainsTarget(chip, activeTargetKey);
                          const progressLabel =
                            progress.total > 1
                              ? ` (${progress.validated}/${progress.total} validated)`
                              : '';

                          return (
                            <span
                              key={chip.key}
                              role="button"
                              tabIndex={0}
                              data-active-business-rule-target={isActiveChip ? 'true' : undefined}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                selectChip(rule.id, chip);
                              }}
                              onKeyDown={(e) => {
                                if (e.key !== 'Enter' && e.key !== ' ') return;
                                e.preventDefault();
                                e.stopPropagation();
                                selectChip(rule.id, chip);
                              }}
                              className={cn(
                                'max-w-[130px] cursor-pointer truncate rounded border px-1.5 py-0.5 text-[10px] transition-colors',
                                targetChipClasses(isActiveChip, progress)
                              )}
                              title={`${chip.title}${progressLabel}`}
                            >
                              {chip.label}
                            </span>
                          );
                        })()
                      ))}
                      {hiddenChipCount > 0 && (
                        <span className="rounded border border-[color:var(--workspace-border)] px-1.5 py-0.5 text-[10px] text-[var(--workspace-text-dim)]">
                          +{hiddenChipCount}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {stats.needsReview > 0 && (
        <div className="shrink-0 border-t border-[color:var(--workspace-border)] px-[var(--workspace-panel-px)] py-[calc(var(--workspace-panel-py)-2px)] text-[11px] text-[var(--workspace-danger-text)]">
          {stats.needsReview} rule{stats.needsReview !== 1 ? 's' : ''} need review
        </div>
      )}
    </div>
  );
}
