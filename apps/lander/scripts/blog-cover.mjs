#!/usr/bin/env node
// Draws a blog post's two images, 1200×630, in the site's look:
//
// - cover.jpg: the screenshot alone on the brand background, for the post's card and the top of the post, where the
//   title is already printed beside or above it.
// - og.jpg: the same with the post's title and first tag, for social cards and search results, which show the image
//   away from the page. Name it in the post as `ogImage: ./og.jpg`.
//
//   npm run blog:cover -w @betelgeuse/lander -- <slug> [screenshot]
//
// [screenshot] is an image in public/ (default /assets/editor-light.jpg); a tall one (a phone) is drawn as a phone.
// Writes public/blog/<slug>/. Needs Google Chrome, like the screenshot scripts.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const LANDER = join(dirname(fileURLToPath(import.meta.url)), "..");
const [slug, shot = "/assets/editor-light.jpg"] = process.argv.slice(2);
if (!slug) {
  console.error("Usage: npm run blog:cover -w @betelgeuse/lander -- <slug> [/assets/screenshot.jpg]");
  process.exit(1);
}

const source = readFileSync(join(LANDER, "content/blog", `${slug}.md`), "utf8");
const field = (key) => new RegExp(`^${key}:\\s*(.*)$`, "m").exec(source)?.[1].trim().replace(/^["']|["']$/g, "") ?? "";
const title = field("title");
const tag = field("tags").replace(/^\[|\]$/g, "").split(",")[0]?.trim() ?? "";
if (!title) throw new Error(`content/blog/${slug}.md has no title`);

const dataUrl = (path) => {
  const ext = path.split(".").pop().toLowerCase();
  const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  return `data:${type};base64,${readFileSync(join(LANDER, "public", path)).toString("base64")}`;
};
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const html = (withTitle) => `<!doctype html><html><head><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1200px; height: 630px; overflow: hidden; position: relative;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; color: #2d2622;
    background: radial-gradient(70% 90% at 100% 0%, rgba(255, 140, 70, 0.22), transparent 60%),
                radial-gradient(50% 60% at 0% 100%, rgba(255, 170, 110, 0.12), transparent 70%), #fffdfb; }
  .text { position: absolute; left: 72px; top: 64px; bottom: 64px; width: 600px; display: flex; flex-direction: column; }
  .brand { display: flex; align-items: center; gap: 12px; font-size: 22px; font-weight: 650; letter-spacing: -0.01em; }
  .brand img { width: 40px; height: 40px; }
  .brand span { color: rgba(45, 38, 34, 0.5); font-weight: 500; padding-left: 12px; border-left: 2px solid rgba(80, 52, 36, 0.18); }
  .tag { margin-top: auto; font-size: 18px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #e2541f; }
  h1 { margin-top: 14px; font-size: ${title.length > 70 ? 46 : title.length > 50 ? 52 : 58}px; line-height: 1.08; font-weight: 760;
    letter-spacing: -0.035em; text-wrap: balance; }
  .shot { position: absolute; left: 720px; top: 92px; width: 760px; border-radius: 16px; border: 1px solid rgba(80, 52, 36, 0.14);
    box-shadow: 0 30px 70px -20px rgba(80, 40, 20, 0.35), 0 10px 24px -12px rgba(80, 40, 20, 0.2); }
  .phone { position: absolute; left: 790px; top: 70px; width: 300px; border-radius: 36px; border: 8px solid #2d2622;
    box-shadow: 0 30px 70px -20px rgba(80, 40, 20, 0.45); }
  /* Without the title, the screenshot is the picture: large, centred, running off the bottom edge. */
  body.bare .shot { left: 120px; top: 72px; width: 960px; }
  body.bare .phone { left: 450px; top: 56px; width: 300px; }
</style></head><body class="${withTitle ? "" : "bare"}">
  ${withTitle ? `<div class="text">
    <div class="brand"><img src="${dataUrl("/logo.png")}">Betelgeuse<span>Blog</span></div>
    ${tag ? `<div class="tag">${esc(tag)}</div>` : ""}
    <h1>${esc(title).replace(/-/g, "\u2011")}</h1>
  </div>` : ""}
  <img class="shot" id="shot" src="${dataUrl(shot)}">
  <script>
    const img = document.getElementById("shot");
    img.decode().then(() => { if (img.naturalHeight > img.naturalWidth) img.className = "phone"; document.body.dataset.ready = "1"; });
  </script>
</body></html>`;

const browser = await chromium.launch({ channel: "chrome" });
mkdirSync(join(LANDER, "public/blog", slug), { recursive: true });
for (const [name, withTitle] of [["cover.jpg", false], ["og.jpg", true]]) {
  // A fresh page each time: the drawing script's globals would clash on a second setContent in one page.
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(html(withTitle));
  await page.waitForSelector("body[data-ready]");
  writeFileSync(join(LANDER, "public/blog", slug, name), await page.screenshot({ type: "jpeg", quality: 88 }));
  console.log(`Wrote public/blog/${slug}/${name}`);
  await page.close();
}
await browser.close();
