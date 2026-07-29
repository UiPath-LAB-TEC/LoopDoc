import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { detectAndNormalize } from '@/lib/adapters/registry';
import { prepareDocumentForReview } from '@/lib/documentPreparation';
import { applyTableColumnNameOverrides } from '@/lib/tableColumnPreferences';
import { parsePredictedIndexCodes } from '@/lib/indexing/state';
import { useReviewPreferencesStore } from './useReviewPreferencesStore';
import type { CanonicalDocument } from '@/types/canonical';

export type TaskStatus = 'pending' | 'in_progress' | 'completed';
export type TaskMediaType = 'image' | 'pdf';

export interface TaskMedia {
  url: string;
  type: TaskMediaType;
}

export interface QueueTask {
  id: string;
  rawJson: unknown;
  documentId: string;
  documentTypeName: string;
  documentType: string;
  vendorId: string;
  vendorName: string;
  status: TaskStatus;
  assignedTo: string | null;
  claimedAt: string | null;
  createdAt: string;
  completedAt: string | null;
  /** Accumulated seconds of active, focused review time */
  activeSeconds: number;
  /** Saved editing state — restored when task is reopened */
  documentState: CanonicalDocument | null;
  media: TaskMedia | null;
  validatedOutput: object | null;
}

interface QueueStore {
  // ── User ────────────────────────────────────────────────────────────────────
  userName: string | null;
  setUserName(name: string): void;

  // ── Queue ───────────────────────────────────────────────────────────────────
  tasks: QueueTask[];
  activeTaskId: string | null;

  // ── Actions ─────────────────────────────────────────────────────────────────
  addTasks(rawJsonList: unknown[], mediaList?: Array<TaskMedia | null | undefined>): void;
  setActiveTask(taskId: string | null, options?: { resetActiveTime?: boolean }): void;

  claimTask(taskId: string): void;
  unclaimTask(taskId: string): void;

  /** Accumulate active seconds for the current task */
  tickActiveTime(taskId: string, seconds: number): void;

  /** Save mid-review document state back to the task */
  saveTaskState(taskId: string, state: CanonicalDocument): void;

  /** Mark task complete and store the validated output */
  completeTask(taskId: string, validatedOutput: object): void;

  /** Permanently remove one task from the local queue */
  deleteTask(taskId: string): void;

  /** Return the next pending (or in_progress unclaimed) task id */
  nextPendingTaskId(): string | null;

  clearCompleted(): void;
}

function makeId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function topLevelIndexCodes(raw: unknown): unknown {
  return raw &&
    typeof raw === 'object' &&
    Object.prototype.hasOwnProperty.call(raw, 'indexCodes')
    ? (raw as { indexCodes?: unknown }).indexCodes
    : undefined;
}

export const useQueueStore = create<QueueStore>()(
  persist(
    (set, get) => ({
      userName: null,
      tasks: [],
      activeTaskId: null,

      setUserName(name) {
        set({ userName: name.trim() });
      },

      addTasks(rawJsonList, mediaList = []) {
        const now = new Date().toISOString();
        const preferences = useReviewPreferencesStore.getState();
        const columnNames = preferences.tableColumnNames;
        const newTasks: QueueTask[] = rawJsonList.map((raw, index) => {
          const { vendorId, vendorName, document } = detectAndNormalize(raw);
          const indexing = parsePredictedIndexCodes(topLevelIndexCodes(raw));
          const documentState = prepareDocumentForReview(
            {
              ...applyTableColumnNameOverrides(document, columnNames),
              ...(indexing === undefined ? {} : { indexing }),
            },
            {
              autoConfirmPassedRuleValues: preferences.autoConfirmPassedRuleValues,
            }
          );
          return {
            id: makeId(),
            rawJson: raw,
            documentId: documentState.documentId,
            documentTypeName: documentState.documentTypeName,
            documentType: documentState.documentType,
            vendorId,
            vendorName,
            status: 'pending',
            assignedTo: null,
            claimedAt: null,
            createdAt: now,
            completedAt: null,
            activeSeconds: 0,
            documentState, // initial parsed state
            media: mediaList[index] ?? null,
            validatedOutput: null,
          };
        });
        set((s) => ({ tasks: [...s.tasks, ...newTasks] }));
      },

      setActiveTask(taskId, options) {
        set((s) => {
          const tasks = s.tasks.map((t) => {
            if (t.id === taskId && options?.resetActiveTime) {
              const status: TaskStatus = t.status === 'pending' ? 'in_progress' : t.status;
              return {
                ...t,
                status,
                activeSeconds: 0,
              };
            }
            if (t.id === taskId && t.status === 'pending') {
              return { ...t, status: 'in_progress' as TaskStatus };
            }
            return t;
          });
          return { tasks, activeTaskId: taskId };
        });
      },

      claimTask(taskId) {
        const { userName } = get();
        if (!userName) return;
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId
              ? { ...t, assignedTo: userName, claimedAt: new Date().toISOString() }
              : t
          ),
        }));
      },

      unclaimTask(taskId) {
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId ? { ...t, assignedTo: null, claimedAt: null } : t
          ),
        }));
      },

      tickActiveTime(taskId, seconds) {
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId ? { ...t, activeSeconds: t.activeSeconds + seconds } : t
          ),
        }));
      },

      saveTaskState(taskId, state) {
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId ? { ...t, documentState: state } : t
          ),
        }));
      },

      completeTask(taskId, validatedOutput) {
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: 'completed',
                  completedAt: new Date().toISOString(),
                  validatedOutput,
                }
              : t
          ),
          activeTaskId: null,
        }));
      },

      deleteTask(taskId) {
        set((s) => ({
          tasks: s.tasks.filter((t) => t.id !== taskId),
          activeTaskId: s.activeTaskId === taskId ? null : s.activeTaskId,
        }));
      },

      nextPendingTaskId() {
        const { tasks, userName } = get();
        // Prefer tasks assigned to the current user, then unassigned
        const mine = tasks.find(
          (t) => t.status !== 'completed' && t.assignedTo === userName
        );
        if (mine) return mine.id;
        const unassigned = tasks.find(
          (t) => t.status === 'pending' && t.assignedTo === null
        );
        return unassigned?.id ?? null;
      },

      clearCompleted() {
        set((s) => ({ tasks: s.tasks.filter((t) => t.status !== 'completed') }));
      },
    }),
    {
      name: 'loopdoc-queue',
      // Don't persist rawJson — it's large and can be re-added; persist everything else
      partialize: (s) => ({
        ...s,
        tasks: s.tasks.map((t) => ({ ...t, rawJson: null })),
      }),
    }
  )
);
