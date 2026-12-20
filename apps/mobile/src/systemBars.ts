import { invoke } from "@tauri-apps/api/core";

/**
 * Keeps the phone's status bar (and Android's navigation bar) in step with the app's theme: the page draws under
 * them, so their icons must contrast with it. The theme can change from Settings, from following the phone's
 * dark mode, or at startup, and every one of those sets `<html data-theme>`, so that's what's watched.
 * The native side is src-tauri/src/system_bars.rs.
 */
export function followThemeWithSystemBars() {
  const root = document.documentElement;
  let last: boolean | null = null;
  const sync = () => {
    const dark = root.dataset.theme === "dark";
    if (dark === last) return;
    last = dark;
    invoke("set_system_bars", { dark }).catch(() => {
      // Not on a phone (a browser preview), or the window isn't ready: the bars keep their launch style.
      last = null;
    });
  };
  sync();
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
}
