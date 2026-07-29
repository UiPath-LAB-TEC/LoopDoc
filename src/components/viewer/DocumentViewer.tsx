'use client';

import { useEffect, useRef, useCallback, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Crosshair, ImageOff, Keyboard, Maximize2, RotateCw, Rows2, ScanText, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import { useUiPathValidationStore } from '@/store/useUiPathValidationStore';
import type { NormalizedBBox } from '@/types/canonical';
import { focusBboxForPage, unionBboxes } from '@/lib/bboxes';
import { businessRuleBboxes } from '@/lib/businessRules';
import { findGroupComponent } from '@/lib/fieldGroups';
import { cn } from '@/lib/utils';
import BboxOverlay from './BboxOverlay';
import PdfPageCanvas from './PdfPageCanvas';
import TokenSelectionOverlay from './TokenSelectionOverlay';
import ValidationPopover from './ValidationPopover';
import RawOcrTextPage from './RawOcrTextPage';

const VIEWER_PADDING = 16;

const SHORTCUTS: { keys: string[]; description: string }[] = [
  { keys: ['Tab'], description: 'Next review target' },
  { keys: ['Shift', 'Tab'], description: 'Previous review target' },
  { keys: ['Enter'], description: 'Verify and advance' },
  { keys: ['Shift', 'Enter'], description: 'Verify row/group occurrence and advance' },
  { keys: ['Alt', 'L'], description: 'Link selected words' },
  { keys: ['Alt', 'Shift', 'M'], description: 'Mark missing and advance' },
  { keys: ['⌘Z'], description: 'Restore original value' },
  { keys: ['Ctrl', 'Enter'], description: 'Submit validation' },
  { keys: ['Shift', 'F'], description: 'Toggle low-confidence filter' },
  { keys: ['['], description: 'Previous page' },
  { keys: [']'], description: 'Next page' },
  { keys: ['Esc'], description: 'Back / close editor' },
];

function KeyboardLegend({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="relative w-80 rounded-[var(--workspace-radius-md)] border border-[color:var(--workspace-border)] bg-[var(--workspace-panel)] shadow-[var(--workspace-shadow)] text-xs">
        <div className="flex items-center justify-between border-b border-[color:var(--workspace-border)] px-3 py-2">
          <span className="font-medium text-[var(--workspace-text)]">Keyboard shortcuts</span>
          <button
            type="button"
            onClick={onClose}
            className="review-button review-icon-button"
            title="Close"
          >
            <X size={13} />
          </button>
        </div>
        <div className="p-3 space-y-1.5">
          {SHORTCUTS.map(({ keys, description }) => (
            <div key={description} className="flex items-center justify-between gap-3">
              <span className="text-[var(--workspace-text-secondary)]">{description}</span>
              <div className="flex shrink-0 items-center gap-1">
                {keys.map((k) => (
                  <kbd
                    key={k}
                    className="rounded border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--workspace-text)]"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
const FOCUS_MARGIN = 24;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
const MAX_VALIDATION_ZOOM = 2.25;
const ZOOM_STEP = 1.2;
const VALIDATION_ZOOM_MULTIPLIER = 1.7;
const TARGET_BBOX_HEIGHT_PX = 34;
const MISSING_VALUE_BBOX_SIZE = 0.012;

type ZoomMode = 'fit' | 'manual';

/** The transient presentation shown in the document viewer. */
type PresentationMode = 'source' | 'ocr';

interface ActiveCell {
  tableId: string;
  rowIndex: number;
  colIndex: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function fallbackActiveBbox(currentPage: number): NormalizedBBox {
  return {
    page: currentPage,
    x: 0.06,
    y: 0.06,
    w: MISSING_VALUE_BBOX_SIZE,
    h: MISSING_VALUE_BBOX_SIZE,
  };
}

/** Returns true when a regular field needs page-level search instead of bbox focus. */
function activeFieldNeedsSearchView(
  document: ReturnType<typeof useDocumentStore.getState>['document'],
  activeFieldId: string | null
): boolean {
  if (!document || !activeFieldId) return false;
  const field = document.fields.find((item) => item.id === activeFieldId);
  return Boolean(field && field.isMissing && field.bboxes.length === 0);
}

/** Returns true when an active group component needs page-level search instead of bbox focus. */
function activeGroupComponentNeedsSearchView(
  component: import('@/types/canonical').CanonicalGroupComponent | null
): boolean {
  return Boolean(component && component.isMissing && component.bboxes.length === 0);
}

function activeBbox(
  document: ReturnType<typeof useDocumentStore.getState>['document'],
  activeRuleId: string | null,
  activeFieldId: string | null,
  activeCell: ActiveCell | null,
  activeGroupComponent: import('@/types/canonical').CanonicalGroupComponent | null,
  currentPage: number
): NormalizedBBox | undefined {
  if (!document) return undefined;

  if (activeRuleId) {
    const rule = document.businessRules?.find((item) => item.id === activeRuleId);
    if (!rule) return undefined;
    const pageBboxes = businessRuleBboxes(document, rule, currentPage);
    return unionBboxes(pageBboxes) ?? businessRuleBboxes(document, rule)[0];
  }

  if (activeFieldId) {
    const field = document.fields.find((f) => f.id === activeFieldId);
    if (!field) return undefined;
    return (
      focusBboxForPage(field.bboxes, currentPage) ??
      field.bboxes[0] ??
      fallbackActiveBbox(currentPage)
    );
  }

  if (activeGroupComponent) {
    const component = activeGroupComponent;
    return focusBboxForPage(component.bboxes, currentPage) ?? component.bboxes[0] ?? fallbackActiveBbox(currentPage);
  }

  if (!activeCell) return undefined;

  const table = document.tables.find((item) => item.id === activeCell.tableId);
  const row = table?.rows[activeCell.rowIndex];
  const cell = row?.cells[activeCell.colIndex];

  if (!cell) return undefined;

  const rowBbox = row
    ? focusBboxForPage(row.cells.flatMap((rowCell) => rowCell.bboxes), currentPage)
    : null;
  return (
    focusBboxForPage(cell.bboxes, currentPage) ??
    cell.bboxes[0] ??
    rowBbox ??
    fallbackActiveBbox(currentPage)
  );
}

function validationZoomForBbox(
  bbox: NormalizedBBox,
  pageSize: { width: number; height: number },
  fitScale: number
): number {
  const bboxHeightAtScaleOne = Math.max(1, bbox.h * pageSize.height);
  const readableScale = TARGET_BBOX_HEIGHT_PX / bboxHeightAtScaleOne;
  return clamp(
    Math.max(readableScale, fitScale * VALIDATION_ZOOM_MULTIPLIER),
    fitScale,
    Math.min(MAX_ZOOM, MAX_VALIDATION_ZOOM)
  );
}

function scrollBboxIntoView(
  container: HTMLDivElement,
  pageEl: HTMLElement,
  bbox: NormalizedBBox,
  behavior: ScrollBehavior = 'smooth'
) {
  const left = pageEl.offsetLeft + bbox.x * pageEl.clientWidth;
  const top = pageEl.offsetTop + bbox.y * pageEl.clientHeight;
  const right = left + bbox.w * pageEl.clientWidth;
  const bottom = top + bbox.h * pageEl.clientHeight;

  const visibleLeft = container.scrollLeft + FOCUS_MARGIN;
  const visibleTop = container.scrollTop + FOCUS_MARGIN;
  const visibleRight = container.scrollLeft + container.clientWidth - FOCUS_MARGIN;
  const visibleBottom = container.scrollTop + container.clientHeight - FOCUS_MARGIN;

  const isVisible =
    left >= visibleLeft &&
    right <= visibleRight &&
    top >= visibleTop &&
    bottom <= visibleBottom;

  if (isVisible) return;

  let nextLeft = container.scrollLeft;
  let nextTop = container.scrollTop;

  if (left < visibleLeft) {
    nextLeft = left - FOCUS_MARGIN;
  } else if (right > visibleRight) {
    nextLeft = right - container.clientWidth + FOCUS_MARGIN;
  }

  if (top < visibleTop) {
    nextTop = top - FOCUS_MARGIN;
  } else if (bottom > visibleBottom) {
    nextTop = bottom - container.clientHeight + FOCUS_MARGIN;
  }

  container.scrollTo({
    left: clamp(nextLeft, 0, container.scrollWidth - container.clientWidth),
    top: clamp(nextTop, 0, container.scrollHeight - container.clientHeight),
    behavior,
  });
}

function scrollElementIntoView(
  container: HTMLDivElement,
  element: HTMLElement,
  behavior: ScrollBehavior = 'smooth'
) {
  const containerRect = container.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const left = container.scrollLeft + elementRect.left - containerRect.left;
  const top = container.scrollTop + elementRect.top - containerRect.top;
  const right = left + elementRect.width;
  const bottom = top + elementRect.height;

  const visibleLeft = container.scrollLeft + FOCUS_MARGIN;
  const visibleTop = container.scrollTop + FOCUS_MARGIN;
  const visibleRight = container.scrollLeft + container.clientWidth - FOCUS_MARGIN;
  const visibleBottom = container.scrollTop + container.clientHeight - FOCUS_MARGIN;

  const isVisible =
    left >= visibleLeft &&
    top >= visibleTop &&
    right <= visibleRight &&
    bottom <= visibleBottom;

  if (isVisible) return;

  let nextLeft = container.scrollLeft;
  let nextTop = container.scrollTop;

  if (elementRect.width + FOCUS_MARGIN * 2 > container.clientWidth) {
    nextLeft = left - FOCUS_MARGIN;
  } else if (left < visibleLeft) {
    nextLeft = left - FOCUS_MARGIN;
  } else if (right > visibleRight) {
    nextLeft = right - container.clientWidth + FOCUS_MARGIN;
  }

  if (elementRect.height + FOCUS_MARGIN * 2 > container.clientHeight) {
    nextTop = top - FOCUS_MARGIN;
  } else if (top < visibleTop) {
    nextTop = top - FOCUS_MARGIN;
  } else if (bottom > visibleBottom) {
    nextTop = bottom - container.clientHeight + FOCUS_MARGIN;
  }

  container.scrollTo({
    left: clamp(nextLeft, 0, container.scrollWidth - container.clientWidth),
    top: clamp(nextTop, 0, container.scrollHeight - container.clientHeight),
    behavior,
  });
}

export default function DocumentViewer() {
  const documentId = useDocumentStore((s) => s.document?.documentId);
  const fields = useDocumentStore((s) => s.document?.fields);
  const tables = useDocumentStore((s) => s.document?.tables);
  const businessRules = useDocumentStore((s) => s.document?.businessRules);
  const pageCount = useDocumentStore((s) => s.document?.pageCount ?? 1);
  const mediaUrl = useDocumentStore((s) => s.mediaUrl);
  const mediaType = useDocumentStore((s) => s.mediaType);
  const currentPage = useDocumentStore((s) => s.currentPage);
  const activeRuleId = useDocumentStore((s) => s.activeRuleId);
  const activeFieldId = useDocumentStore((s) => s.activeFieldId);
  const activeCell = useDocumentStore((s) => s.activeCell);
  const activeGroupComponentId = useDocumentStore((s) => s.activeGroupComponentId);
  const focusRequestId = useDocumentStore((s) => s.focusRequestId);
  const hasTokenSelection = useDocumentStore(
    (s) => s.tokenSelection.tokenIds.length > 0 || Boolean(s.tokenSelection.bbox)
  );
  const setCurrentPage = useDocumentStore((s) => s.setCurrentPage);
  const rawOcrPages = useUiPathValidationStore((s) => s.rawOcrPages);
  const document = useMemo(() =>
    documentId && fields && tables
      ? ({ documentId, fields, tables, businessRules } as ReturnType<typeof useDocumentStore.getState>['document'])
      : null,
  [businessRules, documentId, fields, tables]);

  const focusMode = useReviewPreferencesStore((s) => s.focusMode);
  const setFocusMode = useReviewPreferencesStore((s) => s.setFocusMode);
  const rowGroupPopupMode = useReviewPreferencesStore((s) => s.rowGroupPopupMode);
  const setRowGroupPopupMode = useReviewPreferencesStore((s) => s.setRowGroupPopupMode);
  const setValidationZoom = useReviewPreferencesStore((s) => s.setValidationZoom);

  const containerRef = useRef<HTMLDivElement>(null);
  const lastValidationZoomRequest = useRef<number | null>(null);
  const consumedFocusRequest = useRef<number | null>(null);
  const isFirstMediaLoad = useRef(true);
  const [pageSize, setPageSize] = useState<{ width: number; height: number } | null>(null);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [zoomMode, setZoomMode] = useState<ZoomMode>(
    () => useReviewPreferencesStore.getState().validationZoomMode
  );
  const [manualZoom, setManualZoom] = useState(
    () => useReviewPreferencesStore.getState().validationZoomScale
  );
  const [showLegend, setShowLegend] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [presentationMode, setPresentationMode] = useState<PresentationMode>('source');
  const rawOcrPage = rawOcrPages[currentPage];
  const isOcrMode = presentationMode === 'ocr';
  const hasRawOcrPage = rawOcrPages.some((page) => page.status === 'available');

  useEffect(() => {
    setPresentationMode('source');
  }, [documentId]);

  const fitScale = useMemo(() => {
    if (!pageSize || viewportSize.width === 0 || viewportSize.height === 0) return 1;
    const availableWidth = Math.max(1, viewportSize.width - VIEWER_PADDING * 2);
    const availableHeight = Math.max(1, viewportSize.height - VIEWER_PADDING * 2);
    return clamp(
      Math.min(availableWidth / pageSize.width, availableHeight / pageSize.height),
      MIN_ZOOM,
      MAX_ZOOM
    );
  }, [pageSize, viewportSize]);

  const zoomScale = zoomMode === 'fit' ? fitScale : manualZoom;
  const zoomPercent = Math.round(zoomScale * 100);
  const isRotationSwapped = rotation === 90 || rotation === 270;
  const scaledPageSize = pageSize
    ? {
        width: Math.max(1, Math.round(pageSize.width * zoomScale)),
        height: Math.max(1, Math.round(pageSize.height * zoomScale)),
      }
    : null;
  const rotatedPageSize = scaledPageSize && isRotationSwapped
    ? { width: scaledPageSize.height, height: scaledPageSize.width }
    : scaledPageSize;
  const mediaPageReady = Boolean(mediaUrl && pageSize && scaledPageSize && rotatedPageSize);

  const updatePageSize = useCallback((size: { width: number; height: number }) => {
    setPageSize((current) =>
      current?.width === size.width && current.height === size.height ? current : size
    );
  }, []);

  const setManualZoomFromCurrent = useCallback((scale: number) => {
    const clamped = clamp(scale, MIN_ZOOM, MAX_ZOOM);
    setManualZoom(clamped);
    setZoomMode('manual');
    setValidationZoom('manual', clamped);
  }, [setValidationZoom]);

  useEffect(() => {
    // Skip initial mount — zoom state was already initialized from persisted prefs.
    if (isFirstMediaLoad.current) {
      isFirstMediaLoad.current = false;
      return;
    }
    setPageSize(null);
    setZoomMode('fit');
    setValidationZoom('fit', 1);
    setRotation(0);
  }, [mediaType, mediaUrl, setValidationZoom]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      setViewportSize({
        width: container.clientWidth,
        height: container.clientHeight,
      });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (isOcrMode) {
      if (focusRequestId !== 0) {
        lastValidationZoomRequest.current = focusRequestId;
        consumedFocusRequest.current = focusRequestId;
      }
      return;
    }
    if (!focusMode) return;
    if (focusRequestId === 0 || lastValidationZoomRequest.current === focusRequestId) return;

    const sourceDocument = useDocumentStore.getState().document;
    const activeGroupComponent = activeGroupComponentId && sourceDocument
      ? findGroupComponent(sourceDocument, activeGroupComponentId)
      : null;
    const shouldUseMissingFieldSearchView = activeFieldNeedsSearchView(
      document,
      activeFieldId
    ) || activeGroupComponentNeedsSearchView(activeGroupComponent);
    if (shouldUseMissingFieldSearchView) {
      lastValidationZoomRequest.current = focusRequestId;
      setZoomMode('fit');
      setValidationZoom('fit', 1);
      return;
    }

    const bbox = activeBbox(
      document,
      activeRuleId,
      activeFieldId,
      activeCell,
      activeGroupComponent,
      currentPage
    );
    if (!bbox || !pageSize) return;

    lastValidationZoomRequest.current = focusRequestId;
    const newZoom = validationZoomForBbox(bbox, pageSize, fitScale);
    setManualZoom(newZoom);
    setZoomMode('manual');
    setValidationZoom('manual', newZoom);
  }, [
    activeCell,
    activeFieldId,
    activeGroupComponentId,
    activeRuleId,
    currentPage,
    document,
    fitScale,
    focusMode,
    focusRequestId,
    isOcrMode,
    pageSize,
    setValidationZoom,
  ]);

  // Focus engine: keep the active field or table cell visible in the source document.
  useEffect(() => {
    if (isOcrMode) {
      if (focusRequestId !== 0) consumedFocusRequest.current = focusRequestId;
      return;
    }
    if (consumedFocusRequest.current === focusRequestId) return;
    if (!focusMode || !document || !containerRef.current || (mediaUrl && !mediaPageReady)) return;

    const sourceDocument = useDocumentStore.getState().document;
    const activeGroupComponent = activeGroupComponentId && sourceDocument
      ? findGroupComponent(sourceDocument, activeGroupComponentId)
      : null;
    const bbox = activeBbox(
      document,
      activeRuleId,
      activeFieldId,
      activeCell,
      activeGroupComponent,
      currentPage
    );
    if (!bbox) return;

    if (bbox.page !== currentPage) {
      setCurrentPage(bbox.page);
      return;
    }

    const container = containerRef.current;
    const pageEl = container.querySelector('[data-document-page]') as HTMLElement | null;
    if (!pageEl) return;

    scrollBboxIntoView(container, pageEl, bbox, 'auto');

    let frameId: number | null = null;
    let secondFrameId: number | null = null;
    let timeoutId: number | null = null;

    const scrollPopoverIntoView = (behavior: ScrollBehavior = 'smooth') => {
      const popover = pageEl.querySelector('[data-validation-popover]') as HTMLElement | null;
      if (!popover) return;
      scrollElementIntoView(container, popover, behavior);
    };

    frameId = window.requestAnimationFrame(() => {
      secondFrameId = window.requestAnimationFrame(() => scrollPopoverIntoView('smooth'));
    });
    timeoutId = window.setTimeout(() => scrollPopoverIntoView('smooth'), 180);

    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      if (secondFrameId !== null) window.cancelAnimationFrame(secondFrameId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    };
  }, [
    activeFieldId,
    activeCell,
    activeGroupComponentId,
    activeRuleId,
    document,
    currentPage,
    focusMode,
    focusRequestId,
    isOcrMode,
    mediaPageReady,
    mediaUrl,
    setCurrentPage,
    zoomScale,
  ]);

  const showTokenTargetHint = hasTokenSelection && !activeFieldId && !activeCell && !activeGroupComponentId;
  const contentMinWidth = rotatedPageSize ? rotatedPageSize.width + VIEWER_PADDING * 2 : undefined;
  const contentMinHeight = rotatedPageSize ? rotatedPageSize.height + VIEWER_PADDING * 2 : undefined;

  return (
    <div className="review-surface flex h-full flex-col overflow-hidden">
      {showLegend && <KeyboardLegend onClose={() => setShowLegend(false)} />}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] px-[var(--workspace-panel-px)] py-[calc(var(--workspace-panel-py)-2px)] text-xs text-[var(--workspace-text-muted)]">
        <span className="font-medium text-[var(--workspace-text)]">Document viewer</span>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="review-button review-icon-button"
              onClick={() => setShowLegend(true)}
              title="Keyboard shortcuts"
            >
              <Keyboard size={13} />
            </button>
            <button
              type="button"
              className={cn('review-button review-icon-button', focusMode && 'review-button-active')}
              onClick={() => setFocusMode(!focusMode)}
              title={focusMode ? 'Focus mode on — click to disable auto-zoom' : 'Focus mode off — click to enable auto-zoom'}
              disabled={isOcrMode}
            >
              <Crosshair size={13} />
            </button>
            <button
              type="button"
              className={cn(
                'review-button gap-1 px-2 text-[11px]',
                rowGroupPopupMode === 'group'
                  ? 'review-button-active'
                  : rowGroupPopupMode === 'single'
                  ? 'text-[var(--workspace-text-secondary)]'
                  : 'text-[var(--workspace-text-dim)]'
              )}
              onClick={() => {
                const next = rowGroupPopupMode === 'group' ? 'single' : rowGroupPopupMode === 'single' ? 'all-off' : 'group';
                setRowGroupPopupMode(next);
              }}
              disabled={isOcrMode}
              title={
                rowGroupPopupMode === 'group'
                  ? 'Popup: row group — click for single cell'
                  : rowGroupPopupMode === 'single'
                  ? 'Popup: single cell — click to disable'
                  : 'Popup: off — click to enable row group'
              }
            >
              <Rows2 size={13} />
              <span className="text-[10px] leading-none">
                {rowGroupPopupMode === 'group' ? 'all' : rowGroupPopupMode === 'single' ? 'cell' : 'off'}
              </span>
            </button>
            <button
              type="button"
              className={cn('review-button review-icon-button', isOcrMode && 'review-button-active')}
              onClick={() => setPresentationMode(isOcrMode ? 'source' : 'ocr')}
              title={isOcrMode ? 'Show source document' : 'Show OCR text'}
              aria-label={isOcrMode ? 'Show source document' : 'Show OCR text'}
              aria-pressed={isOcrMode}
              disabled={!hasRawOcrPage}
            >
              <ScanText size={13} />
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="review-button review-icon-button"
              onClick={() => setManualZoomFromCurrent(zoomScale / ZOOM_STEP)}
              disabled={isOcrMode || zoomScale <= MIN_ZOOM}
              title="Zoom out"
            >
              <ZoomOut size={13} />
            </button>
            <button
              type="button"
              className={cn('review-button review-icon-button', zoomMode === 'fit' && 'review-button-active')}
              onClick={() => { setZoomMode('fit'); setValidationZoom('fit', manualZoom); }}
              title="Autofit page"
              disabled={isOcrMode}
            >
              <Maximize2 size={12} />
            </button>
            <span className="review-chip review-chip-muted w-14 justify-center font-mono tabular-nums">
              {zoomMode === 'fit' ? 'Fit' : `${zoomPercent}%`}
            </span>
            <button
              type="button"
              className="review-button review-icon-button"
              onClick={() => setManualZoomFromCurrent(zoomScale * ZOOM_STEP)}
              disabled={isOcrMode || zoomScale >= MAX_ZOOM}
              title="Zoom in"
            >
              <ZoomIn size={13} />
            </button>
            <button
              type="button"
              className="review-button review-icon-button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              title="Rotate clockwise"
              disabled={isOcrMode}
            >
              <RotateCw size={13} />
            </button>
          </div>

          {pageCount > 1 && (
            <div className="review-segmented">
              <button
                type="button"
                className="review-segment"
                onClick={() => setCurrentPage(Math.max(0, currentPage - 1))}
                disabled={currentPage === 0}
                aria-label="Previous page"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="review-segment font-mono tabular-nums" data-active="true">
                {currentPage + 1} / {pageCount}
              </span>
              <button
                type="button"
                className="review-segment"
                onClick={() => setCurrentPage(Math.min(pageCount - 1, currentPage + 1))}
                disabled={currentPage === pageCount - 1}
                aria-label="Next page"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        className="review-scroll relative flex-1 overflow-auto bg-[var(--workspace-canvas-bg)]"
      >
        {isOcrMode && rawOcrPage && <RawOcrTextPage page={rawOcrPage} />}

        {!isOcrMode && mediaUrl && mediaType === 'image' && (
          <div
            className="flex w-full min-h-full items-start justify-center p-4"
            style={{
              minWidth: contentMinWidth,
              minHeight: contentMinHeight,
            }}
          >
            <div
              data-document-page
              className="relative shrink-0"
              style={{
                width: rotatedPageSize ? `${rotatedPageSize.width}px` : undefined,
                height: rotatedPageSize ? `${rotatedPageSize.height}px` : undefined,
              }}
            >
              <div
                className="absolute inset-0 flex items-center justify-center"
              >
                <div
                  className="relative"
                  style={{
                    width: scaledPageSize ? `${scaledPageSize.width}px` : undefined,
                    height: scaledPageSize ? `${scaledPageSize.height}px` : undefined,
                    transform: rotation ? `rotate(${rotation}deg)` : undefined,
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={mediaUrl}
                    alt="Source document"
                    className="block select-none rounded-[calc(var(--workspace-radius-md)-2px)] shadow-[var(--workspace-shadow)]"
                    style={{
                      width: scaledPageSize ? '100%' : undefined,
                      height: scaledPageSize ? '100%' : undefined,
                    }}
                    draggable={false}
                    onLoad={(e) => {
                      updatePageSize({
                        width: e.currentTarget.naturalWidth,
                        height: e.currentTarget.naturalHeight,
                      });
                    }}
                  />
                  {document && mediaPageReady && (
                    <>
                      <TokenSelectionOverlay currentPage={currentPage} />
                      <BboxOverlay currentPage={currentPage} />
                      <ValidationPopover currentPage={currentPage} />
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {!isOcrMode && mediaUrl && mediaType === 'pdf' && (
          <div
            className="flex w-full min-h-full items-start justify-center p-4"
            style={{
              minWidth: contentMinWidth,
              minHeight: contentMinHeight,
            }}
          >
            <div
              data-document-page
              className="relative shrink-0"
              style={{
                width: rotatedPageSize ? `${rotatedPageSize.width}px` : undefined,
                height: rotatedPageSize ? `${rotatedPageSize.height}px` : undefined,
              }}
            >
              <div className="absolute inset-0 flex items-center justify-center">
                <div
                  className="relative"
                  style={{
                    width: scaledPageSize ? `${scaledPageSize.width}px` : undefined,
                    height: scaledPageSize ? `${scaledPageSize.height}px` : undefined,
                    transform: rotation ? `rotate(${rotation}deg)` : undefined,
                  }}
                >
                  <PdfPageCanvas
                    url={mediaUrl}
                    page={currentPage}
                    scale={zoomScale}
                    onPageSize={updatePageSize}
                  />
                  {document && mediaPageReady && (
                    <>
                      <TokenSelectionOverlay currentPage={currentPage} />
                      <BboxOverlay currentPage={currentPage} />
                      <ValidationPopover currentPage={currentPage} />
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}


        {!isOcrMode && !mediaUrl && (
          <NoMediaPlaceholder hasDocument={!!document} document={document} currentPage={currentPage} />
        )}

        {!isOcrMode && showTokenTargetHint && (
          <div className="pointer-events-none sticky bottom-3 z-20 flex justify-center px-4">
            <p className="review-chip border-[color:var(--workspace-border)] bg-[var(--workspace-overlay)] text-[var(--workspace-text)] shadow-[var(--workspace-shadow)]">
              Select a field, group component, or cell before linking
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function NoMediaPlaceholder({
  hasDocument,
  document,
  currentPage,
}: {
  hasDocument: boolean;
  document: ReturnType<typeof useDocumentStore.getState>['document'];
  currentPage: number;
}) {
  return (
    <div className="relative w-full" style={{ paddingBottom: '133%' }}>
      <div
        className="review-grid-placeholder absolute inset-0 rounded-[var(--workspace-radius-md)] border border-dashed border-[color:var(--workspace-border)]"
      >
        {hasDocument && document && (
          <>
            <BboxOverlay currentPage={currentPage} />
            <ValidationPopover currentPage={currentPage} />
          </>
        )}
      </div>

      {!hasDocument && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-[var(--workspace-text-muted)]">
          <ImageOff size={48} strokeWidth={1} />
          <p className="text-sm">Load a document JSON to begin</p>
        </div>
      )}

      {hasDocument && (
        <div className="absolute inset-0 flex items-end justify-center pb-6 pointer-events-none">
          <p className="review-chip border-[color:var(--workspace-border)] bg-[var(--workspace-overlay)] text-[var(--workspace-text-muted)]">
            No source media is attached to this task
          </p>
        </div>
      )}
    </div>
  );
}
