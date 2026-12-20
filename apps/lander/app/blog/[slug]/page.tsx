import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BlogChrome } from "@/components/blog/BlogChrome";
import { PostCard } from "@/components/blog/PostCard";
import { ShareLinks } from "@/components/blog/ShareLinks";
import { DownloadButton } from "@/components/DownloadButton";
import { absolute, allPosts, formatDate, getPost, postHref, relatedPosts } from "@/lib/blog";
import { APP_URL, ORG, SITE_NAME, SITE_URL, articleMetadata, jsonLd } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  const posts = allPosts();
  // A static export needs at least one page per dynamic route; with no posts yet, one that 404s.
  return posts.length ? posts.map((p) => ({ slug: p.slug })) : [{ slug: "_" }];
}

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const post = getPost((await params).slug);
  if (!post) return {};
  return articleMetadata({
    title: post.title,
    description: post.description,
    path: postHref(post.slug),
    image: { url: post.og.src, width: post.og.width, height: post.og.height, alt: post.og.alt },
    published: post.date,
    modified: post.updated,
    author: post.author.name,
    tags: post.tags,
  });
}

export default async function BlogPost({ params }: Params) {
  const post = getPost((await params).slug);
  if (!post) notFound();
  const url = `${SITE_URL}${postHref(post.slug)}`;
  const related = relatedPosts(post);
  const structured = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        "@id": `${url}#post`,
        headline: post.title,
        description: post.description,
        url,
        mainEntityOfPage: { "@type": "WebPage", "@id": url },
        image: [absolute(post.og.src), ...(post.cover.src !== post.og.src ? [absolute(post.cover.src)] : [])],
        datePublished: post.date,
        dateModified: post.updated,
        author: { "@type": post.author.url ? "Organization" : "Person", name: post.author.name, ...(post.author.url ? { url: post.author.url } : {}) },
        publisher: { "@id": `${ORG.url}/#organization` },
        isPartOf: { "@id": `${SITE_URL}/blog/#blog` },
        keywords: post.tags.join(", "),
        articleSection: post.tags[0],
        wordCount: post.words,
        timeRequired: `PT${post.minutes}M`,
        inLanguage: "en",
        about: { "@id": `${SITE_URL}/#app` },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE_URL}/blog/` },
          { "@type": "ListItem", position: 3, name: post.title, item: url },
        ],
      },
    ],
  };
  const c = post.cover;
  return (
    <BlogChrome>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(structured)} />
      <main className="blog-main">
        <article className="post">
          <header className="post-head blog-wrap-narrow">
            <a href="/blog/" className="post-back">
              <ArrowLeft size={14} />
              All posts
            </a>
            {post.tags[0] && <p className="post-tag">{post.tags[0]}</p>}
            <h1>{post.title}</h1>
            <p className="post-dek">{post.description}</p>
            <div className="post-byline">
              <span className="post-avatar" aria-hidden>
                {post.author.name.replace(/^The /, "")[0]}
              </span>
              <span>
                <strong>{post.author.url ? <a href={post.author.url}>{post.author.name}</a> : post.author.name}</strong>
                <span className="post-byline-meta">
                  <time dateTime={post.date}>{formatDate(post.date)}</time>
                  <span aria-hidden>·</span>
                  {post.minutes} min read
                  {post.draft && <span className="post-draft">Draft</span>}
                </span>
              </span>
            </div>
          </header>

          <figure className="post-cover blog-wrap">
            <img src={c.src} alt={c.alt} width={c.width} height={c.height} fetchPriority="high" decoding="async" />
          </figure>

          <div className="post-body blog-wrap-narrow" dangerouslySetInnerHTML={{ __html: post.html }} />

          <footer className="post-foot blog-wrap-narrow">
            {post.updated !== post.date && (
              <p className="post-updated">
                Updated <time dateTime={post.updated}>{formatDate(post.updated)}</time>
              </p>
            )}
            {post.tags.length > 0 && (
              <ul className="post-tags" aria-label="Tags">
                {post.tags.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
            <ShareLinks url={url} title={post.title} />
          </footer>
        </article>

        <aside className="post-cta blog-wrap-narrow" aria-label="Try Betelgeuse">
          <div>
            <h2>Your notes, as Markdown files you own</h2>
            <p>Betelgeuse is a free, open-source workspace for notes, docs and databases, synced with git across your devices and open to AI agents.</p>
          </div>
          <div className="post-cta-actions">
            <DownloadButton suffix=" — free" href="/#download" />
            <a href={APP_URL} className="post-cta-secondary">
              Open in the browser
            </a>
          </div>
        </aside>

        {related.length > 0 && (
          <section className="post-more blog-wrap" aria-labelledby="more-posts">
            <h2 id="more-posts">Keep reading</h2>
            <div className="post-grid">
              {related.map((p) => (
                <PostCard key={p.slug} post={p} headingLevel={3} />
              ))}
            </div>
          </section>
        )}
      </main>
    </BlogChrome>
  );
}
