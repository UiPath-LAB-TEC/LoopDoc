import type {
  BusinessRuleRelatedTarget,
  BusinessRuleFieldContribution,
  BusinessRuleResult,
  BusinessRuleSeverity,
  BusinessRuleStatus,
  BusinessRuleTableContribution,
  CanonicalDocument,
  CanonicalField,
  CanonicalTableCell,
  NormalizedBBox,
} from '@/types/canonical';

export type BusinessRuleDraft = Omit<BusinessRuleResult, 'reviewed'>;

export interface BusinessRuleEvaluationContext {
  document: CanonicalDocument;
}

export interface BusinessRulePack {
  id: string;
  label: string;
  appliesTo(document: CanonicalDocument): boolean;
  evaluate(context: BusinessRuleEvaluationContext): BusinessRuleDraft[];
}

export interface BusinessRuleTableSummary extends BusinessRuleTableContribution {
  ruleId: string;
  ruleLabel: string;
  status: BusinessRuleStatus;
  severity: BusinessRuleSeverity;
  reviewed: boolean;
  formula?: string;
  message: string;
}

export interface BusinessRuleFieldSummary extends BusinessRuleFieldContribution {
  ruleId: string;
  ruleLabel: string;
  status: BusinessRuleStatus;
  severity: BusinessRuleSeverity;
  reviewed: boolean;
  formula?: string;
  message: string;
}

export function businessRuleNeedsReview(rule: BusinessRuleResult): boolean {
  return rule.status !== 'passed' && !rule.reviewed;
}

export function applyBusinessRuleAutoConfirmations(
  document: CanonicalDocument,
  enabled: boolean
): CanonicalDocument {
  const cleared = clearBusinessRuleAutoConfirmations(document);
  return enabled ? confirmPassedBusinessRuleTargets(cleared) : cleared;
}

export function clearBusinessRuleAutoConfirmations(document: CanonicalDocument): CanonicalDocument {
  let changed = false;

  const fields = document.fields.map((field) => {
    if (!field.autoVerifiedByBusinessRule) return field;
    changed = true;
    return clearAutoVerifiedField(field);
  });

  const tables = document.tables.map((table) => {
    let tableChanged = false;
    const rows = table.rows.map((row) => {
      let rowChanged = false;
      const cells = row.cells.map((cell) => {
        if (!cell.autoVerifiedByBusinessRule) return cell;
        rowChanged = true;
        tableChanged = true;
        changed = true;
        return clearAutoVerifiedCell(cell);
      });

      return rowChanged ? { ...row, cells } : row;
    });

    return tableChanged ? { ...table, rows } : table;
  });

  return changed ? { ...document, fields, tables } : document;
}

export function confirmPassedBusinessRuleTargets(document: CanonicalDocument): CanonicalDocument {
  const fieldRuleIds = new Map<string, string[]>();
  const cellRuleIds = new Map<string, string[]>();

  (document.businessRules ?? [])
    .filter((rule) => rule.status === 'passed')
    .forEach((rule) => {
      rule.relatedTargets.forEach((target) => {
        if (target.kind === 'field') {
          addRuleId(fieldRuleIds, target.fieldId, rule.id);
        }
        if (target.kind === 'cell') {
          addRuleId(cellRuleIds, tableCellKey(target.tableId, target.rowIndex, target.colIndex), rule.id);
        }
      });

      rule.fieldContributions?.forEach((contribution) => {
        addRuleId(fieldRuleIds, contribution.fieldId, rule.id);
      });
    });

  if (fieldRuleIds.size === 0 && cellRuleIds.size === 0) return document;

  return {
    ...document,
    fields: document.fields.map((field) => {
      const ruleIds = fieldRuleIds.get(field.id);
      if (!ruleIds || field.verified) {
        return field;
      }

      return {
        ...field,
        verified: true,
        autoVerifiedByBusinessRule: true,
        autoVerifiedRuleIds: ruleIds,
        values: field.values.map((value) => ({ ...value, verified: true })),
      };
    }),
    tables: document.tables.map((table) => ({
      ...table,
      rows: table.rows.map((row, rowIndex) => ({
        ...row,
        cells: row.cells.map((cell, colIndex) => {
          const ruleIds = cellRuleIds.get(tableCellKey(table.id, rowIndex, colIndex));
          if (!ruleIds || cell.verified) {
            return cell;
          }

          return {
            ...cell,
            verified: true,
            autoVerifiedByBusinessRule: true,
            autoVerifiedRuleIds: ruleIds,
          };
        }),
      })),
    })),
  };
}

