import { afterEach, describe, expect, it } from "vitest";
import { createTask, HybridClock, makeChange, type Task } from "@gsd/core";
import { buildApp } from "../src/app.js";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;
afterEach(async () => app?.close());

/** A pretend TickTick: projects and open tasks, recording completions. */
function fakeTickTick() {
  const state = {
    projects: [{ id: "p1", name: "Work" }, { id: "p2", name: "Garden" }, { id: "n1", name: "Notes", kind: "NOTE" }],
    tasks: {
      p1: [
        { id: "a", projectId: "p1", title: "Write report v2", priority: 5 },
        { id: "c", projectId: "p1", title: "Call Sam" },
      ],
      p2: [{ id: "d", projectId: "p2", title: "Plant bulbs", isAllDay: true, dueDate: "2026-12-01T08:00:00+0000", timeZone: "America/Vancouver" }],
      inbox: [{ id: "e", projectId: "inbox42", title: "Buy milk" }],
    } as Record<string, Record<string, unknown>[]>,
    completed: [] as string[],
    tokenRequests: 0,
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://ticktick.com/oauth/token") {
      state.tokenRequests++;
      expect(String(init?.body)).toContain("code=the-code");
      return json({ access_token: "tok", expires_in: 15552000 });
    }
    if ((init?.headers as Record<string, string>).Authorization !== "Bearer tok") return json({ error: "unauthorized" }, 401);
    const path = url.replace("https://api.ticktick.com/open/v1", "");
    if (path === "/project") return json(state.projects);
    const data = path.match(/^\/project\/([^/]+)\/data$/);
    if (data) return json({ tasks: state.tasks[data[1]!] ?? [] });
    const done = path.match(/^\/project\/([^/]+)\/task\/([^/]+)\/complete$/);
    if (done && init?.method === "POST") {
      state.completed.push(done[2]!);
      state.tasks[done[1]!] = (state.tasks[done[1]!] ?? []).filter((t) => t.id !== done[2]);
      return new Response("", { status: 200 });
    }
    return json({ error: "not found" }, 404);
  }) as typeof fetch;
  return { state, fetchImpl };
}

