/**
 * The documentation site (/docs): Markdown files rendered at build time.
 *
 * Two sources, one site:
 * - The guide to the app (Writing, Organizing, Sync & your files, AI agents) is written in the app's own
 *   Markdown (apps/desktop/src-tauri/seed), so the editor's round-trip tests keep it honest. That Markdown
 *   (`[[links]]`, `> [!color] 💡` callouts, column layouts) is translated for the web here.
 * - Everything else (plugins, building plugins) is in docs/content/.
 *
 * The navigation below sets the order; each page's title comes from its frontmatter `title`, else
 * its file name.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Marked } from "marked";
import { SITE_URL } from "./site";

const ROOT = path.resolve(process.cwd(), "../..");
const GUIDE = path.join(ROOT, "apps/desktop/src-tauri/seed");
const CONTENT = path.join(ROOT, "docs/content");

/** A page: where it's served, its file, its title (else the frontmatter's), and its short label and icon in the sidebar. */
type Entry = { slug: string; file: string; title?: string; label?: string; icon: string };
/** A group in the sidebar. Groups start folded, except `open` ones and the one holding the page being read. */
export type Section = { title: string; open?: boolean; pages: Entry[] };

const guide = (slug: string, name: string, icon: string, label?: string): Entry => ({ slug: `guide/${slug}`, file: path.join(GUIDE, "Welcome", `${name}.md`), title: name, label, icon });
const content = (slug: string, icon: string, label?: string): Entry => ({ slug, file: path.join(CONTENT, `${slug}.md`), label, icon });

export const NAV: Section[] = [
  {
    title: "Get started",
    open: true,
    pages: [
      { slug: "", file: path.join(CONTENT, "index.md"), title: "Welcome", icon: "Sparkles" },
      content("install", "Download", "Install"),
      content("migrate/notion", "ArrowRightLeft", "From Notion"),
      content("migrate/obsidian", "FolderInput", "From Obsidian"),
    ],
  },
  {
    title: "Writing",
    open: true,
    pages: [
      guide("writing-and-blocks", "Writing and blocks", "Blocks", "Blocks"),
      guide("formatting-and-colours", "Formatting and colours", "Palette", "Formatting"),
      guide("links-and-backlinks", "Links and backlinks", "Link2", "Links"),
      guide("pages-and-sub-pages", "Pages and sub-pages", "FileText", "Pages"),
    ],
  },
  {
    title: "Organizing",
    pages: [
      guide("getting-around", "Getting around", "Compass"),
      guide("databases", "Databases", "Database"),
      guide("trash", "Trash", "Trash2"),
      guide("appearance", "Appearance", "SunMoon"),
      guide("keyboard-shortcuts", "Keyboard shortcuts", "Keyboard", "Shortcuts"),
    ],
  },
  {
    title: "Sync & your files",
    pages: [
      guide("history-and-sync", "History and sync", "GitBranch"),
      guide("your-files-on-disk", "Your files on disk", "HardDrive", "Files on disk"),
      guide("import", "Import", "Import"),
    ],
  },
  {
    title: "AI agents",
    pages: [guide("connect-your-ai-agents", "Connect your AI agents", "Bot", "Connect agents"), guide("what-ai-agents-can-see", "What AI agents can see", "EyeOff", "What agents see")],
  },
  {
    title: "Plugins",
    pages: [content("plugins", "Puzzle", "Overview"), content("plugins/finance", "Wallet"), content("plugins/media-library", "Images")],
  },
  {
    title: "Build a plugin",
    pages: [
      content("developers/plugins", "Hammer", "Get started"),
      content("developers/plugins/manifest", "FileJson", "Manifest"),
      content("developers/plugins/api", "Braces", "API reference"),
      content("developers/plugins/ui", "Paintbrush", "UI and styling"),
      content("developers/plugins/publishing", "Send", "Publishing"),
    ],
  },
];

export const ALL = NAV.flatMap((s) => s.pages);

/** Inline HTML's entities as text (headings go into the table of contents as plain text). */
const decodeEntities = (s: string) =>
  s.replace(/&(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()] ?? m,
  );

/**
 * A search-result description for a page without one (the Welcome guide's pages): its opening prose as plain
 * text, whole sentences up to 160 characters, else cut at a word.
 */
