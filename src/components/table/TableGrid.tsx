'use client';

import { useRef, useEffect, useLayoutEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { AlertTriangle, Check, GripVertical, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { useReviewPreferencesStore } from '@/store/useReviewPreferencesStore';
import { tableColumnPreferenceKey } from '@/lib/tableColumnPreferences';
import { businessRuleTableSummaries, type BusinessRuleTableSummary } from '@/lib/businessRules';
import {
  isReviewableTableCell,
  rowContextLabel,
  tableContextGroups,
} from '@/lib/reviewProfile';
import { originalDraftValue } from '@/lib/originalValues';
import type { CanonicalTable, CanonicalTableCell, CanonicalTableColumnDef } from '@/types/canonical';
import { cn, confidenceLevel, type ConfidenceThresholds } from '@/lib/utils';
import {
  BusinessRuleBadges,
  businessRuleBadgesForCell,
} from '@/components/businessRules/BusinessRuleBadges';
import FieldTypeBadge from '@/components/common/FieldTypeBadge';

interface TableGridProps {
  table: CanonicalTable;
  className?: string;
}

interface ActiveCell {
  tableId: string;
  rowIndex: number;
  colIndex: number;
}

interface CellPosition {
  rowIndex: number;
  colIndex: number;
}

interface CellMove {
  source: CellPosition;
  target: CellPosition;
}

const TABLE_CELL_DRAG_TYPE = 'application/x-loopdoc-table-cells';
const ROW_NUMBER_COLUMN_WIDTH = 32;
const DEFAULT_COLUMN_WIDTH = 180;
const MIN_COLUMN_WIDTH = 96;
const MAX_COLUMN_WIDTH = 520;
const VISIBLE_RULE_SUMMARY_COUNT = 4;

function ruleSummaryClasses(summary: BusinessRuleTableSummary): {
  chip: string;
  icon: string;
  status: string;
} {
  if (summary.status === 'failed') {
    return {
      chip: 'review-tone-danger hover:brightness-105',
      icon: 'text-[var(--workspace-danger-text)]',
      status: 'Failed',
    };
  }

  if (summary.status === 'blocked') {
    return {
      chip: 'review-tone-warning hover:brightness-105',
      icon: 'text-[var(--workspace-warning-text)]',
      status: 'Blocked',
    };
  }

  return {
    chip: 'review-tone-success hover:brightness-105',
    icon: 'text-[var(--workspace-success-text)]',
    status: 'Passed',
  };
}

function RuleSummaryIcon({ summary }: { summary: BusinessRuleTableSummary }) {
  if (summary.status === 'passed') return <Check size={11} />;
  if (summary.status === 'failed') return <X size={11} />;
  return <AlertTriangle size={11} />;
}

function contributionLabel(summary: BusinessRuleTableSummary): string {
  const label = (summary.rowCount ?? 0) > 1 ? `${summary.role} sum` : summary.role;
  return summary.amount ? `${label}: ${summary.amount}` : `${label}: not parsed`;
}

function hiddenRuleCount(summaries: BusinessRuleTableSummary[]): number {
  const visibleRuleIds = new Set(
    summaries.slice(0, VISIBLE_RULE_SUMMARY_COUNT).map((summary) => summary.ruleId)
  );
  const hiddenRuleIds = new Set(
    summaries
      .slice(VISIBLE_RULE_SUMMARY_COUNT)
      .map((summary) => summary.ruleId)
      .filter((ruleId) => !visibleRuleIds.has(ruleId))
  );

  return hiddenRuleIds.size;
}

function cellKey(rowIndex: number, colIndex: number): string {
  return `${rowIndex}:${colIndex}`;
}

function clampColumnWidth(width: number): number {
  return Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));
}

function rowRailColor(
  cells: CanonicalTableCell[],
  thresholds: ConfidenceThresholds
): string {
  const reviewable = cells.filter(Boolean);
  if (reviewable.length === 0) return 'var(--workspace-border)';
  if (reviewable.every((c) => c.verified)) return 'var(--workspace-success-text)';
  const levels = reviewable.map((c) => confidenceLevel(c.confidence, thresholds));
  if (levels.some((l) => l === 'very-low')) return 'var(--workspace-danger-text)';
  if (reviewable.some((c) => c.isMissing)) return 'var(--workspace-warning-text)';
  if (levels.some((l) => l === 'low' || l === 'medium')) return 'var(--workspace-warning-text)';
  return 'var(--workspace-accent)';
}

function cellRailColor(
  cell: CanonicalTableCell,
  thresholds: ConfidenceThresholds
): string {
  if (cell.verified) return 'var(--workspace-success-text)';
  if (cell.isMissing) return 'var(--workspace-warning-text)';
  const level = confidenceLevel(cell.confidence, thresholds);
  if (level === 'very-low') return 'var(--workspace-danger-text)';
  if (level === 'low' || level === 'medium') return 'var(--workspace-warning-text)';
  return 'var(--workspace-accent)';
}

function tableCellHasValue(cell: CanonicalTableCell | undefined): boolean {
  if (!cell) return false;
  return Boolean(
    (cell.value && cell.value.trim().length > 0) ||
      (cell.displayValue && cell.displayValue.trim().length > 0) ||
      cell.bboxes.length > 0
  );
}

