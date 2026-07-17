'use client';

import { memo, useCallback, useMemo } from 'react';
import type { NormalizedBBox } from '@/types/canonical';
import type { CanonicalDocument } from '@/types/canonical';
import { bboxesShareVisualLine, displayBboxesForPage, unionBboxes } from '@/lib/bboxes';
import { apolloAccentPalette } from '@/lib/reviewAppearance';
import { confidenceColor, confidenceLevel, hexToRgba } from '@/lib/utils';
import { businessRuleBboxes } from '@/lib/businessRules';
import { isReviewableTableCell } from '@/lib/reviewProfile';
import { groupComponentLabel, groupDescendantComponents } from '@/lib/fieldGroups';
import { useDocumentStore } from '@/store/useDocumentStore';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';

interface BboxOverlayProps {
  currentPage: number;
}

interface RowHighlight {
  tableId: string;
  rowIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface GroupComponentOverlay {
  component: ReturnType<typeof groupDescendantComponents>[number];
  label: string;
}

interface GroupBboxLayerProps {
  currentPage: number;
  thresholds: Parameters<typeof confidenceColor>[2];
}

const HIGHLIGHT_VERTICAL_PAD_MIN = 0.0015;
const HIGHLIGHT_VERTICAL_PAD_MAX = 0.004;
const HIGHLIGHT_VERTICAL_PAD_RATIO = 0.18;
const VERIFIED_BBOX_FILL = 'rgba(22,163,74,0.34)';
const VERIFIED_ACTIVE_BBOX_FILL_OPACITY = 0.42;
const BBOX_STROKE_WIDTH = 2;
const ACTIVE_BBOX_STROKE_WIDTH = 2.5;
const BBOX_STROKE_OPACITY = 0.85;
const ACTIVE_BBOX_STROKE_OPACITY = 1;

function bboxStrokeWidth(isActive: boolean): number {
  return isActive ? ACTIVE_BBOX_STROKE_WIDTH : BBOX_STROKE_WIDTH;
}

function bboxStrokeOpacity(isActive: boolean): number {
  return isActive ? ACTIVE_BBOX_STROKE_OPACITY : BBOX_STROKE_OPACITY;
}

function buildRowHighlight(tableId: string, rowIndex: number, bboxes: NormalizedBBox[]): RowHighlight | null {
  if (!bboxesShareVisualLine(bboxes)) return null;

  const bbox = unionBboxes(bboxes);
  if (!bbox) return null;

  return {
    tableId,
    rowIndex,
    x: bbox.x,
    y: bbox.y,
    w: bbox.w,
    h: bbox.h,
  };
}

function displayBbox(bbox: Pick<NormalizedBBox, 'x' | 'y' | 'w' | 'h'>): Pick<NormalizedBBox, 'x' | 'y' | 'w' | 'h'> {
  const pad = Math.min(
    HIGHLIGHT_VERTICAL_PAD_MAX,
    Math.max(HIGHLIGHT_VERTICAL_PAD_MIN, bbox.h * HIGHLIGHT_VERTICAL_PAD_RATIO)
  );
  const y = Math.max(0, bbox.y - pad);
  const bottom = Math.min(1, bbox.y + bbox.h + pad);

  return {
    x: bbox.x,
    y,
    w: bbox.w,
    h: Math.max(0, bottom - y),
  };
}

function ruleStrokeColor(status: string): string {
  if (status === 'failed') return '#ef4444';
  if (status === 'blocked') return '#f59e0b';
  return '#22c55e';
}

function ruleFillColor(status: string): string {
  if (status === 'failed') return 'rgba(239,68,68,0.18)';
  if (status === 'blocked') return 'rgba(245,158,11,0.16)';
  return 'rgba(34,197,94,0.14)';
}

function rowConfidenceColor(
  tableId: string,
  rowIndex: number,
  document: CanonicalDocument,
  thresholds: any,
  accentStroke: string
): string {
  const table = document.tables.find((t) => t.id === tableId);
  const row = table?.rows[rowIndex];
  if (!row) return '#6b7280';

  const cells = row.cells.filter((_, colIndex) => isReviewableTableCell(document, tableId, colIndex));
  if (cells.every((c) => c.verified)) return '#22c55e';

  const hasVeryLow = cells.some((c) => {
    const level = confidenceLevel(c.confidence, thresholds);
    return level === 'very-low';
  });
  if (hasVeryLow) return '#ef4444';

  const hasAmber = cells.some((c) => {
    if (c.isMissing) return true;
    const level = confidenceLevel(c.confidence, thresholds);
    return level === 'low' || level === 'medium';
  });
  if (hasAmber) return '#f59e0b';

  return accentStroke;
}

/** Renders native field-group boxes without invalidating scalar or table layers. */
const GroupBboxLayer = memo(function GroupBboxLayer({
  currentPage,
  thresholds,
}: GroupBboxLayerProps) {
  const fieldGroups = useDocumentStore((state) => state.document?.fieldGroups);
  const activeGroupComponentId = useDocumentStore((state) => state.activeGroupComponentId);
  const setActiveGroupComponent = useDocumentStore((state) => state.setActiveGroupComponent);
  const groupComponentOverlays = useMemo<GroupComponentOverlay[]>(
    () =>
      (fieldGroups ?? []).flatMap((group) =>
        group.occurrences.flatMap((occurrence, occurrenceIndex) =>
          groupDescendantComponents(occurrence).map((component) => ({
            component,
            label:
              groupComponentLabel({ fieldGroups }, component.id) ??
              `${group.name}, occurrence ${occurrenceIndex + 1}, ${component.name}`,
          }))
        )
      ),
    [fieldGroups]
  );
  const handleActivate = useCallback(
    (componentId: string) => setActiveGroupComponent(componentId),
    [setActiveGroupComponent]
  );
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<SVGRectElement>, componentId: string) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      handleActivate(componentId);
    },
    [handleActivate]
  );

  return groupComponentOverlays.map(({ component, label }) => {
    const pageBboxes = displayBboxesForPage(component.bboxes, currentPage);
    if (pageBboxes.length === 0) return null;
    const isActive = component.id === activeGroupComponentId;
    const color = confidenceColor(component.confidence, component.verified, thresholds);

    return pageBboxes.map((bbox, bi) => {
      const rect = displayBbox(bbox);
      return (
        <rect
          key={`${component.id}-${bi}`}
          x={rect.x}
          y={rect.y}
          width={rect.w}
          height={rect.h}
          fill={
            isActive
              ? hexToRgba(color, component.verified ? VERIFIED_ACTIVE_BBOX_FILL_OPACITY : 0.16)
              : component.verified
                ? VERIFIED_BBOX_FILL
                : 'transparent'
          }
          stroke={color}
          strokeWidth={bboxStrokeWidth(isActive)}
          strokeOpacity={bboxStrokeOpacity(isActive)}
          vectorEffect="non-scaling-stroke"
          style={{ pointerEvents: 'all', cursor: 'pointer' }}
          role="button"
          tabIndex={0}
          aria-label={`${label}, region ${bi + 1}`}
          data-bbox-id={component.id}
          onClick={() => handleActivate(component.id)}
          onKeyDown={(event) => handleKeyDown(event, component.id)}
        />
      );
    });
  });
});