function summarize(body: string) {
  const text = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/^\s*(#|>|\||- \[[ x]\]).*$/gm, " ")
    .replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, t: string, l?: string) => l ?? t.split("/").pop()!)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*([-*]|\d+\.)\s+/gm, "")
    .replace(/[*_`]/g, "")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  let out = "";
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if ((out + " " + sentence).trim().length > 160) break;
    out = (out + " " + sentence).trim();
  }
  if (out.length >= 110 || text.length <= 160) return out.length >= 110 ? out : text;
  const cut = text.slice(0, 157);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:]$/, "") + "…";
}

export type Doc = {
  slug: string;
  title: string;
  description: string;
  html: string;
  headings: { id: string; text: string; level: number }[];
  section: string;
  /** The page as plain, portable Markdown with absolute links: what "Copy page" puts on the clipboard, for an AI agent. */
  markdown: string;
  /** Minutes to read, at 220 words a minute. */
  minutes: number;
};

const split = (text: string) => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {} as Record<string, string>, body: text };
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
  }
  return { meta, body: text.slice(m[0].length) };
};

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z]+;/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

export const href = (slug: string) => (slug ? `/docs/${slug}/` : "/docs/");

/** Guide pages link with `[[Title]]`; on the web they go to that page's docs URL, if it has one. */
function wikiTarget(target: string) {
  const name = target.split("#")[0].split("/").pop()!.trim().toLowerCase();
  const hit = ALL.find((e) => (e.title ?? "").toLowerCase() === name || path.basename(e.file, ".md").toLowerCase() === name);
  return hit ? href(hit.slug) : null;
}

const CALLOUT_COLORS = new Set(["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"]);

/** Betelgeuse Markdown → web Markdown/HTML. Code (fenced or inline) is left exactly as written. */
function translate(source: string) {
  const code: string[] = [];
  const body = source.replace(/```[\s\S]*?```|`[^`\n]*`/g, (m) => `\u0000${code.push(m) - 1}\u0000`);
  return (
    body
      // An embedded database (`![[Roadmap]]`) is live in the app; on the web, say what's there.
      .replace(/^!\[\[([^\]|]+)\]\][ \t]*$/gm, (_, target: string) =>
        `<div class="callout callout-gray"><span class="callout-icon">🗂️</span><div class="callout-body">\n\nIn the app, the **${target.split("/").pop()}** database is shown here, live.\n\n</div></div>`,
      )
      // [[Target|label]] and [[Target]]
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, label?: string) => {
        const text = label ?? target.split("/").pop()!;
        const url = wikiTarget(target);
        return url ? `[${text}](${url})` : `**${text}**`;
      })
      // Callouts: a quote whose first line is `[!color] icon`.
      .replace(/^> \[!([a-z]+)\][ \t]*(.*)\n((?:>.*(?:\n|$))*)/gm, (_, color: string, icon: string, rest: string) => {
        const inner = rest.replace(/^> ?/gm, "");
        const tone = CALLOUT_COLORS.has(color) ? color : "gray";
        return `<div class="callout callout-${tone}"><span class="callout-icon">${icon || "💡"}</span><div class="callout-body">\n\n${inner}\n\n</div></div>\n`;
      })
      // Column widths the app stores for tables.
      .replace(/<!-- table widths:[^>]*-->/g, "")
      .replace(/\u0000(\d+)\u0000/g, (_, i: string) => code[Number(i)])
  );
}

/**
 * Betelgeuse Markdown → Markdown any tool reads: wiki links and docs links become absolute URLs, callouts become
 * quotes, the app's column layout and table widths go, and an embedded database becomes a note.
 */
