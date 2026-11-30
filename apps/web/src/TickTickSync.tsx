import { useEffect, useState } from "react";
import { request, sync as syncNow } from "./store";

interface Status {
  configured: boolean;
  connected: boolean;
  lastSync: string | null;
  lastError: string | null;
  lastResult: { lists: number; created: number; updated: number; completedHere: number; completedThere: number; linked?: number; reopened?: number; skippedProjects: string[] } | null;
  redirectUrl: string | null;
}

/** Connect GSD to TickTick and see how the 15-minute sync is going. */
export function TickTickSync() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState("");

  const load = () => request<Status>("/api/ticktick").then(setStatus).catch((e: Error) => setError(e.message));
  useEffect(() => { void load(); }, []);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const { url } = await request<{ url: string }>("/api/ticktick/connect", { method: "POST", body: JSON.stringify({ zone }) });
      location.href = url;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function connectToken(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      await request("/api/ticktick/token", { method: "POST", body: JSON.stringify({ token, zone }) });
      setToken("");
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function runSync() {
    setBusy(true);
    setError(null);
    try {
      await syncNow(); // send this device's ticks first, so they reach TickTick in this run
      await request("/api/ticktick/sync", { method: "POST" });
      await syncNow();
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
    setBusy(false);
  }

  async function disconnect() {
    if (!confirm("Stop syncing with TickTick? Tasks already here stay.")) return;
    await request("/api/ticktick/disconnect", { method: "POST" });
    await load();
  }

  if (!status) return null;
  const r = status.lastResult;
  return (
    <div className="ticktick-sync" aria-label="TickTick live sync" role="region">
      <h2 className="section-title">TickTick live sync</h2>
      {!status.connected ? (
        <>
          <p>Every 15 minutes GSD brings in new tasks and edits from TickTick, and ticking a task off here completes it in TickTick too.</p>
          <p className="muted">
            In TickTick on the web, open <strong>Settings → Account → API Token</strong>, create a token, and paste it here.
          </p>
          <form className="row-actions" onSubmit={(e) => void connectToken(e)}>
            <input
              type="password"
              autoComplete="off"
              placeholder="TickTick API token"
              aria-label="TickTick API token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <button className="primary" disabled={busy || !token.trim()}>{busy ? "Checking…" : "Connect"}</button>
          </form>
          {status.configured && (
            <p className="muted">
              Or <button className="link-btn" disabled={busy} onClick={() => void connect()}>sign in with TickTick</button> instead.
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            Connected. {status.lastSync ? <>Last synced {new Date(status.lastSync).toLocaleString()}.</> : "First sync is running."}
            {r && (
              <span className="muted">
                {" "}{r.created} new, {r.updated} updated, {r.completedHere} completed in TickTick, {r.completedThere} ticked off here and sent over.{r.linked ? ` Matched ${r.linked} tasks from your backup.` : ""}{r.reopened ? ` Reopened ${r.reopened} tasks the first sync closed by mistake.` : ""}
              </span>
            )}
          </p>
          {r && r.skippedProjects.length > 0 && <p className="muted">Couldn't read: {r.skippedProjects.join(", ")}.</p>}
          <div className="row-actions">
            <button className="primary" disabled={busy} onClick={() => void runSync()}>{busy ? "Syncing…" : "Sync now"}</button>
            <button className="link-btn" onClick={() => void disconnect()}>Disconnect</button>
          </div>
        </>
      )}
      {(error || status.lastError) && <p className="notice" role="alert">{error ?? status.lastError}</p>}
    </div>
  );
}