describe("TickTick live sync", () => {
  it("connects, pulls changes, completes vanished tasks and pushes ticks", async () => {
    const tt = fakeTickTick();
    app = await buildApp({
      dbPath: ":memory:", password: "secret", fetchImpl: tt.fetchImpl,
      ticktick: { clientId: "id", clientSecret: "shh", publicUrl: "https://gsd.example.ts.net" },
    });
    const login = await app.inject({ method: "POST", url: "/api/login", payload: { password: "secret" } });
    const headers = { authorization: `Bearer ${login.json().token}` };

    // Tasks imported earlier from a backup: a list named Work, and three of its tasks.
    const device = new HybridClock("browser", () => 1000);
    const imported = (id: string, title: string): Task => ({ ...createTask({ title, listId: "ttl-work" }), id: `tt-${id}`, sourceId: `ticktick:${id}` });
    await app.inject({
      method: "POST", url: "/api/sync", headers,
      payload: {
        changes: [
          makeChange("list", "ttl-work", { id: "ttl-work", name: "Work", color: null, folderId: null, viewMode: "list", sortOrder: 0, deleted: false, sourceId: null }, device.tick()),
          ...[imported("a", "Write report"), imported("b", "Old errand"), imported("c", "Call Sam")].map((t) => makeChange("task", t.id, t, device.tick())),
        ],
      },
    });

    expect((await app.inject({ method: "GET", url: "/api/ticktick", headers })).json()).toMatchObject({
      configured: true, connected: false, redirectUrl: "https://gsd.example.ts.net/api/ticktick/callback",
    });
    const { url } = (await app.inject({ method: "POST", url: "/api/ticktick/connect", headers, payload: { zone: "America/Vancouver" } })).json();
    const state = new URL(url).searchParams.get("state")!;
    expect(new URL(url).searchParams.get("redirect_uri")).toBe("https://gsd.example.ts.net/api/ticktick/callback");

    // A forged callback is refused; the real one connects.
    await app.inject({ method: "GET", url: "/api/ticktick/callback?code=the-code&state=wrong" });
    expect(tt.state.tokenRequests).toBe(0);
    const { url: url2 } = (await app.inject({ method: "POST", url: "/api/ticktick/connect", headers, payload: { zone: "America/Vancouver" } })).json();
    const cb = await app.inject({ method: "GET", url: `/api/ticktick/callback?code=the-code&state=${new URL(url2).searchParams.get("state")}` });
    expect(cb.statusCode).toBe(302);
    expect(state).not.toBe(new URL(url2).searchParams.get("state"));

    // Connecting starts the first sync straight away.
    let status = (await app.inject({ method: "GET", url: "/api/ticktick", headers })).json();
    for (let i = 0; i < 50 && !status.lastSync; i++) {
      await new Promise((res) => setTimeout(res, 20));
      status = (await app.inject({ method: "GET", url: "/api/ticktick", headers })).json();
    }
    expect(status).toMatchObject({ connected: true, lastError: null });
    expect(status.lastResult).toMatchObject({ lists: 2, created: 2, updated: 1, completedHere: 1, completedThere: 0 });

    const pull = async () => {
      const recs = (await app.inject({ method: "GET", url: "/api/sync?since=0", headers })).json().records as { type: string; id: string; data: Record<string, unknown> }[];
      return new Map(recs.map((x) => [`${x.type}:${x.id}`, x.data]));
    };
    let data = await pull();
    expect(data.get("task:tt-a")).toMatchObject({ title: "Write report v2", priority: 5, listId: "ttl-work" });
    expect(data.get("task:tt-b")).toMatchObject({ status: "completed" });
    expect(data.get("task:tt-d")).toMatchObject({ title: "Plant bulbs", listId: "ttp-p2", sourceId: "ticktick:d", allDay: true });
    expect(data.get("task:tt-e")).toMatchObject({ listId: "inbox" });
    expect(data.get("list:ttp-p2")).toMatchObject({ name: "Garden" });
    expect(data.has("list:ttp-n1")).toBe(false);

    // Rename a in GSD and tick c: the rename stays, and c is completed in TickTick.
    const later = new HybridClock("browser", () => Date.now() + 1000);
    await app.inject({
      method: "POST", url: "/api/sync", headers,
      payload: {
        changes: [
          makeChange("task", "tt-a", { title: "Report (mine)" }, later.tick()),
          makeChange("task", "tt-c", { status: "completed", completedAt: new Date(Date.now() + 1000).toISOString() }, later.tick()),
        ],
      },
    });
    const r2 = (await app.inject({ method: "POST", url: "/api/ticktick/sync", headers })).json();
    expect(r2).toMatchObject({ created: 0, updated: 0, completedThere: 1 });
    expect(tt.state.completed).toEqual(["c"]);
    data = await pull();
    expect(data.get("task:tt-a")).toMatchObject({ title: "Report (mine)" });

    // A third run changes nothing.
    expect((await app.inject({ method: "POST", url: "/api/ticktick/sync", headers })).json()).toMatchObject({ created: 0, updated: 0, completedHere: 0, completedThere: 0 });
  });

  it("is off without a TickTick app", async () => {
    app = await buildApp({ dbPath: ":memory:", password: "secret" });
    const login = await app.inject({ method: "POST", url: "/api/login", payload: { password: "secret" } });
    const headers = { authorization: `Bearer ${login.json().token}` };
    expect((await app.inject({ method: "GET", url: "/api/ticktick", headers })).json()).toMatchObject({ configured: false, connected: false });
    expect((await app.inject({ method: "POST", url: "/api/ticktick/connect", headers, payload: {} })).statusCode).toBe(400);
  });


  it("connects with a personal API token, without a registered app", async () => {
    const tt = fakeTickTick();
    app = await buildApp({ dbPath: ":memory:", password: "secret", fetchImpl: tt.fetchImpl });
    const login = await app.inject({ method: "POST", url: "/api/login", payload: { password: "secret" } });
    const headers = { authorization: `Bearer ${login.json().token}` };

    // The route needs a GSD sign-in, and a token TickTick rejects isn't kept.
    expect((await app.inject({ method: "POST", url: "/api/ticktick/token", payload: { token: "tok" } })).statusCode).toBe(401);
    const bad = await app.inject({ method: "POST", url: "/api/ticktick/token", headers, payload: { token: "wrong" } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toContain("didn't accept");
    expect((await app.inject({ method: "GET", url: "/api/ticktick", headers })).json()).toMatchObject({ configured: false, connected: false });

    // A pasted token (with stray spaces or a "Bearer " prefix) connects and starts a sync.
    const good = await app.inject({ method: "POST", url: "/api/ticktick/token", headers, payload: { token: " Bearer tok ", zone: "America/Vancouver" } });
    expect(good.statusCode).toBe(200);
    let status = (await app.inject({ method: "GET", url: "/api/ticktick", headers })).json();
    for (let i = 0; i < 50 && !status.lastResult; i++) {
      await new Promise((r) => setTimeout(r, 20));
      status = (await app.inject({ method: "GET", url: "/api/ticktick", headers })).json();
    }
    expect(status).toMatchObject({ connected: true, lastError: null, lastResult: { created: 4 } });
    expect(tt.state.tokenRequests).toBe(0);

    // "Sync now" and "Disconnect" post with a JSON content type and no body, as browsers send them.
    const json = { ...headers, "content-type": "application/json" };
    expect((await app.inject({ method: "POST", url: "/api/ticktick/sync", headers: json })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/api/ticktick/disconnect", headers: json })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/api/ticktick/token", headers: json, payload: "{nope" })).json()).toMatchObject({ message: "That request wasn't valid JSON." });
    expect(JSON.stringify(status)).not.toContain("tok\"");
  });

  it("matches tasks from the backup, whose ids are just numbers, by list and title", async () => {
    const tt = fakeTickTick();
    tt.state.tasks.p1 = [
      { id: "64aa01", projectId: "p1", title: "Write report", priority: 5 },
      { id: "64aa03", projectId: "p1", title: "Call Sam" },
      { id: "64aa04", projectId: "p1", title: "Dial", parentId: "64aa03" },
    ];
    app = await buildApp({ dbPath: ":memory:", password: "secret", fetchImpl: tt.fetchImpl });
    const login = await app.inject({ method: "POST", url: "/api/login", payload: { password: "secret" } });
    const headers = { authorization: `Bearer ${login.json().token}` };

    // The backup numbers its tasks; an earlier sync also made an untouched duplicate of "Call Sam".
    const device = new HybridClock("browser", () => 1000);
    const imported = (n: string, title: string, parentId: string | null = null): Task =>
      ({ ...createTask({ title, listId: "ttl-work", parentId }), id: `tt-${n}`, sourceId: `ticktick:${n}` });
    const dup: Task = { ...createTask({ title: "Call Sam", listId: "ttl-work" }), id: "tt-64aa03", sourceId: "ticktick:64aa03" };
    await app.inject({
      method: "POST", url: "/api/sync", headers,
      payload: {
        changes: [
          makeChange("list", "ttl-work", { id: "ttl-work", name: "Work", color: null, folderId: null, viewMode: "list", sortOrder: 0, deleted: false, sourceId: null }, device.tick()),
          ...[imported("1", "Write report"), imported("2", "Renamed in TickTick"), imported("3", "Call Sam"), imported("4", "Dial", "tt-3")]
            .map((t) => makeChange("task", t.id, t, device.tick())),
          makeChange("task", dup.id, dup, new HybridClock("ticktick", () => 2000).tick()),
        ],
      },
    });
    const pull = async () => new Map(((await app.inject({ method: "GET", url: "/api/sync?since=0", headers })).json().records as { type: string; id: string; data: Task }[]).map((r) => [`${r.type}:${r.id}`, r.data]));

    await app.inject({ method: "POST", url: "/api/ticktick/token", headers, payload: { token: "tok", zone: "UTC" } });
    let status = (await app.inject({ method: "GET", url: "/api/ticktick", headers })).json();
    for (let i = 0; i < 50 && !status.lastResult && !status.lastError; i++) {
      await new Promise((r) => setTimeout(r, 20));
      status = (await app.inject({ method: "GET", url: "/api/ticktick", headers })).json();
    }
    expect(status.lastError).toBeNull();
    expect(status.lastResult).toMatchObject({ linked: 3, completedHere: 0, created: 2 }); // Garden + Inbox tasks
    let data = await pull();
    expect(data.get("task:tt-1")).toMatchObject({ sourceId: "ticktick:64aa01", status: "open", priority: 5 });
    expect(data.get("task:tt-3")).toMatchObject({ sourceId: "ticktick:64aa03", status: "open" });
    expect(data.get("task:tt-4")).toMatchObject({ sourceId: "ticktick:64aa04", parentId: "tt-3" });
    expect(data.get("task:tt-64aa03")).toMatchObject({ deleted: true });
    expect(data.get("task:tt-2")).toMatchObject({ sourceId: "ticktick:2", status: "open" }); // unmatched: left alone
    expect(data.has("task:tt-64aa01")).toBe(false);

    // Ticking a matched task in GSD completes it in TickTick; finishing one there completes it here.
    const later = new HybridClock("browser", () => Date.now() + 1000);
    await app.inject({ method: "POST", url: "/api/sync", headers, payload: { changes: [makeChange("task", "tt-3", { status: "completed", completedAt: new Date(Date.now() + 1000).toISOString() }, later.tick())] } });
    tt.state.tasks.p1 = tt.state.tasks.p1!.filter((t) => t.id !== "64aa01");
    const r = (await app.inject({ method: "POST", url: "/api/ticktick/sync", headers })).json();
    expect(r).toMatchObject({ completedThere: 1, completedHere: 1, created: 0 });
    expect(tt.state.completed).toEqual(["64aa03"]);
    data = await pull();
    expect(data.get("task:tt-1")).toMatchObject({ status: "completed" });
    expect(data.get("task:tt-2")).toMatchObject({ status: "open" });
  });

  it("repairs what the first version did: reopens backup tasks it closed and drops its copies", async () => {
    const tt = fakeTickTick();
    tt.state.tasks.p1 = [
      { id: "64aa01", projectId: "p1", title: "Write report", dueDate: "2025-01-01T08:00:00+0000", isAllDay: true, timeZone: "UTC", repeatFlag: "RRULE:FREQ=WEEKLY" },
      { id: "64aa03", projectId: "p1", title: "Call Sam" },
      { id: "64aa05", projectId: "p1", title: "Already done here" },
    ];
    app = await buildApp({ dbPath: ":memory:", password: "secret", fetchImpl: tt.fetchImpl });
    const login = await app.inject({ method: "POST", url: "/api/login", payload: { password: "secret" } });
    const headers = { authorization: `Bearer ${login.json().token}` };

    const device = new HybridClock("browser", () => 1000);
    const oldSync = new HybridClock("ticktick", () => 2000);
    const imported = (n: string, title: string, extra: Partial<Task> = {}): Task =>
      ({ ...createTask({ title, listId: "ttl-work" }), id: `tt-${n}`, sourceId: `ticktick:${n}`, ...extra });
    const copy = (hex: string, title: string): Task => ({ ...createTask({ title, listId: "ttl-work" }), id: `tt-${hex}`, sourceId: `ticktick:${hex}` });
    await app.inject({
      method: "POST", url: "/api/sync", headers,
      payload: {
        changes: [
          makeChange("list", "ttl-work", { id: "ttl-work", name: "Work", color: null, folderId: null, viewMode: "list", sortOrder: 0, deleted: false, sourceId: null }, device.tick()),
          ...[
            imported("1", "Write report", { dueDate: "2026-12-07T08:00:00.000Z", repeat: { rrule: "FREQ=WEEKLY" } }),
            imported("3", "Call Sam"),
            imported("5", "Already done here", { status: "completed", completedAt: "2026-11-28T10:00:00.000Z" }),
            imported("6", "Old errand"),
          ].map((t) => makeChange("task", t.id, t, device.tick())),
          // The first version: copies of every open TickTick task, then the backup tasks marked done.
          ...[copy("64aa01", "Write report"), copy("64aa03", "Call Sam"), copy("64aa05", "Already done here")].map((t) => makeChange("task", t.id, t, oldSync.tick())),
          makeChange("task", "tt-1", { status: "completed", completedAt: "2026-11-30T17:52:00.000Z" }, oldSync.tick()),
          makeChange("task", "tt-3", { status: "completed", completedAt: "2026-11-30T17:52:00.000Z" }, oldSync.tick()),
          makeChange("task", "tt-6", { status: "completed", completedAt: "2026-11-30T17:52:00.000Z" }, oldSync.tick()),
          // Rob then ticked the copy of "Call Sam" in GSD.
          makeChange("task", "tt-64aa03", { status: "completed", completedAt: "2026-11-30T18:30:00.000Z" }, new HybridClock("browser", () => 3000).tick()),
        ],
      },
    });
    const pull = async () => new Map(((await app.inject({ method: "GET", url: "/api/sync?since=0", headers })).json().records as { type: string; id: string; data: Task }[]).map((r) => [`${r.type}:${r.id}`, r.data]));

    await app.inject({ method: "POST", url: "/api/ticktick/token", headers, payload: { token: "tok", zone: "UTC" } });
    let status = (await app.inject({ method: "GET", url: "/api/ticktick", headers })).json();
    for (let i = 0; i < 50 && !status.lastResult && !status.lastError; i++) {
      await new Promise((r) => setTimeout(r, 20));
      status = (await app.inject({ method: "GET", url: "/api/ticktick", headers })).json();
    }
    expect(status.lastError).toBeNull();
    expect(status.lastResult).toMatchObject({ reopened: 2, linked: 2, created: 2, completedHere: 1 }); // created: Garden and Inbox tasks;
    const data = await pull();
    // Reopened, matched, and its later GSD date kept rather than TickTick's overdue one.
    expect(data.get("task:tt-1")).toMatchObject({ status: "open", completedAt: null, sourceId: "ticktick:64aa01", dueDate: "2026-12-07T08:00:00.000Z" });
    expect(data.get("task:tt-64aa01")).toMatchObject({ deleted: true });
    // Rob had ticked the copy, so the backup task stays closed and the copy stays as he left it.
    expect(data.get("task:tt-3")).toMatchObject({ status: "completed" });
    expect(data.get("task:tt-64aa03")).toMatchObject({ status: "completed", deleted: false });
    // Done in GSD before connecting: matched, stays done, and its copy goes.
    expect(data.get("task:tt-5")).toMatchObject({ status: "completed", sourceId: "ticktick:64aa05" });
    expect(data.get("task:tt-64aa05")).toMatchObject({ deleted: true });
    expect(tt.state.completed).toEqual([]);

    // "Old errand" was closed by the first version too, but it really is done in TickTick: the repair
    // reopened it, and as nothing matches it, the same sync puts it back to done.
    expect(data.get("task:tt-6")).toMatchObject({ status: "completed" });

    // The repair runs once.
    expect((await app.inject({ method: "POST", url: "/api/ticktick/sync", headers })).json()).not.toHaveProperty("reopened");
  });
});
