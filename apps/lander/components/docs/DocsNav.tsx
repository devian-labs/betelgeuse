"use client";

import {
  ArrowRightLeft,
  ArrowUpRight,
  Blocks,
  BookOpen,
  Bot,
  Braces,
  ChevronRight,
  Compass,
  Database,
  Download,
  EyeOff,
  FileJson,
  FileText,
  FolderInput,
  GitBranch,
  Hammer,
  HardDrive,
  Images,
  Import,
  Keyboard,
  Link2,
  Paintbrush,
  Palette,
  Puzzle,
  Send,
  Sparkles,
  SunMoon,
  Trash2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { NavSection } from "@/lib/docs";
import { Logo } from "@/components/Logo";
import { SearchButton } from "./DocsChrome";

const ICONS: Record<string, LucideIcon> = {
  ArrowRightLeft,
  Blocks,
  BookOpen,
  Bot,
  Braces,
  Compass,
  Database,
  Download,
  EyeOff,
  FileJson,
  FileText,
  FolderInput,
  GitBranch,
  Hammer,
  HardDrive,
  Images,
  Import,
  Keyboard,
  Link2,
  Paintbrush,
  Palette,
  Puzzle,
  Send,
  Sparkles,
  SunMoon,
  Trash2,
  Wallet,
};

const KEY = "betelgeuse-docs-nav";

/**
 * The docs sidebar: the brand and search stay at the top while the groups scroll under them. Each group folds
 * away; the one holding this page is always open, and what the reader folds is remembered.
 */
export function DocsNav({ sections, repo }: { sections: NavSection[]; repo: string }) {
  // The page being read, from the address: "" for /docs/, "guide/databases" for /docs/guide/databases/.
  const current = usePathname().replace(/^\/docs\/?/, "").replace(/\/$/, "");
  const here = sections.find((s) => s.pages.some((p) => p.slug === current))?.title;
  const defaults = () => Object.fromEntries(sections.map((s) => [s.title, s.collapsed && s.title !== here]));
  const [closed, setClosed] = useState<Record<string, boolean>>(defaults);

  // What the reader folded last time, read once after the first paint so the server's markup matches.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>;
      setClosed((c) => ({ ...c, ...saved }));
    } catch {
      /* nothing saved */
    }
  }, []);

  // The group holding the page being read is open, and the page's link in view.
  useEffect(() => {
    if (here) setClosed((c) => (c[here] ? { ...c, [here]: false } : c));
    requestAnimationFrame(() => document.querySelector(".docs-nav-list a[aria-current='page']")?.scrollIntoView({ block: "nearest" }));
  }, [here, current]);

  const toggle = (title: string) =>
    setClosed((c) => {
      const next = { ...c, [title]: !c[title] };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* still folds for this visit */
      }
      return next;
    });

  return (
    <aside className="docs-nav" aria-label="Documentation">
      <div className="docs-nav-top">
        <a href="/" className="docs-brand">
          <Logo size={18} />
          Betelgeuse
          <span className="docs-brand-tag">Docs</span>
        </a>
        <SearchButton />
      </div>
      <div className="docs-nav-list">
        {sections.map((s) => {
          const open = !closed[s.title];
          return (
            <nav key={s.title} aria-label={s.title}>
              <button type="button" className="docs-nav-group" onClick={() => toggle(s.title)} aria-expanded={open}>
                <ChevronRight size={13} className="docs-nav-chevron" />
                {s.title}
              </button>
              {open && (
                <div className="docs-nav-pages">
                  {s.pages.map((p) => {
                    const Icon = ICONS[p.icon] ?? FileText;
                    return (
                      <Link key={p.slug} href={p.href} aria-current={p.slug === current ? "page" : undefined}>
                        <Icon size={15} />
                        <span>{p.label}</span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </nav>
          );
        })}
      </div>
      <div className="docs-nav-foot">
        <a href="/">
          betelgeuse.pro <ArrowUpRight size={12} />
        </a>
        <a href={repo} target="_blank" rel="noopener">
          GitHub <ArrowUpRight size={12} />
        </a>
      </div>
    </aside>
  );
}
