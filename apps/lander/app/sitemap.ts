import type { MetadataRoute } from "next";
import { allPosts, postHref } from "@/lib/blog";
import { ALL, href } from "@/lib/docs";
import { SITE_URL } from "@/lib/site";

// A static export only prerenders route handlers marked static.
export const dynamic = "force-static";

/** Every indexable page, with the trailing slash the export serves (next.config.ts: trailingSlash). */
export default function sitemap(): MetadataRoute.Sitemap {
  const posts = allPosts().filter((p) => !p.draft);
  return [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/privacy/`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/stats/`, changeFrequency: "daily", priority: 0.4 },
    { url: `${SITE_URL}/sponsor/`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE_URL}/blog/`, changeFrequency: "weekly", priority: 0.8, ...(posts[0] ? { lastModified: posts[0].date } : {}) },
    ...posts.map((p) => ({
      url: `${SITE_URL}${postHref(p.slug)}`,
      lastModified: p.updated,
      changeFrequency: "monthly" as const,
      priority: 0.7,
      images: [`${SITE_URL}${p.cover.src}`],
    })),
    ...ALL.map((e) => ({ url: `${SITE_URL}${href(e.slug)}`, changeFrequency: "monthly" as const, priority: e.slug ? 0.6 : 0.8 })),
  ];
}
