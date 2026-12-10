import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { isNative, startNative } from "./native";
import { init } from "./store";
import "./styles.css";

await init();
// The Android app ships its files inside the app, so it has no use for the offline service worker.
if (!isNative && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
else void startNative().catch((e) => console.error("native start", e));
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
