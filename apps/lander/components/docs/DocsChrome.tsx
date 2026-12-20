"use client";

import { Menu, Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { DocsSearch } from "./DocsSearch";

type Chrome = { openSearch: () => void; toggleNav: () => void; navOpen: boolean };
const ChromeContext = createContext<Chrome>({ openSearch: () => {}, toggleNav: () => {}, navOpen: false });

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * The docs' moving parts around the server-rendered page: the menu drawer on phones, search (⌘K or /),
 * a copy button on every code block, and the "On this page" outline following the reader.
 */
export function DocsChrome({ children }: { children: ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  // Picking a page closes the phone drawer.
  useEffect(() => setNavOpen(false), [pathname]);

  // Links to other docs pages inside a page's text (and the pager and cards) move without reloading, like the
  // sidebar's, so nothing flickers. Links that open elsewhere, or with a modifier key, are left to the browser.
  useEffect(() => {
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest?.("a");
      if (!a || a.target || a.hasAttribute("download") || !a.closest(".docs")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || !url.pathname.startsWith("/docs/") || url.pathname.endsWith(".json")) return;
      if (url.pathname === location.pathname && url.hash) return; // a heading on this page
      e.preventDefault();
      router.push(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, [router]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((o) => !o);
      } else if (e.key === "/" && !typing(e.target)) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // While the drawer is open, it's the only thing to use: the page behind it can't be scrolled, tabbed into or read
  // out, and focus moves into the drawer, then back to the menu button when it closes.
  const wasOpen = useRef(false);
  useEffect(() => {
    document.documentElement.style.overflow = navOpen ? "hidden" : "";
    const page = document.querySelector<HTMLElement>(".docs > .docs-body");
    if (page) page.inert = navOpen;
    if (navOpen) (document.querySelector<HTMLElement>(".docs-nav a[aria-current='page']") ?? document.querySelector<HTMLElement>(".docs-nav a"))?.focus();
    else if (wasOpen.current) document.querySelector<HTMLElement>(".docs-menu-button")?.focus();
    wasOpen.current = navOpen;
  }, [navOpen]);

  // A copy button on each code block (again on each page).
  useEffect(() => {
    for (const pre of document.querySelectorAll<HTMLPreElement>(".docs-main pre")) {
      if (pre.querySelector(".code-copy")) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "code-copy";
      button.textContent = "Copy";
      button.setAttribute("aria-label", "Copy code");
      button.addEventListener("click", () => {
        void copyText(pre.querySelector("code")?.innerText ?? pre.innerText).then(() => {
          button.textContent = "Copied";
          button.dataset.done = "";
          setTimeout(() => ((button.textContent = "Copy"), delete button.dataset.done), 1400);
        });
      });
      pre.appendChild(button);
    }
  }, [pathname]);

  // "On this page" marks the section being read.
  useEffect(() => {
    const links = [...document.querySelectorAll<HTMLAnchorElement>(".docs-toc a")];
    const targets = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
    if (!links.length) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = 0;
      targets.forEach((t, i) => {
        if (t && t.getBoundingClientRect().top < 120) current = i;
      });
      // At the very bottom, the last section counts even if its heading never reached the top.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = targets.length - 1;
      links.forEach((a, i) => a.classList.toggle("active", i === current));
    };
    const onScroll = () => (frame ||= requestAnimationFrame(update));
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [pathname]);

  return (
    <ChromeContext.Provider value={{ openSearch: () => setSearchOpen(true), toggleNav: () => setNavOpen((o) => !o), navOpen }}>
      <div className="docs" data-nav-open={navOpen ? "" : undefined}>
        {children}
        <div className="docs-scrim" onClick={() => setNavOpen(false)} aria-hidden />
        {searchOpen && <DocsSearch onClose={() => setSearchOpen(false)} />}
      </div>
    </ChromeContext.Provider>
  );
}

/** Opens search: a field in the sidebar, an icon in the phone top bar. */
export function SearchButton({ compact = false }: { compact?: boolean }) {
  const { openSearch } = useContext(ChromeContext);
  const [mac, setMac] = useState(true);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  if (compact) {
    return (
      <button type="button" className="docs-icon-button docs-search-compact" onClick={openSearch} aria-label="Search the docs">
        <Search size={17} />
      </button>
    );
  }
  return (
    <button type="button" className="docs-search-field" onClick={openSearch}>
      <Search size={14} />
      <span>Search the docs</span>
      <kbd>{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}

/** Opens and closes the menu drawer on phones. */
export function MenuButton() {
  const { toggleNav, navOpen } = useContext(ChromeContext);
  return (
    <button type="button" className="docs-icon-button docs-menu-button" onClick={toggleNav} aria-label={navOpen ? "Close the menu" : "Open the menu"} aria-expanded={navOpen}>
      {navOpen ? <X size={18} /> : <Menu size={18} />}
    </button>
  );
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Older browsers, or a page without clipboard permission.
    const area = Object.assign(document.createElement("textarea"), { value: text });
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
}
