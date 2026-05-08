import { cn, confidenceLevel } from '@/lib/utils';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';

interface ConfidenceBadgeProps {
  confidence: number;
  verified?: boolean;
  isMissing?: boolean;
  className?: string;
}

export default function ConfidenceBadge({
  confidence,
  verified,
  isMissing,
  className,
}: ConfidenceBadgeProps) {
  if (isMissing) {
    return (
      <span className={cn('font-mono text-xs text-[var(--workspace-text-dim)]', className)}>—</span>
    );
  }

  if (verified) {
    return (
      <span className={cn('font-mono text-xs text-[var(--workspace-success-text)]', className)}>✓</span>
    );
  }

  if (confidence < 0) {
    return (
      <span className={cn('font-mono text-xs text-[var(--workspace-text-dim)]', className)}>N/A</span>
    );
  }

  const thresholds = useReviewPreferencesStore((s) => s.confidenceThresholds);
  const level = confidenceLevel(confidence, thresholds);
  const colorClass = {
    high: 'text-[var(--workspace-success-text)]',
    medium: 'text-[var(--workspace-warning-text)]',
    low: 'text-[var(--workspace-warning-text)]',
    'very-low': 'text-[var(--workspace-danger-text)]',
    na: 'text-[var(--workspace-text-dim)]',
  }[level];

  return (
    <span className={cn('font-mono text-xs tabular-nums', colorClass, className)}>
      {(confidence * 100).toFixed(0)}%
    </span>
  );
}
