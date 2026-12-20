import { allPosts, postHref } from "@/lib/blog";
import { NAV, href, loadDoc } from "@/lib/docs";
import { APP_URL, MICROSOFT_STORE_URL, PLAY_STORE_URL, REPO, RELEASES, SITE_URL } from "@/lib/site";

// A static export only prerenders route handlers marked static.
export const dynamic = "force-static";

/** /llms.txt (llmstxt.org): what Betelgeuse is, and every docs page with its summary, for AI assistants. */
export function GET() {
  const sections = NAV.map(
    (s) =>
      `## ${s.title}\n\n` +
      s.pages
        .map((e) => {
          const doc = loadDoc(e.slug)!;
          return `- [${doc.title}](${SITE_URL}${href(e.slug)}): ${doc.description}`;
        })
        .join("\n"),
  );
  const text = [
    "# Betelgeuse",
    "> A free, open-source app for notes, docs and databases. Every page is a Markdown file in a git repository on your own devices, synced through a repository you choose. AI agents connect over MCP and see only the pages you share, and plugins add features such as personal finance.",
    "Betelgeuse runs on macOS, Windows (also in the Microsoft Store) and Linux, with an Android app on Google Play and a web app in preview. It is MIT licensed and collects no data. The desktop and phone apps need no account; the web app signs in with GitHub and opens a repository as the workspace.",
    ...sections,
    ...blog(),
    `## Links\n\n- [Download](${RELEASES}): installers for every platform\n- [Microsoft Store](${MICROSOFT_STORE_URL}): the Windows app, listed as Betelgeuse Notes\n- [Google Play](${PLAY_STORE_URL}): the Android app\n- [Web app](${APP_URL}): in the browser, on a GitHub repository\n- [Source code](${REPO}): the GitHub repository`,
  ].join("\n\n");
  return new Response(text + "\n", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

/** The blog's posts, newest first. */
function blog() {
  const posts = allPosts().filter((p) => !p.draft);
  return posts.length ? [`## Blog\n\n` + posts.map((p) => `- [${p.title}](${SITE_URL}${postHref(p.slug)}): ${p.description}`).join("\n")] : [];
}
