"use client";

import { useEffect } from "react";

/**
 * Links to a section of this page (MCP → #agents, Features, Download…) scroll to it without putting `#agents`
 * in the address bar. The page's CSS still sets how: smoothly, clear of the sticky header, and instantly for
 * readers who prefer reduced motion. Addresses typed or linked from elsewhere (betelgeuse.pro/#download) still land
 * on their section, and then drop the hash.
 */
export function InPageLinks() {
  useEffect(() => {
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest?.("a");
      const hash = a?.getAttribute("href");
      if (!hash?.startsWith("#") || hash.length < 2) return;
      const target = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView();
      // Arrived with a hash (from another page)? Tidy it away too.
      if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
    };
    document.addEventListener("click", click);
    // Arrived from another page at a section (MCP from the blog lands on /#agents): the browser has scrolled
    // there, so the hash can go from the address too.
    if (location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)))) {
      history.replaceState(history.state, "", location.pathname + location.search);
    }
    return () => document.removeEventListener("click", click);
  }, []);
  return null;
}
