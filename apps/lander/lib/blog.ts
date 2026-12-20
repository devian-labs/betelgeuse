/**
 * The blog (/blog): Markdown posts rendered at build time, for content marketing.
 *
 * - Posts are content/blog/<slug>.md. The file name is the URL: /blog/<slug>/.
 * - Their images are in public/blog/<slug>/ and are written as `./name.jpg` (or `/blog/<slug>/name.jpg`).
 * - Every post must have a title, description, date, cover and cover alt text; the build stops if one is
 *   missing or an image it names isn't there, so no post ships without what search and social cards need.
 *
 * content/blog/README.md is the writing guide, with every frontmatter key.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Marked, type Tokens } from "marked";
import { ORG, SITE_URL } from "./site";

const LANDER = process.cwd();
const POSTS = path.join(LANDER, "content/blog");
const PUBLIC = path.join(LANDER, "public");

/** Who writes. A post's `author` is a key here; anything else is shown as written. */
export const AUTHORS: Record<string, { name: string; role?: string; url?: string }> = {
  team: { name: "The Betelgeuse team", role: "Devian Labs", url: ORG.url },
};

/** Drafts are built by `next dev`, and by a build with BLOG_DRAFTS=1 (a preview); never by a production build. */
const SHOW_DRAFTS = process.env.NODE_ENV === "development" || process.env.BLOG_DRAFTS === "1";

export type Image = { src: string; alt: string; width?: number; height?: number };

export type Post = {
  slug: string;
  title: string;
  description: string;
  /** ISO dates (YYYY-MM-DD). */
  date: string;
  updated: string;
  author: { name: string; role?: string; url?: string };
  tags: string[];
  /** The image at the top of the post. */
  cover: Image;
  /** The image on the post's card in lists; the cover unless the post names one. */
  thumbnail: Image;
  /** The image on social cards and in search results (1200×630); the cover unless the post names one. */
  og: Image;
  draft: boolean;
  /** Pinned to the top of /blog, in the large card; otherwise the newest post is. */
  featured: boolean;
  html: string;
  headings: { id: string; text: string; level: number }[];
  words: number;
  /** Minutes to read, at 230 words a minute. */
  minutes: number;
  /** The post as plain Markdown with absolute links, for /llms.txt-style readers. */
  markdown: string;
};

