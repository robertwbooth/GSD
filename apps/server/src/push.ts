import webpush from "web-push";
import type { Task } from "@gsd/core";
import type { DB } from "./db.js";

/** What the browser gives us when it subscribes to push. */
export interface PushSubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushPayload {
  title: string;
  body?: string;
  /** ISO due date, so the phone can say the time in its own zone. */
  dueDate?: string | null;
  allDay?: boolean;
  url: string;
  tag: string;
}

export type PushSender = (sub: PushSubscriptionJson, payload: string, vapid: { subject: string; publicKey: string; privateKey: string }) => Promise<void>;

const defaultSender: PushSender = async (sub, payload, vapid) => {
  await webpush.sendNotification(sub, payload, { vapidDetails: vapid, TTL: 60 * 60, urgency: "high" });
};

/** How far back to look for missed reminders after a restart. Older ones are skipped, not sent late. */
const CATCH_UP_MS = 10 * 60_000;
const SENT_KEEP_MS = 30 * 24 * 60 * 60_000;

/**
 * Reminder notifications over web push. Keys for signing (VAPID) are made on first use and kept in
 * the database; each phone or browser that turns notifications on stores a subscription here.
 */
export function createPush(db: DB, send: PushSender = defaultSender) {
  db.raw.exec(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      device TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS push_sent (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
  `);
  const listSubs = db.raw.prepare<[], { endpoint: string; p256dh: string; auth: string; device: string }>(
    "SELECT endpoint, p256dh, auth, device FROM push_subscriptions",
  );
  const putSub = db.raw.prepare(
    "INSERT INTO push_subscriptions(endpoint, p256dh, auth, device, created_at) VALUES(?, ?, ?, ?, ?) " +
      "ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device",
  );
  const delSub = db.raw.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?");
  const wasSent = db.raw.prepare<[string], { key: string }>("SELECT key FROM push_sent WHERE key = ?");
  const markSent = db.raw.prepare("INSERT OR IGNORE INTO push_sent(key, at) VALUES(?, ?)");
  const pruneSent = db.raw.prepare("DELETE FROM push_sent WHERE at < ?");

  function vapid() {
    let stored = db.meta.get("push.vapid");
    if (!stored) {
      stored = JSON.stringify(webpush.generateVAPIDKeys());
      db.meta.set("push.vapid", stored);
    }
    const keys = JSON.parse(stored) as { publicKey: string; privateKey: string };
    return { ...keys, subject: db.meta.get("push.subject") ?? "mailto:gsd@localhost.localdomain" };
  }

  function subscribe(sub: PushSubscriptionJson, device: string, origin?: string) {
    putSub.run(sub.endpoint, sub.keys.p256dh, sub.keys.auth, device.slice(0, 80), new Date().toISOString());
    // Push services want a contact for the sender; the app's own address is the best one we have.
    if (origin?.startsWith("https://")) db.meta.set("push.subject", origin);
  }

  function unsubscribe(endpoint: string) {
    delSub.run(endpoint);
  }

  function subscriptions() {
    return listSubs.all().map((r) => ({ endpoint: r.endpoint, device: r.device }));
  }

  /** Send to every subscribed device, dropping ones the push service says are gone. */
  async function sendAll(payload: PushPayload, only?: string): Promise<{ sent: number; failed: number; error?: string }> {
    const v = vapid();
    const body = JSON.stringify(payload);
    let sent = 0;
    let failed = 0;
    let error: string | undefined;
    for (const r of listSubs.all()) {
      if (only && r.endpoint !== only) continue;
      try {
        await send({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, body, v);
        sent++;
      } catch (e) {
        failed++;
        error = (e as Error).message;
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) delSub.run(r.endpoint);
      }
    }
    return error ? { sent, failed, error } : { sent, failed };
  }

  /** Reminders whose time falls in (from, to]. */
  function dueReminders(from: number, to: number): { task: Task; minutes: number; key: string }[] {
    const out: { task: Task; minutes: number; key: string }[] = [];
    for (const task of db.all<Task>("task")) {
      if (task.deleted || task.status !== "open" || !task.dueDate || !task.reminders?.length) continue;
      const due = Date.parse(task.dueDate);
      if (Number.isNaN(due)) continue;
      for (const minutes of task.reminders) {
        const at = due - minutes * 60_000;
        if (at > from && at <= to) out.push({ task, minutes, key: `${task.id}|${task.dueDate}|${minutes}` });
      }
    }
    return out;
  }

  /** Run once a minute: send any reminder that came due since the last run. */
  async function check(now = Date.now()): Promise<number> {
    if (!listSubs.all().length) {
      db.meta.set("push.lastCheck", String(now));
      return 0;
    }
    const last = Number(db.meta.get("push.lastCheck") ?? now);
    const from = Math.max(last, now - CATCH_UP_MS);
    let count = 0;
    for (const { task, key } of dueReminders(from, now)) {
      if (wasSent.get(key)) continue;
      markSent.run(key, now);
      await sendAll({
        title: task.title || "Untitled task",
        dueDate: task.dueDate,
        allDay: task.allDay,
        url: `/#/list/${encodeURIComponent(task.listId)}`,
        tag: task.id,
      });
      count++;
    }
    db.meta.set("push.lastCheck", String(now));
    pruneSent.run(now - SENT_KEEP_MS);
    return count;
  }

  return { publicKey: () => vapid().publicKey, subscribe, unsubscribe, subscriptions, sendAll, check, dueReminders };
}

export function isSubscription(x: unknown): x is PushSubscriptionJson {
  if (!x || typeof x !== "object") return false;
  const s = x as Record<string, unknown>;
  const keys = s.keys as Record<string, unknown> | undefined;
  return (
    typeof s.endpoint === "string" && /^https:\/\/\S+$/.test(s.endpoint) && s.endpoint.length <= 2000 &&
    !!keys && typeof keys.p256dh === "string" && typeof keys.auth === "string" &&
    keys.p256dh.length <= 200 && keys.auth.length <= 100
  );
}
