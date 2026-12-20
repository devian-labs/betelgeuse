// Link previews (bookmark cards) and embeds: reading a page's head, and which links embed how.
import { Window } from "happy-dom";
import assert from "node:assert/strict";
import { test } from "node:test";

const window = new Window({ url: "http://localhost" });
globalThis.DOMParser ??= window.DOMParser;
const { embedFor, hostOf, isWebUrl, parsePreview } = await import("../../../packages/ui/src/lib/linkPreview.ts");

test("a page's Open Graph tags make the card", () => {
  const html = `<html><head>
    <title>Fallback title</title>
    <meta property="og:title" content="Rust 1.80 &amp; more">
    <meta property="og:description" content="  The   Rust team is happy to announce… ">
    <meta property="og:image" content="/images/card.png">
    <meta property="og:site_name" content="Rust Blog">
    <link rel="icon" href="/favicon-16.png" sizes="16x16">
    <link rel="icon" href="/favicon-64.png" sizes="64x64">
  </head>`;
  assert.deepEqual(parsePreview(html, "https://blog.rust-lang.org/2024/07/25/x.html"), {
    url: "https://blog.rust-lang.org/2024/07/25/x.html",
    title: "Rust 1.80 & more",
    description: "The Rust team is happy to announce…",
    image: "https://blog.rust-lang.org/images/card.png",
    icon: "https://blog.rust-lang.org/favicon-64.png",
    site: "Rust Blog",
    embeddable: true,
  });
});

test("plain HTML pages, and pages with no head, still make a card", () => {
  const p = parsePreview(`<head><title>Hello</title><meta name="description" content="A page"></head>`, "https://www.example.com/a");
  assert.deepEqual([p.title, p.description, p.image, p.icon, p.site], ["Hello", "A page", null, "https://www.example.com/favicon.ico", "example.com"]);
  const empty = parsePreview("", "https://example.com/doc.pdf", false);
  assert.deepEqual([empty.title, empty.site, empty.embeddable], ["", "example.com", false]);
  // Script-y image addresses aren't used.
  assert.equal(parsePreview(`<head><meta property="og:image" content="javascript:alert(1)"></head>`, "https://e.com/").image, null);
});

test("known players and viewers embed with their own addresses", () => {
  const src = (u) => embedFor(u)?.src;
  assert.equal(src("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&start=65");
  assert.equal(src("https://youtu.be/dQw4w9WgXcQ?t=42"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&start=42");
  assert.equal(src("https://www.youtube.com/shorts/abcDEF12345"), "https://www.youtube-nocookie.com/embed/abcDEF12345?rel=0");
  assert.equal(embedFor("https://www.youtube.com/shorts/abcDEF12345").ratio, 9 / 16);
  assert.equal(src("https://vimeo.com/76979871"), "https://player.vimeo.com/video/76979871");
  assert.equal(src("https://vimeo.com/76979871/abc123"), "https://player.vimeo.com/video/76979871?h=abc123");
  assert.equal(src("https://www.loom.com/share/0123abcd"), "https://www.loom.com/embed/0123abcd");
  assert.equal(src("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC"), "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC");
  assert.equal(src("https://www.google.com/maps/place/Eiffel+Tower/@48.8584,2.2945,17z"), "https://maps.google.com/maps?q=Eiffel%20Tower&z=17&output=embed");
  assert.match(src("https://www.figma.com/design/abc/Thing"), /^https:\/\/www\.figma\.com\/embed\?embed_host=betelgeuse&url=/);
  assert.equal(src("https://docs.google.com/document/d/1AbC_d-E/edit"), "https://docs.google.com/document/d/1AbC_d-E/preview");
  assert.equal(embedFor("https://example.com/report.pdf")?.provider, "PDF");
  assert.equal(embedFor("https://example.com/article"), null, "other sites are checked against their headers");
  assert.equal(embedFor("https://www.youtube.com/watch?v=bad\"id"), null);
  assert.equal(embedFor("javascript:alert(1)"), null);
});

test("pasted text counts as a link only when it's one web address", () => {
  assert.ok(isWebUrl("https://example.com/a?b=1#c"));
  assert.ok(!isWebUrl("see https://example.com"));
  assert.ok(!isWebUrl("ftp://example.com"));
  assert.ok(!isWebUrl("javascript:alert(1)"));
  assert.equal(hostOf("https://www.example.com/x"), "example.com");
});
