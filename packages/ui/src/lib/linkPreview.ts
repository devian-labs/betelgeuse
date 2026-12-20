/**
 * Link previews: what a bookmark card shows (title, description, image, icon) and how an embed is
 * framed. Sites with an oEmbed endpoint (YouTube, Vimeo, Spotify, Loom, Figma, CodePen) are asked
 * there: a small JSON answer with the title, author and thumbnail, made for this. Any other page's
 * `<head>` is read for its Open Graph tags, and for the oEmbed answer it names when its tags fall
 * short. The app's backend fetches both (`fetch_page`: the desktop and phone apps themselves, the
 * web app through its server) and they're read here, so every app shows the same card. Previews are
 * kept on this device for a week, so a card doesn't fetch each time it's shown.
 */
import { api } from "./api";

export type Preview = {
  /** Where the page ended up, after redirects. */
  url: string;
  title: string;
  description: string;
  image: string | null;
  icon: string | null;
  /** The site's name, or its host. */
  site: string;
  /** False when the site's headers forbid showing it in a frame. */
  embeddable: boolean;
};

/** One web address and nothing else: what a pasted link looks like. */
export function isWebUrl(text: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(text)) return false;
  try {
    return !!new URL(text).hostname;
  } catch {
    return false;
  }
}

/** "example.com" for https://www.example.com/a/b */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const absolute = (href: string | null | undefined, base: string): string | null => {
  if (!href?.trim()) return null;
  try {
    const u = new URL(href.trim(), base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
};

/** Reads the card's details from a page's `<head>` (Open Graph, Twitter cards, then plain HTML). */
export function parsePreview(html: string, pageUrl: string, embeddable = true): Preview {
  const doc = new DOMParser().parseFromString(html || "<head></head>", "text/html");
  const meta = (...keys: string[]) => {
    for (const key of keys) {
      const el = doc.querySelector(`meta[property="${key}" i], meta[name="${key}" i]`);
      const v = el?.getAttribute("content")?.trim();
      if (v) return v;
    }
    return "";
  };
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const title = clean(meta("og:title", "twitter:title") || doc.querySelector("title")?.textContent || "");
  const description = clean(meta("og:description", "twitter:description", "description"));
  const image = absolute(meta("og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"), pageUrl);
  // The biggest icon the page names, then the site's favicon.
  const icons = [...doc.querySelectorAll<HTMLLinkElement>('link[rel~="icon" i], link[rel="apple-touch-icon" i], link[rel="shortcut icon" i]')]
    .map((l) => ({ href: absolute(l.getAttribute("href"), pageUrl), size: parseInt(l.getAttribute("sizes") ?? "", 10) || (/apple/i.test(l.rel) ? 180 : 16) }))
    .filter((i) => i.href && !i.href.endsWith(".svg#"))
    .sort((a, b) => b.size - a.size);
  let icon = icons[0]?.href ?? null;
  if (!icon) icon = absolute("/favicon.ico", pageUrl);
  const site = clean(meta("og:site_name", "application-name")) || hostOf(pageUrl);
  return { url: pageUrl, title, description, image, icon, site, embeddable };
}

// ---------- oEmbed ----------

/** The site's own oEmbed endpoint for a link, for the sites known to have one. */
export function oembedEndpoint(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m)\./, "");
  const q = encodeURIComponent(u.toString());
  if (host === "youtube.com" || host === "youtu.be" || host === "music.youtube.com") return `https://www.youtube.com/oembed?format=json&url=${q}`;
  if (host === "vimeo.com") return `https://vimeo.com/api/oembed.json?url=${q}`;
  if (host === "open.spotify.com") return `https://open.spotify.com/oembed?url=${q}`;
  if (host === "loom.com") return `https://www.loom.com/v1/oembed?url=${q}`;
  if (host === "figma.com") return `https://www.figma.com/api/oembed?url=${q}`;
  if (host === "codepen.io") return `https://codepen.io/api/oembed?format=json&url=${q}`;
  return null;
}

/** The oEmbed answer a page names in its head (`<link type="application/json+oembed">`). */
export function discoverOembed(html: string, pageUrl: string): string | null {
  const doc = new DOMParser().parseFromString(html || "<head></head>", "text/html");
  return absolute(doc.querySelector('link[type="application/json+oembed" i]')?.getAttribute("href"), pageUrl);
}

