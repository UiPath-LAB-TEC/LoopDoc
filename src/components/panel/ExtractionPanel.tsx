'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { CheckCheck, ShieldCheck } from 'lucide-react';
import type { CanonicalField, CanonicalFieldGroup } from '@/types/canonical';
import { useDocumentStore } from '@/store/useDocumentStore';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import { allGroupComponents, canMutateGroupComponent, isFieldGroupVisible, isGroupComponentReviewTarget } from '@/lib/fieldGroups';
import { cn, confidenceLevel } from '@/lib/utils';
import FieldItem from './FieldItem';
import BusinessRulesPanel from './BusinessRulesPanel';
import FieldGroupList from './FieldGroupList';
import FieldGroupEditor from './FieldGroupEditor';
import IndexingPanel from './IndexingPanel';

const FIELD_PANEL_MIN_HEIGHT = 220;
const BUSINESS_RULES_PANEL_MIN_HEIGHT = 160;
const BUSINESS_RULES_PANEL_MAX_HEIGHT = 620;
const BUSINESS_RULES_RESIZE_HANDLE_HEIGHT = 6;
const RESIZE_STEP = 24;
const EMPTY_FIELD_GROUPS: CanonicalFieldGroup[] = [];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Returns true when a field has a reviewer-visible value. */
function fieldHasReviewValue(field: CanonicalField): boolean {
  return Boolean(
    field.value?.trim() ||
      field.displayValue?.trim() ||
      field.values.some((value) => value.value?.trim() || value.displayValue?.trim())
  );
}

/** Orders unreferenced fields so values needing attribution come before missing fields. */
function compareUnreferencedFieldPriority(a: CanonicalField, b: CanonicalField): number {
  if (fieldHasReviewValue(a) && !fieldHasReviewValue(b)) return -1;
  if (!fieldHasReviewValue(a) && fieldHasReviewValue(b)) return 1;
  return 0;
}

/** Returns fields sorted by document position, then by no-reference review priority. */
function sortFieldsSpatially(fields: CanonicalField[]): CanonicalField[] {
  return [...fields].sort((a, b) => {
    const aBbox = a.bboxes[0];
    const bBbox = b.bboxes[0];
    if (!aBbox && !bBbox) return compareUnreferencedFieldPriority(a, b);
    if (!aBbox) return 1;
    if (!bBbox) return -1;
    if (aBbox.page !== bBbox.page) return aBbox.page - bBbox.page;
    if (aBbox.y !== bBbox.y) return aBbox.y - bBbox.y;
    return aBbox.x - bBbox.x;
  });
}