function tableCellHasReviewState(cell: CanonicalTableCell | undefined): boolean {
  return Boolean(cell && (tableCellHasValue(cell) || cell.isMissing || cell.verified));
}

function remapCellsAfterRowDelete(cells: CellPosition[], deletedRowIndex: number): CellPosition[] {
  return cells
    .filter((cell) => cell.rowIndex !== deletedRowIndex)
    .map((cell) =>
      cell.rowIndex > deletedRowIndex ? { ...cell, rowIndex: cell.rowIndex - 1 } : cell
    );
}

interface HeaderProps {
  table: CanonicalTable;
  column: CanonicalTableColumnDef;
  colIndex: number;
  width: number;
  resizeWidth: number;
  isResizingColumn: boolean;
  isDropTarget: boolean;
  isDragSource: boolean;
  onColumnSelect: (colIndex: number) => void;
  onColumnDragStart: (colIndex: number, e: React.DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  onColumnDragOver: (colIndex: number, e: React.DragEvent<HTMLElement>) => void;
  onColumnDrop: (colIndex: number, e: React.DragEvent<HTMLElement>) => void;
  onColumnResizeStart: (colIndex: number, width: number, e: React.PointerEvent<HTMLButtonElement>) => void;
}

function TableColumnHeader({
  table,
  column,
  colIndex,
  width,
  resizeWidth,
  isResizingColumn,
  isDropTarget,
  isDragSource,
  onColumnSelect,
  onColumnDragStart,
  onDragEnd,
  onColumnDragOver,
  onColumnDrop,
  onColumnResizeStart,
}: HeaderProps) {
  const documentType = useDocumentStore((s) => s.document?.documentType ?? 'unknown');
  const renameTableColumn = useDocumentStore((s) => s.renameTableColumn);
  const setTableColumnName = useReviewPreferencesStore((s) => s.setTableColumnName);
  const [draft, setDraft] = useState(column.name);

  useEffect(() => {
    setDraft(column.name);
  }, [column.name]);

  function commit() {
    const nextName = draft.trim();
    if (!nextName) {
      setDraft(column.name);
      return;
    }
    if (nextName === column.name) return;
    renameTableColumn(table.id, column.id, nextName);
    setTableColumnName(tableColumnPreferenceKey(documentType, table, column), nextName);
  }

  return (
    <th
      className={cn(
        'relative min-w-0 pr-1',
        isDropTarget && 'bg-[var(--workspace-accent-soft-strong)] ring-1 ring-inset ring-[color:var(--workspace-accent-border)]',
        isDragSource && 'bg-[var(--workspace-accent-soft)]'
      )}
      style={{ width: `${width}px` }}
      onDragOver={(e) => onColumnDragOver(colIndex, e)}
      onDrop={(e) => onColumnDrop(colIndex, e)}
    >
      <div className="flex min-w-0 items-center gap-1 pr-2">
        <button
          type="button"
          draggable={!isResizingColumn}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onColumnSelect(colIndex);
          }}
          onDragStart={(e) => {
            if (isResizingColumn) {
              e.preventDefault();
              return;
            }
            onColumnDragStart(colIndex, e);
          }}
          onDragEnd={onDragEnd}
          title="Select or drag column values"
          className="cursor-grab shrink-0 text-[var(--workspace-text-dim)] transition-colors hover:text-[var(--workspace-text)] active:cursor-grabbing"
        >
          <GripVertical size={12} />
        </button>
        <FieldTypeBadge type={column.type} />
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
              e.currentTarget.blur();
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              setDraft(column.name);
              e.currentTarget.blur();
            }
          }}
          title="Rename column"
          className="w-full min-w-0 bg-transparent text-xs uppercase text-[var(--workspace-text-muted)] outline-none focus:text-[var(--workspace-text)]"
        />
      </div>
      <button
        type="button"
        draggable={false}
        aria-label={`Resize ${column.name}`}
        title="Resize column"
        className="absolute -right-1.5 top-0 z-50 h-full w-4 cursor-col-resize border-r border-transparent hover:border-[color:var(--workspace-accent)] focus:border-[color:var(--workspace-accent)] focus:outline-none"
        style={{ touchAction: 'none' }}
        onDragStart={(e) => e.preventDefault()}
        onPointerDown={(e) => onColumnResizeStart(colIndex, resizeWidth, e)}
      />
    </th>
  );
}

function advanceCell(
  table: CanonicalTable,
  current: ActiveCell
): { rowIndex: number; colIndex: number } | null {
  const { rowIndex, colIndex } = current;
  const colCount = table.columnDefs.length;
  const rowCount = table.rows.length;

  // Search forward from the cell after current
  for (let r = rowIndex; r < rowCount; r++) {
    const startCol = r === rowIndex ? colIndex + 1 : 0;
    for (let c = startCol; c < colCount; c++) {
      const cell = table.rows[r]?.cells[c];
      if (cell && !cell.verified) return { rowIndex: r, colIndex: c };
    }
  }
  return null;
}

