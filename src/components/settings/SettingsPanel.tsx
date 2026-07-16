'use client';

import { Download, Moon, PanelLeft, PanelRight, Rows3, Sun, X } from 'lucide-react';
import {
  REVIEW_COLOR_MODES,
  REVIEW_DENSITIES,
} from '@/lib/reviewAppearance';
import { useDocumentStore } from '@/store/useDocumentStore';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import { cn } from '@/lib/utils';

interface SettingsPanelProps {
  onClose: () => void;
  onExport?: () => void;
}

const CONFIDENCE_LEVELS = [
  { pct: 0, label: '0%' },
  { pct: 25, label: '25%' },
  { pct: 50, label: '50%' },
  { pct: 75, label: '75%' },
  { pct: 100, label: '100%' },
];

function ThresholdSlider({
  label,
  value,
  min,
  max,
  color,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  color: string;
  onChange: (v: number) => void;
}) {
  const pct = Math.round(value * 100);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--workspace-text-secondary)]">{label}</span>
        <span className={cn('font-mono tabular-nums font-medium', color)}>{pct}%</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={pct}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[var(--workspace-border)] accent-[var(--workspace-accent)]"
      />
      <div className="flex justify-between text-[10px] text-[var(--workspace-text-dim)]">
        {CONFIDENCE_LEVELS.filter(l => l.pct >= min && l.pct <= max).map((l) => (
          <span key={l.pct}>{l.label}</span>
        ))}
      </div>
    </div>
  );
}

function SectionHeader({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <h3 className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--workspace-text)]">
        {title}
      </h3>
      <p className="mt-1 text-[11px] leading-4 text-[var(--workspace-text-muted)]">{description}</p>
    </div>
  );
}

