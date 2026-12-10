import { useEffect, useState } from "react";
import { disableNativeReminders, enableNativeReminders, isNative, nativeRemindersEnabled, notificationPermission, sendTestNotification } from "./native";
import { request } from "./store";

type State =
  | { kind: "loading" }
  | { kind: "unsupported"; why: string }
  | { kind: "blocked" }
  | { kind: "off" }
  | { kind: "on" };

function deviceName() {
  const ua = navigator.userAgent;
  return /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone" : /Mac/.test(ua) ? "Mac" : "Browser";
}

/** The browser wants the server's public key as bytes. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  // The service worker registers itself on load; wait a few seconds for it before giving up.
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 5000)),
  ]);
}

/** In the Android app, reminders are alarms the phone schedules itself from synced tasks. */
function NativeNotifications() {
  const [state, setState] = useState<"loading" | "on" | "off" | "blocked">("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const p = await notificationPermission();
    setState(p === "denied" ? "blocked" : p === "granted" && nativeRemindersEnabled() ? "on" : "off");
  }
  useEffect(() => { void load(); }, []);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try { await fn(); } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="settings-card" aria-label="Notifications">
      <h2 className="section-title">Reminder notifications</h2>
      <p>This phone schedules your task reminders itself, so they go off on time even with no signal. They update whenever GSD syncs.</p>
      {state === "blocked" && <p className="notice">Notifications are blocked for GSD. Allow them in Android Settings, Apps, GSD, Notifications, then come back here.</p>}
      {state === "off" && (
        <button className="primary" disabled={busy} onClick={() => void run(async () => {
          if (await enableNativeReminders()) { setState("on"); await sendTestNotification(); setMessage("Done. A test notification is on its way."); }
          else await load();
        })}>Turn on notifications</button>
      )}
      {state === "on" && (
        <div className="settings-actions">
          <span className="settings-on">✓ On for this phone</span>
          <button className="link-btn" disabled={busy} onClick={() => void run(async () => { await sendTestNotification(); setMessage("Sent. It should appear in a few seconds."); })}>Send a test</button>
          <button className="link-btn" disabled={busy} onClick={() => void run(async () => { await disableNativeReminders(); setState("off"); })}>Turn off</button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}

/** Turn reminder notifications on or off for this device. */
export function Notifications() {
  return isNative ? <NativeNotifications /> : <WebNotifications />;
}

function WebNotifications() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    if (!("Notification" in window) || !("PushManager" in window) || !("serviceWorker" in navigator)) {
      setState({ kind: "unsupported", why: "This browser can't show notifications from GSD." });
      return;
    }
    if (!window.isSecureContext) {
      setState({ kind: "unsupported", why: "Notifications only work when GSD is opened over https." });
      return;
    }
    if (Notification.permission === "denied") { setState({ kind: "blocked" }); return; }
    const reg = await registration();
    const sub = await reg?.pushManager.getSubscription();
    setState({ kind: sub && Notification.permission === "granted" ? "on" : "off" });
  }
  useEffect(() => { void load(); }, []);

  async function turnOn() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState({ kind: permission === "denied" ? "blocked" : "off" }); return; }
      const reg = await registration();
      if (!reg) throw new Error("GSD's offline worker isn't running yet. Reload the page and try again.");
      const { publicKey } = await request<{ publicKey: string }>("/api/push");
      let sub = await reg.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      await request("/api/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: sub.toJSON(), device: deviceName() }) });
      setState({ kind: "on" });
      await request("/api/push/test", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) });
      setMessage("Done. A test notification is on its way.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const sub = await (await registration())?.pushManager.getSubscription();
      if (sub) {
        await request("/api/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined);
        await sub.unsubscribe();
      }
      setState({ kind: "off" });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const sub = await (await registration())?.pushManager.getSubscription();
      await request("/api/push/test", { method: "POST", body: JSON.stringify({ endpoint: sub?.endpoint }) });
      setMessage("Sent. It should appear in a few seconds.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settings-card" aria-label="Notifications">
      <h2 className="section-title">Reminder notifications</h2>
      <p>Get a notification on this device when a task's reminder comes due, even when GSD is closed. Turn it on separately on each phone or computer.</p>
      {state.kind === "unsupported" && <p className="notice">{state.why}</p>}
      {state.kind === "blocked" && (
        <p className="notice">Notifications are blocked for GSD. Allow them in your browser's site settings (on Android: long-press the GSD icon, App info, Notifications), then come back here.</p>
      )}
      {state.kind === "off" && <button className="primary" disabled={busy} onClick={() => void turnOn()}>Turn on notifications</button>}
      {state.kind === "on" && (
        <div className="settings-actions">
          <span className="settings-on">✓ On for this device</span>
          <button className="link-btn" disabled={busy} onClick={() => void test()}>Send a test</button>
          <button className="link-btn" disabled={busy} onClick={() => void turnOff()}>Turn off</button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      <p className="muted">Reminders come from each task's Reminder setting, including the ones brought over from TickTick.</p>
    </div>
  );
}

export function SettingsPage({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  return (
    <section className="list-pane" aria-label="Settings">
      <header className="list-header">
        <button className="icon-btn menu-btn" aria-label="Open menu" onClick={onOpenSidebar}>☰</button>
        <h1>Settings</h1>
      </header>
      <div className="task-scroll import-body">
        <Notifications />
      </div>
    </section>
  );
}
