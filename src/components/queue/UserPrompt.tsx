'use client';

import { useState } from 'react';
import { UserCircle } from 'lucide-react';
import { useQueueStore } from '@/store/useQueueStore';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';

export default function UserPrompt() {
  const setUserName = useQueueStore((s) => s.setUserName);
  const [name, setName] = useState('');
  const colorMode = useReviewPreferencesStore((s) => s.colorMode);
  const density = useReviewPreferencesStore((s) => s.density);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed) setUserName(trimmed);
  };

  return (
    <div
      className={`review-shell apollo-design ${colorMode} fixed inset-0 z-50 flex items-center justify-center bg-[var(--workspace-overlay)] backdrop-blur-sm`}
      data-color-mode={colorMode}
      data-density={density}
    >
      <div className="bg-[var(--workspace-panel)] border border-[color:var(--workspace-border)] rounded-xl p-8 w-full max-w-sm shadow-[var(--workspace-shadow)]">
        <div className="flex justify-center mb-4">
          <UserCircle size={40} className="text-[var(--workspace-text-muted)]" strokeWidth={1.5} />
        </div>
        <h2 className="text-[var(--workspace-text)] text-lg font-semibold text-center mb-1">Who are you?</h2>
        <p className="text-[var(--workspace-text-muted)] text-sm text-center mb-6">
          Your name will be shown when you claim review tasks.
        </p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            autoFocus
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Enter your name"
            className="w-full bg-[var(--workspace-input-bg)] border border-[color:var(--workspace-input-border)] rounded-lg px-3 py-2 text-[var(--workspace-text)] text-sm outline-none focus:border-[color:var(--workspace-accent)] placeholder-[var(--workspace-text-dim)]"
          />
          <button
            type="submit"
            disabled={!name.trim()}
            className="w-full py-2 rounded-lg text-sm font-medium transition-colors bg-[var(--workspace-accent)] text-[var(--workspace-accent-contrast)] hover:bg-[var(--workspace-accent-strong)] disabled:bg-[var(--workspace-panel-muted)] disabled:text-[var(--workspace-text-dim)]"
          >
            Continue
          </button>
        </form>
      </div>
    </div>
  );
}