interface CellProps {
  cell: CanonicalTableCell;
  isActive: boolean;
  isSelected: boolean;
  isDragSource: boolean;
  isDropTarget: boolean;
  isDropTargetCell: boolean;
  dragDisabled: boolean;
  tableId: string;
  rowIndex: number;
  colIndex: number;
  onCellClick: (
    position: CellPosition,
    cell: CanonicalTableCell,
    e: React.MouseEvent<HTMLTableCellElement>
  ) => boolean;
  onCellDragStart: (position: CellPosition, e: React.DragEvent<HTMLTableCellElement>) => void;
  onDragEnd: () => void;
  onCellDragOver: (position: CellPosition, e: React.DragEvent<HTMLTableCellElement>) => void;
  onCellDrop: (position: CellPosition, e: React.DragEvent<HTMLTableCellElement>) => void;
}

function TableCell({
  cell,
  isActive,
  isSelected,
  isDragSource,
  isDropTarget,
  isDropTargetCell,
  dragDisabled,
  tableId,
  rowIndex,
  colIndex,
  onCellClick,
  onCellDragStart,
  onDragEnd,
  onCellDragOver,
  onCellDrop,
}: CellProps) {
  const setActiveCell = useDocumentStore((s) => s.setActiveCell);
  const setCurrentPage = useDocumentStore((s) => s.setCurrentPage);
  const verifyTableCell = useDocumentStore((s) => s.verifyTableCell);
  const verifyTableRow = useDocumentStore((s) => s.verifyTableRow);
  const updateTableCellValue = useDocumentStore((s) => s.updateTableCellValue);
  const restoreTableCellOriginal = useDocumentStore((s) => s.restoreTableCellOriginal);
  const advanceToNextReviewTarget = useDocumentStore((s) => s.advanceToNextReviewTarget);
  const advanceToPrevReviewTarget = useDocumentStore((s) => s.advanceToPrevReviewTarget);
  const document = useDocumentStore((s) => s.document);
  const thresholds = useReviewPreferencesStore((s) => s.confidenceThresholds);
  const ruleBadges = businessRuleBadgesForCell(document, cell, tableId, rowIndex, colIndex);

  const inputRef = useRef<HTMLInputElement>(null);
  const skipNextBlurCommitRef = useRef(false);

  useEffect(() => {
    if (isActive) inputRef.current?.focus();
  }, [isActive]);

  function handleClick() {
    if (cell.bboxes[0]) setCurrentPage(cell.bboxes[0].page);
    setActiveCell({ tableId, rowIndex, colIndex });
  }

  function handleBlur(e: React.FocusEvent<HTMLInputElement>) {
    if (skipNextBlurCommitRef.current) {
      skipNextBlurCommitRef.current = false;
      return;
    }
    updateTableCellValue(tableId, rowIndex, colIndex, e.target.value);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      const originalValue = originalDraftValue(cell);
      if (inputRef.current) {
        inputRef.current.value = originalValue;
        inputRef.current.setSelectionRange(originalValue.length, originalValue.length);
      }
      restoreTableCellOriginal(tableId, rowIndex, colIndex);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      updateTableCellValue(tableId, rowIndex, colIndex, (e.target as HTMLInputElement).value);
      if (e.shiftKey) {
        verifyTableRow(tableId, rowIndex);
      } else {
        verifyTableCell(tableId, rowIndex, colIndex);
      }
      advanceToNextReviewTarget();
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      skipNextBlurCommitRef.current = true;
      if (e.shiftKey) {
        advanceToPrevReviewTarget();
      } else {
        advanceToNextReviewTarget();
      }
      window.setTimeout(() => {
        skipNextBlurCommitRef.current = false;
      }, 0);
    }
    if (e.key === 'Escape') {
      setActiveCell(null);
    }
  }

  const railColor = cellRailColor(cell, thresholds);

  return (
    <td
      data-active-table-cell={isActive ? 'true' : undefined}
      draggable={!dragDisabled && !isActive && (tableCellHasValue(cell) || isSelected)}
      onClick={(e) => {
        if (onCellClick({ rowIndex, colIndex }, cell, e)) return;
        handleClick();
      }}
      onDragStart={(e) => {
        if (dragDisabled) {
          e.preventDefault();
          return;
        }
        onCellDragStart({ rowIndex, colIndex }, e);
      }}
      onDragEnd={onDragEnd}
      onDragOver={(e) => onCellDragOver({ rowIndex, colIndex }, e)}
      onDrop={(e) => onCellDrop({ rowIndex, colIndex }, e)}
      style={{ borderLeft: `2px solid ${railColor}` }}
      className={cn(
        'cursor-pointer p-0',
        !isActive && isDropTarget && 'bg-[var(--workspace-accent-soft)]',
        !isActive && !cell.value?.trim() && 'opacity-40',
        !isActive && cell.verified && 'text-[var(--workspace-text-dim)]',
        !isActive && isSelected && 'bg-[var(--workspace-accent-soft)] text-[var(--workspace-accent-strong)] ring-1 ring-inset ring-[color:var(--workspace-accent-border)]',
        !isActive && isDragSource && 'opacity-75',
        !isActive && isDropTargetCell && 'bg-[var(--workspace-accent-soft-strong)] ring-2 ring-inset ring-[color:var(--workspace-accent)]',
        isActive && 'bg-[var(--workspace-accent-soft)] ring-1 ring-inset ring-[color:var(--workspace-accent)]',
      )}
      title={!isActive ? (cell.value ?? undefined) : undefined}
    >
      {isActive ? (
        <div className="flex items-center gap-1 px-1.5 py-1">
          <input
            ref={inputRef}
            type="text"
            value={cell.value ?? ''}
            onChange={(e) => updateTableCellValue(tableId, rowIndex, colIndex, e.currentTarget.value)}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            placeholder={cell.isMissing ? '(missing)' : ''}
            className="min-w-0 w-full bg-transparent text-xs text-[var(--workspace-text)] outline-none placeholder:text-[var(--workspace-text-dim)]"
          />
          {!cell.verified && (
            <button
              onMouseDown={(e) => {
                // mousedown fires before blur — update value first
                e.preventDefault();
                const val = inputRef.current?.value ?? cell.value ?? '';
                updateTableCellValue(tableId, rowIndex, colIndex, val);
                verifyTableCell(tableId, rowIndex, colIndex);
                advanceToNextReviewTarget();
              }}
              className="shrink-0 text-[var(--workspace-text-dim)] transition-colors hover:text-[var(--workspace-success-text)]"
              title="Verify cell (Enter)"
            >
              <Check size={11} />
            </button>
          )}
        </div>
      ) : (
        <span className="flex items-center gap-1 truncate px-2 py-1 text-xs">
          <span className={cn('truncate', cell.verified && !cell.isMissing && 'line-through')}>
            {cell.isMissing ? '—' : cell.value || '—'}
          </span>
          {ruleBadges.length > 0 ? (
            <BusinessRuleBadges rules={ruleBadges} size={10} />
          ) : (
            cell.verified && <Check size={10} className="shrink-0 text-[var(--workspace-success-text)]" />
          )}
        </span>
      )}
    </td>
  );
}

