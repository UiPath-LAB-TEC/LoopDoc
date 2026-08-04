'use client';

import { forwardRef, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AlertTriangle, Check, Plus, Trash2 } from 'lucide-react';
import { INDEX_PARENT_CODES, childrenForParent, matchCatalogCode, normalizeIndexCodeForMatching } from '@/lib/indexing/catalog';
import { sortIndexEntriesForUi } from '@/lib/indexing/state';
import { isUiPathReadOnly } from '@/lib/uipath/readOnly';
import { cn } from '@/lib/utils';
import { useDocumentStore } from '@/store/useDocumentStore';

function matchingOption(input: string, options: string[]): string {
  const key = normalizeIndexCodeForMatching(input);
  return options.find((option) => normalizeIndexCodeForMatching(option) === key) ?? '';
}

function filteredOptions(input: string, options: string[]): string[] {
  const needle = input.trim().toLowerCase();
  if (!needle) return options;
  return options.filter((option) => option.toLowerCase().includes(needle));
}

/** Document-level indexing validation panel. */
export default function IndexingPanel() {
  const document = useDocumentStore((s) => s.document);
  const activeIndexEntryId = useDocumentStore((s) => s.activeIndexEntryId);
  const setActiveIndexEntry = useDocumentStore((s) => s.setActiveIndexEntry);
  const addIndexEntry = useDocumentStore((s) => s.addIndexEntry);
  const verifyIndexEntry = useDocumentStore((s) => s.verifyIndexEntry);
  const removeIndexEntry = useDocumentStore((s) => s.removeIndexEntry);
  const [parentInput, setParentInput] = useState('');
  const [childInput, setChildInput] = useState('');
  const [openMenu, setOpenMenu] = useState<'parent' | 'child' | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const childInputRef = useRef<HTMLInputElement>(null);
  const activeRowRef = useRef<HTMLDivElement>(null);
  const readOnly = isUiPathReadOnly();

  const indexing = document?.indexing;
  const entries = useMemo(
    () => sortIndexEntriesForUi(indexing?.entries ?? []),
    [indexing?.entries]
  );
  const unverifiedCount = entries.filter((entry) => !entry.verified).length;
  const parent = matchingOption(parentInput, INDEX_PARENT_CODES);
  const childOptions = parent ? childrenForParent(parent) : [];
  const parentOptions = filteredOptions(parentInput, INDEX_PARENT_CODES);
  const visibleChildOptions = filteredOptions(childInput, childOptions);
  const activeOptions = openMenu === 'parent' ? parentOptions : visibleChildOptions;
  const child = matchingOption(childInput, childOptions);
  const candidateCode = childInput.trim() ? `${parent} > ${child}` : parent;
  const canAdd = Boolean(parent && matchCatalogCode(candidateCode)) && !readOnly;
  const warningCount = (indexing?.warnings.length ?? 0) + entries.filter((entry) => entry.warning).length;

  useEffect(() => {
    setHighlightedIndex(0);
  }, [openMenu, parentInput, childInput]);

  useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: 'nearest' });
    activeRowRef.current?.focus();
  }, [activeIndexEntryId]);

  function selectOption(option: string) {
    if (openMenu === 'parent') {
      setParentInput(option);
      setChildInput('');
      setOpenMenu('child');
      window.setTimeout(() => childInputRef.current?.focus(), 0);
      return;
    }

    if (openMenu === 'child') {
      setChildInput(option);
      setOpenMenu(null);
    }
  }

  function addCurrentEntry() {
    if (!canAdd) return;
    addIndexEntry(parent, child || undefined);
    setParentInput('');
    setChildInput('');
    setOpenMenu(null);
  }

  function onTypeaheadKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') return;

    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      addCurrentEntry();
      return;
    }

    if (!openMenu || activeOptions.length === 0) return;

    if (e.key === 'Tab') {
      e.preventDefault();
      setHighlightedIndex((current) =>
        e.shiftKey
          ? (current - 1 + activeOptions.length) % activeOptions.length
          : (current + 1) % activeOptions.length
      );
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      selectOption(activeOptions[highlightedIndex] ?? activeOptions[0]);
    }
  }

  if (!document || indexing === undefined) return null;

  return (
    <section className="border-b border-[color:var(--workspace-border)] bg-[var(--workspace-panel)]">
      <div className="flex items-center justify-between gap-2 px-[var(--workspace-panel-px)] py-[calc(var(--workspace-panel-py)-3px)]">
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-[0.12em] text-[var(--workspace-text-muted)]">Indexing</span>
          <span className="text-xs text-[var(--workspace-text-secondary)]">
            {entries.length} selected{unverifiedCount > 0 ? ` · ${unverifiedCount} to verify` : ''}
          </span>
        </div>
        {warningCount > 0 && (
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--workspace-warning-text)]">
            <AlertTriangle size={12} />
            {warningCount} warning{warningCount === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <div className="space-y-2 px-[var(--workspace-panel-px)] pb-3">
        {indexing.warnings.length > 0 && (
          <div className="rounded-md border border-[color:var(--workspace-warning-border)] bg-[var(--workspace-warning-soft)] px-2 py-1.5 text-[11px] text-[var(--workspace-warning-text)]">
            {indexing.warnings.join(' ')}
          </div>
        )}

        <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
          <TypeaheadInput
            label="Parent"
            value={parentInput}
            disabled={readOnly}
            options={parentOptions}
            open={openMenu === 'parent'}
            highlightedIndex={highlightedIndex}
            onChange={(value) => {
              setParentInput(value);
              setChildInput('');
              setOpenMenu('parent');
            }}
            onFocus={() => setOpenMenu('parent')}
            onKeyDown={onTypeaheadKeyDown}
            onSelect={selectOption}
          />
          <TypeaheadInput
            ref={childInputRef}
            label="Child"
            value={childInput}
            disabled={readOnly || !parent}
            options={visibleChildOptions}
            open={openMenu === 'child'}
            highlightedIndex={highlightedIndex}
            placeholder={parent ? 'Optional child' : 'Select parent'}
            onChange={(value) => {
              setChildInput(value);
              setOpenMenu('child');
            }}
            onFocus={() => setOpenMenu('child')}
            onKeyDown={onTypeaheadKeyDown}
            onSelect={selectOption}
          />
          <button
            type="button"
            disabled={!canAdd}
            onClick={addCurrentEntry}
            title="Add index code (Shift Enter)"
            className="inline-flex h-8 items-center gap-1.5 self-end rounded-md border border-[color:var(--workspace-border)] px-2 text-xs font-medium text-[var(--workspace-text-secondary)] transition-colors hover:border-[color:var(--workspace-accent-border)] hover:text-[var(--workspace-text)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus size={13} />
            Add <span className="text-[10px] text-[var(--workspace-text-muted)]">⇧ Enter</span>
          </button>
        </div>

        <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
          {entries.length === 0 ? (
            <div className="rounded-md border border-dashed border-[color:var(--workspace-border)] px-3 py-3 text-center text-xs text-[var(--workspace-text-muted)]">
              0 selected
            </div>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                ref={entry.id === activeIndexEntryId ? activeRowRef : undefined}
                role="button"
                tabIndex={0}
                onClick={() => setActiveIndexEntry(entry.id)}
                onFocus={() => setActiveIndexEntry(entry.id)}
                className={cn(
                  'flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs transition-colors',
                  entry.id === activeIndexEntryId
                    ? 'border-[color:var(--workspace-accent-border)] bg-[var(--workspace-accent-soft)] ring-1 ring-[color:var(--workspace-accent-border)]'
                    : 'border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] hover:border-[color:var(--workspace-accent-border)]'
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-[var(--workspace-text)]">{entry.code}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className={entry.verified ? 'text-[var(--workspace-success-text)]' : 'text-[var(--workspace-warning-text)]'}>
                      {entry.verified ? 'Confirmed' : 'Needs validation'}
                    </span>
                    {entry.warning && (
                      <span className="rounded-full border border-[color:var(--workspace-warning-border)] px-1.5 text-[var(--workspace-warning-text)]">
                        {entry.warning}
                      </span>
                    )}
                  </div>
                </div>
                {!entry.verified && (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={(e) => {
                      e.stopPropagation();
                      verifyIndexEntry(entry.id);
                    }}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--workspace-success-text)] hover:bg-[var(--workspace-panel)] disabled:opacity-45"
                    title="Verify index code"
                  >
                    <Check size={13} />
                  </button>
                )}
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeIndexEntry(entry.id);
                  }}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--workspace-text-muted)] hover:bg-[var(--workspace-panel)] hover:text-[var(--workspace-danger-text)] disabled:opacity-45"
                  title="Remove index code"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