export default function ExtractionPanel() {
  const document = useDocumentStore((s) => s.document);
  const documentTypeName = useDocumentStore((s) => s.document?.documentTypeName ?? null);
  const fields = useDocumentStore((s) => s.document?.fields ?? null);
  const indexingEnabled = useDocumentStore((s) => s.document?.indexing !== undefined);
  const fieldGroups = useDocumentStore((s) => s.document?.fieldGroups ?? EMPTY_FIELD_GROUPS);
  const activeFieldId = useDocumentStore((s) => s.activeFieldId);
  const groupContext = useDocumentStore((s) => s.groupContext);
  const showOnlyLowConfidence = useDocumentStore((s) => s.showOnlyLowConfidence);
  const setShowOnlyLowConfidence = useDocumentStore((s) => s.setShowOnlyLowConfidence);
  const vendorName = useDocumentStore((s) => s.vendorName);
  const thresholds = useReviewPreferencesStore((s) => s.confidenceThresholds);
  const businessRulesPanelHeight = useReviewPreferencesStore((s) => s.businessRulesPanelHeight);
  const setBusinessRulesPanelHeight = useReviewPreferencesStore((s) => s.setBusinessRulesPanelHeight);
  const spatialQueueOrder = useReviewPreferencesStore((s) => s.spatialQueueOrder);
  const bodyRef = useRef<HTMLDivElement>(null);
  const businessRulesPanelRef = useRef<HTMLElement>(null);
  const resizeState = useRef<{
    startY: number;
    startHeight: number;
    parentHeight: number;
  } | null>(null);
  const [bodyHeight, setBodyHeight] = useState(0);

  const maxBusinessRulesPanelHeight =
    bodyHeight > 0
      ? Math.max(
          BUSINESS_RULES_PANEL_MIN_HEIGHT,
          Math.min(
            BUSINESS_RULES_PANEL_MAX_HEIGHT,
            bodyHeight - FIELD_PANEL_MIN_HEIGHT - BUSINESS_RULES_RESIZE_HANDLE_HEIGHT
          )
        )
      : BUSINESS_RULES_PANEL_MAX_HEIGHT;
  const clampedBusinessRulesPanelHeight = clamp(
    businessRulesPanelHeight,
    BUSINESS_RULES_PANEL_MIN_HEIGHT,
    maxBusinessRulesPanelHeight
  );

  const visibleFields = useMemo(() => {
    if (!fields) return [];
    const base = showOnlyLowConfidence
      ? fields.filter(
          (f) => !f.verified && (f.isMissing || confidenceLevel(f.confidence, thresholds) !== 'high')
        )
      : fields;
    return spatialQueueOrder ? sortFieldsSpatially(base) : base;
  }, [fields, showOnlyLowConfidence, thresholds, spatialQueueOrder]);

  const visibleFieldGroups = useMemo(
    () => fieldGroups.filter((group) => isFieldGroupVisible(group, {
      lowConfidenceOnly: showOnlyLowConfidence,
      thresholds,
    })),
    [fieldGroups, showOnlyLowConfidence, thresholds]
  );

  const stats = useMemo(() => {
    if (!fields || !document) return null;
    const groupComponents = allGroupComponents(document).filter((component) =>
      canMutateGroupComponent(document, component.id)
    );
    const total = fields.length + groupComponents.length;
    const allComponents = [...fields, ...groupComponents];
    const autoVerified = allComponents.filter((f) => f.verified && f.autoVerifiedByBusinessRule).length;
    const humanVerified = allComponents.filter((f) => f.verified && !f.autoVerifiedByBusinessRule).length;
    const needsReview = fields.filter(
      (f) => !f.verified && (f.isMissing || confidenceLevel(f.confidence, thresholds) !== 'high')
    ).length + groupComponents.filter(
      (component) =>
        isGroupComponentReviewTarget(component, { lowConfidenceOnly: true, thresholds })
    ).length;
    return { total, autoVerified, humanVerified, needsReview };
  }, [document, fields, thresholds]);
  const progressSegments = useMemo(() => {
    if (!stats || stats.total === 0) return [];

    const reviewedCount = stats.humanVerified + stats.autoVerified;
    const remainingCount = Math.max(0, stats.total - reviewedCount - stats.needsReview);

    return [
      { key: 'human', count: stats.humanVerified, className: 'bg-[var(--workspace-success-text)]' },
      { key: 'auto', count: stats.autoVerified, className: 'bg-[var(--workspace-accent-strong)]' },
      { key: 'review', count: stats.needsReview, className: 'bg-[var(--workspace-warning-text)]' },
      { key: 'other', count: remainingCount, className: 'bg-[var(--workspace-border)]' },
    ].filter((segment) => segment.count > 0);
  }, [stats]);

  const startBusinessRulesResize = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      const panel = businessRulesPanelRef.current;
      const parentHeight =
        bodyRef.current?.getBoundingClientRect().height ?? window.innerHeight;

      resizeState.current = {
        startY: e.clientY,
        startHeight: panel?.getBoundingClientRect().height ?? clampedBusinessRulesPanelHeight,
        parentHeight,
      };
      window.document.body.style.cursor = 'row-resize';
      window.document.body.style.userSelect = 'none';
    },
    [clampedBusinessRulesPanelHeight]
  );

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;

    const updateBodyHeight = () => {
      setBodyHeight(body.getBoundingClientRect().height);
    };

    updateBodyHeight();
    const observer = new ResizeObserver(updateBodyHeight);
    observer.observe(body);
    window.addEventListener('resize', updateBodyHeight);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateBodyHeight);
    };
  }, []);

  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!resizeState.current) return;

      const { startY, startHeight, parentHeight } = resizeState.current;
      const maxHeight = Math.max(
        BUSINESS_RULES_PANEL_MIN_HEIGHT,
        Math.min(
          BUSINESS_RULES_PANEL_MAX_HEIGHT,
          parentHeight - FIELD_PANEL_MIN_HEIGHT - BUSINESS_RULES_RESIZE_HANDLE_HEIGHT
        )
      );
      const nextHeight = clamp(
        startHeight + startY - e.clientY,
        BUSINESS_RULES_PANEL_MIN_HEIGHT,
        maxHeight
      );
      setBusinessRulesPanelHeight(nextHeight);
    }

    function onUp() {
      if (!resizeState.current) return;
      resizeState.current = null;
      window.document.body.style.cursor = '';
      window.document.body.style.userSelect = '';
    }

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);

    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      onUp();
    };
  }, [setBusinessRulesPanelHeight]);

  if (!fields) {
    return (
      <div className="review-surface flex h-full items-center justify-center text-sm text-[var(--workspace-text-muted)]">
        No document loaded
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[var(--workspace-radius-lg)] border border-[color:var(--workspace-border)] bg-[var(--workspace-panel)] text-[var(--workspace-text)] shadow-[var(--workspace-shadow)]">
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-[color:var(--workspace-border)] px-[var(--workspace-panel-px)] py-[var(--workspace-panel-py)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2.5">
              <h2 className="truncate text-xs font-medium text-[var(--workspace-text)]">
                Field validation
              </h2>
              <span className="truncate text-xs text-[var(--workspace-text-dim)]">
                {documentTypeName}
              </span>
            </div>
            {vendorName && (
              <div className="mt-0.5 truncate text-[11px] text-[var(--workspace-text-dim)]">{vendorName}</div>
            )}
          </div>
          <button
            onClick={() => setShowOnlyLowConfidence(!showOnlyLowConfidence)}
            title={showOnlyLowConfidence ? 'Show all fields' : 'Show only needs-review'}
            aria-pressed={showOnlyLowConfidence}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
              showOnlyLowConfidence
                ? 'border-[color:var(--workspace-accent-border)] bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-strong)]'
                : 'border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] text-[var(--workspace-text-secondary)] hover:border-[color:var(--workspace-accent-border)] hover:text-[var(--workspace-text)]',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-1.5 w-1.5 shrink-0 rounded-full',
                stats && stats.needsReview > 0
                  ? 'bg-[var(--workspace-warning-text)]'
                  : 'bg-[var(--workspace-text-dim)]',
              )}
            />
            <span className="tabular-nums">
              {stats?.needsReview ?? 0}
            </span>
            <span className="text-[var(--workspace-text-muted)]">
              {showOnlyLowConfidence ? 'showing' : 'to review'}
            </span>
          </button>
        </div>
        {stats && (
          <>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-[var(--workspace-text-secondary)]">{stats.total} total</span>
              <span className="text-[var(--workspace-success-text)]">{stats.humanVerified} human verified</span>
              <span className="inline-flex items-center gap-1 text-[var(--workspace-accent-strong)]">
                <ShieldCheck size={11} />
                {stats.autoVerified} rule auto-verified
              </span>
              {stats.needsReview > 0 && (
                <span className="text-[var(--workspace-warning-text)]">{stats.needsReview} needs review</span>
              )}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--workspace-panel-strong)]">
              <div className="flex h-full">
                {progressSegments.map((segment) => (
                  <div
                    key={segment.key}
                    className={segment.className}
                    style={{ width: `${(segment.count / stats.total) * 100}%` }}
                  />
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col">
        <section
          className="flex min-h-0 flex-1 flex-col"
          style={{ minHeight: `${FIELD_PANEL_MIN_HEIGHT}px` }}
        >
          {indexingEnabled && <IndexingPanel />}

          <div className="border-b border-[color:var(--workspace-border)] px-[var(--workspace-panel-px)] py-[calc(var(--workspace-panel-py)-3px)]">
            <span className="text-[10px] uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]">Fields</span>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            {groupContext.length > 0 && <FieldGroupEditor />}
            {groupContext.length === 0 && <div className="field-list review-scroll h-full overflow-y-auto">
               {visibleFields.length === 0 && visibleFieldGroups.length === 0 ? (
                <div className="flex h-32 flex-col items-center justify-center gap-2 text-xs text-[var(--workspace-text-muted)]">
                  <CheckCheck size={20} />
                  <span>All fields reviewed</span>
                </div>
              ) : (
                <>
                {visibleFields.map((field) => (
                  <FieldItem
                    key={field.id}
                    field={field}
                    isActive={field.id === activeFieldId}
                  />
                ))}
                 {visibleFieldGroups.length > 0 && (
                   <section>
                     <div className="border-y border-[color:var(--workspace-border)] px-[var(--workspace-panel-px)] py-[calc(var(--workspace-panel-py)-3px)]"><span className="text-[10px] uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]">Field groups</span></div>
                      <FieldGroupList groups={visibleFieldGroups} />
                   </section>
                 )}
                </>
              )}
            </div>}
          </div>
        </section>

        <div
          role="separator"
          aria-orientation="horizontal"
          aria-valuemin={BUSINESS_RULES_PANEL_MIN_HEIGHT}
          aria-valuemax={Math.round(maxBusinessRulesPanelHeight)}
          aria-valuenow={Math.round(clampedBusinessRulesPanelHeight)}
          tabIndex={0}
          title="Resize business rules pane"
          className="review-resize-handle h-2 shrink-0 cursor-row-resize focus:outline-none"
          onMouseDown={startBusinessRulesResize}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setBusinessRulesPanelHeight(clampedBusinessRulesPanelHeight + RESIZE_STEP);
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setBusinessRulesPanelHeight(clampedBusinessRulesPanelHeight - RESIZE_STEP);
            }
          }}
        />

        <section
          ref={businessRulesPanelRef}
          className="min-h-0 shrink-0"
          style={{
            height: `${clampedBusinessRulesPanelHeight}px`,
            minHeight: `${BUSINESS_RULES_PANEL_MIN_HEIGHT}px`,
          }}
        >
          <BusinessRulesPanel />
        </section>
      </div>
    </div>
  );
}