export function evaluateBusinessRules(
  document: CanonicalDocument,
  packs: BusinessRulePack[]
): BusinessRuleResult[] {
  const previousRules = document.businessRules ?? [];
  const sourceDocument = { ...document, businessRules: undefined };

  return packs
    .filter((pack) => pack.appliesTo(sourceDocument))
    .flatMap((pack) => pack.evaluate({ document: sourceDocument }))
    .map((rule) => ({
      ...rule,
      reviewed: ruleReviewState(rule, previousRules),
    }));
}

export function businessRuleTableSummaries(
  document: CanonicalDocument,
  tableId: string
): BusinessRuleTableSummary[] {
  return (document.businessRules ?? []).flatMap((rule) =>
    (rule.tableContributions ?? [])
      .filter((summary) => summary.tableId === tableId)
      .map((summary) => ({
        ...summary,
        ruleId: rule.id,
        ruleLabel: rule.label,
        status: rule.status,
        severity: rule.severity,
        reviewed: rule.reviewed,
        formula: rule.formula,
        message: summary.message ?? rule.message,
      }))
  );
}

export function businessRuleFieldSummaries(
  document: CanonicalDocument,
  fieldId: string
): BusinessRuleFieldSummary[] {
  return (document.businessRules ?? []).flatMap((rule) =>
    (rule.fieldContributions ?? [])
      .filter((summary) => summary.fieldId === fieldId)
      .map((summary) => ({
        ...summary,
        ruleId: rule.id,
        ruleLabel: rule.label,
        status: rule.status,
        severity: rule.severity,
        reviewed: rule.reviewed,
        formula: rule.formula,
        message: summary.message ?? rule.message,
      }))
  );
}

export function businessRuleTargetBboxes(
  document: CanonicalDocument,
  target: BusinessRuleRelatedTarget
): NormalizedBBox[] {
  if (target.kind === 'field') {
    return document.fields.find((field) => field.id === target.fieldId)?.bboxes ?? [];
  }

  if (target.kind === 'cell') {
    return (
      document.tables
        .find((table) => table.id === target.tableId)
        ?.rows[target.rowIndex]?.cells[target.colIndex]?.bboxes ?? []
    );
  }

  const table = document.tables.find((item) => item.id === target.tableId);
  return table?.rows.flatMap((row) => row.cells.flatMap((cell) => cell.bboxes)) ?? [];
}

export function businessRuleBboxes(
  document: CanonicalDocument,
  rule: BusinessRuleResult,
  page?: number
): NormalizedBBox[] {
  const bboxes = rule.relatedTargets.flatMap((target) => businessRuleTargetBboxes(document, target));
  return typeof page === 'number' ? bboxes.filter((bbox) => bbox.page === page) : bboxes;
}

function ruleReviewState(
  rule: BusinessRuleDraft,
  previousRules: BusinessRuleResult[]
): boolean {
  if (rule.status === 'passed') return true;

  const previous = previousRules.find((item) => item.id === rule.id);
  if (!previous?.reviewed) return false;

  return (
    previous.status === rule.status &&
    previous.expected === rule.expected &&
    previous.actual === rule.actual &&
    previous.delta === rule.delta &&
    previous.formula === rule.formula
  );
}

function tableCellKey(tableId: string, rowIndex: number, colIndex: number): string {
  return `${tableId}:${rowIndex}:${colIndex}`;
}

function addRuleId(targets: Map<string, string[]>, key: string, ruleId: string): void {
  const ruleIds = targets.get(key) ?? [];
  if (!ruleIds.includes(ruleId)) {
    targets.set(key, [...ruleIds, ruleId]);
  }
}

function clearAutoVerifiedField(field: CanonicalField): CanonicalField {
  const next = { ...field };
  delete next.autoVerifiedByBusinessRule;
  delete next.autoVerifiedRuleIds;
  return {
    ...next,
    verified: false,
    values: next.values.map((value) => ({ ...value, verified: false })),
  };
}

function clearAutoVerifiedCell(cell: CanonicalTableCell): CanonicalTableCell {
  const next = { ...cell };
  delete next.autoVerifiedByBusinessRule;
  delete next.autoVerifiedRuleIds;
  return {
    ...next,
    verified: false,
  };
}
