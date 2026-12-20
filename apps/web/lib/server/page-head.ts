/**
 * A web page's `<head>`, for a link's bookmark card: browsers can't read other sites' pages, so the
 * web app's server fetches the head for a signed-in person (the desktop and phone apps fetch it
 * themselves). The page parses it (packages/ui/src/lib/linkPreview.ts), as in the other apps.
 *
 * It fetches addresses people paste, so it only ever reaches the public internet: every address a
 * host name resolves to is checked when connecting (so DNS can't swap in a private one after the
 * check), redirects are followed by hand and checked the same way, and no more than MAX_BYTES is read.
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";

/** Enough for heavy heads (YouTube's title comes ~830 KB in); reading stops at </head>. */
export const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 8_000;
const AGENT = "Mozilla/5.0 (compatible; Betelgeuse; link preview)";

/** Addresses that aren't the public internet: this server, its network, and the cloud's metadata service. */
const PRIVATE = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 128],
  ["::1", 128],
  // IPv4-mapped addresses (::ffff:a.b.c.d) are checked as IPv4 in isPublicAddress; a ::ffff:0:0/96
  // rule here would also match every plain IPv4 address, as BlockList checks those as mapped.
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  PRIVATE.addSubnet(net, bits, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !PRIVATE.check(address, "ipv4");
  if (family === 6) {
    // IPv4-mapped, written either way (URL rewrites ::ffff:127.0.0.1 as ::ffff:7f00:1).
    const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (dotted) return isPublicAddress(dotted[1]);
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
    if (hex) {
      const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
      return isPublicAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return !PRIVATE.check(address, "ipv6");
  }
  return false;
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

export type PageHead = { url: string; html: string; embeddable: boolean };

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
    const req = lib.get(url, { lookup: publicLookup, timeout: TIMEOUT_MS, headers: { "User-Agent": AGENT, Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1", "Accept-Language": "en;q=0.9, *;q=0.5" } }, resolve);
    req.on("timeout", () => req.destroy(new PreviewError("The site took too long", 504)));
    req.on("error", reject);
  });
}

/** Reads up to the end of `</head>`, or MAX_BYTES. */
function readHead(res: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const done = () => {
      res.destroy();
      const text = Buffer.concat(chunks).subarray(0, MAX_BYTES).toString("utf8");
      const end = text.search(/<\/head>/i);
      resolve(end >= 0 ? text.slice(0, end + "</head>".length) : text);
    };
    let tail = "";
    res.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      size += chunk.length;
      // With the end of the last chunk, so a tag split between two chunks is still seen.
      const text = tail + chunk.toString("latin1");
      tail = text.slice(-8);
      if (size >= MAX_BYTES || /<\/head>/i.test(text)) done();
    });
    res.on("end", done);
    res.on("error", reject);
  });
}

export async function fetchPageHead(raw: string): Promise<PageHead> {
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
    const kind = String(res.headers["content-type"] ?? "").toLowerCase();
    const frames = embeddable(res.headers["x-frame-options"] as string | undefined, res.headers["content-security-policy"] as string | undefined);
    if (kind && !kind.includes("html")) {
      res.destroy();
      return { url: url.toString(), html: "", embeddable: frames };
    }
    return { url: url.toString(), html: await readHead(res), embeddable: frames };
  }
}