export const postHref = (slug: string) => `/blog/${slug}/`;
export const absolute = (url: string) => (/^https?:\/\//.test(url) ? url : `${SITE_URL}${url}`);

/* ---------- Frontmatter: `key: value`, with `[a, b]` lists, quotes and true/false ---------- */

type Meta = Record<string, string | string[] | boolean>;

function split(text: string): { meta: Meta; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta: Meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    // A quoted value is everything between its quotes; otherwise ` # …` is a comment, as in YAML.
    const quoted = /^(["'])(.*?)\1/.exec(kv[2].trim());
    if (quoted) {
      meta[kv[1]] = quoted[2];
      continue;
    }
    const raw = kv[2].replace(/(^|\s)#.*$/, "").trim();
    const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, "");
    if (/^\[.*\]$/.test(raw)) meta[kv[1]] = raw.slice(1, -1).split(",").map(unquote).filter(Boolean);
    else if (raw === "true" || raw === "false") meta[kv[1]] = raw === "true";
    else meta[kv[1]] = unquote(raw);
  }
  return { meta, body: text.slice(m[0].length) };
}

/* ---------- Images: resolved to public/, with their size read from the file so nothing shifts as they load ---------- */

/** Width and height from a PNG, JPEG, GIF or WebP header. */
function imageSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 30) return null;
  if (buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.toString("ascii", 0, 3) === "GIF") return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buf.toString("ascii", 12, 16);
    if (chunk === "VP8X") return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    if (chunk === "VP8 ") return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (chunk === "VP8L") {
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const marker = buf[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        i += 2;
        continue;
      }
      // Start of frame: every SOFn but DHT (c4), JPG (c8) and DAC (cc).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** A post's image reference → its public URL and size. `./x.jpg` is in public/blog/<slug>/. */
function resolveImage(slug: string, src: string, alt: string, where: string): Image {
  if (/^https?:\/\//.test(src)) return { src, alt };
  const url = src.startsWith("/") ? src : `/blog/${slug}/${src.replace(/^\.\//, "")}`;
  const file = path.join(PUBLIC, decodeURIComponent(url));
  if (!existsSync(file)) throw new Error(`Blog post "${slug}": ${where} ${url} isn't in apps/lander/public${url}`);
  const size = imageSize(readFileSync(file));
  return { src: url, alt, ...(size ?? {}) };
}

/* ---------- Markdown ---------- */

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z#\d]+;/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

const ALERTS: Record<string, string> = { NOTE: "Note", TIP: "Tip", IMPORTANT: "Important", WARNING: "Warning", CAUTION: "Caution" };

/**
 * What Markdown alone can't say, before it's parsed (code is left exactly as written):
 * - GitHub's alerts, `> [!TIP]`, become callouts.
 * - A YouTube link alone on a line becomes the video.
 */
function extend(source: string) {
  const code: string[] = [];
  const body = source.replace(/```[\s\S]*?```|`[^`\n]*`/g, (m) => `\u0000${code.push(m) - 1}\u0000`);
  return body
    .replace(/^> \[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\n((?:>.*(?:\n|$))*)/gim, (_, kind: string, rest: string) => {
      const k = kind.toUpperCase();
      return `<aside class="post-callout post-callout-${k.toLowerCase()}"><p class="post-callout-title">${ALERTS[k]}</p>\n\n${rest.replace(/^> ?/gm, "")}\n\n</aside>\n`;
    })
    .replace(/^[ \t]*https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})\S*[ \t]*$/gm, (_, id: string) =>
      `<div class="post-video"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="YouTube video" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`,
    )
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => code[Number(i)]);
}

function render(slug: string, body: string) {
  const headings: Post["headings"] = [];
  const img = (href: string, alt: string, title: string | null | undefined, lazy = true) => {
    if (!alt) console.warn(`Blog post "${slug}": the image ${href} has no alt text`);
    const i = resolveImage(slug, href, alt, "the image");
    const size = i.width ? ` width="${i.width}" height="${i.height}"` : "";
    // A tall image (a phone screenshot) is shown at phone size rather than the column's full width.
    const portrait = !!i.width && !!i.height && i.height > i.width * 1.2;
    const tag = `<img src="${escapeAttr(i.src)}" alt="${escapeAttr(alt)}"${size}${portrait ? ' class="portrait"' : ""}${lazy ? ' loading="lazy"' : ""} decoding="async">`;
    return { tag, caption: title, portrait };
  };
  const md = new Marked({ gfm: true });
  md.use({
    renderer: {
      // The title is the page's only h1, so a `#` in the post is an h2.
      heading({ tokens, depth }) {
        const level = Math.max(2, depth);
        const text = this.parser.parseInline(tokens);
        const plain = text.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
        const id = slugify(plain);
        if (level <= 3) headings.push({ id, text: plain, level });
        return `<h${level} id="${id}"><a class="anchor" href="#${id}">${text}</a></h${level}>\n`;
      },
      // An image alone in its paragraph is a figure; its title (`![alt](src "Caption")`) is the caption.
      paragraph({ tokens }) {
        const only = tokens.filter((t) => !(t.type === "text" && !t.raw.trim()));
        if (only.length === 1 && only[0].type === "image") {
          const t = only[0] as Tokens.Image;
          const { tag, caption, portrait } = img(t.href, t.text, t.title);
          return `<figure${portrait ? ' class="portrait"' : ""}>${tag}${caption ? `<figcaption>${md.parseInline(caption) as string}</figcaption>` : ""}</figure>\n`;
        }
        return `<p>${this.parser.parseInline(tokens)}</p>\n`;
      },
      image({ href, text, title }) {
        return img(href, text, title).tag;
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const external = /^https?:\/\//.test(href) && !href.startsWith(SITE_URL);
        return `<a href="${escapeAttr(href)}"${title ? ` title="${escapeAttr(title)}"` : ""}${external ? ' rel="noopener" target="_blank"' : ""}>${text}</a>`;
      },
    },
  });
  const html = (md.parse(extend(body)) as string)
    // Wide tables scroll on their own rather than widening the page.
    .replace(/<table>/g, '<div class="post-table"><table>')
    .replace(/<\/table>/g, "</table></div>");
  return { html, headings };
}

/* ---------- Posts ---------- */

const required = (slug: string, meta: Meta, key: string) => {
  const v = meta[key];
  if (typeof v !== "string" || !v) throw new Error(`Blog post "${slug}" needs \`${key}:\` in its frontmatter (see content/blog/README.md)`);
  return v;
};

