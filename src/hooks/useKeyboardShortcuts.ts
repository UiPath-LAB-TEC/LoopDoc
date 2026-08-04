'use client';

import { useEffect } from 'react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { routeGroupKeyDown } from '@/lib/groupKeyboard';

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
  const activeIndexEntryId = useDocumentStore((s) => s.activeIndexEntryId);
  const activeGroupComponentId = useDocumentStore((s) => s.activeGroupComponentId);
  const groupContext = useDocumentStore((s) => s.groupContext);
  const currentPage = useDocumentStore((s) => s.currentPage);
  const tokenSelection = useDocumentStore((s) => s.tokenSelection);
  const showOnlyLowConfidence = useDocumentStore((s) => s.showOnlyLowConfidence);

  const setActiveRule = useDocumentStore((s) => s.setActiveRule);
  const setActiveField = useDocumentStore((s) => s.setActiveField);
  const setActiveCell = useDocumentStore((s) => s.setActiveCell);
  const setActiveIndexEntry = useDocumentStore((s) => s.setActiveIndexEntry);
  const setCurrentPage = useDocumentStore((s) => s.setCurrentPage);
  const setShowOnlyLowConfidence = useDocumentStore((s) => s.setShowOnlyLowConfidence);
  const acknowledgeBusinessRule = useDocumentStore((s) => s.acknowledgeBusinessRule);
  const verifyIndexEntry = useDocumentStore((s) => s.verifyIndexEntry);
  const removeIndexEntry = useDocumentStore((s) => s.removeIndexEntry);
  const verifyField = useDocumentStore((s) => s.verifyField);
  const markFieldMissing = useDocumentStore((s) => s.markFieldMissing);
  const restoreFieldOriginal = useDocumentStore((s) => s.restoreFieldOriginal);
  const verifyTableCell = useDocumentStore((s) => s.verifyTableCell);
  const verifyTableRow = useDocumentStore((s) => s.verifyTableRow);
  const markTableCellMissing = useDocumentStore((s) => s.markTableCellMissing);
  const restoreTableCellOriginal = useDocumentStore((s) => s.restoreTableCellOriginal);
  const verifyGroupComponent = useDocumentStore((s) => s.verifyGroupComponent);
  const verifyGroupOccurrence = useDocumentStore((s) => s.verifyGroupOccurrence);
  const markGroupComponentMissing = useDocumentStore((s) => s.markGroupComponentMissing);
  const restoreGroupComponentOriginal = useDocumentStore((s) => s.restoreGroupComponentOriginal);
  const exitGroupContext = useDocumentStore((s) => s.exitGroupContext);
  const advanceToNextReviewTarget = useDocumentStore((s) => s.advanceToNextReviewTarget);
  const advanceToPrevReviewTarget = useDocumentStore((s) => s.advanceToPrevReviewTarget);
  const clearTokenSelection = useDocumentStore((s) => s.clearTokenSelection);
  const applyTokenSelectionToActiveTarget = useDocumentStore((s) => s.applyTokenSelectionToActiveTarget);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!document) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') return;
      const indexingEnabled = document.indexing !== undefined;

      const pageCount = document.pageCount ?? 1;
      const hasTokenSelection = tokenSelection.tokenIds.length > 0 || Boolean(tokenSelection.bbox);

      // Escape always clears the active review item, even from inputs.
      if (e.key === 'Escape') {
        if (activeGroupComponentId || groupContext.length > 0) {
          if (routeGroupKeyDown(e, {
            componentId: activeGroupComponentId,
            occurrenceId: groupContext.at(-1)?.occurrenceId ?? null,
            hasTokenSelection: tokenSelection.tokenIds.length > 0,
            hasGroupContext: groupContext.length > 0,
          }, {
            verifyComponent: verifyGroupComponent,
            verifyOccurrence: verifyGroupOccurrence,
            next: advanceToNextReviewTarget,
            previous: advanceToPrevReviewTarget,
            clearTokenSelection,
            exit: exitGroupContext,
            markMissing: (advance) => {
              if (!activeGroupComponentId) return;
              markGroupComponentMissing(activeGroupComponentId);
              if (advance) advanceToNextReviewTarget();
            },
            restore: () => {
              if (activeGroupComponentId) restoreGroupComponentOriginal(activeGroupComponentId);
            },
            applyAttribution: applyTokenSelectionToActiveTarget,
          }) === 'handled') return;
        }
        if (tokenSelection.tokenIds.length > 0) {
          clearTokenSelection();
          return;
        }
        if (groupContext.length > 0) {
          exitGroupContext();
          return;
        }
        setActiveRule(null);
        setActiveField(null);
        setActiveCell(null);
        setActiveIndexEntry(null);
        return;
      }

      // All other shortcuts are blocked when typing in an input
      if (isTyping(e)) return;

      if (activeGroupComponentId && routeGroupKeyDown(e, {
        componentId: activeGroupComponentId,
        occurrenceId: groupContext.at(-1)?.occurrenceId ?? null,
        hasTokenSelection: tokenSelection.tokenIds.length > 0,
        hasGroupContext: groupContext.length > 0,
      }, {
        verifyComponent: verifyGroupComponent,
        verifyOccurrence: verifyGroupOccurrence,
        next: advanceToNextReviewTarget,
        previous: advanceToPrevReviewTarget,
        clearTokenSelection,
        exit: exitGroupContext,
        markMissing: (advance) => {
          markGroupComponentMissing(activeGroupComponentId);
          if (advance) advanceToNextReviewTarget();
        },
        restore: () => restoreGroupComponentOriginal(activeGroupComponentId),
        applyAttribution: applyTokenSelectionToActiveTarget,
      }) === 'handled') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (activeFieldId) {
          restoreFieldOriginal(activeFieldId);
        } else if (activeCell) {
          restoreTableCellOriginal(activeCell.tableId, activeCell.rowIndex, activeCell.colIndex);
        } else if (activeGroupComponentId) {
          restoreGroupComponentOriginal(activeGroupComponentId);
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
          if (e.metaKey || e.ctrlKey) return;
          e.preventDefault();
          if (indexingEnabled && activeIndexEntryId && !e.shiftKey) {
            verifyIndexEntry(activeIndexEntryId);
            advanceToNextReviewTarget();
          } else if (activeRuleId) {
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

        case 'Delete':
        case 'Backspace':
          if (indexingEnabled && activeIndexEntryId) {
            e.preventDefault();
            removeIndexEntry(activeIndexEntryId);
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
          } else if (activeGroupComponentId) {
            markGroupComponentMissing(activeGroupComponentId);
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
    activeIndexEntryId,
    activeGroupComponentId,
    groupContext,
    currentPage,
    tokenSelection,
    showOnlyLowConfidence,
    setActiveRule,
    setActiveField,
    setActiveCell,
    setActiveIndexEntry,
    setCurrentPage,
    setShowOnlyLowConfidence,
    acknowledgeBusinessRule,
    verifyIndexEntry,
    removeIndexEntry,
    verifyField,
    markFieldMissing,
    restoreFieldOriginal,
    verifyTableCell,
    verifyTableRow,
    markTableCellMissing,
    restoreTableCellOriginal,
    verifyGroupComponent,
    verifyGroupOccurrence,
    markGroupComponentMissing,
    restoreGroupComponentOriginal,
    exitGroupContext,
    advanceToNextReviewTarget,
    advanceToPrevReviewTarget,
    clearTokenSelection,
    applyTokenSelectionToActiveTarget,
  ]);
}
