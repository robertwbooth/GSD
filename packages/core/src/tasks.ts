import { newId } from "./ids.js";
import { startOfDay } from "./dates.js";
import { nextOccurrence } from "./repeat.js";
import { INBOX_ID, type Task, type TaskList } from "./types.js";

export function createTask(fields: Partial<Task> & { title: string }, now = new Date()): Task {
  return {
    id: newId(),
    description: "",
    listId: INBOX_ID,
    parentId: null,
    sectionId: null,
    tags: [],
    priority: 0,
    startDate: null,
    dueDate: null,
    allDay: true,
    repeat: null,
    reminders: [],
    checklist: [],
    status: "open",
    completedAt: null,
    estimateMinutes: null,
    sortOrder: now.getTime(),
    createdAt: now.toISOString(),
    deleted: false,
    sourceId: null,
    ...fields,
  };
}

export function createList(fields: Partial<TaskList> & { name: string }, now = new Date()): TaskList {
  return {
    id: newId(),
    color: null,
    folderId: null,
    viewMode: "list",
    sortOrder: now.getTime(),
    deleted: false,
    sourceId: null,
    ...fields,
  };
}

export interface CompleteResult {
  /** Changes to apply to the task itself. */
  update: Partial<Task>;
  /** For repeating tasks, a completed copy recording this occurrence. */
  history: Task | null;
}

/**
 * Complete a task. A repeating task moves to its next date and stays open, and a
 * completed copy is kept as history, as TickTick does.
 */
export function completeTask(task: Task, now = new Date()): CompleteResult {
  if (task.repeat && task.dueDate) {
    let next = nextOccurrence(task.repeat, new Date(task.dueDate), now);
    // An overdue task skips the dates that have already passed, so it lands on
    // today or later instead of the next missed date.
    const floor = task.allDay ? startOfDay(now) : now;
    for (let i = 0; next && next < floor && i < 5000; i++) next = nextOccurrence({ ...task.repeat, fromCompletion: false }, next, now);
    if (next) {
      const history: Task = {
        ...task,
        id: newId(),
        repeat: null,
        status: "completed",
        completedAt: now.toISOString(),
      };
      let startDate = task.startDate;
      if (startDate) {
        const shift = next.getTime() - new Date(task.dueDate).getTime();
        startDate = new Date(new Date(startDate).getTime() + shift).toISOString();
      }
      return {
        update: {
          dueDate: next.toISOString(),
          startDate,
          checklist: task.checklist.map((c) => ({ ...c, done: false })),
        },
        history,
      };
    }
  }
  return { update: { status: "completed", completedAt: now.toISOString() }, history: null };
}

export function reopenTask(): Partial<Task> {
  return { status: "open", completedAt: null };
}

/** Default ordering: dated tasks first by date, then priority (high first), then manual order. */
export function compareTasks(a: Task, b: Task): number {
  const ad = a.dueDate ? Date.parse(a.dueDate) : Infinity;
  const bd = b.dueDate ? Date.parse(b.dueDate) : Infinity;
  if (ad !== bd) return ad - bd;
  if (a.priority !== b.priority) return b.priority - a.priority;
  return a.sortOrder - b.sortOrder;
}

/** All descendants of a task (subtasks at any depth). */
export function descendants(tasks: Task[], id: string): Task[] {
  const out: Task[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const t of tasks) {
      if (t.parentId === cur && !t.deleted) {
        out.push(t);
        stack.push(t.id);
      }
    }
  }
  return out;
}

/**
 * Past completions of a repeating task. Each completion leaves a completed copy with the
 * same title, list and parent (TickTick backups have the same copies), newest first.
 */
export function repeatHistory(task: Task, tasks: Task[]): Task[] {
  const title = task.title.trim();
  return tasks
    .filter(
      (t) =>
        t.id !== task.id && !t.deleted && t.status !== "open" && t.title.trim() === title &&
        t.listId === task.listId && (t.parentId ?? null) === (task.parentId ?? null),
    )
    .sort((a, b) => Date.parse(b.completedAt ?? b.dueDate ?? "0") - Date.parse(a.completedAt ?? a.dueDate ?? "0"));
}

/**
 * Every completion of every repeating task, newest first: the completed copies left by
 * each tick (or imported from TickTick), plus repeating tasks that were finished outright.
 */
export function repeatCompletions(tasks: Task[]): Task[] {
  const key = (t: Task) => `${t.listId}\u0000${t.parentId ?? ""}\u0000${t.title.trim()}`;
  const repeating = new Set(tasks.filter((t) => t.repeat && !t.deleted).map(key));
  return tasks
    .filter((t) => !t.deleted && t.status !== "open" && (t.repeat || repeating.has(key(t))))
    .sort((a, b) => Date.parse(b.completedAt ?? "0") - Date.parse(a.completedAt ?? "0"));
}

/** How many of a task's direct subtasks are done, for the "2/5" count on its row. */
export function subtaskProgress(tasks: Task[], id: string): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const t of tasks) {
    if (t.parentId !== id || t.deleted) continue;
    total++;
    if (t.status !== "open") done++;
  }
  return { done, total };
}

/**
 * Move one item to another position in an ordered list (by sortOrder) and return the new
 * sortOrder of every item whose order changed. `to` is the index the item ends up at.
 */
export function reorder<T extends { id: string; sortOrder: number }>(items: T[], id: string, to: number): Map<string, number> {
  const ordered = [...items].sort((a, b) => a.sortOrder - b.sortOrder);
  const from = ordered.findIndex((i) => i.id === id);
  const changes = new Map<string, number>();
  if (from < 0) return changes;
  const target = Math.max(0, Math.min(ordered.length - 1, to));
  if (target === from) return changes;
  const [moved] = ordered.splice(from, 1);
  ordered.splice(target, 0, moved!);
  // Renumber in steps so later inserts (which use Date.now()) still land at the end.
  const base = Math.min(...items.map((i) => i.sortOrder));
  ordered.forEach((item, i) => {
    const next = base + i;
    if (item.sortOrder !== next) changes.set(item.id, next);
  });
  return changes;
}
