import { useState, type FormEvent } from "react";
import { isNative } from "./native";
import { getServer, login } from "./store";

export function Login() {
  const [password, setPassword] = useState("");
  // The Android app isn't served by GSD, so it needs to be told where the server is.
  const [server, setServer] = useState(() => getServer().replace(/^https:\/\//, ""));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(password, isNative ? server : undefined);
    } catch (err) {
      setError((err as Error).message === "Signed out" ? "Wrong password" : (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form onSubmit={submit} className="login-card">
        <img src="icon.svg" alt="" width={56} height={56} />
        <h1>GSD</h1>
        {isNative && (
          <label>
            Server address
            <input type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="your-server.your-tailnet.ts.net"
              value={server} onChange={(e) => setServer(e.target.value)} autoFocus={!server} />
          </label>
        )}
        <label>
          Password
          <input type="password" autoFocus={!isNative || !!server} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy || !password || (isNative && !server.trim())}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </div>
  );
}
