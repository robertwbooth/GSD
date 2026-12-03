import { afterEach, describe, expect, it } from "vitest";
import { HybridClock, makeChange } from "@gsd/core";
import { buildApp } from "../src/app.js";
import { openDb } from "../src/db.js";
import { createPush, type PushSender } from "../src/push.js";

const sub = (n = 1) => ({ endpoint: `https://push.example.com/send/${n}`, keys: { p256dh: "BKey", auth: "auth" } });

function task(id: string, fields: Record<string, unknown>) {
  return {
    id, title: id, description: "", listId: "inbox", parentId: null, sectionId: null, tags: [], priority: 0,
    startDate: null, dueDate: null, allDay: false, repeat: null, reminders: [], checklist: [], status: "open",
    completedAt: null, estimateMinutes: null, sortOrder: 0, createdAt: "2026-12-01T00:00:00.000Z", deleted: false, sourceId: null,
    ...fields,
  };
}

function fakeSender() {
  const sent: { endpoint: string; payload: Record<string, unknown> }[] = [];
  const gone = new Set<string>();
  const send: PushSender = async (s, payload, vapid) => {
    expect(vapid.publicKey).toBeTruthy();
    if (gone.has(s.endpoint)) throw Object.assign(new Error("gone"), { statusCode: 410 });
    sent.push({ endpoint: s.endpoint, payload: JSON.parse(payload) });
  };
  return { sent, gone, send };
}

describe("reminders", () => {
  it("sends each reminder once when it comes due, and skips done tasks", async () => {
    const db = openDb(":memory:");
    const f = fakeSender();
    const push = createPush(db, f.send);
    push.subscribe(sub(), "Android");
    const clock = new HybridClock("a", () => 1000);
    const due = Date.parse("2026-12-03T17:00:00.000Z");
    db.push([
      makeChange("task", "call", task("call", { dueDate: new Date(due).toISOString(), reminders: [0, 15] }), clock.tick()),
      makeChange("task", "done", task("done", { dueDate: new Date(due).toISOString(), reminders: [15], status: "completed" }), clock.tick()),
      makeChange("task", "none", task("none", { dueDate: new Date(due).toISOString() }), clock.tick()),
    ]);

    expect(await push.check(due - 20 * 60_000)).toBe(0);
    expect(await push.check(due - 15 * 60_000)).toBe(1);
    expect(f.sent[0]!.payload).toMatchObject({ title: "call", tag: "call", url: "/#/list/inbox" });
    expect(await push.check(due - 14 * 60_000)).toBe(0);
    expect(await push.check(due + 30_000)).toBe(1);
    expect(f.sent).toHaveLength(2);
    db.close();
  });

  it("doesn't send old reminders after a long gap", async () => {
    const db = openDb(":memory:");
    const f = fakeSender();
    const push = createPush(db, f.send);
    push.subscribe(sub(), "Android");
    const due = Date.parse("2026-12-03T17:00:00.000Z");
    db.push([makeChange("task", "t", task("t", { dueDate: new Date(due).toISOString(), reminders: [0, 60] }), new HybridClock("a", () => 1).tick())]);
    await push.check(due - 3 * 60 * 60_000);
    expect(await push.check(due + 5 * 60_000)).toBe(1); // the 1-hour-before one is too old to send now
    expect(f.sent[0]!.payload.title).toBe("t");
    db.close();
  });

  it("drops devices the push service says are gone", async () => {
    const db = openDb(":memory:");
    const f = fakeSender();
    const push = createPush(db, f.send);
    push.subscribe(sub(1), "Android");
    push.subscribe(sub(2), "Mac");
    f.gone.add(sub(2).endpoint);
    expect(await push.sendAll({ title: "x", url: "/", tag: "x" })).toMatchObject({ sent: 1, failed: 1, error: "gone" });
    expect(push.subscriptions().map((s) => s.device)).toEqual(["Android"]);
    db.close();
  });
});

describe("push routes", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  afterEach(async () => app?.close());

  it("gives a stable key, subscribes, tests and unsubscribes", async () => {
    const f = fakeSender();
    app = await buildApp({ dbPath: ":memory:", password: "secret", pushSender: f.send });
    const login = await app.inject({ method: "POST", url: "/api/login", payload: { password: "secret", device: "test" } });
    const headers = { authorization: `Bearer ${login.json().token}` };

    expect((await app.inject({ method: "GET", url: "/api/push" })).statusCode).toBe(401);
    const k1 = (await app.inject({ method: "GET", url: "/api/push", headers })).json();
    const k2 = (await app.inject({ method: "GET", url: "/api/push", headers })).json();
    expect(k1.publicKey).toMatch(/^[\w-]{80,}$/);
    expect(k2.publicKey).toBe(k1.publicKey);

    expect((await app.inject({ method: "POST", url: "/api/push/test", headers, payload: {} })).statusCode).toBe(502);
    expect((await app.inject({ method: "POST", url: "/api/push/subscribe", headers, payload: { subscription: { endpoint: "http://x" } } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/push/subscribe", headers, payload: { subscription: sub(), device: "Android" } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/push", headers })).json().devices).toBe(1);

    const t = await app.inject({ method: "POST", url: "/api/push/test", headers, payload: { endpoint: sub().endpoint } });
    expect(t.json()).toEqual({ sent: 1, failed: 0 });
    expect(f.sent[0]!.payload.title).toBe("GSD notifications are on");

    await app.inject({ method: "POST", url: "/api/push/unsubscribe", headers, payload: { endpoint: sub().endpoint } });
    expect((await app.inject({ method: "GET", url: "/api/push", headers })).json().devices).toBe(0);
  });
});
