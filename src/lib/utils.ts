import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface ConfidenceThresholds {
  veryLow: number; // below this → 'very-low' (red)
  low: number;     // below this → 'low' (amber)
  high: number;    // at or above this → 'high' (green)
}

export const DEFAULT_THRESHOLDS: ConfidenceThresholds = {
  veryLow: 0.5,
  low: 0.75,
  high: 0.9,
};

/** Confidence → CSS class suffix (high / medium / low / very-low) */
export function confidenceLevel(
  confidence: number,
  thresholds: ConfidenceThresholds = DEFAULT_THRESHOLDS
): 'high' | 'medium' | 'low' | 'very-low' | 'na' {
  if (confidence < 0) return 'na';
  if (confidence >= thresholds.high) return 'high';
  if (confidence >= thresholds.low) return 'medium';
  if (confidence >= thresholds.veryLow) return 'low';
  return 'very-low';
}

/** Confidence → hex color for SVG strokes */
export function confidenceColor(
  confidence: number,
  verified: boolean,
  thresholds: ConfidenceThresholds = DEFAULT_THRESHOLDS
): string {
  if (verified) return '#22c55e';
  if (confidence < 0) return '#6b7280';
  if (confidence >= thresholds.high) return '#22c55e';
  if (confidence >= thresholds.veryLow) return '#f59e0b';
  return '#ef4444';
}

export function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
