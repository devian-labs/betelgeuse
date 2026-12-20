"use client";

import { CornerDownLeft, FileText, Hash, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

type Entry = { slug: string; url: string; title: string; section: string; sections: { id: string; heading: string; text: string }[] };
type Hit = { key: string; url: string; title: string; section: string; detail: string | null; kind: "page" | "heading" | "text"; score: number };

let index: Promise<Entry[]> | null = null;
const loadIndex = () => (index ??= fetch("/docs/search.json").then((r) => (r.ok ? r.json() : [])).catch(() => []));

/** Pages to start from before anything is typed. */
const STARTERS = ["install", "guide/writing-and-blocks", "guide/databases", "guide/history-and-sync", "guide/connect-your-ai-agents", "plugins"];

function search(entries: Entry[], query: string): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: Hit[] = [];
  const all = (s: string) => words.every((w) => s.toLowerCase().includes(w));
  const snippet = (text: string) => {
    const lower = text.toLowerCase();
    const at = Math.max(0, lower.indexOf(words.find((w) => lower.includes(w)) ?? ""));
    const from = Math.max(0, at - 40);
    return `${from > 0 ? "…" : ""}${text.slice(from, at + 100).trim()}${at + 100 < text.length ? "…" : ""}`;
  };
  for (const e of entries) {
    const titleHit = all(e.title);
    if (titleHit) hits.push({ key: e.slug, url: e.url, title: e.title, section: e.section, detail: null, kind: "page", score: 100 - e.title.length / 10 });
    for (const s of e.sections) {
      const at = s.id ? `${e.url}#${s.id}` : e.url;
      const where = s.heading ? `${e.title}` : e.section;
      if (s.heading && all(s.heading)) hits.push({ key: `${e.slug}#${s.id}`, url: at, title: s.heading, section: where, detail: null, kind: "heading", score: 70 });
      else if (all(`${s.heading} ${s.text}`) && !(titleHit && !s.heading)) {
        // A part whose words match: its heading leads, with the matching text under it.
        hits.push({ key: `${e.slug}#${s.id}:text`, url: at, title: s.heading || e.title, section: `${where} · ${snippet(s.text)}`, detail: null, kind: s.heading ? "heading" : "text", score: 30 + (all(e.title) ? 5 : 0) });
      }
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 14);
}

/** The ⌘K dialog: pages, their sections and their text, searched in the browser. */
export function DocsSearch({ onClose }: { onClose: () => void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const router = useRouter();
  useEffect(() => void loadIndex().then(setEntries), []);

  const hits = useMemo<Hit[]>(() => {
    if (!entries) return [];
    if (query.trim()) return search(entries, query);
    return STARTERS.flatMap((slug) => {
      const e = entries.find((x) => x.slug === slug);
      return e ? [{ key: slug, url: e.url, title: e.title, section: e.section, detail: null, kind: "page" as const, score: 0 }] : [];
    });
  }, [entries, query]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" }), [active]);

  const go = (hit?: Hit) => {
    if (!hit) return;
    onClose();
    router.push(hit.url);
  };

  return (
    <div className="docs-search-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="docs-search" role="dialog" aria-label="Search the docs">
        <label className="docs-search-input">
          <Search size={17} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the docs…"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(a + 1, hits.length - 1)));
              else if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
              else if (e.key === "Enter") (e.preventDefault(), go(hits[active]));
              else if (e.key === "Escape") (e.preventDefault(), onClose());
            }}
          />
          <kbd onClick={onClose}>Esc</kbd>
        </label>
        <div className="docs-search-results" ref={list}>
          {!entries ? (
            <p className="docs-search-empty">Loading…</p>
          ) : !hits.length ? (
            <p className="docs-search-empty">Nothing for &ldquo;{query}&rdquo;. Try fewer words.</p>
          ) : (
            <>
              {!query.trim() && <p className="docs-search-label">Popular</p>}
              {hits.map((hit, i) => (
                <a
                  key={hit.key}
                  data-i={i}
                  href={hit.url}
                  className={i === active ? "active" : undefined}
                  onMouseMove={() => setActive(i)}
                  onClick={(e) => (e.preventDefault(), go(hit))}
                >
                  {hit.kind === "heading" ? <Hash size={15} /> : <FileText size={15} />}
                  <span className="docs-search-hit">
                    <strong>{hit.title}</strong>
                    <span>{hit.detail ?? hit.section}</span>
                  </span>
                  {i === active && <CornerDownLeft size={14} className="docs-search-enter" />}
                </a>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
