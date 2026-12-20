import type { Metadata } from "next";

export const REPO = "https://github.com/devian-labs/betelgeuse";
export const RELEASES = `${REPO}/releases/latest`;

/** The production origin: metadataBase, canonical URLs, the sitemap and structured data all build on it. */
export const SITE_URL = "https://betelgeuse.pro";
/** The web app: Betelgeuse in the browser, on a GitHub repository. */
export const APP_URL = "https://app.betelgeuse.pro";
/** The whole app with sample pages, and no sign-in. */
export const DEMO_URL = `${APP_URL}/demo`;
export const SITE_NAME = "Betelgeuse";
/** The Android app on Google Play. The .apk on each GitHub release stays as an alternative. */
export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.devianlabs.betelgeuse";
/**
 * The Windows app in the Microsoft Store, listed as "Betelgeuse Notes" (Store ID 9N4HT5BDLW75). Installed from the Store it
 * opens without the unsigned-installer warning and updates through the Store. The .exe and .msi on each release stay too.
 */
export const MICROSOFT_STORE_URL = "https://apps.microsoft.com/detail/9N4HT5BDLW75";

/**
 * Ways to support Betelgeuse, listed on /sponsor/. Every "Sponsor" button (the apps, this site, the README, the
 * repository) points at that page, so these can change without an app release. Leave one null to hide it.
 */
export const SPONSOR = {
  page: `${SITE_URL}/sponsor/`,
  /** The Razorpay payment page: UPI, and Indian or international cards, paid out in rupees. The main way to give. */
  razorpay: "https://rzp.io/rzp/betelgeuse" as string | null,
  /** GitHub Sponsors: monthly or one-time, with no fee taken by GitHub. */
  githubSponsors: "https://github.com/sponsors/iamsmruti" as string | null,
};
export const ORG = { name: "Devian Labs", url: "https://devianlabs.com", github: "https://github.com/devian-labs" };

/** Serialise JSON-LD for a <script> tag, escaping `<` so no string can close the tag. */
export function jsonLd(data: object) {
  return { __html: JSON.stringify(data).replace(/</g, "\\u003c") };
}

/**
 * A page's title, description, canonical URL and social cards. Next merges metadata shallowly, so each page
 * repeats the whole openGraph/twitter objects rather than inheriting parts of them from the layout. The share
 * image is app/opengraph-image.jpg: Next adds it by itself to the root page only, so nested pages name it here.
 */
const shareImage = {
  url: "/opengraph-image.jpg",
  width: 1200,
  height: 630,
  type: "image/jpeg",
  alt: "The Betelgeuse editor showing the Welcome page: a block-based notebook that stores everything as Markdown files in a git repository",
};

/** The blog's RSS feed, named on every page so feed readers and crawlers find it from anywhere on the site. */
const feeds = { "application/rss+xml": [{ url: "/blog/rss.xml", title: "The Betelgeuse blog" }] };

export function pageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  return {
    title: { absolute: title },
    description,
    // One language; hreflang still tells search engines so, and which URL to show everyone else.
    alternates: { canonical: path, languages: { en: path, "x-default": path }, types: feeds },
    openGraph: { title, description, url: path, type: "website", siteName: SITE_NAME, locale: "en_US", images: [shareImage] },
    twitter: { card: "summary_large_image", title, description, images: [shareImage] },
  };
}

/** A blog post's metadata: an Open Graph article with its own image, dates, author and tags. */
export function articleMetadata(a: {
  title: string;
  description: string;
  path: string;
  image: { url: string; width?: number; height?: number; alt: string };
  published: string;
  modified: string;
  author: string;
  tags: string[];
}): Metadata {
  const images = [{ url: a.image.url, ...(a.image.width ? { width: a.image.width, height: a.image.height } : {}), alt: a.image.alt }];
  return {
    title: { absolute: `${a.title} | Betelgeuse blog` },
    description: a.description,
    keywords: a.tags,
    authors: [{ name: a.author }],
    alternates: { canonical: a.path, languages: { en: a.path, "x-default": a.path }, types: feeds },
    openGraph: {
      title: a.title,
      description: a.description,
      url: a.path,
      type: "article",
      siteName: SITE_NAME,
      locale: "en_US",
      publishedTime: a.published,
      modifiedTime: a.modified,
      authors: [a.author],
      tags: a.tags,
      images,
    },
    twitter: { card: "summary_large_image", title: a.title, description: a.description, images },
    // Let search engines show the large image and a full snippet.
    robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 } },
  };
}
