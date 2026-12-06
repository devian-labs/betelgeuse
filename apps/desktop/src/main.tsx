import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import App from "@betelgeuse/ui/App";
import { installPlatform } from "@betelgeuse/ui/platform";
import { tauriPlatform } from "@betelgeuse/ui/platform/tauri";
import { initTelemetry, reactRootOptions } from "@betelgeuse/ui/lib/telemetry";
import "@betelgeuse/ui/index.css";

installPlatform(
  tauriPlatform("desktop", {
    env: { dev: import.meta.env.DEV, unsplashKey: import.meta.env.VITE_UNSPLASH_ACCESS_KEY ?? "" },
    // The Microsoft Store build (VITE_STORE_BUILD) leaves updates to the Store.
    updates: import.meta.env.VITE_STORE_BUILD ? undefined : { check, relaunch },
  }),
);

// Anonymous usage counts and error reports: only in builds with keys, and off with Settings → Privacy.
initTelemetry({
  platform: "desktop",
  release: import.meta.env.VITE_APP_VERSION,
  environment: import.meta.env.DEV ? "development" : "production",
  posthogKey: import.meta.env.VITE_POSTHOG_KEY,
  posthogHost: import.meta.env.VITE_POSTHOG_HOST,
});

// A file dropped where nothing handles it would make the webview navigate to it, replacing the app
// with no way back. Handlers that do accept files (the editor, the icon picker) call preventDefault first.
for (const type of ["dragover", "drop"] as const) {
  window.addEventListener(type, (e) => {
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });
}

// The webview's own context menu (Reload, Open Link, Inspect Element…) doesn't belong in the app.
// It stays only for editable text, where it brings Cut / Copy / Paste and spelling suggestions;
// links and images inside the editor are excluded since its "Open…" items navigate the webview.
window.addEventListener("contextmenu", (e) => {
  const t = e.target as HTMLElement;
  const editable = t.isContentEditable || t.matches?.("input, textarea");
  if (!editable || t.closest("a, img")) e.preventDefault();
});

createRoot(document.getElementById("root")!, reactRootOptions).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