export default function SettingsPanel({ onClose, onExport = undefined }: SettingsPanelProps) {
  const thresholds = useReviewPreferencesStore((s) => s.confidenceThresholds);
  const setConfidenceThresholds = useReviewPreferencesStore((s) => s.setConfidenceThresholds);
  const autoConfirmPassedRuleValues = useReviewPreferencesStore(
    (s) => s.autoConfirmPassedRuleValues
  );
  const spatialQueueOrder = useReviewPreferencesStore((s) => s.spatialQueueOrder);
  const rowValidationFollowsActiveCell = useReviewPreferencesStore((s) => s.rowValidationFollowsActiveCell);
  const validationPaneSide = useReviewPreferencesStore((s) => s.validationPaneSide);
  const colorMode = useReviewPreferencesStore((s) => s.colorMode);
  const density = useReviewPreferencesStore((s) => s.density);
  const setAutoConfirmPassedRuleValues = useReviewPreferencesStore(
    (s) => s.setAutoConfirmPassedRuleValues
  );
  const setSpatialQueueOrder = useReviewPreferencesStore((s) => s.setSpatialQueueOrder);
  const setRowValidationFollowsActiveCell = useReviewPreferencesStore((s) => s.setRowValidationFollowsActiveCell);
  const setValidationPaneSide = useReviewPreferencesStore((s) => s.setValidationPaneSide);
  const setColorMode = useReviewPreferencesStore((s) => s.setColorMode);
  const setDensity = useReviewPreferencesStore((s) => s.setDensity);
  const refreshDocumentReviewState = useDocumentStore((s) => s.refreshDocumentReviewState);

  const veryLowPct = Math.round(thresholds.veryLow * 100);
  const lowPct = Math.round(thresholds.low * 100);
  const highPct = Math.round(thresholds.high * 100);

  function handleAutoConfirmChange(enabled: boolean) {
    setAutoConfirmPassedRuleValues(enabled);
    refreshDocumentReviewState();
  }

  function clampedChange(key: keyof typeof thresholds, value: number) {
    const nextThresholds = { ...thresholds, [key]: value };
    
    // Maintain invariant: veryLow < low < high
    if (key === 'veryLow') {
      nextThresholds.low = Math.max(nextThresholds.low, value + 0.01);
      nextThresholds.high = Math.max(nextThresholds.high, nextThresholds.low + 0.01);
    } else if (key === 'low') {
      nextThresholds.veryLow = Math.min(nextThresholds.veryLow, value - 0.01);
      nextThresholds.high = Math.max(nextThresholds.high, value + 0.01);
    } else if (key === 'high') {
      nextThresholds.low = Math.min(nextThresholds.low, value - 0.01);
      nextThresholds.veryLow = Math.min(nextThresholds.veryLow, nextThresholds.low - 0.01);
    }

    // Final clamp to 0-1
    nextThresholds.veryLow = Math.max(0, Math.min(0.98, nextThresholds.veryLow));
    nextThresholds.low = Math.max(0.01, Math.min(0.99, nextThresholds.low));
    nextThresholds.high = Math.max(0.02, Math.min(1, nextThresholds.high));

    setConfidenceThresholds(nextThresholds);
  }

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-[var(--workspace-overlay)] backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div className="fixed bottom-0 right-0 top-0 z-40 flex w-[22rem] flex-col border-l border-[color:var(--workspace-border)] bg-[var(--workspace-panel)] shadow-[var(--workspace-shadow)]">
        <div className="flex shrink-0 items-center justify-between border-b border-[color:var(--workspace-border)] px-4 py-3">
          <div>
            <span className="text-sm font-medium text-[var(--workspace-text)]">Workspace style</span>
            <p className="mt-1 text-[11px] text-[var(--workspace-text-muted)]">
              Switch Apollo theme mode and review density without changing review behavior.
            </p>
          </div>
          <button
            onClick={onClose}
            className="review-button review-icon-button"
          >
            <X size={14} />
          </button>
        </div>

        <div className="review-scroll flex-1 space-y-6 overflow-y-auto p-4">
          <section className="space-y-3">
            <SectionHeader
              title="Apollo theme"
              description="Switch between Apollo Light and Apollo Dark corporate surfaces."
            />
            <div className="review-segmented w-full">
              {REVIEW_COLOR_MODES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="review-segment flex-1 justify-start"
                  data-active={colorMode === option.value}
                  onClick={() => setColorMode(option.value)}
                  title={option.description}
                >
                  {option.value === 'dark' ? <Moon size={13} /> : <Sun size={13} />}
                  {option.label}
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <SectionHeader
              title="Density"
              description="Control how much information stays on screen during review."
            />
            <div className="review-segmented w-full">
              {REVIEW_DENSITIES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="review-segment flex-1 justify-start"
                  data-active={density === option.value}
                  onClick={() => setDensity(option.value)}
                  title={option.description}
                >
                  <Rows3 size={13} />
                  {option.label}
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <SectionHeader
              title="Validation Pane"
              description="Choose which side of the document holds field validation."
            />
            <div className="review-segmented w-full">
              <button
                type="button"
                className="review-segment flex-1 justify-start"
                data-active={validationPaneSide === 'left'}
                onClick={() => setValidationPaneSide('left')}
                title="Put field validation on the left"
              >
                <PanelLeft size={13} />
                Left
              </button>
              <button
                type="button"
                className="review-segment flex-1 justify-start"
                data-active={validationPaneSide === 'right'}
                onClick={() => setValidationPaneSide('right')}
                title="Put field validation on the right"
              >
                <PanelRight size={13} />
                Right
              </button>
            </div>
          </section>

          <section className="space-y-3">
            <SectionHeader
              title="Business Rules"
              description="Passed rules can validate their related values automatically."
            />

            <label className="flex items-start gap-3 rounded-[var(--workspace-radius-md)] border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] p-3 text-xs text-[var(--workspace-text-secondary)]">
              <input
                type="checkbox"
                checked={autoConfirmPassedRuleValues}
                onChange={(e) => handleAutoConfirmChange(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[color:var(--workspace-input-border)] bg-[var(--workspace-input-bg)] accent-[var(--workspace-accent)]"
              />
              <span className="space-y-1">
                <span className="block font-medium text-[var(--workspace-text)]">
                  Auto-confirm passed rule values
                </span>
                <span className="block text-[11px] leading-4 text-[var(--workspace-text-muted)]">
                  Marks non-missing related fields and table cells as verified.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-[var(--workspace-radius-md)] border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] p-3 text-xs text-[var(--workspace-text-secondary)]">
              <input
                type="checkbox"
                checked={spatialQueueOrder}
                onChange={(e) => setSpatialQueueOrder(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[color:var(--workspace-input-border)] bg-[var(--workspace-input-bg)] accent-[var(--workspace-accent)]"
              />
              <span className="space-y-1">
                <span className="block font-medium text-[var(--workspace-text)]">
                  Spatial field ordering
                </span>
                <span className="block text-[11px] leading-4 text-[var(--workspace-text-muted)]">
                  Sort fields by position in document (top-to-bottom, left-to-right).
                </span>
              </span>
            </label>
          </section>

          <section className="space-y-3">
            <SectionHeader
              title="Table Validation"
              description="Control how the row editor stays connected to document evidence."
            />

            <label className="flex items-start gap-3 rounded-[var(--workspace-radius-md)] border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] p-3 text-xs text-[var(--workspace-text-secondary)]">
              <input
                type="checkbox"
                checked={rowValidationFollowsActiveCell}
                onChange={(e) => setRowValidationFollowsActiveCell(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[color:var(--workspace-input-border)] bg-[var(--workspace-input-bg)] accent-[var(--workspace-accent)]"
              />
              <span className="space-y-1">
                <span className="block font-medium text-[var(--workspace-text)]">
                  Follow active table cell
                </span>
                <span className="block text-[11px] leading-4 text-[var(--workspace-text-muted)]">
                  Moves the row popover under each selected cell. Turn off to keep it anchored under the row.
                </span>
              </span>
            </label>
          </section>

          <section className="space-y-4">
            <SectionHeader
              title="Confidence Thresholds"
              description="Control when values are surfaced for review and how confidence labels are colored."
            />

            <div className="relative flex h-5 overflow-hidden rounded-[var(--workspace-radius-sm)] border border-[color:var(--workspace-border)] text-[10px]">
              <div
                className="flex items-center justify-center border-r border-[color:var(--workspace-border)] text-[var(--workspace-danger-text)]"
                style={{
                  width: `${veryLowPct}%`,
                  background: 'var(--workspace-danger-soft)',
                }}
              >
                {veryLowPct >= 16 ? 'Very low' : ''}
              </div>
              <div
                className="flex items-center justify-center border-r border-[color:var(--workspace-border)] text-[var(--workspace-warning-text)]"
                style={{
                  width: `${lowPct - veryLowPct}%`,
                  background: 'var(--workspace-warning-soft)',
                }}
              >
                {lowPct - veryLowPct >= 16 ? 'Low' : ''}
              </div>
              <div
                className="flex items-center justify-center border-r border-[color:var(--workspace-border)] text-[var(--workspace-text-dim)]"
                style={{
                  width: `${highPct - lowPct}%`,
                  background: 'var(--workspace-panel-muted)',
                }}
              >
                {highPct - lowPct >= 16 ? 'Medium' : ''}
              </div>
              <div
                className="flex items-center justify-center text-[var(--workspace-success-text)]"
                style={{
                  width: `${100 - highPct}%`,
                  background: 'var(--workspace-success-soft)',
                }}
              >
                {100 - highPct >= 12 ? 'High' : ''}
              </div>
            </div>

            <div className="space-y-5">
              <ThresholdSlider
                label="Very low (red) — below this needs maximum scrutiny"
                value={thresholds.veryLow}
                min={0}
                max={100}
                color="text-[var(--workspace-danger-text)]"
                onChange={(v) => clampedChange('veryLow', v)}
              />
              <ThresholdSlider
                label="Low (amber) — below this still needs review"
                value={thresholds.low}
                min={0}
                max={100}
                color="text-[var(--workspace-warning-text)]"
                onChange={(v) => clampedChange('low', v)}
              />
              <ThresholdSlider
                label="High (green) — at or above this auto-passes"
                value={thresholds.high}
                min={0}
                max={100}
                color="text-[var(--workspace-success-text)]"
                onChange={(v) => clampedChange('high', v)}
              />
            </div>

            <button
              onClick={() => setConfidenceThresholds({ veryLow: 0.5, low: 0.75, high: 0.9 })}
              className="text-[11px] text-[var(--workspace-text-muted)] transition-colors hover:text-[var(--workspace-text)]"
            >
              Reset to defaults
            </button>
          </section>

        </div>

        {onExport && (
          <div className="shrink-0 border-t border-[color:var(--workspace-border)] px-4 py-3">
            <button
              onClick={() => { onExport(); onClose(); }}
              className="review-button w-full justify-center text-xs"
            >
              <Download size={12} />
              Export JSON
            </button>
          </div>
        )}
      </div>
    </>
  );
}