export default function TableGrid({ table, className }: TableGridProps) {
  const document = useDocumentStore((s) => s.document);
  const activeCell = useDocumentStore((s) => s.activeCell);
  const addTableRow = useDocumentStore((s) => s.addTableRow);
  const deleteTableRow = useDocumentStore((s) => s.deleteTableRow);
  const setActiveCell = useDocumentStore((s) => s.setActiveCell);
  const activeRuleId = useDocumentStore((s) => s.activeRuleId);
  const setActiveRule = useDocumentStore((s) => s.setActiveRule);
  const setActiveBusinessRuleTarget = useDocumentStore((s) => s.setActiveBusinessRuleTarget);
  const moveTableCells = useDocumentStore((s) => s.moveTableCells);
  const tableColumnWidths = useReviewPreferencesStore((s) => s.tableColumnWidths);
  const setTableColumnWidth = useReviewPreferencesStore((s) => s.setTableColumnWidth);
  const thresholds = useReviewPreferencesStore((s) => s.confidenceThresholds);
  const [draftColumnWidths, setDraftColumnWidths] = useState<Record<string, number>>({});
  const [isResizingColumn, setIsResizingColumn] = useState(false);
  const [selectedCells, setSelectedCells] = useState<CellPosition[]>([]);
  const [selectionAnchor, setSelectionAnchor] = useState<CellPosition | null>(null);
  const [dragSelection, setDragSelection] = useState<CellPosition[]>([]);
  const [dropTargetColIndex, setDropTargetColIndex] = useState<number | null>(null);
  const [dropTargetCell, setDropTargetCell] = useState<CellPosition | null>(null);
  const [dragSourceColIndex, setDragSourceColIndex] = useState<number | null>(null);
  const [tableViewportWidth, setTableViewportWidth] = useState(0);
  const tableViewportRef = useRef<HTMLDivElement>(null);
  const didDragRef = useRef(false);
  const isResizingColumnRef = useRef(false);
  const resizeState = useRef<{
    colIndex: number;
    key: string;
    startX: number;
    startWidth: number;
    currentWidth: number;
    pointerId: number;
  } | null>(null);
  const documentType = document?.documentType ?? 'unknown';
  const visibleColumnIndexes = useMemo(
    () =>
      table.columnDefs
        .map((_, colIndex) => colIndex)
        .filter((colIndex) => isReviewableTableCell(document, table.id, colIndex)),
    [document, table]
  );
  const hiddenContextCount = table.columnDefs.length - visibleColumnIndexes.length;
  const contextGroups = useMemo(() => tableContextGroups(document, table.id), [document, table.id]);
  const ruleSummaries = useMemo(
    () => (document ? businessRuleTableSummaries(document, table.id) : []),
    [document, table.id]
  );
  const visibleRuleSummaries = ruleSummaries.slice(0, VISIBLE_RULE_SUMMARY_COUNT);
  const hiddenRules = hiddenRuleCount(ruleSummaries);
  const columnWidths = useMemo(
    () =>
      Object.fromEntries(
        visibleColumnIndexes.map((colIndex) => {
          const column = table.columnDefs[colIndex];
          const key = tableColumnPreferenceKey(documentType, table, column);
          return [colIndex, draftColumnWidths[key] ?? tableColumnWidths[key] ?? DEFAULT_COLUMN_WIDTH];
        })
      ) as Record<number, number>,
    [documentType, draftColumnWidths, table, tableColumnWidths, visibleColumnIndexes]
  );
  const fixedUtilityWidth = ROW_NUMBER_COLUMN_WIDTH;
  const preferredDataWidth = visibleColumnIndexes.reduce(
    (sum, colIndex) => sum + (columnWidths[colIndex] ?? DEFAULT_COLUMN_WIDTH),
    0
  );
  const preferredTableWidth = fixedUtilityWidth + preferredDataWidth;
  const targetTableWidth = Math.max(preferredTableWidth, tableViewportWidth);
  const extraDataWidth = Math.max(0, targetTableWidth - preferredTableWidth);
  const renderedColumnWidths = useMemo(
    () => {
      const columnCount = visibleColumnIndexes.length;
      if (columnCount === 0) return {} as Record<number, number>;

      const baseStretch = Math.floor(extraDataWidth / columnCount);
      let remainder = Math.round(extraDataWidth - baseStretch * columnCount);

      return Object.fromEntries(
        visibleColumnIndexes.map((colIndex) => {
          const extraPixel = remainder > 0 ? 1 : 0;
          remainder -= extraPixel;
          return [
            colIndex,
            (columnWidths[colIndex] ?? DEFAULT_COLUMN_WIDTH) + baseStretch + extraPixel,
          ];
        })
      ) as Record<number, number>;
    },
    [columnWidths, extraDataWidth, visibleColumnIndexes]
  );
  const tableWidth = targetTableWidth;

  const selectedCellKeys = useMemo(
    () => new Set(selectedCells.map((cell) => cellKey(cell.rowIndex, cell.colIndex))),
    [selectedCells]
  );
  const dragCellKeys = useMemo(
    () => new Set(dragSelection.map((cell) => cellKey(cell.rowIndex, cell.colIndex))),
    [dragSelection]
  );

  function tableHasCell(position: CellPosition): boolean {
    return Boolean(table.rows[position.rowIndex]?.cells[position.colIndex]);
  }

  function sortedCellsForMove(cells: CellPosition[]): CellPosition[] {
    return [...cells].sort((a, b) => a.rowIndex - b.rowIndex || a.colIndex - b.colIndex);
  }

  function buildColumnMoves(sourceCells: CellPosition[], targetColIndex: number): CellMove[] {
    return sortedCellsForMove(sourceCells)
      .map((source) => ({
        source,
        target: { rowIndex: source.rowIndex, colIndex: targetColIndex },
      }))
      .filter((move) => tableHasCell(move.source) && tableHasCell(move.target));
  }

  function buildCellMoves(sourceCells: CellPosition[], targetStart: CellPosition): CellMove[] {
    return sortedCellsForMove(sourceCells)
      .map((source, index) => ({
        source,
        target: {
          rowIndex: targetStart.rowIndex + index,
          colIndex: targetStart.colIndex,
        },
      }))
      .filter((move) => tableHasCell(move.source) && tableHasCell(move.target));
  }

  function selectColumnValues(colIndex: number): CellPosition[] {
    const cells = table.rows
      .map((row, rowIndex) => ({ rowIndex, colIndex, cell: row.cells[colIndex] }))
      .filter(({ cell }) => tableCellHasValue(cell))
      .map(({ rowIndex }) => ({ rowIndex, colIndex }));

    setSelectedCells(cells);
    setSelectionAnchor(cells[0] ?? null);
    setActiveCell(null);
    return cells;
  }

  function handleColumnSelect(colIndex: number) {
    if (didDragRef.current) return;
    selectColumnValues(colIndex);
  }

  function selectedCellsForDrag(position: CellPosition): CellPosition[] {
    const isSelected = selectedCellKeys.has(cellKey(position.rowIndex, position.colIndex));
    const candidateCells = isSelected ? selectedCells : [position];

    return candidateCells.filter(
      (cell) =>
        cell.colIndex === position.colIndex &&
        tableCellHasValue(table.rows[cell.rowIndex]?.cells[cell.colIndex])
    );
  }

  function handleCellSelection(
    position: CellPosition,
    cell: CanonicalTableCell,
    e: React.MouseEvent<HTMLTableCellElement>
  ): boolean {
    if (didDragRef.current) {
      didDragRef.current = false;
      return true;
    }

    if (e.shiftKey) {
      e.preventDefault();
      const anchor =
        selectionAnchor && selectionAnchor.colIndex === position.colIndex
          ? selectionAnchor
          : position;
      const start = Math.min(anchor.rowIndex, position.rowIndex);
      const end = Math.max(anchor.rowIndex, position.rowIndex);
      const cells = table.rows
        .map((row, rowIndex) => ({ rowIndex, colIndex: position.colIndex, cell: row.cells[position.colIndex] }))
        .filter(
          ({ rowIndex, cell }) => rowIndex >= start && rowIndex <= end && tableCellHasValue(cell)
        )
        .map(({ rowIndex, colIndex }) => ({ rowIndex, colIndex }));

      setSelectedCells(cells);
      setSelectionAnchor(anchor);
      setActiveCell(null);
      return true;
    }

    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      if (!tableCellHasValue(cell)) return true;

      const key = cellKey(position.rowIndex, position.colIndex);
      setSelectedCells((current) =>
        current.some((selected) => cellKey(selected.rowIndex, selected.colIndex) === key)
          ? current.filter((selected) => cellKey(selected.rowIndex, selected.colIndex) !== key)
          : [...current, position]
      );
      setSelectionAnchor(position);
      setActiveCell(null);
      return true;
    }

    setSelectedCells([]);
    setSelectionAnchor(position);
    return false;
  }

  function startDraggingCells(sourceCells: CellPosition[], sourceColIndex: number, e: React.DragEvent<HTMLElement>) {
    if (isResizingColumnRef.current) {
      e.preventDefault();
      return;
    }

    if (sourceCells.length === 0) {
      e.preventDefault();
      return;
    }

    didDragRef.current = true;
    setDragSelection(sourceCells);
    setDragSourceColIndex(sourceColIndex);
    setSelectedCells(sourceCells);
    setActiveCell(null);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(
      TABLE_CELL_DRAG_TYPE,
      JSON.stringify({ tableId: table.id, cells: sourceCells })
    );
    e.dataTransfer.setData(
      'text/plain',
      `${sourceCells.length} table value${sourceCells.length !== 1 ? 's' : ''}`
    );
  }

  function handleCellDragStart(position: CellPosition, e: React.DragEvent<HTMLTableCellElement>) {
    startDraggingCells(selectedCellsForDrag(position), position.colIndex, e);
  }

  function handleColumnDragStart(colIndex: number, e: React.DragEvent<HTMLButtonElement>) {
    startDraggingCells(selectColumnValues(colIndex), colIndex, e);
  }

  function handleDragEnd() {
    setDragSelection([]);
    setDropTargetColIndex(null);
    setDropTargetCell(null);
    setDragSourceColIndex(null);
    window.setTimeout(() => {
      didDragRef.current = false;
    }, 50);
  }

  function handleColumnResizeStart(
    colIndex: number,
    width: number,
    e: React.PointerEvent<HTMLButtonElement>
  ) {
    e.preventDefault();
    e.stopPropagation();
    const column = table.columnDefs[colIndex];
    if (!column) return;
    const key = tableColumnPreferenceKey(documentType, table, column);

    e.currentTarget.setPointerCapture(e.pointerId);
    isResizingColumnRef.current = true;
    setIsResizingColumn(true);
    setDragSelection([]);
    setDropTargetColIndex(null);
    setDropTargetCell(null);
    setDragSourceColIndex(null);
    didDragRef.current = true;
    setDraftColumnWidths((current) => ({ ...current, [key]: width }));
    resizeState.current = {
      colIndex,
      key,
      startX: e.clientX,
      startWidth: width,
      currentWidth: width,
      pointerId: e.pointerId,
    };
    window.document.body.style.cursor = 'col-resize';
    window.document.body.style.userSelect = 'none';
  }

  function handleColumnDragOver(colIndex: number, e: React.DragEvent<HTMLElement>) {
    if (isResizingColumnRef.current) {
      e.preventDefault();
      return;
    }
    if (dragSelection.length === 0) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropTargetColIndex(colIndex);
    setDropTargetCell(null);
  }

  function handleCellDragOver(position: CellPosition, e: React.DragEvent<HTMLTableCellElement>) {
    if (isResizingColumnRef.current) {
      e.preventDefault();
      return;
    }
    if (dragSelection.length === 0) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropTargetColIndex(position.colIndex);
    setDropTargetCell(position);
  }

  function handleColumnDrop(colIndex: number, e: React.DragEvent<HTMLElement>) {
    if (isResizingColumnRef.current) {
      e.preventDefault();
      return;
    }
    if (dragSelection.length === 0) return;
    e.preventDefault();
    const moves = buildColumnMoves(dragSelection, colIndex);
    const nextSelection = moves.map((move) => move.target);

    moveTableCells(table.id, moves);
    setSelectedCells(nextSelection);
    setSelectionAnchor(nextSelection[0] ?? null);
    handleDragEnd();
  }

  function handleCellDrop(position: CellPosition, e: React.DragEvent<HTMLTableCellElement>) {
    if (isResizingColumnRef.current) {
      e.preventDefault();
      return;
    }
    if (dragSelection.length === 0) return;
    e.preventDefault();
    const moves = buildCellMoves(dragSelection, position);
    const nextSelection = moves.map((move) => move.target);

    moveTableCells(table.id, moves);
    setSelectedCells(nextSelection);
    setSelectionAnchor(nextSelection[0] ?? null);
    handleDragEnd();
  }

  function handleDeleteRow(rowIndex: number) {
    const row = table.rows[rowIndex];
    if (!row) return;

    const hasExistingReviewData = row.cells.some(tableCellHasReviewState);
    if (
      hasExistingReviewData &&
      !window.confirm(`Delete row ${rowIndex + 1} from ${table.name}?`)
    ) {
      return;
    }

    setSelectedCells((current) => remapCellsAfterRowDelete(current, rowIndex));
    setDragSelection([]);
    setDropTargetColIndex(null);
    setDropTargetCell(null);
    setDragSourceColIndex(null);
    setSelectionAnchor((current) => {
      if (!current || current.rowIndex === rowIndex) return null;
      return current.rowIndex > rowIndex ? { ...current, rowIndex: current.rowIndex - 1 } : current;
    });
    deleteTableRow(table.id, rowIndex);
  }

  useLayoutEffect(() => {
    const tableViewport = tableViewportRef.current;
    if (!tableViewport) return;

    const updateWidth = () => {
      setTableViewportWidth(tableViewport.clientWidth);
    };

    updateWidth();
    const frameId = window.requestAnimationFrame(updateWidth);
    const observer = new ResizeObserver(updateWidth);
    observer.observe(tableViewport);
    window.addEventListener('resize', updateWidth);
    return () => {
      window.cancelAnimationFrame(frameId);
      observer.disconnect();
      window.removeEventListener('resize', updateWidth);
    };
  }, []);

  useEffect(() => {
    function finishResize() {
      const resize = resizeState.current;
      if (!resize) return;
      setTableColumnWidth(resize.key, resize.currentWidth);
      resizeState.current = null;
      isResizingColumnRef.current = false;
      setIsResizingColumn(false);
      window.document.body.style.cursor = '';
      window.document.body.style.userSelect = '';
      window.setTimeout(() => {
        didDragRef.current = false;
      }, 0);
    }

    function handlePointerMove(e: PointerEvent) {
      const resize = resizeState.current;
      if (!resize) return;
      if (e.pointerId !== resize.pointerId) return;

      const nextWidth = clampColumnWidth(resize.startWidth + e.clientX - resize.startX);
      resize.currentWidth = nextWidth;
      setDraftColumnWidths((current) => (
        current[resize.key] === nextWidth ? current : { ...current, [resize.key]: nextWidth }
      ));
    }

    function handlePointerUp(e: PointerEvent) {
      const resize = resizeState.current;
      if (!resize || e.pointerId !== resize.pointerId) return;
      finishResize();
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      if (resizeState.current) {
        resizeState.current = null;
        isResizingColumnRef.current = false;
        setIsResizingColumn(false);
        window.document.body.style.cursor = '';
        window.document.body.style.userSelect = '';
      }
    };
  }, [setTableColumnWidth]);

  useEffect(() => {
    if (activeCell?.tableId !== table.id) return;

    const activeCellElement = tableViewportRef.current?.querySelector(
      '[data-active-table-cell="true"]'
    );
    activeCellElement?.scrollIntoView({
      block: 'center',
      inline: 'center',
      behavior: 'smooth',
    });
  }, [activeCell?.tableId, activeCell?.rowIndex, activeCell?.colIndex, table.id]);

  return (
    <div className={cn('mb-4', className)}>
      <div className="flex items-center justify-between border-b border-[color:var(--workspace-border)] px-[var(--workspace-panel-px)] py-[var(--workspace-panel-py)] text-xs text-[var(--workspace-text-muted)]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-[var(--workspace-text)]">{table.name}</span>
          {hiddenContextCount > 0 && (
            <span className="review-chip review-tone-accent shrink-0">
              {hiddenContextCount} context
            </span>
          )}
        </div>
        <span className="font-mono tabular-nums text-[var(--workspace-text-dim)]">
          {table.rows.length} row{table.rows.length !== 1 ? 's' : ''}
        </span>
      </div>
      {contextGroups.length > 0 && (
        <div className="review-scroll flex items-center gap-1.5 overflow-x-auto border-b border-[color:var(--workspace-border)] px-[var(--workspace-panel-px)] py-[calc(var(--workspace-panel-py)-3px)] text-[11px] text-[var(--workspace-text-muted)]">
          <span className="shrink-0 text-[var(--workspace-text-dim)]">Context</span>
          {contextGroups.slice(0, 4).map((group) => (
            <span
              key={group.id}
              title={group.reasons.join(', ')}
              className="shrink-0 rounded border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] px-1.5 py-0.5 text-[var(--workspace-text-secondary)]"
            >
              {group.label}
              <span className="ml-1 text-[var(--workspace-text-dim)]">
                {group.rowIndexes.length} row{group.rowIndexes.length !== 1 ? 's' : ''}
              </span>
            </span>
          ))}
          {contextGroups.length > 4 && (
            <span className="shrink-0 text-[var(--workspace-text-dim)]">+{contextGroups.length - 4} more</span>
          )}
        </div>
      )}
      {ruleSummaries.length > 0 && (
        <div className="review-scroll flex items-center gap-1.5 overflow-x-auto border-b border-[color:var(--workspace-border)] px-[var(--workspace-panel-px)] py-[calc(var(--workspace-panel-py)-3px)] text-[11px]">
          <span className="flex shrink-0 items-center gap-1 text-[var(--workspace-text-dim)]">
            <ShieldCheck size={11} />
            Rules
          </span>
          {visibleRuleSummaries.map((summary) => {
            const classes = ruleSummaryClasses(summary);
            return (
              <button
                key={`${summary.ruleId}:${summary.role}`}
                type="button"
                onClick={() => {
                    const rule = document?.businessRules?.find((r) => r.id === summary.ruleId);
                    if (!rule) { setActiveRule(summary.ruleId); return; }
                    const firstCellTarget = rule.relatedTargets
                      .filter((t): t is Extract<typeof t, { kind: 'cell' }> => t.kind === 'cell' && t.tableId === table.id)
                      .sort((a, b) => a.rowIndex - b.rowIndex || a.colIndex - b.colIndex)[0];
                    if (firstCellTarget) {
                      setActiveBusinessRuleTarget(rule.id, firstCellTarget);
                    } else {
                      setActiveRule(summary.ruleId);
                    }
                  }}
                title={summary.formula ?? summary.message}
                className={cn(
                  'flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 transition-colors',
                  classes.chip,
                  activeRuleId === summary.ruleId && 'shadow-[var(--workspace-focus-ring)]'
                )}
              >
                <span className={classes.icon}>
                  <RuleSummaryIcon summary={summary} />
                </span>
                <span>{contributionLabel(summary)}</span>
                <span className="text-[var(--workspace-text-dim)]">{classes.status}</span>
              </button>
            );
          })}
          {hiddenRules > 0 && (
            <span className="shrink-0 text-[var(--workspace-text-dim)]">
              +{hiddenRules} more rule{hiddenRules !== 1 ? 's' : ''}
            </span>
          )}
        </div>
      )}

      <div ref={tableViewportRef} className="review-scroll overflow-x-auto">
        <table
          className="table-grid table-fixed border-collapse"
          style={{ width: `${tableWidth}px` }}
        >
          <colgroup>
            <col style={{ width: `${ROW_NUMBER_COLUMN_WIDTH}px` }} />
            {visibleColumnIndexes.map((colIndex) => (
              <col
                key={table.columnDefs[colIndex].id}
                style={{ width: `${renderedColumnWidths[colIndex] ?? DEFAULT_COLUMN_WIDTH}px` }}
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="text-center" style={{ width: `${ROW_NUMBER_COLUMN_WIDTH}px` }}>
                #
              </th>
              {visibleColumnIndexes.map((colIndex) => {
                const col = table.columnDefs[colIndex];
                const width = renderedColumnWidths[colIndex] ?? DEFAULT_COLUMN_WIDTH;
                const resizeWidth = columnWidths[colIndex] ?? DEFAULT_COLUMN_WIDTH;
                return (
                  <TableColumnHeader
                    key={col.id}
                    table={table}
                    column={col}
                    colIndex={colIndex}
                    width={width}
                    resizeWidth={resizeWidth}
                    isResizingColumn={isResizingColumn}
                    isDropTarget={dropTargetColIndex === colIndex}
                    isDragSource={dragSourceColIndex === colIndex}
                    onColumnSelect={handleColumnSelect}
                    onColumnDragStart={handleColumnDragStart}
                    onDragEnd={handleDragEnd}
                    onColumnDragOver={handleColumnDragOver}
                    onColumnDrop={handleColumnDrop}
                    onColumnResizeStart={handleColumnResizeStart}
                  />
                );
              })}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIndex) => {
              const rowActive = activeCell?.tableId === table.id && activeCell.rowIndex === rowIndex;
              const contextLabel = rowContextLabel(document, table.id, rowIndex);
              const reviewableCells = row.cells.filter((_, colIndex) =>
                isReviewableTableCell(document, table.id, colIndex)
              );
              return (
                <tr key={rowIndex} className={cn('group', rowActive ? 'active-row' : '')}>
                  <td
                    className="p-0 text-center text-xs text-[var(--workspace-text-dim)]"
                    style={{ borderLeft: `3px solid ${rowRailColor(reviewableCells, thresholds)}` }}
                    title={contextLabel || undefined}
                  >
                    <div className="flex h-full min-h-7 items-center justify-center">
                      <span className="group-hover:hidden">{rowIndex + 1}</span>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleDeleteRow(rowIndex);
                        }}
                        className="hidden h-6 w-6 items-center justify-center rounded text-[var(--workspace-text-dim)] transition-colors hover:bg-[var(--workspace-danger-soft)] hover:text-[var(--workspace-danger-text)] group-hover:flex"
                        title={`Delete row ${rowIndex + 1}`}
                        aria-label={`Delete row ${rowIndex + 1}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                  {visibleColumnIndexes.map((colIndex) => {
                    const cell = row.cells[colIndex];
                    return (
                      <TableCell
                        key={colIndex}
                        cell={cell}
                        isActive={
                          activeCell?.tableId === table.id &&
                          activeCell.rowIndex === rowIndex &&
                          activeCell.colIndex === colIndex
                        }
                        isSelected={selectedCellKeys.has(cellKey(rowIndex, colIndex))}
                        isDragSource={dragCellKeys.has(cellKey(rowIndex, colIndex))}
                        isDropTarget={dropTargetColIndex === colIndex}
                        isDropTargetCell={
                          dropTargetCell?.rowIndex === rowIndex && dropTargetCell.colIndex === colIndex
                        }
                        dragDisabled={isResizingColumn}
                        tableId={table.id}
                        rowIndex={rowIndex}
                        colIndex={colIndex}
                        onCellClick={handleCellSelection}
                        onCellDragStart={handleCellDragStart}
                        onDragEnd={handleDragEnd}
                        onCellDragOver={handleCellDragOver}
                        onCellDrop={handleCellDrop}
                      />
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <button
        onClick={() => {
          addTableRow(table.id);
          // Focus the first cell of the newly added row
          setActiveCell({ tableId: table.id, rowIndex: table.rows.length, colIndex: 0 });
        }}
        className="flex w-full items-center gap-1.5 border-t border-[color:var(--workspace-border)] px-[var(--workspace-panel-px)] py-[calc(var(--workspace-panel-py)-1px)] text-xs text-[var(--workspace-text-muted)] transition-colors hover:bg-[var(--workspace-hover)] hover:text-[var(--workspace-text)]"
      >
        <Plus size={11} />
        Add row
      </button>
    </div>
  );
}
