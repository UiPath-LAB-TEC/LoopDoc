'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface SplitPaneProps {
  left: React.ReactNode;
  right: React.ReactNode;
  split?: number;
  onSplitChange?: (split: number) => void;
  defaultSplit?: number; // 0–1, default 0.6
  minLeft?: number;      // px
  minRight?: number;     // px
  className?: string;
}

export default function SplitPane({
  left,
  right,
  split,
  onSplitChange,
  defaultSplit = 0.6,
  minLeft = 320,
  minRight = 280,
  className,
}: SplitPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [internalSplit, setInternalSplit] = useState(defaultSplit);
  const dragging = useRef(false);
  const currentSplit = split ?? internalSplit;

  const updateSplit = useCallback(
    (nextSplit: number) => {
      if (split === undefined) setInternalSplit(nextSplit);
      onSplitChange?.(nextSplit);
    },
    [onSplitChange, split]
  );

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const totalWidth = rect.width;
      const rawLeft = e.clientX - rect.left;
      const clampedLeft = Math.max(minLeft, Math.min(totalWidth - minRight, rawLeft));
      updateSplit(clampedLeft / totalWidth);
    };

    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [minLeft, minRight, updateSplit]);

  return (
    <div ref={containerRef} className={cn('flex h-full overflow-hidden', className)}>
      <div style={{ width: `${currentSplit * 100}%` }} className="h-full overflow-hidden shrink-0">
        {left}
      </div>
      <div className="split-handle" onMouseDown={onMouseDown} />
      <div className="flex-1 h-full overflow-hidden">
        {right}
      </div>
    </div>
  );
}