/** A card from an oEmbed answer (JSON); throws when it isn't one. */
export function parseOembed(json: string, pageUrl: string): Preview {
  const o = JSON.parse(json) as Record<string, unknown>;
  if (!o || typeof o !== "object") throw new Error("not an oEmbed answer");
  const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  const author = text(o.author_name);
  const provider = typeof o.provider_url === "string" ? o.provider_url : pageUrl;
  return {
    url: pageUrl,
    title: text(o.title),
    description: author ? `By ${author}` : "",
    image: absolute(text(o.thumbnail_url), pageUrl),
    icon: absolute("/favicon.ico", provider),
    site: text(o.provider_name) || hostOf(pageUrl),
    embeddable: true,
  };
}

// ---------- embeds ----------

export type Embed = {
  /** The iframe's address. */
  src: string;
  provider: string;
  /** Width / height, for players that keep their shape; otherwise `height` in pixels. */
  ratio?: number;
  height?: number;
};

const id = (s: string | null | undefined) => (s && /^[\w-]+$/.test(s) ? s : null);

/**
 * How to show a link inline: the player or viewer for sites known to allow it, or null for any other
 * site (which may still be framed as is, if its headers allow: see `Preview.embeddable`).
 */
export function embedFor(raw: string): Embed | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.replace(/^(www|m)\./, "");
  const path = u.pathname.split("/").filter(Boolean);

  if (host === "youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com" || host === "music.youtube.com") {
    const video = id(host === "youtu.be" ? path[0] : path[0] === "watch" || !path.length ? u.searchParams.get("v") : ["shorts", "embed", "live", "v"].includes(path[0]) ? path[1] : null);
    const list = id(u.searchParams.get("list"));
    if (!video && !list) return null;
    const t = u.searchParams.get("t") ?? u.searchParams.get("start");
    const start = t ? (/^\d+$/.test(t) ? Number(t) : ((m) => (m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0))(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t))) : 0;
    const q = new URLSearchParams({ rel: "0" });
    if (start) q.set("start", String(start));
    if (list) q.set("list", list);
    return { src: `https://www.youtube-nocookie.com/embed/${video ?? "videoseries"}?${q}`, provider: "YouTube", ratio: path[0] === "shorts" ? 9 / 16 : 16 / 9 };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const nums = path.filter((p) => /^\d+$/.test(p));
    if (!nums.length) return null;
    const hash = path[path.indexOf(nums[0]) + 1];
    const q = hash && /^[0-9a-f]+$/i.test(hash) ? `?h=${hash}` : "";
    return { src: `https://player.vimeo.com/video/${nums[0]}${q}`, provider: "Vimeo", ratio: 16 / 9 };
  }
  if (host === "loom.com" && (path[0] === "share" || path[0] === "embed") && id(path[1])) {
    return { src: `https://www.loom.com/embed/${path[1]}`, provider: "Loom", ratio: 16 / 9 };
  }
  if (host === "open.spotify.com") {
    const at = path[0]?.startsWith("intl-") ? 1 : 0;
    const [kind, item] = [path[at], id(path[at + 1])];
    if (!item || !["track", "album", "playlist", "episode", "show", "artist"].includes(kind)) return null;
    return { src: `https://open.spotify.com/embed/${kind}/${item}`, provider: "Spotify", height: kind === "track" || kind === "episode" ? 152 : 352 };
  }
  if (host === "figma.com" && ["file", "design", "proto", "board", "slides"].includes(path[0])) {
    return { src: `https://www.figma.com/embed?embed_host=betelgeuse&url=${encodeURIComponent(u.toString())}`, provider: "Figma", ratio: 16 / 10 };
  }
  if (host === "codepen.io" && path[1] === "pen" && id(path[2])) {
    return { src: `https://codepen.io/${path[0]}/embed/${path[2]}?default-tab=result`, provider: "CodePen", height: 420 };
  }
  if (host === "docs.google.com" && ["document", "presentation", "spreadsheets", "forms"].includes(path[0]) && path[1] === "d" && id(path[2])) {
    const tail = path[0] === "presentation" ? "embed" : path[0] === "forms" ? "viewform?embedded=true" : "preview";
    return { src: `https://docs.google.com/${path[0]}/d/${path[2]}/${tail}`, provider: "Google Docs", ratio: 4 / 3 };
  }
  if ((host === "google.com" || host.startsWith("google.")) && path[0] === "maps") {
    // /maps/place/<name>/@lat,lng,zoom  ·  /maps/@lat,lng,zoom  ·  /maps?q=…
    const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?)z)?/.exec(u.pathname);
    const place = path[1] === "place" || path[1] === "search" ? decodeURIComponent(path[2] ?? "").replace(/\+/g, " ") : "";
    const q = u.searchParams.get("q") || u.searchParams.get("query") || place || (at ? `${at[1]},${at[2]}` : "");
    if (!q) return null;
    const zoom = at?.[3] ? `&z=${Math.round(Number(at[3]))}` : "";
    return { src: `https://maps.google.com/maps?q=${encodeURIComponent(q)}${zoom}&output=embed`, provider: "Google Maps", ratio: 4 / 3 };
  }
  if (host === "openstreetmap.org") {
    const m = /map=(\d+)\/(-?[\d.]+)\/(-?[\d.]+)/.exec(u.hash);
    if (!m) return null;
    const [z, lat, lon] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const d = 180 / 2 ** z;
    const bbox = [lon - d, lat - d / 2, lon + d, lat + d / 2].map((n) => n.toFixed(5)).join(",");
    return { src: `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lon}`, provider: "OpenStreetMap", ratio: 4 / 3 };
  }
  if (/\.pdf$/i.test(u.pathname)) return { src: u.toString(), provider: "PDF", height: 640 };
  return null;
}

