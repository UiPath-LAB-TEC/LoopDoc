import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  REVIEW_APPEARANCE_DEFAULTS,
  type ReviewAccent,
  type ReviewColorMode,
  type ReviewDensity,
  type ReviewFontPairing,
} from '@/lib/reviewAppearance';
import { type ConfidenceThresholds, DEFAULT_THRESHOLDS } from '@/lib/utils';

type ZoomMode = 'fit' | 'manual';
export type RowGroupPopupMode = 'all-off' | 'single' | 'group';
export type ValidationPaneSide = 'left' | 'right';
export type { ConfidenceThresholds };
export type { ReviewAccent, ReviewColorMode, ReviewDensity, ReviewFontPairing };

interface ReviewPreferencesStore {
  viewerFieldsSplit: number;
  tablePanelHeight: number;
  businessRulesPanelHeight: number;
  tableColumnNames: Record<string, string>;
  tableColumnWidths: Record<string, number>;
  focusMode: boolean;
  rowGroupPopupMode: RowGroupPopupMode;
  rowValidationFollowsActiveCell: boolean;
  validationPaneSide: ValidationPaneSide;
  validationZoomMode: ZoomMode;
  validationZoomScale: number;
  confidenceThresholds: ConfidenceThresholds;
  autoConfirmPassedRuleValues: boolean;
  spatialQueueOrder: boolean;
  colorMode: ReviewColorMode;
  density: ReviewDensity;
  fontPairing: ReviewFontPairing;
  accent: ReviewAccent;

  setViewerFieldsSplit(split: number): void;
  setTablePanelHeight(height: number): void;
  setBusinessRulesPanelHeight(height: number): void;
  setTableColumnName(key: string, name: string): void;
  setTableColumnWidth(key: string, width: number): void;
  setFocusMode(enabled: boolean): void;
  setRowGroupPopupMode(mode: RowGroupPopupMode): void;
  setRowValidationFollowsActiveCell(enabled: boolean): void;
  setValidationPaneSide(side: ValidationPaneSide): void;
  setValidationZoom(mode: ZoomMode, scale: number): void;
  setConfidenceThresholds(thresholds: Partial<ConfidenceThresholds>): void;
  setAutoConfirmPassedRuleValues(enabled: boolean): void;
  setSpatialQueueOrder(enabled: boolean): void;
  setColorMode(mode: ReviewColorMode): void;
  setDensity(density: ReviewDensity): void;
  setFontPairing(fontPairing: ReviewFontPairing): void;
  setAccent(accent: ReviewAccent): void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const useReviewPreferencesStore = create<ReviewPreferencesStore>()(
  persist(
    (set) => ({
      viewerFieldsSplit: 0.58,
      tablePanelHeight: 300,
      businessRulesPanelHeight: 280,
      tableColumnNames: {},
      tableColumnWidths: {},
      focusMode: true,
      rowGroupPopupMode: 'group' as RowGroupPopupMode,
      rowValidationFollowsActiveCell: true,
      validationPaneSide: 'right',
      confidenceThresholds: DEFAULT_THRESHOLDS,
      validationZoomMode: 'fit',
      validationZoomScale: 1,
      autoConfirmPassedRuleValues: true,
      spatialQueueOrder: true,
      colorMode: REVIEW_APPEARANCE_DEFAULTS.colorMode,
      density: REVIEW_APPEARANCE_DEFAULTS.density,
      fontPairing: REVIEW_APPEARANCE_DEFAULTS.fontPairing,
      accent: REVIEW_APPEARANCE_DEFAULTS.accent,

      setViewerFieldsSplit(split) {
        set({ viewerFieldsSplit: clamp(split, 0.2, 0.85) });
      },

      setTablePanelHeight(height) {
        set({ tablePanelHeight: clamp(Math.round(height), 180, 620) });
      },

      setBusinessRulesPanelHeight(height) {
        set({ businessRulesPanelHeight: clamp(Math.round(height), 160, 620) });
      },

      setTableColumnName(key, name) {
        const nextName = name.trim();
        if (!nextName) return;
        set((state) => ({
          tableColumnNames: {
            ...state.tableColumnNames,
            [key]: nextName,
          },
        }));
      },

      setTableColumnWidth(key, width) {
        set((state) => ({
          tableColumnWidths: {
            ...state.tableColumnWidths,
            [key]: clamp(Math.round(width), 96, 520),
          },
        }));
      },

      setFocusMode(enabled) {
        set({ focusMode: enabled });
      },

      setRowGroupPopupMode(mode) {
        set({ rowGroupPopupMode: mode });
      },

      setRowValidationFollowsActiveCell(enabled) {
        set({ rowValidationFollowsActiveCell: enabled });
      },

      setValidationPaneSide(side) {
        set({ validationPaneSide: side });
      },

      setValidationZoom(mode, scale) {
        set({ validationZoomMode: mode, validationZoomScale: scale });
      },

      setConfidenceThresholds(thresholds) {
        set((state) => ({
          confidenceThresholds: { ...state.confidenceThresholds, ...thresholds },
        }));
      },

      setAutoConfirmPassedRuleValues(enabled) {
        set({ autoConfirmPassedRuleValues: enabled });
      },

      setSpatialQueueOrder(enabled) {
        set({ spatialQueueOrder: enabled });
      },

      setColorMode(mode) {
        set({ colorMode: mode });
      },

      setDensity(density) {
        set({ density });
      },

      setFontPairing(fontPairing) {
        set({ fontPairing });
      },

      setAccent(accent) {
        set({ accent });
      },
    }),
    { name: 'loopdoc-review-preferences' }
  )
);
