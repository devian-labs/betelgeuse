import { formatDate, postHref, type Post } from "@/lib/blog";

/** A post in a list: its thumbnail, tag, title, description and date. `featured` lays it out wide, for the newest post. */
export function PostCard({ post, featured = false, eager = false, headingLevel = 2 }: { post: Post; featured?: boolean; eager?: boolean; headingLevel?: 2 | 3 }) {
  const H = `h${headingLevel}` as const;
  const t = post.thumbnail;
  return (
    <article className={`post-card${featured ? " post-card-featured" : ""}`} data-category={post.tags[0] ?? ""}>
      <a href={postHref(post.slug)} className="post-card-image" tabIndex={-1} aria-hidden>
        <img
          src={t.src}
          alt=""
          width={t.width}
          height={t.height}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          {...(eager ? { fetchPriority: "high" as const } : {})}
        />
      </a>
      <div className="post-card-text">
        {post.tags[0] && <p className="post-tag">{post.tags[0]}</p>}
        <H className="post-card-title">
          <a href={postHref(post.slug)}>{post.title}</a>
        </H>
        <p className="post-card-description">{post.description}</p>
        <p className="post-card-meta">
          <time dateTime={post.date}>{formatDate(post.date)}</time>
          <span aria-hidden>·</span>
          {post.minutes} min read
          {post.draft && <span className="post-draft">Draft</span>}
        </p>
      </div>
    </article>
  );
}
