import { ShieldCheck } from 'lucide-react';
import type {
  BusinessRuleResult,
  BusinessRuleStatus,
  CanonicalDocument,
  CanonicalField,
  CanonicalTableCell,
} from '@/types/canonical';
import { cn } from '@/lib/utils';

export interface BusinessRuleBadgeItem {
  id: string;
  label: string;
  status?: BusinessRuleStatus;
}

interface BusinessRuleBadgesProps {
  rules: BusinessRuleBadgeItem[];
  size?: number;
  className?: string;
}

const STATUS_ORDER: Record<BusinessRuleStatus, number> = {
  failed: 0,
  blocked: 1,
  passed: 2,
};

function badgeToneClass(status: BusinessRuleBadgeItem['status']): string {
  if (status === 'failed') return 'text-[var(--workspace-danger-text)]';
  if (status === 'blocked') return 'text-[var(--workspace-warning-text)]';
  if (status === 'passed') return 'text-[var(--workspace-accent-strong)]';
  return 'text-[var(--workspace-text-muted)]';
}

function sortBadges(a: BusinessRuleBadgeItem, b: BusinessRuleBadgeItem): number {
  const orderA = a.status ? STATUS_ORDER[a.status] : 3;
  const orderB = b.status ? STATUS_ORDER[b.status] : 3;
  return orderA - orderB || a.label.localeCompare(b.label);
}

function toBadge(rule: BusinessRuleResult): BusinessRuleBadgeItem {
  return {
    id: rule.id,
    label: rule.label,
    status: rule.status,
  };
}

function unknownBadge(ruleId: string): BusinessRuleBadgeItem {
  return {
    id: ruleId,
    label: `Business rule ${ruleId}`,
  };
}

function genericAutoVerifiedBadge(id: string): BusinessRuleBadgeItem {
  return {
    id,
    label: 'Business rule',
    status: 'passed',
  };
}

function addBadge(
  badges: BusinessRuleBadgeItem[],
  seenRuleIds: Set<string>,
  badge: BusinessRuleBadgeItem
): void {
  if (seenRuleIds.has(badge.id)) return;
  seenRuleIds.add(badge.id);
  badges.push(badge);
}

function fieldRuleIsAssociated(rule: BusinessRuleResult, fieldId: string): boolean {
  return (
    rule.relatedTargets.some((target) => target.kind === 'field' && target.fieldId === fieldId) ||
    rule.fieldContributions?.some((contribution) => contribution.fieldId === fieldId) ||
    false
  );
}

function ruleTargetsCell(
  rule: BusinessRuleResult,
  tableId: string,
  rowIndex: number,
  colIndex: number
): boolean {
  return rule.relatedTargets.some(
    (target) =>
      target.kind === 'cell' &&
      target.tableId === tableId &&
      target.rowIndex === rowIndex &&
      target.colIndex === colIndex
  );
}

function ruleTargetsRow(rule: BusinessRuleResult, tableId: string, rowIndex: number): boolean {
  return rule.relatedTargets.some(
    (target) => target.kind === 'cell' && target.tableId === tableId && target.rowIndex === rowIndex
  );
}

function uniqueRuleIds(ruleIds: readonly string[]): string[] {
  return Array.from(new Set(ruleIds));
}

function badgesForRuleIds(
  document: CanonicalDocument | null | undefined,
  ruleIds: readonly string[]
): BusinessRuleBadgeItem[] {
  const rules = document?.businessRules ?? [];
  const rulesById = new Map(rules.map((rule) => [rule.id, rule]));
  const badges: BusinessRuleBadgeItem[] = [];
  const seenRuleIds = new Set<string>();

  uniqueRuleIds(ruleIds).forEach((ruleId) => {
    const rule = rulesById.get(ruleId);
    addBadge(badges, seenRuleIds, rule ? toBadge(rule) : unknownBadge(ruleId));
  });

  return badges.sort(sortBadges);
}

