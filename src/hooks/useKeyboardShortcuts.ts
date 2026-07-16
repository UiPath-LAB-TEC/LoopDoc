'use client';

import { useEffect } from 'react';
import { useDocumentStore } from '@/store/useDocumentStore';

function isTyping(e: KeyboardEvent): boolean {
  const target = e.target as HTMLElement;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.isContentEditable
  );
}

export function useKeyboardShortcuts() {
  const document = useDocumentStore((s) => s.document);
  const activeRuleId = useDocumentStore((s) => s.activeRuleId);
  const activeFieldId = useDocumentStore((s) => s.activeFieldId);
  const activeCell = useDocumentStore((s) => s.activeCell);
  const currentPage = useDocumentStore((s) => s.currentPage);
  const tokenSelection = useDocumentStore((s) => s.tokenSelection);
  const showOnlyLowConfidence = useDocumentStore((s) => s.showOnlyLowConfidence);

  const setActiveRule = useDocumentStore((s) => s.setActiveRule);
  const setActiveField = useDocumentStore((s) => s.setActiveField);
  const setActiveCell = useDocumentStore((s) => s.setActiveCell);
  const setCurrentPage = useDocumentStore((s) => s.setCurrentPage);
  const setShowOnlyLowConfidence = useDocumentStore((s) => s.setShowOnlyLowConfidence);
  const acknowledgeBusinessRule = useDocumentStore((s) => s.acknowledgeBusinessRule);
  const verifyField = useDocumentStore((s) => s.verifyField);
  const markFieldMissing = useDocumentStore((s) => s.markFieldMissing);
  const restoreFieldOriginal = useDocumentStore((s) => s.restoreFieldOriginal);
  const verifyTableCell = useDocumentStore((s) => s.verifyTableCell);
  const verifyTableRow = useDocumentStore((s) => s.verifyTableRow);
  const markTableCellMissing = useDocumentStore((s) => s.markTableCellMissing);
  const restoreTableCellOriginal = useDocumentStore((s) => s.restoreTableCellOriginal);
  const advanceToNextReviewTarget = useDocumentStore((s) => s.advanceToNextReviewTarget);
  const advanceToPrevReviewTarget = useDocumentStore((s) => s.advanceToPrevReviewTarget);
  const clearTokenSelection = useDocumentStore((s) => s.clearTokenSelection);
  const applyTokenSelectionToActiveTarget = useDocumentStore((s) => s.applyTokenSelectionToActiveTarget);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!document) return;

      const pageCount = document.pageCount ?? 1;
      const hasTokenSelection = tokenSelection.tokenIds.length > 0 || Boolean(tokenSelection.bbox);

      // Escape always clears the active review item, even from inputs
      if (e.key === 'Escape') {
        if (hasTokenSelection) {
          clearTokenSelection();
          return;
        }
        setActiveRule(null);
        setActiveField(null);
        setActiveCell(null);
        return;
      }

      // All other shortcuts are blocked when typing in an input
      if (isTyping(e)) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (activeFieldId) {
          restoreFieldOriginal(activeFieldId);
        } else if (activeCell) {
          restoreTableCellOriginal(activeCell.tableId, activeCell.rowIndex, activeCell.colIndex);
        }
        return;
      }

      switch (e.key) {
        case 'l':
        case 'L':
          if (hasTokenSelection) {
            e.preventDefault();
            applyTokenSelectionToActiveTarget();
          }
          break;

        case 'Tab':
          e.preventDefault();
          if (e.shiftKey) {
            advanceToPrevReviewTarget();
          } else {
            advanceToNextReviewTarget();
          }
          break;

        case 'Enter':
          e.preventDefault();
          if (activeRuleId) {
            acknowledgeBusinessRule(activeRuleId);
            advanceToNextReviewTarget();
          } else if (activeFieldId) {
            verifyField(activeFieldId);
            advanceToNextReviewTarget();
          } else if (activeCell) {
            if (e.shiftKey) {
              verifyTableRow(activeCell.tableId, activeCell.rowIndex);
            } else {
              verifyTableCell(activeCell.tableId, activeCell.rowIndex, activeCell.colIndex);
            }
            advanceToNextReviewTarget();
          }
          break;

        case 'm':
        case 'M':
          e.preventDefault();
          if (activeFieldId) {
            markFieldMissing(activeFieldId);
            if (e.shiftKey) advanceToNextReviewTarget();
          } else if (activeCell) {
            markTableCellMissing(activeCell.tableId, activeCell.rowIndex, activeCell.colIndex);
            if (e.shiftKey) advanceToNextReviewTarget();
          }
          break;

        case 'F':
          if (e.shiftKey) {
            setShowOnlyLowConfidence(!showOnlyLowConfidence);
          }
          break;

        case '[':
          if (currentPage > 0) setCurrentPage(currentPage - 1);
          break;

        case ']':
          if (currentPage < pageCount - 1) setCurrentPage(currentPage + 1);
          break;
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    document,
    activeRuleId,
    activeFieldId,
    activeCell,
    currentPage,
    tokenSelection,
    showOnlyLowConfidence,
    setActiveRule,
    setActiveField,
    setActiveCell,
    setCurrentPage,
    setShowOnlyLowConfidence,
    acknowledgeBusinessRule,
    verifyField,
    markFieldMissing,
    restoreFieldOriginal,
    verifyTableCell,
    verifyTableRow,
    markTableCellMissing,
    restoreTableCellOriginal,
    advanceToNextReviewTarget,
    advanceToPrevReviewTarget,
    clearTokenSelection,
    applyTokenSelectionToActiveTarget,
  ]);
}
