'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueueStore } from '@/store/useQueueStore';

/**
 * Tracks focused, visible review time for a task.
 *
 * Counting is ACTIVE when all three hold:
 *   1. taskId is the current active task
 *   2. document.visibilityState === 'visible' (tab is in front)
 *   3. document.hasFocus() (window is focused)
 *
 * On any state change that breaks those conditions, elapsed seconds are
 * flushed to the store immediately so no time is lost.
 */
export function useActiveTimer(taskId: string | null): boolean {
  const tickActiveTime = useQueueStore((s) => s.tickActiveTime);
  const intervalRef = useRef<number | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    if (!taskId) {
      setIsRunning(false);
      return;
    }
    const runningTaskId = taskId;
    let lastTick: number | null = null;

    function isActive(): boolean {
      return document.visibilityState === 'visible' && document.hasFocus();
    }

    function stopInterval() {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }

    function commitElapsed() {
      if (lastTick === null) return;

      const now = Date.now();
      const elapsed = (now - lastTick) / 1000;
      if (elapsed > 0) {
        tickActiveTime(runningTaskId, elapsed);
        lastTick = now;
      }
    }

    function startSession() {
      if (lastTick !== null || !isActive()) return;

      lastTick = Date.now();
      setIsRunning(true);
      intervalRef.current = window.setInterval(commitElapsed, 1000);
    }

    function flushSession() {
      commitElapsed();
      lastTick = null;
      stopInterval();
      setIsRunning(false);
    }

    // Start counting if conditions are already met when the effect runs
    startSession();

    function onVisible() {
      if (document.visibilityState === 'visible') {
        startSession();
      } else {
        flushSession();
      }
    }

    function onFocus() { startSession(); }
    function onBlur()  { flushSession(); }

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    // Flush before navigating away
    window.addEventListener('beforeunload', flushSession);

    return () => {
      flushSession();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('beforeunload', flushSession);
      stopInterval();
    };
  }, [taskId, tickActiveTime]);

  return isRunning;
}
