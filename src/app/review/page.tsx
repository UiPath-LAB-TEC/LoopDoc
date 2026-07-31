'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, RotateCcw, Send, Check, ChevronLeft, ChevronRight, Clock, LayoutList, Settings } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { useQueueStore } from '@/store/useQueueStore';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import { useUiPathValidationStore } from '@/store/useUiPathValidationStore';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useActiveTimer } from '@/hooks/useActiveTimer';
import { cn, confidenceLevel } from '@/lib/utils';
import SettingsPanel from '@/components/settings/SettingsPanel';
import { isReviewableTableCell } from '@/lib/reviewProfile';
import { canMutateGroupComponent, findFieldGroup, findGroupComponent, findGroupOccurrence, groupComponentLabel, groupDescendantComponents, isGroupComponentReviewTarget } from '@/lib/fieldGroups';
import SplitPane from '@/components/layout/SplitPane';
import DocumentViewer from '@/components/viewer/DocumentViewer';
import ExtractionPanel from '@/components/panel/ExtractionPanel';
import TableGrid from '@/components/table/TableGrid';
import type { CanonicalDocument, CanonicalTable, CanonicalTableCell, ProjectionWarning } from '@/types/canonical';

function formatTime(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}h ${m}m`;
}

function activeTimerTone(activeSeconds: number, averageSeconds: number | null): string {
  if (averageSeconds === null || averageSeconds <= 0) {
    return 'review-timer-neutral';
  }

  const ratio = activeSeconds / averageSeconds;
  if (ratio <= 0.8) return 'review-timer-fast';
  if (ratio <= 1) return 'review-timer-on-track';
  return 'review-timer-slow';
}

/** Returns elapsed review seconds from a millisecond start timestamp. */
function elapsedReviewSeconds(reviewStartedAt: number): number {
  return Math.max(0, Math.round((Date.now() - reviewStartedAt) / 1000));
}

const TABLE_PANEL_MIN_HEIGHT = 180;
const TABLE_PANEL_MAX_HEIGHT = 620;
const MAIN_PANEL_MIN_HEIGHT = 260;

/** Options used by the review submit flow. */
interface SubmitReviewOptions {
  skipUnconfirmedGuard?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function tableFieldNeedsReview(cell: CanonicalTableCell): boolean {
  const thresholds = useReviewPreferencesStore.getState().confidenceThresholds;
  return !cell.verified && (cell.isMissing || confidenceLevel(cell.confidence, thresholds) !== 'high');
}

function tableReviewCells(document: NonNullable<ReturnType<typeof useDocumentStore.getState>['document']>, table: CanonicalTable) {
  return table.rows.flatMap((row) =>
    row.cells.filter((_, colIndex) => isReviewableTableCell(document, table.id, colIndex))
  );
}

function tableIsVerified(
  document: NonNullable<ReturnType<typeof useDocumentStore.getState>['document']>,
  table: CanonicalTable
): boolean {
  const cells = tableReviewCells(document, table);
  return cells.length > 0 && cells.every((cell) => cell.verified);
}

function tableNeedsReview(
  document: NonNullable<ReturnType<typeof useDocumentStore.getState>['document']>,
  table: CanonicalTable
): boolean {
  return tableReviewCells(document, table).some(tableFieldNeedsReview);
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Returns available group hierarchy context for a non-blocking projection warning. */
function projectionWarningContext(document: CanonicalDocument, warning: ProjectionWarning): string {
  const component = warning.componentId ? findGroupComponent(document, warning.componentId) : null;
  const occurrence = warning.occurrenceId ? findGroupOccurrence(document, warning.occurrenceId) : null;
  const group = warning.groupId
    ? findFieldGroup(document, warning.groupId)
    : occurrence
      ? findFieldGroup(document, occurrence.groupId)
      : null;
  const context: string[] = [];

  if (group) context.push(group.name);
  if (group && occurrence) context.push(`occurrence ${group.occurrences.indexOf(occurrence) + 1}`);
  if (component) context.push(groupComponentLabel(document, component.id) ?? component.name);
  return context.join(' · ') || 'Document';
}

export default function ReviewPage() {
  const router = useRouter();

  // Document store
  const document = useDocumentStore((s) => s.document);
  const activeFieldId = useDocumentStore((s) => s.activeFieldId);
  const vendorName = useDocumentStore((s) => s.vendorName);
  const reset = useDocumentStore((s) => s.reset);
  const exportCanonicalJson = useDocumentStore((s) => s.exportCanonicalJson);
  const buildValidatedOutput = useDocumentStore((s) => s.buildValidatedOutput);
  const confirmUnverifiedReviewTargets = useDocumentStore((s) => s.confirmUnverifiedReviewTargets);
  const setMedia = useDocumentStore((s) => s.setMedia);
  const clearMedia = useDocumentStore((s) => s.clearMedia);
  const viewerFieldsSplit = useReviewPreferencesStore((s) => s.viewerFieldsSplit);
  const validationPaneSide = useReviewPreferencesStore((s) => s.validationPaneSide);
  const tablePanelHeight = useReviewPreferencesStore((s) => s.tablePanelHeight);
  const thresholds = useReviewPreferencesStore((s) => s.confidenceThresholds);
  const colorMode = useReviewPreferencesStore((s) => s.colorMode);
  const density = useReviewPreferencesStore((s) => s.density);
  const setViewerFieldsSplit = useReviewPreferencesStore((s) => s.setViewerFieldsSplit);
  const setTablePanelHeight = useReviewPreferencesStore((s) => s.setTablePanelHeight);
  const uiPathMode = useUiPathValidationStore((s) => s.mode);
  const uiPathReviewStartedAt = useUiPathValidationStore((s) => s.reviewStartedAt);
  const uiPathReadOnly = useUiPathValidationStore((s) => s.readOnly);
  const uiPathSubmitting = useUiPathValidationStore((s) => s.submitting);
  const uiPathSubmitError = useUiPathValidationStore((s) => s.submitError);
  const ocrWarnings = useUiPathValidationStore((s) => s.ocrWarnings);
  const submitUiPathReview = useUiPathValidationStore((s) => s.submitUiPathReview);
  const resetUiPath = useUiPathValidationStore((s) => s.resetUiPath);
  const isUiPathMode = uiPathMode === 'uipath';

  // Queue store
  const tasks = useQueueStore((s) => s.tasks);
  const activeTaskId = useQueueStore((s) => s.activeTaskId);
  const setActiveTask = useQueueStore((s) => s.setActiveTask);
  const claimTask = useQueueStore((s) => s.claimTask);
  const saveTaskState = useQueueStore((s) => s.saveTaskState);
  const completeTask = useQueueStore((s) => s.completeTask);
  const nextPendingTaskId = useQueueStore((s) => s.nextPendingTaskId);
  const loadFromTaskState = useDocumentStore((s) => s.loadFromTaskState);

  const [submitted, setSubmitted] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAutoConfirmSubmit, setShowAutoConfirmSubmit] = useState(false);
  const [uiPathActiveSeconds, setUiPathActiveSeconds] = useState(0);
  const validationPaneOnLeft = validationPaneSide === 'left';
  const mainSplit = validationPaneOnLeft ? 1 - viewerFieldsSplit : viewerFieldsSplit;
  const handleMainSplitChange = useCallback(
    (nextSplit: number) => {
      setViewerFieldsSplit(validationPaneOnLeft ? 1 - nextSplit : nextSplit);
    },
    [setViewerFieldsSplit, validationPaneOnLeft]
  );
  const activeTask = isUiPathMode ? null : tasks.find((t) => t.id === activeTaskId) ?? null;
  const avgHandlingTime = useMemo(() => {
    const completed = tasks.filter((t) => t.status === 'completed' && t.activeSeconds > 0);
    if (completed.length === 0) return null;
    return completed.reduce((sum, task) => sum + task.activeSeconds, 0) / completed.length;
  }, [tasks]);
  const reviewSummary = useMemo(() => {
    if (!document) {
      return {
        reviewQueueTotal: 0,
        unconfirmedIndexCount: 0,
        unconfirmedFieldCount: 0,
        unconfirmedCellCount: 0,
        unconfirmedSubmitCount: 0,
        totalReviewable: 0,
        verifiedReviewableCount: 0,
      };
    }

    const groupComponents = (document.fieldGroups ?? [])
      .flatMap((group) => group.occurrences.flatMap(groupDescendantComponents))
      .filter((component) => canMutateGroupComponent(document, component.id));
    const reviewQueueFields = document.fields.filter(
      (field) => !field.verified && (field.isMissing || confidenceLevel(field.confidence, thresholds) !== 'high')
    );
    const reviewQueueGroupComponents = groupComponents.filter(
      (component) => isGroupComponentReviewTarget(component, { lowConfidenceOnly: true, thresholds })
    );
    const reviewQueueCells = document.tables.flatMap((table) =>
      table.rows.flatMap((row, rowIndex) =>
        row.cells
          .map((cell, colIndex) => ({ cell, tableId: table.id, rowIndex, colIndex }))
          .filter(
            ({ cell, colIndex }) =>
              isReviewableTableCell(document, table.id, colIndex) &&
              !cell.verified &&
              (cell.isMissing || confidenceLevel(cell.confidence, thresholds) !== 'high')
          )
      )
    );
    const indexEntries = document.indexing === undefined ? [] : document.indexing.entries;
    const unconfirmedIndexCount = indexEntries.filter((entry) => !entry.verified).length;
    const allReviewableFields = document.fields.filter(
      (field) => field.isMissing || confidenceLevel(field.confidence, thresholds) !== 'high'
    );
    const allReviewableCells = document.tables.flatMap((table) =>
      table.rows.flatMap((row) =>
        row.cells
          .map((cell, colIndex) => ({ cell, colIndex }))
          .filter(({ colIndex }) => isReviewableTableCell(document, table.id, colIndex))
      )
    );
    const allReviewableGroupComponents = groupComponents.filter(
      (component) => component.isMissing || confidenceLevel(component.confidence, thresholds) !== 'high'
    );
    const verifiedReviewableCount =
      indexEntries.filter((entry) => entry.verified).length +
      allReviewableFields.filter((field) => field.verified).length +
      allReviewableGroupComponents.filter((component) => component.verified).length +
      allReviewableCells.filter(({ cell }) => cell.verified).length;
    const unconfirmedFieldCount = document.fields.filter((field) => !field.verified).length;
    const unconfirmedCellCount = document.tables.reduce(
      (sum, table) =>
        sum + table.rows.reduce(
          (rowSum, row) => rowSum + row.cells.filter((cell) => !cell.verified).length,
          0
        ),
      0
    );
    return {
      reviewQueueTotal: unconfirmedIndexCount + reviewQueueFields.length + reviewQueueGroupComponents.length + reviewQueueCells.length,
      unconfirmedIndexCount,
      unconfirmedFieldCount,
      unconfirmedCellCount,
      unconfirmedSubmitCount: unconfirmedIndexCount + unconfirmedFieldCount + groupComponents.filter((component) => !component.verified).length + unconfirmedCellCount,
      totalReviewable: indexEntries.length + allReviewableFields.length + allReviewableGroupComponents.length + allReviewableCells.length,
      verifiedReviewableCount,
    };
  }, [document, thresholds]);

  useKeyboardShortcuts();
  const activeTimerRunning = useActiveTimer(isUiPathMode ? null : activeTaskId);

  // Redirect if no document loaded
  useEffect(() => {
    if (!document && !isUiPathMode) router.replace('/');
  }, [document, isUiPathMode, router]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !submitted) {
        e.preventDefault();
        submitReview();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitted]);

  useEffect(() => {
    if (!isUiPathMode || uiPathReviewStartedAt === null) {
      setUiPathActiveSeconds(0);
      return;
    }
    const reviewStartedAt = uiPathReviewStartedAt;

    function updateUiPathTimer() {
      setUiPathActiveSeconds(elapsedReviewSeconds(reviewStartedAt));
    }

    updateUiPathTimer();
    const intervalId = window.setInterval(updateUiPathTimer, 1000);
    return () => window.clearInterval(intervalId);
  }, [isUiPathMode, uiPathReviewStartedAt]);

  if (!document) return null;

  // Task context
  const reviewableTasks = isUiPathMode ? [] : tasks.filter((t) => t.status !== 'completed');
  const activeIndex = reviewableTasks.findIndex((t) => t.id === activeTaskId);
  const hasTables = document.tables.length > 0;
  const indexingEnabled = document.indexing !== undefined;
  const warnings = document.warnings ?? [];
  const {
    reviewQueueTotal,
    unconfirmedIndexCount,
    unconfirmedFieldCount,
    unconfirmedCellCount,
    unconfirmedSubmitCount,
    totalReviewable,
    verifiedReviewableCount,
  } = reviewSummary;
  const reviewProgressPosition = Math.min(verifiedReviewableCount + 1, totalReviewable);
  const reviewProgressPercent =
    totalReviewable === 0 ? 100 : Math.round((verifiedReviewableCount / totalReviewable) * 100);
  const showReviewTimer = Boolean(activeTask || (isUiPathMode && uiPathReviewStartedAt !== null));
  const reviewTimerSeconds = activeTask ? activeTask.activeSeconds : uiPathActiveSeconds;
  const reviewTimerAverageSeconds = activeTask ? avgHandlingTime : null;
  const reviewTimerRunning = activeTask
    ? activeTimerRunning
    : isUiPathMode && uiPathReviewStartedAt !== null && !submitted;
  const reviewTimerTitle = activeTask
    ? avgHandlingTime === null
      ? 'Active handling time'
      : `Active handling time vs ${formatTime(avgHandlingTime)} average`
    : 'Review duration';
  const reviewTimerMeta = activeTask
    ? `avg ${avgHandlingTime === null ? '—' : formatTime(avgHandlingTime)}`
    : 'elapsed';

  function switchToTask(task: typeof tasks[number]) {
    useDocumentStore.getState().commitAllGroupComponentDrafts();
    if (!task || task.status === 'completed') return;
    const currentDocument = useDocumentStore.getState().document;
    // Save current state before switching
    if (activeTaskId && currentDocument) saveTaskState(activeTaskId, currentDocument);
    if (!task.assignedTo) claimTask(task.id);
    setActiveTask(task.id, { resetActiveTime: task.status === 'pending' });
    if (task.documentState) loadFromTaskState(task.documentState);
    if (task.media) {
      setMedia(task.media.url, task.media.type);
    } else {
      clearMedia();
    }
  }

  function goToPrev() {
    if (activeIndex <= 0) return;
    switchToTask(reviewableTasks[activeIndex - 1]);
  }

  function goToNext() {
    if (activeIndex >= reviewableTasks.length - 1) return;
    switchToTask(reviewableTasks[activeIndex + 1]);
  }

  const handleExport = () => {
    useDocumentStore.getState().commitAllGroupComponentDrafts();
    const json = exportCanonicalJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${document.documentId}_reviewed.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  async function submitReview({ skipUnconfirmedGuard = false }: SubmitReviewOptions = {}) {
    useDocumentStore.getState().commitAllGroupComponentDrafts();
    if (submitted || uiPathSubmitting || uiPathReadOnly) return;
    const currentDocument = useDocumentStore.getState().document;
    const currentUnconfirmedSubmitCount = currentDocument
      ? (currentDocument.indexing === undefined ? [] : currentDocument.indexing.entries).filter((entry) => !entry.verified).length +
        currentDocument.fields.filter((field) => !field.verified).length +
        (currentDocument.fieldGroups ?? [])
          .flatMap((group) => group.occurrences.flatMap(groupDescendantComponents))
          .filter((component) => canMutateGroupComponent(currentDocument, component.id))
          .filter((component) => !component.verified).length +
        currentDocument.tables.reduce(
          (sum, table) => sum + table.rows.reduce(
            (rowSum, row) => rowSum + row.cells.filter((cell) => !cell.verified).length,
            0
          ),
          0
        )
      : 0;
    if (!skipUnconfirmedGuard && currentUnconfirmedSubmitCount > 0) {
      setShowAutoConfirmSubmit(true);
      return;
    }

    setSubmitted(true);

    if (isUiPathMode) {
      try {
        await submitUiPathReview();
      } catch {
        setSubmitted(false);
      }
      return;
    }

    // Save current state first
    if (activeTaskId && currentDocument) saveTaskState(activeTaskId, currentDocument);

    const output = JSON.parse(buildValidatedOutput());

    // Mark task complete
    if (activeTaskId) completeTask(activeTaskId, output);

    // Auto-advance to next pending task
    const nextId = nextPendingTaskId();
    if (nextId) {
      const next = tasks.find((t) => t.id === nextId);
      if (next) {
        if (!next.assignedTo) claimTask(nextId);
        setActiveTask(nextId, { resetActiveTime: true });
        if (next.documentState) loadFromTaskState(next.documentState);
        if (next.media) {
          setMedia(next.media.url, next.media.type);
        } else {
          clearMedia();
        }
        setSubmitted(false);
        return;
      }
    }

    // Queue exhausted — back to dashboard
    setSubmitted(false);
    reset();
    router.push('/');
  }

  async function handleAutoConfirmSubmit() {
    confirmUnverifiedReviewTargets();
    setShowAutoConfirmSubmit(false);
    await submitReview({ skipUnconfirmedGuard: true });
  }

  const handleBackToQueue = () => {
    useDocumentStore.getState().commitAllGroupComponentDrafts();
    if (isUiPathMode) return;
    const currentDocument = useDocumentStore.getState().document;
    if (activeTaskId && currentDocument) saveTaskState(activeTaskId, currentDocument);
    router.push('/');
  };

  const handleReset = () => {
    useDocumentStore.getState().commitAllGroupComponentDrafts();
    resetUiPath();
    reset();
    router.push('/');
  };

  return (
    <div
      className={`review-shell apollo-design ${colorMode} flex h-full flex-col`}
      data-color-mode={colorMode}
      data-density={density}
    >
      <header className="review-topbar flex shrink-0 items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
          <button
            onClick={handleBackToQueue}
            disabled={isUiPathMode}
            className="flex items-center gap-2.5 rounded-md px-1 py-1 text-left transition-colors hover:bg-[var(--workspace-topbar-button-hover-bg)] disabled:cursor-default disabled:hover:bg-transparent"
            title={isUiPathMode ? 'LoopDoc Validation' : 'Back to queue'}
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--workspace-brand)] text-[var(--workspace-brand-contrast)]">
              <LayoutList size={14} />
            </span>
            <span className="truncate text-[16px] font-semibold tracking-tight text-[var(--workspace-topbar-text)]">
              LoopDoc Validation
            </span>
          </button>

          {!isUiPathMode && <span className="review-topbar-dot" />}

          {!isUiPathMode && activeTask && reviewableTasks.length > 1 && (
            <div className="flex items-center gap-1.5 text-[16px] text-[var(--workspace-topbar-muted)]">
              <button
                onClick={goToPrev}
                disabled={activeIndex <= 0}
                className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--workspace-topbar-button-hover-bg)] disabled:opacity-35"
                title="Previous task"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="font-mono text-[15px] tabular-nums" title="Task position in queue">
                {activeIndex + 1} / {reviewableTasks.length}
              </span>
              <button
                onClick={goToNext}
                disabled={activeIndex >= reviewableTasks.length - 1}
                className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--workspace-topbar-button-hover-bg)] disabled:opacity-35"
                title="Next task"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}

          <span className="review-topbar-dot" />

          <div className="min-w-0 flex items-center gap-3 overflow-hidden">
            <span className="truncate font-mono text-[15px] font-semibold tabular-nums text-[var(--workspace-topbar-text)]">
              {document.documentId}
            </span>
            <span className="review-topbar-badge">{document.documentTypeName}</span>
            {vendorName && (
              <span className="truncate text-[14px] text-[var(--workspace-topbar-muted)]">
                {vendorName}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <div className="review-topbar-panel-box">
            <div className="min-w-0">
              <div className="font-mono text-[12px] font-semibold tracking-[0.02em] text-[var(--workspace-topbar-text)]">
                {reviewQueueTotal > 0
                  ? `Reviewing ${reviewProgressPosition} of ${totalReviewable}`
                  : 'All items reviewed'}
              </div>
            </div>
            <div className="review-topbar-meter-track">
              <div
                className="review-topbar-meter-fill"
                style={{ width: `${reviewProgressPercent}%` }}
              />
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[var(--workspace-topbar-muted)]">
              {reviewProgressPercent}%
            </span>
          </div>

          {showReviewTimer && (
            <div
              className={cn(
                'review-topbar-panel-box font-mono tabular-nums',
                activeTimerTone(reviewTimerSeconds, reviewTimerAverageSeconds)
              )}
              title={reviewTimerTitle}
            >
              <span className="flex items-center gap-2 text-[13px] font-semibold">
                <span className="h-2 w-2 rounded-full bg-current" aria-hidden="true" />
                {formatTime(reviewTimerSeconds)}
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full bg-current',
                    reviewTimerRunning ? 'animate-pulse opacity-90' : 'opacity-35'
                  )}
                  aria-hidden="true"
                />
              </span>
              <span className="text-[11px] text-current/75">
                {reviewTimerMeta}
              </span>
            </div>
          )}

          <button
            onClick={() => setShowSettings(true)}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[color:var(--workspace-topbar-button-border)] bg-[var(--workspace-topbar-button-bg)] text-[var(--workspace-topbar-muted)] transition-colors hover:border-[color:var(--workspace-topbar-button-hover-border)] hover:bg-[var(--workspace-topbar-button-hover-bg)] hover:text-[var(--workspace-topbar-text)]"
            title="Preferences"
          >
            <Settings size={14} />
          </button>
          <button
            onClick={() => submitReview()}
            disabled={submitted || uiPathSubmitting || uiPathReadOnly}
            className={cn('review-button review-button-primary h-10 px-4 text-[14px] font-semibold')}
            title={uiPathReadOnly ? 'This UiPath action is read-only' : 'Submit review'}
          >
            {submitted || uiPathSubmitting ? <Check size={14} /> : <Send size={14} />}
            {submitted || uiPathSubmitting ? 'Submitted' : 'Submit'}
          </button>
          {!isUiPathMode && !activeTaskId && (
            <button
              onClick={handleReset}
              className="flex h-9 items-center gap-2 rounded-md border border-[color:var(--workspace-topbar-button-border)] px-3 text-[13px] text-[var(--workspace-topbar-muted)] transition-colors hover:border-[color:var(--workspace-topbar-button-hover-border)] hover:bg-[var(--workspace-topbar-button-hover-bg)] hover:text-[var(--workspace-topbar-text)]"
            >
              <RotateCcw size={14} />
              New
            </button>
          )}
        </div>
      </header>

      {showSettings && (
        <SettingsPanel onClose={() => setShowSettings(false)} onExport={handleExport} />
      )}

      {showAutoConfirmSubmit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--workspace-overlay)] px-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="auto-confirm-submit-title"
            className="w-full max-w-md rounded-lg border border-[color:var(--workspace-border)] bg-[var(--workspace-panel)] p-5 shadow-[var(--workspace-shadow)]"
          >
            <div className="mb-4 flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[color:var(--workspace-warning-border)] bg-[var(--workspace-warning-soft)] text-[var(--workspace-warning-text)]">
                <AlertTriangle size={19} />
              </div>
              <div>
                <h2 id="auto-confirm-submit-title" className="text-base font-semibold text-[var(--workspace-text)]">
                  Do you want to auto-confirm items that aren't validated?
                </h2>
                <p className="mt-1 text-sm leading-5 text-[var(--workspace-text-muted)]">
                  LoopDoc Validation found {pluralize(unconfirmedSubmitCount, 'unconfirmed item')}. Choosing yes marks the
                  current {indexingEnabled ? 'index codes, fields, and table values' : 'fields and table values'} as validated and submits the review.
                </p>
              </div>
            </div>
            <div className="mb-5 grid grid-cols-2 gap-2 text-xs">
              {indexingEnabled && (
                <div className="rounded-md border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] px-3 py-2">
                  <div className="text-[var(--workspace-text-muted)]">Index codes</div>
                  <div className="mt-1 font-mono text-lg text-[var(--workspace-text)]">{unconfirmedIndexCount}</div>
                </div>
              )}
              <div className="rounded-md border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] px-3 py-2">
                <div className="text-[var(--workspace-text-muted)]">Fields</div>
                <div className="mt-1 font-mono text-lg text-[var(--workspace-text)]">{unconfirmedFieldCount}</div>
              </div>
              <div className="rounded-md border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] px-3 py-2">
                <div className="text-[var(--workspace-text-muted)]">Table cells</div>
                <div className="mt-1 font-mono text-lg text-[var(--workspace-text)]">{unconfirmedCellCount}</div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAutoConfirmSubmit(false)}
                className="review-button h-9 px-3 text-[13px] font-medium"
              >
                Review more
              </button>
              <button
                type="button"
                onClick={handleAutoConfirmSubmit}
                className="review-button review-button-primary h-9 px-3 text-[13px] font-semibold"
              >
                Yes, auto-confirm and submit
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2.5 pb-2.5 pt-2.5">
        {uiPathSubmitError && (
          <div className="mb-2 rounded-md border border-[color:var(--workspace-danger-border)] bg-[var(--workspace-danger-soft)] px-3 py-2 text-xs text-[var(--workspace-danger-text)]">
            {uiPathSubmitError}
          </div>
        )}
        {isUiPathMode && ocrWarnings.length > 0 && (
          <div
            role="status"
            aria-label={`${ocrWarnings.length} non-blocking OCR warning${ocrWarnings.length !== 1 ? 's' : ''}`}
            className="mb-2 rounded-md border border-[color:var(--workspace-warning-border)] bg-[var(--workspace-warning-soft)] px-3 py-2 text-xs text-[var(--workspace-warning-text)]"
          >
            <div className="mb-1 font-medium">
              {ocrWarnings.length} OCR warning{ocrWarnings.length !== 1 ? 's' : ''} — source review and submission remain available
            </div>
            <ul className="review-scroll max-h-20 space-y-0.5 overflow-y-auto" aria-label="OCR warning details">
              {ocrWarnings.map((warning, index) => (
                <li key={`${warning}-${index}`}>{warning}</li>
              ))}
            </ul>
          </div>
        )}
        {warnings.length > 0 && (
          <div
            role="status"
            aria-label={`${warnings.length} non-blocking projection warning${warnings.length !== 1 ? 's' : ''}`}
            className="mb-2 rounded-md border border-[color:var(--workspace-warning-border)] bg-[var(--workspace-warning-soft)] px-3 py-2 text-xs text-[var(--workspace-warning-text)]"
          >
            <div className="mb-1 font-medium">
              {warnings.length} projection warning{warnings.length !== 1 ? 's' : ''} — review and submission remain available
            </div>
            <ul className="review-scroll max-h-20 space-y-0.5 overflow-y-auto" aria-label="Projection warning details">
              {warnings.map((warning) => {
                const context = projectionWarningContext(document, warning);
                return <li key={warning.id} title={`${context}: ${warning.message}`}>{context}: {warning.message}</li>;
              })}
            </ul>
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-hidden">
          <SplitPane
            left={validationPaneOnLeft ? <ExtractionPanel /> : <DocumentViewer />}
            right={validationPaneOnLeft ? <DocumentViewer /> : <ExtractionPanel />}
            split={mainSplit}
            onSplitChange={handleMainSplitChange}
            defaultSplit={validationPaneOnLeft ? 0.42 : 0.58}
            minLeft={validationPaneOnLeft ? 280 : 300}
            minRight={validationPaneOnLeft ? 300 : 280}
          />
        </div>
        {hasTables && (
          <TableValidationPanel
            canonicalDocument={document}
            tables={document.tables}
            height={tablePanelHeight}
            onHeightChange={setTablePanelHeight}
          />
        )}
      </div>
    </div>
  );
}

function TableValidationPanel({
  canonicalDocument,
  tables,
  height,
  onHeightChange,
}: {
  canonicalDocument: NonNullable<ReturnType<typeof useDocumentStore.getState>['document']>;
  tables: CanonicalTable[];
  height: number;
  onHeightChange: (height: number) => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const dragState = useRef<{
    startY: number;
    startHeight: number;
    parentHeight: number;
  } | null>(null);
  const tableFields = tables.flatMap((table) => tableReviewCells(canonicalDocument, table));
  const tableStats = {
    total: tables.length,
    complete: tables.filter((table) => tableIsVerified(canonicalDocument, table)).length,
    flagged: tables.filter((table) => tableNeedsReview(canonicalDocument, table)).length,
  };
  const cellStats = {
    total: tableFields.length,
    autoVerified: tableFields.filter((cell) => cell.verified && cell.autoVerifiedByBusinessRule).length,
    humanVerified: tableFields.filter((cell) => cell.verified && !cell.autoVerifiedByBusinessRule).length,
    flagged: tableFields.filter(tableFieldNeedsReview).length,
  };
  const rowCount = tables.reduce((count, table) => count + table.rows.length, 0);
  const clampedHeight = clamp(height, TABLE_PANEL_MIN_HEIGHT, TABLE_PANEL_MAX_HEIGHT);

  const startResize = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      const panel = panelRef.current;
      const parentHeight = panel?.parentElement?.getBoundingClientRect().height ?? window.innerHeight;
      dragState.current = {
        startY: e.clientY,
        startHeight: panel?.getBoundingClientRect().height ?? clampedHeight,
        parentHeight,
      };
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';
    },
    [clampedHeight]
  );

  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!dragState.current) return;
      const { startY, startHeight, parentHeight } = dragState.current;
      const maxHeight = Math.max(
        TABLE_PANEL_MIN_HEIGHT,
        Math.min(TABLE_PANEL_MAX_HEIGHT, parentHeight - MAIN_PANEL_MIN_HEIGHT)
      );
      const nextHeight = clamp(startHeight + startY - e.clientY, TABLE_PANEL_MIN_HEIGHT, maxHeight);
      onHeightChange(nextHeight);
    }

    function onUp() {
      if (!dragState.current) return;
      dragState.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [onHeightChange]);

  return (
    <>
      <div
        role="separator"
        aria-orientation="horizontal"
        tabIndex={0}
        title="Resize table validation pane"
        className="review-resize-handle h-2 shrink-0 cursor-row-resize focus:outline-none"
        onMouseDown={startResize}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onHeightChange(clampedHeight + 24);
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            onHeightChange(clampedHeight - 24);
          }
        }}
      />
      <section
        ref={panelRef}
        className="review-surface flex shrink-0 min-h-[180px] max-h-[620px] flex-col overflow-hidden"
        style={{ height: `${clampedHeight}px` }}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[color:var(--workspace-border)] px-[var(--workspace-panel-px)] py-[var(--workspace-panel-py)]">
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            <span className="text-xs font-medium text-[var(--workspace-text)]">Table validation</span>
            <span className="text-xs text-[var(--workspace-text-dim)]">
              {tables.length > 1 ? 'Across all tables' : 'Current table set'}
            </span>
            <div className="flex items-center gap-2 text-xs text-[var(--workspace-text-muted)]">
              <span className="text-[var(--workspace-text-dim)]">Tables:</span>
              <span>{tableStats.total} total</span>
              <span className="text-[var(--workspace-success-text)]">{tableStats.complete} complete</span>
              {tableStats.flagged > 0 && (
                <span className="text-[var(--workspace-warning-text)]">{tableStats.flagged} with review items</span>
              )}
            </div>
            <span className="text-xs text-[var(--workspace-border-strong)]">|</span>
            <div className="flex items-center gap-2 text-xs text-[var(--workspace-text-muted)]">
              <span className="text-[var(--workspace-text-dim)]">Table cells:</span>
              <span>{cellStats.total} total</span>
              <span className="text-[var(--workspace-success-text)]">{cellStats.humanVerified} human verified</span>
              <span className="text-[var(--workspace-accent-strong)]">{cellStats.autoVerified} rule auto-verified</span>
              {cellStats.flagged > 0 && (
                <span className="text-[var(--workspace-warning-text)]">{cellStats.flagged} needs review</span>
              )}
            </div>
          </div>
          <span className="shrink-0 text-xs font-mono tabular-nums text-[var(--workspace-text-muted)]">
            {pluralize(rowCount, 'row')}
          </span>
        </div>
        <div className="review-scroll flex-1 min-h-0 overflow-auto">
          {tables.map((table) => (
            <TableGrid
              key={table.id}
              table={table}
              className="mb-0 border-b border-[color:var(--workspace-border)] last:border-b-0"
            />
          ))}
        </div>
      </section>
    </>
  );
}
