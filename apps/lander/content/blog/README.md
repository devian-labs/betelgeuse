# Writing for the Betelgeuse blog

Each post is one Markdown file here, and its images are in a folder of the same name under `apps/lander/public/blog/`:

```
apps/lander/
├── content/blog/
│   └── notes-as-markdown-in-git.md        → betelgeuse.pro/blog/notes-as-markdown-in-git/
└── public/blog/
    └── notes-as-markdown-in-git/
        ├── cover.jpg                       1200×630: the top of the post, its card and social share image
        └── editor.jpg                      an image in the post
```

The file name is the URL, so pick it for search: lowercase words joined by hyphens, with the words people search for (`move-from-notion-to-markdown`, not `post-3`). Don't rename a post once it's published; links to it would break.

Run `npm run lander` from the repository root and open <http://localhost:3000/blog/>. Drafts show there with a **Draft** badge.

## Frontmatter

```yaml
---
title: Why your notes should be plain Markdown files in git
description: One or two sentences, at most about 155 characters. It's the search-result snippet, the social card text and the card on /blog.
date: 2026-12-21
updated: 2027-01-10            # optional: when you last changed it meaningfully
author: team                   # optional: a key in AUTHORS (apps/lander/lib/blog.ts), or a name
tags: [Product, Markdown]     # the first is its category: on its card, above its title and in the filter on /blog
cover: ./cover.jpg             # required
coverAlt: What the cover shows, for screen readers and image search
thumbnail: ./card.jpg          # optional: a different image for the post's card in lists
ogImage: ./social.jpg          # optional: a different image for social cards (1200×630)
featured: true                 # optional: pins it to the large card at the top of /blog (else the newest post is there)
draft: true                    # optional: shown by `npm run lander`, left out of the real site
---
```

The build stops if `title`, `description`, `date`, `cover` or `coverAlt` is missing, or if an image a post names isn't in `public/`. It warns about a description that's too long, an image without alt text and a social image that isn't 1200×630.

## The cover

Make a cover in the site's style, with the post's title and first tag beside a screenshot of the app:

```sh
npm run blog:cover -w @betelgeuse/lander -- <slug>                                   # beside the editor
npm run blog:cover -w @betelgeuse/lander -- <slug> /assets/phone-android-sync-light.jpg  # any image in public/
```

It writes `public/blog/<slug>/cover.jpg` at 1200×630. Run it again after changing the title. Or design your own at the same size.

## Writing

Everything GitHub-flavoured Markdown does works: headings, **bold**, *italic*, links, lists, to-do lists, tables, code blocks, quotes and horizontal rules. Also:

- **Images with captions.** An image alone in its paragraph is a figure, a little wider than the text; its title becomes the caption:

  ```md
  ![The editor with the Welcome page open](./editor.jpg "The caption under the image")
  ```

  Always write the alt text (the part in `[ ]`): it's what screen readers read and what image search indexes. Use `.webp` or `.jpg` around 1600px wide; images load lazily, and their size is read from the file so the page doesn't jump.

- **Callouts**, written as GitHub's alerts: `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]` or `> [!CAUTION]` on the first line of a quote.

- **YouTube videos.** A YouTube link alone on a line becomes the video (from youtube-nocookie.com).

- **HTML**, when Markdown can't say it.

Start with `##` for sections: the title is the page's only top-level heading (a `#` in the post is shown as `##`).

## What each post gets, on its own

- Its own title, description and canonical URL; an Open Graph article card (with dates, author and tags) and a large Twitter/X card from the cover or `ogImage`
- `BlogPosting` and breadcrumb structured data for search engines
- A place in `/sitemap.xml` (with its date and cover), `/blog/rss.xml` (in full) and `/llms.txt`, for AI assistants
- Related posts, sharing links and a call to try Betelgeuse at the end
