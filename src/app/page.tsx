'use client';

import { useEffect, useState } from 'react';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import { useUiPathValidationStore } from '@/store/useUiPathValidationStore';
import { installLocalActionEmulator } from '@/lib/uipath/localActionEmulator';
import ReviewPage from './review/page';

/**
 * Loads the current UiPath Action Center task before entering the review UI.
 */
export default function HomePage() {
  const colorMode = useReviewPreferencesStore((s) => s.colorMode);
  const density = useReviewPreferencesStore((s) => s.density);
  const uiPathError = useUiPathValidationStore((s) => s.error);
  const activateUiPathTask = useUiPathValidationStore((s) => s.activateUiPathTask);
  const [reviewReady, setReviewReady] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadActionTask() {
      try {
        await installLocalActionEmulator();
        const activated = await activateUiPathTask();
        if (cancelled) return;

        if (activated && !useUiPathValidationStore.getState().error) {
          setReviewReady(true);
          return;
        }

        setUnavailable(true);
      } catch (error) {
        if (!cancelled) {
          setLocalError(error instanceof Error ? error.message : String(error));
        }
      }
    }

    loadActionTask();

    return () => {
      cancelled = true;
    };
  }, [activateUiPathTask]);

  if (reviewReady) return <ReviewPage />;

  const message =
    localError ??
    uiPathError ??
    (unavailable
      ? 'Open this app from a UiPath Action Center task.'
      : 'Loading UiPath validation task...');

  return (
    <div
      className={`review-shell apollo-design ${colorMode} flex h-full items-center justify-center px-6`}
      data-color-mode={colorMode}
      data-density={density}
    >
      <div className="max-w-md rounded-lg border border-[color:var(--workspace-border)] bg-[var(--workspace-panel)] p-5 text-sm text-[var(--workspace-text-secondary)] shadow-sm">
        {message}
      </div>
    </div>
  );
}