export function businessRuleIdsForFieldId(
  document: CanonicalDocument | null | undefined,
  fieldId: string,
  autoVerifiedRuleIds?: readonly string[]
): string[] {
  const ruleIds = new Set(autoVerifiedRuleIds ?? []);

  (document?.businessRules ?? []).forEach((rule) => {
    if (fieldRuleIsAssociated(rule, fieldId)) {
      ruleIds.add(rule.id);
    }
  });

  return Array.from(ruleIds);
}

export function businessRuleIdsForRowTarget(
  document: CanonicalDocument | null | undefined,
  tableId: string,
  rowIndex: number
): string[] {
  return (document?.businessRules ?? [])
    .filter((rule) => ruleTargetsRow(rule, tableId, rowIndex))
    .map((rule) => rule.id);
}

export function businessRuleIdsForCellTarget(
  document: CanonicalDocument | null | undefined,
  tableId: string,
  rowIndex: number,
  colIndex: number,
  autoVerifiedRuleIds?: readonly string[]
): string[] {
  const rules = document?.businessRules ?? [];
  const ruleIds = new Set(autoVerifiedRuleIds ?? []);
  const hasDirectRule =
    ruleIds.size > 0 || rules.some((rule) => ruleTargetsCell(rule, tableId, rowIndex, colIndex));

  rules.forEach((rule) => {
    const isAssociated =
      ruleTargetsCell(rule, tableId, rowIndex, colIndex) ||
      (hasDirectRule && ruleTargetsRow(rule, tableId, rowIndex));

    if (isAssociated) {
      ruleIds.add(rule.id);
    }
  });

  return Array.from(ruleIds);
}

export function businessRuleBadgesForFieldId(
  document: CanonicalDocument | null | undefined,
  fieldId: string,
  autoVerifiedRuleIds?: readonly string[]
): BusinessRuleBadgeItem[] {
  return badgesForRuleIds(document, businessRuleIdsForFieldId(document, fieldId, autoVerifiedRuleIds));
}

export function businessRuleBadgesForField(
  document: CanonicalDocument | null | undefined,
  field: CanonicalField
): BusinessRuleBadgeItem[] {
  const badges = businessRuleBadgesForFieldId(document, field.id, field.autoVerifiedRuleIds);
  if (badges.length === 0 && field.autoVerifiedByBusinessRule) {
    return [genericAutoVerifiedBadge(`field:${field.id}:business-rule`)];
  }
  return badges;
}

export function businessRuleBadgesForCellTarget(
  document: CanonicalDocument | null | undefined,
  tableId: string,
  rowIndex: number,
  colIndex: number,
  autoVerifiedRuleIds?: readonly string[]
): BusinessRuleBadgeItem[] {
  return badgesForRuleIds(
    document,
    businessRuleIdsForCellTarget(document, tableId, rowIndex, colIndex, autoVerifiedRuleIds)
  );
}

export function businessRuleBadgesForCell(
  document: CanonicalDocument | null | undefined,
  cell: CanonicalTableCell,
  tableId: string,
  rowIndex: number,
  colIndex: number
): BusinessRuleBadgeItem[] {
  const badges = businessRuleBadgesForCellTarget(
    document,
    tableId,
    rowIndex,
    colIndex,
    cell.autoVerifiedRuleIds
  );
  if (badges.length === 0 && cell.autoVerifiedByBusinessRule) {
    return [genericAutoVerifiedBadge(`cell:${tableId}:${rowIndex}:${colIndex}:business-rule`)];
  }
  return badges;
}

export function BusinessRuleBadges({
  rules,
  size = 10,
  className,
}: BusinessRuleBadgesProps) {
  if (rules.length === 0) return null;

  return (
    <span
      className={cn('inline-flex shrink-0 items-center gap-0.5', className)}
      aria-label={rules.map((rule) => rule.label).join(', ')}
    >
      {rules.map((rule) => (
        <span
          key={rule.id}
          className={cn('inline-flex shrink-0 items-center', badgeToneClass(rule.status))}
          title={rule.label}
          aria-label={rule.label}
        >
          <ShieldCheck size={size} className="shrink-0" aria-hidden="true" />
        </span>
      ))}
    </span>
  );
}
