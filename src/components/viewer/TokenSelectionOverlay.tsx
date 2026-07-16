'use client';

import { useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { selectTokensInRect, selectedTokensById, type TokenSelectionRect } from '@/lib/documentTokens';

interface TokenSelectionOverlayProps {
  /** Zero-based page currently rendered by the viewer. */
  currentPage: number;
}

interface NormalizedPoint {
  /** Horizontal position normalized to the page width. */
  x: number;
  /** Vertical position normalized to the page height. */
  y: number;
}

const SELECTED_TOKEN_FILL = 'rgba(14, 165, 233, 0.18)';
const SELECTED_TOKEN_STROKE = 'rgba(2, 132, 199, 0.95)';
const SELECTED_TOKEN_STROKE_WIDTH = 2;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function pointerPoint(element: SVGSVGElement, event: PointerEvent<SVGSVGElement>): NormalizedPoint {
  const rect = element.getBoundingClientRect();
  return {
    x: clamp01((event.clientX - rect.left) / Math.max(1, rect.width)),
    y: clamp01((event.clientY - rect.top) / Math.max(1, rect.height)),
  };
}

function rectFromPoints(page: number, start: NormalizedPoint, end: NormalizedPoint): TokenSelectionRect {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return {
    page,
    x,
    y,
    w: Math.abs(end.x - start.x),
    h: Math.abs(end.y - start.y),
  };
}

/** Invisible OCR word selection layer rendered over the current document page. */
export default function TokenSelectionOverlay({ currentPage }: TokenSelectionOverlayProps) {
  const documentTokens = useDocumentStore((s) => s.documentTokens);
  const tokenSelection = useDocumentStore((s) => s.tokenSelection);
  const setTokenSelection = useDocumentStore((s) => s.setTokenSelection);
  const dragStart = useRef<NormalizedPoint | null>(null);
  const [dragPointerId, setDragPointerId] = useState<number | null>(null);

  const pageTokens = useMemo(
    () => documentTokens.filter((token) => token.page === currentPage),
    [currentPage, documentTokens]
  );
  const selectedTokens = useMemo(
    () =>
      selectedTokensById(documentTokens, tokenSelection.tokenIds).filter(
        (token) => token.page === currentPage
      ),
    [currentPage, documentTokens, tokenSelection.tokenIds]
  );
  const selectedRegion = tokenSelection.page === currentPage ? tokenSelection.bbox : undefined;

  if (pageTokens.length === 0 && selectedTokens.length === 0 && !selectedRegion) return null;

  function updateSelection(rect: TokenSelectionRect) {
    const selected = selectTokensInRect(documentTokens, currentPage, rect);
    setTokenSelection({
      page: currentPage,
      tokenIds: selected.map((token) => token.id),
      bbox: rect.w > 0 && rect.h > 0 ? rect : undefined,
    });
  }

  return (
    <svg
      className="absolute inset-0 h-full w-full select-none"
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ pointerEvents: 'all', touchAction: 'none' }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const start = pointerPoint(event.currentTarget, event);
        dragStart.current = start;
        setDragPointerId(event.pointerId);
        event.currentTarget.setPointerCapture(event.pointerId);
        updateSelection(rectFromPoints(currentPage, start, start));
      }}
      onPointerMove={(event) => {
        if (dragPointerId !== event.pointerId || !dragStart.current) return;
        updateSelection(
          rectFromPoints(currentPage, dragStart.current, pointerPoint(event.currentTarget, event))
        );
      }}
      onPointerUp={(event) => {
        if (dragPointerId !== event.pointerId || !dragStart.current) return;
        updateSelection(
          rectFromPoints(currentPage, dragStart.current, pointerPoint(event.currentTarget, event))
        );
        dragStart.current = null;
        setDragPointerId(null);
      }}
      onPointerCancel={() => {
        dragStart.current = null;
        setDragPointerId(null);
      }}
    >
      {selectedRegion && (
        <rect
          x={selectedRegion.x}
          y={selectedRegion.y}
          width={selectedRegion.w}
          height={selectedRegion.h}
          fill={SELECTED_TOKEN_FILL}
          stroke={SELECTED_TOKEN_STROKE}
          strokeWidth={SELECTED_TOKEN_STROKE_WIDTH}
          vectorEffect="non-scaling-stroke"
          style={{ pointerEvents: 'none' }}
        />
      )}
      {selectedTokens.map((token) => (
        <rect
          key={token.id}
          x={token.bbox.x}
          y={token.bbox.y}
          width={token.bbox.w}
          height={token.bbox.h}
          fill={SELECTED_TOKEN_FILL}
          stroke={SELECTED_TOKEN_STROKE}
          strokeWidth={SELECTED_TOKEN_STROKE_WIDTH}
          vectorEffect="non-scaling-stroke"
          style={{ pointerEvents: 'none' }}
        />
      ))}
    </svg>
  );
}
