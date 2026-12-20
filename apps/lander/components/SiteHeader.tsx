"use client";

import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { StarButton } from "./GitHub";
import { Logo } from "./Logo";
import { NavDownload } from "./NavDownload";

/**
 * The site's header, the same on every page but the docs (which have the app's own top bar): the brand, an
 * optional section beside it ("Blog", "Support"), the main links, Star and Download. On a phone the links fold
 * into a menu, so Download always fits.
 *
 * `home` is the home page, where the links are to its own sections (and scroll there: see InPageLinks).
 */
export function SiteHeader({ home = false, section }: { home?: boolean; section?: { label: string; href: string } }) {
  const [open, setOpen] = useState(false);
  const at = (hash: string) => (home ? hash : `/${hash}`);
  const links = [
    { label: "Features", href: at("#features") },
    { label: "MCP", href: at("#agents") },
    { label: "Blog", href: "/blog/" },
    { label: "Docs", href: "/docs/" },
  ];

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  return (
    <header className="nav" data-menu-open={open ? "" : undefined}>
      <div className="wrap">
        <a className="brand" href={home ? "#top" : "/"}>
          <Logo size={24} />
          Betelgeuse
        </a>
        {section && (
          <a className="nav-section" href={section.href}>
            {section.label}
          </a>
        )}
        <nav className="nav-links" aria-label="Site">
          {links.map((l) => (
            <a key={l.label} href={l.href} aria-current={section?.href === l.href ? "page" : undefined}>
              {l.label}
            </a>
          ))}
        </nav>
        <StarButton className="button small" label="Star" />
        <NavDownload home={home} />
        <button type="button" className="nav-menu-button" onClick={() => setOpen((o) => !o)} aria-label={open ? "Close the menu" : "Open the menu"} aria-expanded={open}>
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      {open && (
        <nav className="nav-panel" aria-label="Site" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
          {links.map((l) => (
            <a key={l.label} href={l.href}>
              {l.label}
            </a>
          ))}
          <StarButton className="button small" label="Star on GitHub" />
        </nav>
      )}
    </header>
  );
}
