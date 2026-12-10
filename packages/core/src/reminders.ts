import type { Task } from "./types.js";

export interface UpcomingReminder {
  /** Stable key: the same task, due date and offset always give the same key. */
  key: string;
  /** A positive 31-bit number derived from the key, for systems that want integer ids. */
  id: number;
  task: Task;
  minutes: number;
  at: number;
}

function hash31(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 1) || 1;
}

/**
 * Reminders that will go off after `from` and no later than `to`, soonest first.
 * Only open, undeleted tasks with a due date count.
 */
export function upcomingReminders(tasks: Iterable<Task>, from: number, to: number, limit = Infinity): UpcomingReminder[] {
  const out: UpcomingReminder[] = [];
  for (const task of tasks) {
    if (task.deleted || task.status !== "open" || !task.dueDate || !task.reminders?.length) continue;
    const due = Date.parse(task.dueDate);
    if (Number.isNaN(due)) continue;
    for (const minutes of task.reminders) {
      const at = due - minutes * 60_000;
      if (at <= from || at > to) continue;
      const key = `${task.id}|${task.dueDate}|${minutes}`;
      out.push({ key, id: hash31(key), task, minutes, at });
    }
  }
  out.sort((a, b) => a.at - b.at);
  return out.slice(0, limit);
}
