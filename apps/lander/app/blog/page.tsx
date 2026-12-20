import type { Metadata } from "next";
import { BlogChrome } from "@/components/blog/BlogChrome";
import { Rss } from "lucide-react";
import { PostCard } from "@/components/blog/PostCard";
import { TopicFilter } from "@/components/blog/TopicFilter";
import { absolute, allPosts, featuredPost, postHref } from "@/lib/blog";
import { ORG, SITE_NAME, SITE_URL, jsonLd, pageMetadata } from "@/lib/site";

const title = "Blog: Notes on Markdown, Git, Local-First Software and AI | Betelgeuse";
const description =
  "Ideas and guides from the Betelgeuse team: owning your notes as Markdown, syncing with git, local-first software, and working alongside AI agents.";

export const metadata: Metadata = pageMetadata({ title, description, path: "/blog/" });

export default function BlogIndex() {
  const posts = allPosts();
  const first = featuredPost();
  const rest = posts.filter((p) => p.slug !== first?.slug);
  // Categories (each post's first tag, the one on its card) that have posts, most-used first.
  const counts = new Map<string, number>();
  for (const p of posts) if (p.tags[0]) counts.set(p.tags[0], (counts.get(p.tags[0]) ?? 0) + 1);
  const topics = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  const structured = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Blog",
        "@id": `${SITE_URL}/blog/#blog`,
        name: `The ${SITE_NAME} blog`,
        description,
        url: `${SITE_URL}/blog/`,
        inLanguage: "en",
        isPartOf: { "@id": `${SITE_URL}/#website` },
        publisher: { "@id": `${ORG.url}/#organization` },
        blogPost: posts.map((p) => ({
          "@type": "BlogPosting",
          "@id": `${SITE_URL}${postHref(p.slug)}#post`,
          headline: p.title,
          description: p.description,
          url: `${SITE_URL}${postHref(p.slug)}`,
          image: absolute(p.og.src),
          datePublished: p.date,
          dateModified: p.updated,
          author: { "@type": p.author.url ? "Organization" : "Person", name: p.author.name, ...(p.author.url ? { url: p.author.url } : {}) },
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE_URL}/blog/` },
        ],
      },
    ],
  };
  return (
    <BlogChrome>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(structured)} />
      <main className="blog-main blog-wrap">
        <header className="blog-hero">
          <div>
            <p className="post-tag">The Betelgeuse blog</p>
            <h1>Notes on owning your notes</h1>
            <p className="blog-hero-lede">Ideas and guides on Markdown, git, local-first software and AI agents, from the people building Betelgeuse.</p>
          </div>
          <a href="/blog/rss.xml" className="blog-subscribe">
            <Rss size={15} />
            Subscribe via RSS
          </a>
        </header>
        {first ? (
          <>
            {topics.length > 1 && <TopicFilter tags={topics} />}
            <div className="blog-list">
              <PostCard post={first} featured eager />
              {rest.length > 0 && (
                <section aria-labelledby="latest" className="blog-latest">
                  <h2 id="latest" className="blog-section-title">
                    Latest posts
                  </h2>
                  <div className="post-grid">
                    {rest.map((p) => (
                      <PostCard key={p.slug} post={p} />
                    ))}
                  </div>
                </section>
              )}
              <p className="blog-empty blog-list-none" hidden>
                No posts on this topic yet.
              </p>
            </div>
          </>
        ) : (
          <p className="blog-empty">The first posts are on their way. Meanwhile, the <a href="/docs/">docs</a> cover everything Betelgeuse does.</p>
        )}
      </main>
    </BlogChrome>
  );
}
