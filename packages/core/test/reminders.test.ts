import { describe, expect, it } from "vitest";
import { createTask, upcomingReminders } from "../src/index.js";

const due = "2026-12-10T17:00:00.000Z";
const at = (m: number) => Date.parse(due) - m * 60_000;

describe("upcomingReminders", () => {
  it("lists future reminders of open tasks, soonest first, with stable ids", () => {
    const a = { ...createTask({ title: "a" }), id: "a", dueDate: due, reminders: [0, 60] };
    const done = { ...createTask({ title: "done" }), id: "d", dueDate: due, reminders: [0], status: "completed" as const };
    const gone = { ...createTask({ title: "gone" }), id: "g", dueDate: due, reminders: [0], deleted: true };
    const none = { ...createTask({ title: "none" }), id: "n", dueDate: due };
    const r = upcomingReminders([a, done, gone, none], at(120), at(-1));
    expect(r.map((x) => x.minutes)).toEqual([60, 0]);
    expect(r[0]!.at).toBe(at(60));
    expect(upcomingReminders([a], at(120), at(-1))[0]!.id).toBe(r[0]!.id);
    expect(r[0]!.id).not.toBe(r[1]!.id);
    expect(r.every((x) => x.id > 0 && x.id < 2 ** 31)).toBe(true);
  });

  it("skips reminders already past and respects the limit", () => {
    const a = { ...createTask({ title: "a" }), id: "a", dueDate: due, reminders: [0, 60, 1440] };
    expect(upcomingReminders([a], at(60), at(-1)).map((x) => x.minutes)).toEqual([0]);
    expect(upcomingReminders([a], 0, Infinity, 2).map((x) => x.minutes)).toEqual([1440, 60]);
  });
});