// ---------- fetching, with a cache on this device ----------

const KEY = "betelgeuse-link-previews";
const KEEP_MS = 7 * 24 * 3600_000;
const MAX_KEPT = 300;
type Kept = Record<string, { at: number; preview: Preview }>;

const readKept = (): Kept => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Kept;
  } catch {
    return {};
  }
};

export function cachedPreview(url: string): Preview | null {
  const hit = readKept()[url];
  return hit && Date.now() - hit.at < KEEP_MS ? hit.preview : null;
}

function keep(url: string, preview: Preview) {
  const kept = readKept();
  kept[url] = { at: Date.now(), preview };
  const entries = Object.entries(kept).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_KEPT);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* full: the preview still shows this time */
  }
}

const inFlight = new Map<string, Promise<Preview>>();

/** The link's preview: from this device's cache, or fetched once (callers share a fetch in progress). */
export function getPreview(url: string): Promise<Preview> {
  const hit = cachedPreview(url);
  if (hit) return Promise.resolve(hit);
  let pending = inFlight.get(url);
  if (!pending) {
    pending = loadPreview(url)
      .then((preview) => (keep(url, preview), preview))
      .finally(() => inFlight.delete(url));
    inFlight.set(url, pending);
  }
  return pending;
}

/** The site's oEmbed answer if it has one, else the page's tags (filled from the oEmbed it names). */
async function loadPreview(url: string): Promise<Preview> {
  const endpoint = oembedEndpoint(url);
  if (endpoint) {
    const answer = await api.fetchPage(endpoint).catch(() => null);
    if (answer?.kind === "json") {
      const preview = (() => {
        try {
          return parseOembed(answer.body, url);
        } catch {
          return null;
        }
      })();
      if (preview?.title) return preview;
    }
  }
  const page = await api.fetchPage(url);
  const at = page.url || url;
  const preview = parsePreview(page.kind === "html" ? page.body : "", at, page.embeddable);
  if (page.kind !== "html" || (preview.title && preview.image)) return preview;
  const named = discoverOembed(page.body, at);
  const answer = named ? await api.fetchPage(named).catch(() => null) : null;
  if (answer?.kind !== "json") return preview;
  try {
    const o = parseOembed(answer.body, at);
    return { ...preview, title: preview.title || o.title, description: preview.description || o.description, image: preview.image ?? o.image, site: preview.site || o.site };
  } catch {
    return preview;
  }
}
