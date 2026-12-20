import { absolute, absoluteHtml, allPosts, postHref } from "@/lib/blog";
import { SITE_URL } from "@/lib/site";

// A static export only prerenders route handlers marked static.
export const dynamic = "force-static";

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cdata = (s: string) => `<![CDATA[${s.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
const rfc822 = (iso: string) => new Date(`${iso}T00:00:00Z`).toUTCString();
const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };

/** /blog/rss.xml: every post in full, for feed readers (and anything else that reads RSS). */
export function GET() {
  const posts = allPosts().filter((p) => !p.draft);
  const items = posts
    .map((p) => {
      const url = `${SITE_URL}${postHref(p.slug)}`;
      const image = absolute(p.og.src);
      const type = MIME[image.split(".").pop()!.toLowerCase()] ?? "image/jpeg";
      return `    <item>
      <title>${xml(p.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${rfc822(p.date)}</pubDate>
      <dc:creator>${xml(p.author.name)}</dc:creator>
${p.tags.map((t) => `      <category>${xml(t)}</category>`).join("\n")}
      <description>${xml(p.description)}</description>
      <content:encoded>${cdata(`<p><img src="${image}" alt="${xml(p.cover.alt)}"></p>${absoluteHtml(p.html)}`)}</content:encoded>
      <media:content url="${image}" medium="image" type="${type}" />
    </item>`;
    })
    .join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>The Betelgeuse blog</title>
    <link>${SITE_URL}/blog/</link>
    <atom:link href="${SITE_URL}/blog/rss.xml" rel="self" type="application/rss+xml" />
    <description>Ideas and guides on Markdown, git, local-first software and AI agents, from the people building Betelgeuse.</description>
    <language>en</language>
    <image><url>${SITE_URL}/icon.png</url><title>The Betelgeuse blog</title><link>${SITE_URL}/blog/</link></image>
${posts[0] ? `    <lastBuildDate>${rfc822(posts.reduce((m, p) => (p.updated > m ? p.updated : m), posts[0].updated))}</lastBuildDate>\n` : ""}${items}
  </channel>
</rss>
`;
  return new Response(body, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
