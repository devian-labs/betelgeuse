/**
 * What a link's bookmark card is read from: a page's `<head>`, or a site's oEmbed answer (YouTube,
 * Vimeo, Spotify…). Browsers can't read other sites, so the web app's server fetches it for a
 * signed-in person (the desktop and phone apps fetch it themselves). The page parses it
 * (packages/ui/src/lib/linkPreview.ts), as in the other apps.
 *
 * It fetches addresses people paste, so it only ever reaches the public internet: every address a
 * host name resolves to is checked when connecting (so DNS can't swap in a private one after the
 * check), redirects are followed by hand and checked the same way, and no more than MAX_BYTES is read.
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

/** Of a page: reading stops at </head>, so most pages send far less. */
export const MAX_HTML_BYTES = 1024 * 1024;
/** Of an oEmbed answer, a few hundred bytes in practice. */
export const MAX_JSON_BYTES = 256 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 8_000;
const AGENT = "Mozilla/5.0 (compatible; Betelgeuse; link preview)";

/**
 * True only for an address on the public internet. Anything else (this server itself, home and
 * office networks, the cloud's internal metadata service at 169.254.169.254, reserved and test
 * ranges) is refused, so a pasted link can't make this server fetch something inside its own
 * network. ipaddr.js names every special range and calls the rest "unicast".
 */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  let ip = ipaddr.parse(address);
  // An IPv4 address written as IPv6 (::ffff:10.0.0.1) is judged as the IPv4 address it is.
  if (ip instanceof ipaddr.IPv6 && ip.isIPv4MappedAddress()) ip = ip.toIPv4Address();
  return ip.range() === "unicast";
}

/** DNS lookup for the connection itself: fails when any address the name has isn't public. */
const publicLookup: typeof dnsLookup = ((host: string, options: unknown, callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void) => {
  dnsLookup(host, { ...(options as object), all: true }, (err, addresses) => {
    if (err) return callback(err, "");
    const list = addresses as LookupAddress[];
    if (!list.length || !list.every((a) => isPublicAddress(a.address))) {
      return callback(Object.assign(new Error("not a public address"), { code: "EPRIVATE" }), "");
    }
    if ((options as { all?: boolean })?.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}) as typeof dnsLookup;

export type Page = {
  /** Where the page ended up, after redirects. */
  url: string;
  /** "html" (the body is the page up to </head>), "json" (an oEmbed answer) or "other" (nothing to read). */
  kind: "html" | "json" | "other";
  body: string;
  embeddable: boolean;
};

/** What X-Frame-Options and a CSP's frame-ancestors say about showing the page in another site's frame. */
export function embeddable(xFrameOptions: string | undefined, csp: string | undefined): boolean {
  if (xFrameOptions?.trim()) return false;
  const ancestors = csp?.split(";").map((d) => d.trim()).find((d) => d.toLowerCase().startsWith("frame-ancestors"));
  return ancestors ? ancestors.split(/\s+/).slice(1).includes("*") : true;
}
export class PreviewError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Checks the address can be fetched: http(s), the default ports, and no literal private address. */
export function checkUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new PreviewError("Not a link", 400);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new PreviewError("Only web links have previews", 400);
  if (url.username || url.password) throw new PreviewError("Links with a password don't have previews", 400);
  if (url.port && url.port !== "80" && url.port !== "443") throw new PreviewError("Only links on the usual ports have previews", 400);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new PreviewError("Not a public address", 400);
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new PreviewError("Not a public address", 400);
  return url;
}

function get(url: URL): Promise<http.IncomingMessage> {
  const lib = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.get(url, { lookup: publicLookup, timeout: TIMEOUT_MS, headers: { "User-Agent": AGENT, Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.1", "Accept-Language": "en;q=0.9, *;q=0.5" } }, resolve);
    req.on("timeout", () => req.destroy(new PreviewError("The site took too long", 504)));
    req.on("error", reject);
  });
}

/** Reads up to `limit` bytes, or (for a page) up to the end of its `</head>`. */
function read(res: http.IncomingMessage, limit: number, untilHeadEnds: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const done = () => {
      res.destroy();
      const text = Buffer.concat(chunks).subarray(0, limit).toString("utf8");
      const end = untilHeadEnds ? text.search(/<\/head>/i) : -1;
      resolve(end >= 0 ? text.slice(0, end + "</head>".length) : text);
    };
    let tail = "";
    res.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      size += chunk.length;
      // With the end of the last chunk, so a tag split between two chunks is still seen.
      const text = tail + chunk.toString("latin1");
      tail = text.slice(-8);
      if (size >= limit || (untilHeadEnds && /<\/head>/i.test(text))) done();
    });
    res.on("end", done);
    res.on("error", reject);
  });
}

export async function fetchPage(raw: string): Promise<Page> {
  let url = checkUrl(raw);
  for (let hop = 0; ; hop++) {
    let res: http.IncomingMessage;
    try {
      res = await get(url);
    } catch (e) {
      if (e instanceof PreviewError) throw e;
      const code = (e as NodeJS.ErrnoException).code;
      throw new PreviewError(code === "EPRIVATE" ? "Not a public address" : "Couldn't load the page", code === "EPRIVATE" ? 400 : 502);
    }
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      if (hop >= MAX_REDIRECTS) throw new PreviewError("Too many redirects", 502);
      url = checkUrl(new URL(res.headers.location, url).toString());
      continue;
    }
    if (status >= 400) {
      res.resume();
      throw new PreviewError(`The site answered ${status}`, 502);
    }
    const type = String(res.headers["content-type"] ?? "").toLowerCase();
    const frames = embeddable(res.headers["x-frame-options"] as string | undefined, res.headers["content-security-policy"] as string | undefined);
    const base = { url: url.toString(), embeddable: frames };
    if (type.includes("json")) return { ...base, kind: "json", body: await read(res, MAX_JSON_BYTES, false) };
    if (!type || type.includes("html")) return { ...base, kind: "html", body: await read(res, MAX_HTML_BYTES, true) };
    res.destroy();
    return { ...base, kind: "other", body: "" };
  }
}