function portable(source: string) {
  const code: string[] = [];
  const body = source.replace(/```[\s\S]*?```|`[^`\n]*`/g, (m) => `\u0000${code.push(m) - 1}\u0000`);
  return body
    .replace(/^!\[\[([^\]|]+)\]\][ \t]*$/gm, (_, target: string) => `*(In the app, the ${target.split("/").pop()} database is shown here, live.)*`)
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, label?: string) => {
      const text = label ?? target.split("/").pop()!;
      const url = wikiTarget(target);
      return url ? `[${text}](${SITE_URL}${url})` : text;
    })
    .replace(/^> \[!([a-z]+)\][ \t]*(.*)\n/gm, (_, _c: string, icon: string) => (icon ? `> ${icon} ` : "> "))
    .replace(/^<\/?div[^>]*>[ \t]*\n?/gm, "")
    .replace(/<!-- (table widths:[^>]*|shortcuts) -->\n?/g, "")
    .replace(/\]\((\/docs\/[^)\s]*)\)/g, (_, link: string) => `](${SITE_URL}${link})`)
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => code[Number(i)])
    .trim();
}

export function loadDoc(slug: string): Doc | null {
  const entry = ALL.find((e) => e.slug === slug);
  if (!entry) return null;
  const { meta, body } = split(readFileSync(entry.file, "utf8"));
  const title = meta.title ?? entry.title ?? path.basename(entry.file, ".md");
  const headings: Doc["headings"] = [];
  const md = new Marked({ gfm: true });
  md.use({
    renderer: {
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        const plain = decodeEntities(text.replace(/<[^>]+>/g, ""));
        const id = slugify(plain);
        if (depth === 2 || depth === 3) headings.push({ id, text: plain, level: depth });
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}">${text}</a></h${depth}>\n`;
      },
      link({ href: url, title: t, tokens }) {
        const text = this.parser.parseInline(tokens);
        const external = /^https?:\/\//.test(url);
        return `<a href="${url}"${t ? ` title="${t}"` : ""}${external ? ' rel="noopener" target="_blank"' : ""}>${text}</a>`;
      },
    },
  });
  const html = md.parse(translate(body)) as string;
  const description = meta.description ?? summarize(body);
  const section = NAV.find((s) => s.pages.includes(entry))!.title;
  const markdown = `# ${title}\n\nFrom the Betelgeuse docs: ${SITE_URL}${href(slug)}\n\n${portable(body)}\n`;
  const minutes = Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 220));
  return { slug, title, description, html, headings, section, markdown, minutes };
}

/** The pages before and after, for the footer. */
export function neighbours(slug: string) {
  const i = ALL.findIndex((e) => e.slug === slug);
  const title = (e?: Entry) => e && (loadDoc(e.slug)?.title ?? e.slug);
  return {
    prev: i > 0 ? { slug: ALL[i - 1].slug, title: title(ALL[i - 1])! } : null,
    next: i < ALL.length - 1 ? { slug: ALL[i + 1].slug, title: title(ALL[i + 1])! } : null,
  };
}

export type NavSection = { title: string; collapsed: boolean; pages: { slug: string; href: string; label: string; icon: string }[] };

/** The sidebar: each group, and each page's short label and icon. */
export function navTitles(): NavSection[] {
  return NAV.map((s) => ({
    title: s.title,
    collapsed: !s.open,
    pages: s.pages.map((e) => ({ slug: e.slug, href: href(e.slug), label: e.label ?? loadDoc(e.slug)?.title ?? e.slug, icon: e.icon })),
  }));
}

/** Where to edit a page on GitHub. */
export function sourcePath(slug: string) {
  const e = ALL.find((x) => x.slug === slug);
  return e ? path.relative(ROOT, e.file) : null;
}

/**
 * What the docs search looks through, served as /docs/search.json: every page's title and section, and its text cut
 * at its headings, so a match deep in a page leads to the part it's in.
 */
export function searchIndex() {
  const plain = (html: string) => decodeEntities(html.replace(/<pre[\s\S]*?<\/pre>/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  return ALL.map((e) => {
    const doc = loadDoc(e.slug)!;
    // Split the page at its h2/h3 headings: the text before the first one belongs to the page itself.
    const parts = doc.html.split(/(?=<h[23] id=")/);
    const sections = parts.map((part) => {
      const m = /^<h[23] id="([^"]+)">([\s\S]*?)<\/h[23]>/.exec(part);
      return { id: m?.[1] ?? "", heading: m ? plain(m[2]) : "", text: plain(m ? part.slice(m[0].length) : part) };
    });
    return { slug: doc.slug, url: href(doc.slug), title: doc.title, section: doc.section, sections };
  });
}
