import { Capacitor } from "@capacitor/core";
import { dueLabel, upcomingReminders, type Task } from "@gsd/core";
import { all, subscribe } from "./store";

/** True inside the Android app, false in a browser. */
export const isNative = Capacitor.isNativePlatform();
export const isAndroidApp = isNative && Capacitor.getPlatform() === "android";

const ENABLED_KEY = "gsd-native-reminders";
const CHANNEL = "reminders";
/** How far ahead to schedule. Reopening the app (or any sync) tops it up. */
const AHEAD_MS = 30 * 24 * 60 * 60_000;
/** Android keeps at most 500 alarms per app; stay well under. */
const MAX = 200;

export function nativeRemindersEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) !== "off";
  } catch {
    return true;
  }
}

async function plugin() {
  return (await import("@capacitor/local-notifications")).LocalNotifications;
}

export async function notificationPermission(): Promise<"granted" | "denied" | "prompt"> {
  const ln = await plugin();
  const p = (await ln.checkPermissions()).display;
  return p === "granted" ? "granted" : p === "denied" ? "denied" : "prompt";
}

export async function enableNativeReminders(): Promise<boolean> {
  const ln = await plugin();
  const p = await ln.requestPermissions();
  if (p.display !== "granted") return false;
  try { localStorage.setItem(ENABLED_KEY, "on"); } catch { /* ignore */ }
  lastSignature = "";
  await reschedule();
  return true;
}

export async function disableNativeReminders(): Promise<void> {
  try { localStorage.setItem(ENABLED_KEY, "off"); } catch { /* ignore */ }
  const ln = await plugin();
  const pending = await ln.getPending();
  if (pending.notifications.length) await ln.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
  lastSignature = "";
}

export async function sendTestNotification(): Promise<void> {
  const ln = await plugin();
  await ln.schedule({
    notifications: [{
      id: 1, channelId: CHANNEL, title: "GSD reminders are on",
      body: "Reminders on your tasks will show up like this.",
      schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true },
      extra: { url: "#/today" },
    }],
  });
}

let lastSignature = "";
let running: Promise<void> | null = null;
let again = false;

/** Make the phone's scheduled alarms match the reminders on synced tasks. */
async function reschedule(): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      const ln = await plugin();
      if (!nativeRemindersEnabled() || (await ln.checkPermissions()).display !== "granted") return;
      const now = Date.now();
      const wanted = upcomingReminders(all("task") as Task[], now, now + AHEAD_MS, MAX);
      const signature = wanted.map((r) => `${r.id}@${r.at}:${r.task.title}`).join(",");
      if (signature === lastSignature) continue;
      const pending = await ln.getPending();
      const keep = new Set(wanted.map((r) => r.id));
      const stale = pending.notifications.filter((n) => !keep.has(n.id) && n.id !== 1);
      if (stale.length) await ln.cancel({ notifications: stale.map((n) => ({ id: n.id })) });
      if (wanted.length) {
        await ln.schedule({
          notifications: wanted.map((r) => ({
            id: r.id,
            channelId: CHANNEL,
            title: r.task.title || "Untitled task",
            body: `Due ${dueLabel(r.task.dueDate!, r.task.allDay, new Date(r.at))}`,
            schedule: { at: new Date(r.at), allowWhileIdle: true },
            extra: { url: `#/list/${encodeURIComponent(r.task.listId)}`, taskId: r.task.id },
          })),
        });
      }
      lastSignature = signature;
    } while (again);
  })().finally(() => { running = null; });
  return running;
}

/** Start the Android app's native pieces: reminder alarms, notification taps, the back button. */
export async function startNative(): Promise<void> {
  if (!isNative) return;
  document.documentElement.classList.add(`native-${Capacitor.getPlatform()}`);

  const ln = await plugin();
  await ln.createChannel({ id: CHANNEL, name: "Reminders", description: "Task reminders", importance: 5, visibility: 1, vibration: true }).catch(() => undefined);
  await ln.addListener("localNotificationActionPerformed", (a) => {
    const url = (a.notification.extra as { url?: string } | undefined)?.url;
    if (url) location.hash = url;
  });

  let timer: ReturnType<typeof setTimeout> | null = null;
  subscribe(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void reschedule().catch((e) => console.error("reminders", e)), 1500);
  });
  void reschedule().catch((e) => console.error("reminders", e));

  const { App } = await import("@capacitor/app");
  await App.addListener("backButton", ({ canGoBack }) => {
    const shell = document.querySelector(".shell");
    const close = shell?.classList.contains("sidebar-open")
      ? document.querySelector<HTMLElement>(".scrim")
      : shell?.classList.contains("has-detail")
        ? document.querySelector<HTMLElement>(".back-btn")
        : null;
    if (close) close.click();
    else if (canGoBack) history.back();
    else void App.minimizeApp();
  });

  const { StatusBar, Style } = await import("@capacitor/status-bar");
  await StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
  await StatusBar.setBackgroundColor({ color: "#4772fa" }).catch(() => undefined);
}