interface TypeaheadInputProps {
  label: string;
  value: string;
  disabled: boolean;
  options: string[];
  open: boolean;
  highlightedIndex: number;
  placeholder?: string;
  onChange(value: string): void;
  onFocus(): void;
  onKeyDown(e: KeyboardEvent<HTMLInputElement>): void;
  onSelect(option: string): void;
}

const TypeaheadInput = forwardRef<HTMLInputElement, TypeaheadInputProps>(function TypeaheadInput({
  label,
  value,
  disabled,
  options,
  open,
  highlightedIndex,
  placeholder,
  onChange,
  onFocus,
  onKeyDown,
  onSelect,
}, ref) {
  return (
    <label className="relative min-w-0 text-[11px] text-[var(--workspace-text-muted)]">
      {label}
      <input
        ref={ref}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onKeyDown={onKeyDown}
        className="mt-1 h-8 w-full rounded-md border border-[color:var(--workspace-border)] bg-[var(--workspace-panel-muted)] px-2 text-xs text-[var(--workspace-text)] outline-none transition-colors focus:border-[color:var(--workspace-accent-border)] disabled:cursor-not-allowed disabled:opacity-45"
      />
      {open && options.length > 0 && !disabled && (
        <div className="absolute z-20 mt-1 max-h-40 w-full overflow-y-auto rounded-md border border-[color:var(--workspace-border)] bg-[var(--workspace-panel)] p-1 shadow-[var(--workspace-shadow)]">
          {options.map((option, index) => (
            <button
              type="button"
              key={option}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSelect(option)}
              className={cn(
                'block w-full rounded px-2 py-1 text-left text-xs text-[var(--workspace-text-secondary)] hover:bg-[var(--workspace-panel-muted)] hover:text-[var(--workspace-text)]',
                index === highlightedIndex && 'bg-[var(--workspace-accent-soft)] text-[var(--workspace-text)]'
              )}
            >
              {option}
            </button>
          ))}
        </div>
      )}
    </label>
  );
});