/**
 * SVG overlay rendered on top of the document image.
 * Uses viewBox="0 0 1 1" so normalized bbox coordinates map directly.
 * preserveAspectRatio="none" stretches the SVG to exactly match the image.
 */
export default function BboxOverlay({ currentPage }: BboxOverlayProps) {
  const fields = useDocumentStore((state) => state.document?.fields);
  const tables = useDocumentStore((state) => state.document?.tables);
  const businessRules = useDocumentStore((state) => state.document?.businessRules);
  const reviewProfile = useDocumentStore((state) => state.document?.reviewProfile);
  const activeRuleId = useDocumentStore((s) => s.activeRuleId);
  const activeFieldId = useDocumentStore((s) => s.activeFieldId);
  const activeCell = useDocumentStore((s) => s.activeCell);
  const setActiveField = useDocumentStore((s) => s.setActiveField);
  const setActiveCell = useDocumentStore((s) => s.setActiveCell);
  const thresholds = useReviewPreferencesStore((s) => s.confidenceThresholds);
  const colorMode = useReviewPreferencesStore((s) => s.colorMode);
  const accentColors = apolloAccentPalette(colorMode);
  const scalarTableDocument = useMemo(
    () =>
      fields && tables
        ? ({ fields, tables, businessRules, reviewProfile } as CanonicalDocument)
        : null,
    [businessRules, fields, reviewProfile, tables]
  );

  const handleFieldClick = useCallback(
    (fieldId: string) => {
      setActiveField(fieldId);
    },
    [setActiveField]
  );

  const handleCellClick = useCallback(
    (tableId: string, rowIndex: number, colIndex: number) => {
      setActiveCell({ tableId, rowIndex, colIndex });
    },
    [setActiveCell]
  );

  const rowHighlights = useMemo(() => {
    if (!scalarTableDocument) return [];
    return scalarTableDocument.tables.flatMap((table) =>
      table.rows
        .map((row, rowIndex) =>
          buildRowHighlight(
            table.id,
            rowIndex,
            row.cells.flatMap((cell, colIndex) =>
              isReviewableTableCell(scalarTableDocument, table.id, colIndex)
                ? displayBboxesForPage(cell.bboxes, currentPage)
                : []
            )
          )
        )
        .filter((highlight): highlight is RowHighlight => highlight !== null)
    );
  }, [currentPage, scalarTableDocument]);
  const activeRule = businessRules?.find((rule) => rule.id === activeRuleId) ?? null;
  const activeRuleBboxes = activeRule && scalarTableDocument
    ? businessRuleBboxes(scalarTableDocument, activeRule, currentPage)
    : [];

  if (!fields || !tables || !scalarTableDocument) return null;

  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none"
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Table row hit areas and active-row bands */}
      {rowHighlights.map((highlight) => {
        const isActive =
          activeCell?.tableId === highlight.tableId &&
          activeCell.rowIndex === highlight.rowIndex;
        const rect = displayBbox(highlight);
        const color = rowConfidenceColor(
          highlight.tableId,
          highlight.rowIndex,
          scalarTableDocument,
          thresholds,
          accentColors.stroke
        );

        return (
          <rect
            key={`${highlight.tableId}-${highlight.rowIndex}-row-highlight`}
            x={rect.x}
            y={rect.y}
            width={rect.w}
            height={rect.h}
            fill={isActive ? hexToRgba(color, 0.12) : 'transparent'}
            stroke={isActive ? color : 'transparent'}
            strokeWidth={isActive ? bboxStrokeWidth(true) : 0}
            strokeOpacity={isActive ? bboxStrokeOpacity(true) : 0}
            vectorEffect="non-scaling-stroke"
            style={{ pointerEvents: 'all', cursor: 'pointer' }}
            onClick={() => handleCellClick(highlight.tableId, highlight.rowIndex, 0)}
          />
        );
      })}

      {/* Active business rule bboxes */}
      {activeRule &&
        activeRuleBboxes.map((bbox, bi) => {
          const rect = displayBbox(bbox);
          return (
            <rect
              key={`${activeRule.id}-rule-${bi}`}
              x={rect.x}
              y={rect.y}
              width={rect.w}
              height={rect.h}
              fill={ruleFillColor(activeRule.status)}
              stroke={ruleStrokeColor(activeRule.status)}
              strokeWidth={3}
              strokeOpacity={0.95}
              vectorEffect="non-scaling-stroke"
              style={{ pointerEvents: 'none' }}
            />
          );
        })}

      {/* Field bboxes */}
      {fields.map((field) => {
        const pageBboxes = displayBboxesForPage(field.bboxes, currentPage);
        if (pageBboxes.length === 0) return null;
        const isActive = field.id === activeFieldId;
        const color = confidenceColor(field.confidence, field.verified, thresholds);

        return pageBboxes.map((bbox, bi) => {
          const rect = displayBbox(bbox);

          return (
            <rect
              key={`${field.id}-${bi}`}
              x={rect.x}
              y={rect.y}
              width={rect.w}
              height={rect.h}
              fill={
                isActive
                  ? hexToRgba(color, field.verified ? VERIFIED_ACTIVE_BBOX_FILL_OPACITY : 0.16)
                  : field.verified
                    ? VERIFIED_BBOX_FILL
                    : 'transparent'
              }
              stroke={color}
              strokeWidth={bboxStrokeWidth(isActive)}
              strokeOpacity={bboxStrokeOpacity(isActive)}
              vectorEffect="non-scaling-stroke"
              style={{ pointerEvents: 'all', cursor: 'pointer' }}
              onClick={() => handleFieldClick(field.id)}
            />
          );
        });
      })}

      <GroupBboxLayer currentPage={currentPage} thresholds={thresholds} />

      {/* Table cell bboxes */}
      {tables.map((table) =>
        table.rows.map((row, rowIndex) =>
          row.cells.map((cell, colIndex) => {
            if (!isReviewableTableCell(scalarTableDocument, table.id, colIndex)) return null;
            const pageBboxes = displayBboxesForPage(cell.bboxes, currentPage);
            if (pageBboxes.length === 0) return null;
            const isActive =
              activeCell?.tableId === table.id &&
              activeCell.rowIndex === rowIndex &&
              activeCell.colIndex === colIndex;
            const isActiveRow =
              activeCell?.tableId === table.id &&
              activeCell.rowIndex === rowIndex;
            const color = confidenceColor(cell.confidence, cell.verified, thresholds);
            const rowColor = rowConfidenceColor(
              table.id,
              rowIndex,
              scalarTableDocument,
              thresholds,
              accentColors.stroke
            );

            return pageBboxes.map((bbox, bi) => {
              const rect = displayBbox(bbox);

              return (
                <rect
                  key={`${table.id}-${rowIndex}-${colIndex}-${bi}`}
                  x={rect.x}
                  y={rect.y}
                  width={rect.w}
                  height={rect.h}
                  fill={
                    isActive
                      ? hexToRgba(color, cell.verified ? VERIFIED_ACTIVE_BBOX_FILL_OPACITY : 0.16)
                      : cell.verified
                        ? VERIFIED_BBOX_FILL
                        : isActiveRow
                          ? hexToRgba(rowColor, 0.12)
                          : 'transparent'
                  }
                  stroke={color}
                  strokeWidth={bboxStrokeWidth(isActive)}
                  strokeOpacity={bboxStrokeOpacity(isActive)}
                  vectorEffect="non-scaling-stroke"
                  style={{ pointerEvents: 'all', cursor: 'pointer' }}
                  onClick={() => handleCellClick(table.id, rowIndex, colIndex)}
                />
              );
            });
          })
        )
      )}
    </svg>
  );
}