const isoDate = (slug: string, key: string, v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new Error(`Blog post "${slug}": \`${key}:\` must be a date such as 2026-12-21`);
  return v;
};

function load(slug: string): Post {
  const { meta, body } = split(readFileSync(path.join(POSTS, `${slug}.md`), "utf8"));
  const title = required(slug, meta, "title");
  const description = required(slug, meta, "description");
  if (description.length > 170) console.warn(`Blog post "${slug}": the description is ${description.length} characters; search results show about 155`);
  const date = isoDate(slug, "date", required(slug, meta, "date"));
  const updated = typeof meta.updated === "string" && meta.updated ? isoDate(slug, "updated", meta.updated) : date;
  const coverAlt = required(slug, meta, "coverAlt");
  const cover = resolveImage(slug, required(slug, meta, "cover"), coverAlt, "the cover");
  const pick = (key: string) => (typeof meta[key] === "string" && meta[key] ? resolveImage(slug, meta[key] as string, coverAlt, `the ${key}`) : cover);
  const og = pick("ogImage");
  if (og.width && og.height && Math.abs(og.width / og.height - 1200 / 630) > 0.05) {
    console.warn(`Blog post "${slug}": the social image is ${og.width}×${og.height}; 1200×630 shows best on every network`);
  }
  const key = typeof meta.author === "string" && meta.author ? meta.author : "team";
  const tags = Array.isArray(meta.tags) ? meta.tags : typeof meta.tags === "string" ? meta.tags.split(",").map((t) => t.trim()).filter(Boolean) : [];
  const { html, headings } = render(slug, body);
  const words = body.replace(/```[\s\S]*?```/g, " ").split(/\s+/).filter(Boolean).length;
  const markdown = `# ${title}\n\n${description}\n\nFrom the Betelgeuse blog: ${SITE_URL}${postHref(slug)}\n\n${body
    .replace(/\]\(\.\/([^)\s]+)/g, `](${SITE_URL}/blog/${slug}/$1`)
    .replace(/\]\((\/[^)\s]*)/g, `](${SITE_URL}$1`)
    .trim()}\n`;
  return {
    slug,
    title,
    description,
    date,
    updated,
    author: AUTHORS[key] ?? { name: key },
    tags,
    cover,
    thumbnail: pick("thumbnail"),
    og,
    draft: meta.draft === true,
    featured: meta.featured === true,
    html,
    headings,
    words,
    minutes: Math.max(1, Math.round(words / 230)),
    markdown,
  };
}

let cache: Post[] | null = null;

/** Every published post, newest first (drafts too in development). */
export function allPosts(): Post[] {
  // A build reads the posts once; `next dev` reads them on every request, so edits show on reload.
  if (cache && process.env.NODE_ENV !== "development") return cache;
  const files = existsSync(POSTS) ? readdirSync(POSTS).filter((f) => f.endsWith(".md") && f !== "README.md" && !f.startsWith("_")) : [];
  for (const f of files) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(f)) throw new Error(`Blog post file "${f}": use lowercase words joined by hyphens, as the name is the URL`);
  }
  cache = files
    .map((f) => load(f.slice(0, -3)))
    .filter((p) => SHOW_DRAFTS || !p.draft)
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  return cache;
}

export const getPost = (slug: string) => allPosts().find((p) => p.slug === slug) ?? null;

/** The post in the large card on /blog: the newest one marked `featured: true`, else the newest. */
export const featuredPost = () => allPosts().find((p) => p.featured) ?? allPosts()[0] ?? null;

/** Posts to read next: those sharing the most tags, then the newest. */
export function relatedPosts(post: Post, count = 3) {
  return allPosts()
    .filter((p) => p.slug !== post.slug)
    .map((p) => ({ p, shared: p.tags.filter((t) => post.tags.includes(t)).length }))
    .sort((a, b) => b.shared - a.shared || b.p.date.localeCompare(a.p.date))
    .slice(0, count)
    .map(({ p }) => p);
}

/** "December 21, 2026", the same in every time zone. */
export const formatDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

/** A post's HTML with every site-relative address made absolute, for feeds. */
export const absoluteHtml = (html: string) => html.replace(/(src|href)="\/(?!\/)/g, `$1="${SITE_URL}/`);
