import { NextResponse, type NextRequest } from "next/server";
import { fetchPage, PreviewError } from "@/lib/server/page-fetch";
import { config, origin, SESSION_COOKIE, unseal, type Session } from "@/lib/server/session";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * A page's `<head>` or a site's oEmbed answer, for a bookmark card: browsers can't read other sites.
 * For signed-in people only (it's under /api/auth because the session cookie is scoped there),
 * same-origin only, and it reaches only the public internet (lib/server/page-fetch.ts).
 */
export async function POST(req: NextRequest) {
  const cfg = config();
  if (!cfg) return json({ error: "not-configured" }, 503);
  const from = req.headers.get("origin");
  if (from !== origin(req) && req.nextUrl.origin !== from) return json({ error: "forbidden" }, 403);
  if (!unseal<Session>(req.cookies.get(SESSION_COOKIE)?.value, cfg.secret)) return json({ error: "signed-out" }, 401);
  const url = req.nextUrl.searchParams.get("url") ?? "";
  try {
    return json(await fetchPage(url));
  } catch (e) {
    return e instanceof PreviewError ? json({ error: e.message }, e.status) : json({ error: "Couldn't load the page" }, 502);
  }
}
