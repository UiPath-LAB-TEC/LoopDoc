'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Clock, CheckCircle, Circle, Loader, UserCheck, ChevronRight, Download, Trash2 } from 'lucide-react';
import { useQueueStore, type QueueTask, type TaskStatus } from '@/store/useQueueStore';
import { useDocumentStore } from '@/store/useDocumentStore';
import { cn } from '@/lib/utils';

type Filter = 'all' | TaskStatus;

function formatTime(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}h ${m}m`;
}

function StatusBadge({ status }: { status: TaskStatus }) {
  if (status === 'completed') {
    return (
      <span className="flex items-center gap-1 text-[var(--workspace-success-text)] text-xs">
        <CheckCircle size={11} /> Completed
      </span>
    );
  }
  if (status === 'in_progress') {
    return (
      <span className="flex items-center gap-1 text-[var(--workspace-accent-strong,var(--workspace-accent))] text-xs">
        <Loader size={11} className="animate-spin" /> In Progress
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-[var(--workspace-text-muted)] text-xs">
      <Circle size={11} /> Pending
    </span>
  );
}

function downloadValidated(task: QueueTask) {
  if (!task.validatedOutput) return;
  const json = JSON.stringify(task.validatedOutput, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `validatedExtractionResults_${task.documentId}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function TaskList() {
  const router = useRouter();
  const tasks = useQueueStore((s) => s.tasks);
  const userName = useQueueStore((s) => s.userName);
  const claimTask = useQueueStore((s) => s.claimTask);
  const setActiveTask = useQueueStore((s) => s.setActiveTask);
  const clearCompleted = useQueueStore((s) => s.clearCompleted);
  const deleteTask = useQueueStore((s) => s.deleteTask);
  const nextPendingTaskId = useQueueStore((s) => s.nextPendingTaskId);
  const loadFromTaskState = useDocumentStore((s) => s.loadFromTaskState);
  const setMedia = useDocumentStore((s) => s.setMedia);
  const clearMedia = useDocumentStore((s) => s.clearMedia);

  const [filter, setFilter] = useState<Filter>('all');

  const visible = useMemo(() => {
    if (filter === 'all') return tasks;
    return tasks.filter((t) => t.status === filter);
  }, [tasks, filter]);

  const counts = useMemo(() => ({
    all: tasks.length,
    pending: tasks.filter((t) => t.status === 'pending').length,
    in_progress: tasks.filter((t) => t.status === 'in_progress').length,
    completed: tasks.filter((t) => t.status === 'completed').length,
  }), [tasks]);

  const avgHandlingTime = useMemo(() => {
    const done = tasks.filter((t) => t.status === 'completed' && t.activeSeconds > 0);
    if (done.length === 0) return null;
    return done.reduce((s, t) => s + t.activeSeconds, 0) / done.length;
  }, [tasks]);

  function openTask(task: QueueTask) {
    if (task.status === 'completed') return;
    if (task.assignedTo && task.assignedTo !== userName) return;
    if (!task.assignedTo) claimTask(task.id);
    setActiveTask(task.id, { resetActiveTime: task.status === 'pending' });
    if (task.documentState) loadFromTaskState(task.documentState);
    if (task.media) {
      setMedia(task.media.url, task.media.type);
    } else {
      clearMedia();
    }
    router.push('/review');
  }

  function startNext() {
    const id = nextPendingTaskId();
    if (!id) return;
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    openTask(task);
  }

  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'pending', label: 'Pending' },
    { key: 'in_progress', label: 'In Progress' },
    { key: 'completed', label: 'Completed' },
  ];

  if (tasks.length === 0) return null;

  return (
    <div className="w-full max-w-4xl mx-auto">
      {/* Stats bar */}
      <div className="flex items-center gap-6 mb-4 text-xs text-[var(--workspace-text-muted)]">
        <span>{counts.pending} pending</span>
        <span className="text-[var(--workspace-accent-strong,var(--workspace-accent))]">{counts.in_progress} in progress</span>
        <span className="text-[var(--workspace-success-text)]">{counts.completed} completed</span>
        {avgHandlingTime !== null && (
          <span className="flex items-center gap-1 text-[var(--workspace-text-muted)]">
            <Clock size={10} />
            Avg handling time: {formatTime(avgHandlingTime)}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {counts.completed > 0 && (
            <button
              onClick={clearCompleted}
              className="flex items-center gap-1 text-[var(--workspace-text-muted)] hover:text-[var(--workspace-text-secondary)] transition-colors"
            >
              <Trash2 size={11} /> Clear completed
            </button>
          )}
          {counts.pending + counts.in_progress > 0 && (
            <button
              onClick={startNext}
              className="flex items-center gap-1.5 bg-[var(--workspace-accent)] hover:bg-[var(--workspace-accent-strong)] text-white px-3 py-1.5 rounded-lg transition-colors font-medium"
            >
              Start next <ChevronRight size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 mb-2 border-b border-[color:var(--workspace-border)]">
        {filters.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className={cn(
              'px-3 py-1.5 text-xs transition-colors border-b-2 -mb-px',
              filter === key
                ? 'text-[var(--workspace-text)] border-[color:var(--workspace-accent)]'
                : 'text-[var(--workspace-text-muted)] border-transparent hover:text-[var(--workspace-text-secondary)]'
            )}
          >
            {label}
            <span className="ml-1.5 text-[var(--workspace-text-muted)]">{counts[key]}</span>
          </button>
        ))}
      </div>

      {/* Task rows */}
      <div className="divide-y divide-[color:var(--workspace-border)]">
        {visible.length === 0 && (
          <div className="py-8 text-center text-xs text-[var(--workspace-text-muted)]">No tasks in this filter</div>
        )}
        {visible.map((task) => {
          const locked = task.status === 'completed';
          const otherUser = task.assignedTo && task.assignedTo !== userName;
          const clickable = !locked && !otherUser;

          return (
            <div
              key={task.id}
              onClick={() => clickable && openTask(task)}
              className={cn(
                'flex items-center gap-4 px-2 py-3 rounded transition-colors text-sm',
                clickable && 'cursor-pointer hover:bg-[var(--workspace-hover)]',
                locked && 'opacity-60',
              )}
            >
              {/* Status */}
              <div className="w-24 shrink-0">
                <StatusBadge status={task.status} />
              </div>

              {/* Doc info */}
              <div className="flex-1 min-w-0">
                <p className="text-[var(--workspace-text)] truncate text-xs font-medium">{task.documentTypeName}</p>
                <p className="text-[var(--workspace-text-muted)] text-xs truncate">{task.documentId}</p>
              </div>

              {/* Vendor */}
              <div className="w-28 shrink-0 text-xs text-[var(--workspace-text-muted)] truncate">{task.vendorName}</div>

              {/* Assignment */}
              <div className="w-28 shrink-0">
                {task.assignedTo ? (
                  <span className="flex items-center gap-1 text-xs text-[var(--workspace-text-muted)]">
                    <UserCheck size={11} className="shrink-0" />
                    <span className="truncate">{task.assignedTo}</span>
                  </span>
                ) : (
                  <span className="text-xs text-[var(--workspace-text-muted)]">Unassigned</span>
                )}
              </div>

              {/* Active time */}
              <div className="w-16 shrink-0 text-right text-xs text-[var(--workspace-text-muted)]">
                {task.activeSeconds > 0 ? (
                  <span className="flex items-center justify-end gap-1">
                    <Clock size={10} />
                    {formatTime(task.activeSeconds)}
                  </span>
                ) : '—'}
              </div>

              {/* Action */}
              <div className="w-28 shrink-0 flex justify-end items-center gap-2">
                {task.status === 'completed' && task.validatedOutput && (
                  <button
                    onClick={(e) => { e.stopPropagation(); downloadValidated(task); }}
                    className="flex items-center gap-1 text-xs text-[var(--workspace-text-muted)] hover:text-[var(--workspace-text)] transition-colors"
                  >
                    <Download size={11} /> JSON
                  </button>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteTask(task.id);
                  }}
                  className="text-[var(--workspace-text-muted)] hover:text-[var(--workspace-danger-text)] transition-colors"
                  title="Delete task"
                >
                  <Trash2 size={12} />
                </button>
                {clickable && (
                  <ChevronRight size={14} className="text-[var(--workspace-text-muted)]" />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
