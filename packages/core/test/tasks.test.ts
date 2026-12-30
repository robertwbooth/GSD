import { describe, expect, it } from "vitest";
import { completeTask, createTask, descendants, reorder, repeatCompletions, repeatHistory, subtaskProgress } from "../src/tasks.js";
import { describeRepeat, nextOccurrence } from "../src/repeat.js";

const now = new Date(2026, 10, 25, 9, 0);

describe("repeat rules", () => {
  it("moves weekly tasks to the next matching weekday", () => {
    const due = new Date(2026, 10, 23, 0, 0); // Monday
    const next = nextOccurrence({ rrule: "FREQ=WEEKLY;BYDAY=MO,TH" }, due, now)!;
    expect([next.getMonth(), next.getDate()]).toEqual([10, 26]);
  });

  it("keeps local time across daylight saving changes", () => {
    const due = new Date(2026, 9, 31, 8, 0); // Sat 31 Oct, PDT
    const next = nextOccurrence({ rrule: "FREQ=DAILY;INTERVAL=2" }, due, due)!; // Mon 2 Nov, PST
    expect([next.getDate(), next.getHours()]).toEqual([2, 8]);
  });

  it("counts from completion when asked", () => {
    const due = new Date(2026, 10, 1, 10, 0);
    const next = nextOccurrence({ rrule: "FREQ=DAILY;INTERVAL=3", fromCompletion: true }, due, now)!;
    expect([next.getDate(), next.getHours()]).toEqual([28, 10]);
  });

  it("describes rules", () => {
    expect(describeRepeat({ rrule: "FREQ=WEEKLY;BYDAY=MO" })).toBe("Every week on Monday");
  });
});

describe("completeTask", () => {
  it("completes a plain task", () => {
    const t = createTask({ title: "x" }, now);
    const r = completeTask(t, now);
    expect(r.history).toBeNull();
    expect(r.update.status).toBe("completed");
  });

  it("advances a repeating task and records history", () => {
    const t = createTask(
      {
        title: "x",
        dueDate: new Date(2026, 10, 25).toISOString(),
        repeat: { rrule: "FREQ=DAILY" },
        checklist: [{ id: "c", title: "a", done: true }],
      },
      now,
    );
    const r = completeTask(t, now);
    expect(new Date(r.update.dueDate!).getDate()).toBe(26);
    expect(r.update.status).toBeUndefined();
    expect(r.update.checklist![0]!.done).toBe(false);
    expect(r.history).toMatchObject({ title: "x", status: "completed", repeat: null });
    expect(r.history!.id).not.toBe(t.id);
  });
});

describe("overdue repeating tasks", () => {
  it("skip missed dates and land on today or later", () => {
    const t = createTask({ title: "Plan", dueDate: new Date(2025, 0, 1).toISOString(), repeat: { rrule: "FREQ=MONTHLY;BYMONTHDAY=1" } }, now);
    const r = completeTask(t, now);
    const next = new Date(r.update.dueDate!);
    expect([next.getFullYear(), next.getMonth(), next.getDate()]).toEqual([2026, 11, 1]);
    expect(r.history!.dueDate).toBe(t.dueDate);
  });

  it("move a daily task missed yesterday to today", () => {
    const t = createTask({ title: "d", dueDate: new Date(2026, 10, 20).toISOString(), repeat: { rrule: "FREQ=DAILY" } }, now);
    expect(new Date(completeTask(t, now).update.dueDate!).getDate()).toBe(25);
  });

  it("move a timed task past the current time", () => {
    const t = createTask({ title: "t", allDay: false, dueDate: new Date(2026, 10, 25, 8, 0).toISOString(), repeat: { rrule: "FREQ=HOURLY;INTERVAL=2" } }, now);
    expect(new Date(completeTask(t, now).update.dueDate!).getHours()).toBe(10);
  });

  it("still advances a task due today to the next date", () => {
    const t = createTask({ title: "w", dueDate: new Date(2026, 10, 25).toISOString(), repeat: { rrule: "FREQ=WEEKLY" } }, now);
    expect(new Date(completeTask(t, now).update.dueDate!).getDate()).toBe(2);
  });
});

describe("repeatHistory", () => {
  it("finds completed copies of the same task, newest first", () => {
    const t = createTask({ title: "Review", listId: "l", repeat: { rrule: "FREQ=WEEKLY" } });
    const a = { ...t, id: "a", status: "completed" as const, completedAt: "2026-01-01T00:00:00Z", repeat: null };
    const b = { ...t, id: "b", status: "completed" as const, completedAt: "2026-02-01T00:00:00Z", repeat: null };
    const other = { ...a, id: "c", listId: "m" };
    expect(repeatHistory(t, [t, a, b, other]).map((x) => x.id)).toEqual(["b", "a"]);
  });
});

describe("repeatCompletions", () => {
  it("lists completions of all repeating tasks but not one-off tasks", () => {
    const r = createTask({ title: "Gym", listId: "l", repeat: { rrule: "FREQ=DAILY" } });
    const done = { ...r, id: "d1", repeat: null, status: "completed" as const, completedAt: "2026-03-01T00:00:00Z" };
    const ended = createTask({ title: "Course", repeat: { rrule: "FREQ=WEEKLY" }, status: "completed", completedAt: "2026-04-01T00:00:00Z" });
    const oneOff = createTask({ title: "Call", status: "completed", completedAt: "2026-05-01T00:00:00Z" });
    expect(repeatCompletions([r, done, ended, oneOff]).map((t) => t.title)).toEqual(["Course", "Gym"]);
  });
});

describe("descendants", () => {
  it("finds nested subtasks", () => {
    const a = createTask({ title: "a" });
    const b = createTask({ title: "b", parentId: a.id });
    const c = createTask({ title: "c", parentId: b.id });
    const d = createTask({ title: "d" });
    expect(descendants([a, b, c, d], a.id).map((t) => t.title).sort()).toEqual(["b", "c"]);
  });
});

describe("subtasks", () => {
  const parent = createTask({ title: "Trip" }, now);
  const kids = ["Book ferry", "Pack bags", "Charge camera"].map((title, i) => createTask({ title, parentId: parent.id, sortOrder: 100 + i * 10 }, now));

  it("counts done direct subtasks and skips deleted ones", () => {
    const tasks = [parent, { ...kids[0]!, status: "completed" as const }, kids[1]!, { ...kids[2]!, deleted: true }];
    expect(subtaskProgress(tasks, parent.id)).toEqual({ done: 1, total: 2 });
    expect(subtaskProgress(tasks, kids[1]!.id)).toEqual({ done: 0, total: 0 });
  });

  it("moves an item and renumbers only what changed", () => {
    const changes = reorder(kids, kids[2]!.id, 0);
    const order = [...kids].map((k) => ({ ...k, sortOrder: changes.get(k.id) ?? k.sortOrder })).sort((a, b) => a.sortOrder - b.sortOrder);
    expect(order.map((k) => k.title)).toEqual(["Charge camera", "Book ferry", "Pack bags"]);
    expect(reorder(kids, kids[1]!.id, 1).size).toBe(0);
    expect(reorder(kids, "missing", 0).size).toBe(0);
  });

  it("clamps a move past the end", () => {
    const changes = reorder(kids, kids[0]!.id, 99);
    const order = [...kids].map((k) => ({ ...k, sortOrder: changes.get(k.id) ?? k.sortOrder })).sort((a, b) => a.sortOrder - b.sortOrder);
    expect(order.map((k) => k.title)).toEqual(["Pack bags", "Charge camera", "Book ferry"]);
  });
});
