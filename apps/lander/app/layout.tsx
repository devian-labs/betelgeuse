import type { Metadata, Viewport } from "next";
import { JetBrains_Mono } from "next/font/google";
import { ORG, SITE_NAME, SITE_URL, jsonLd } from "@/lib/site";
import "./globals.css";
import { Analytics } from "@/components/Analytics";

const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

const description =
  "Free, open-source app for notes, docs and databases. Every page is a Markdown file in git on your devices, synced everywhere, with AI agents and plugins.";

// Defaults for every route; each page sets its own title, description, canonical and social cards (lib/site.ts).
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Open-Source Markdown Notes & Docs App | Betelgeuse", template: "%s | Betelgeuse" },
  description,
  applicationName: SITE_NAME,
  publisher: ORG.name,
  authors: [{ name: ORG.name, url: ORG.url }],
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", description },
  twitter: { card: "summary_large_image", description },
  // Let search engines show large image previews and full snippets (and AI answers quote at length).
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 } },
};

export const viewport: Viewport = {
  // The whole site is light, as the apps are by default.
  themeColor: "#fffdfb",
  colorScheme: "light",
};

// Who publishes the site, on every page.
const site = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": `${ORG.url}/#organization`, name: ORG.name, url: ORG.url, sameAs: [ORG.github] },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      inLanguage: "en",
      publisher: { "@id": `${ORG.url}/#organization` },
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={mono.variable}>
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(site)} />
        {children}
        <Analytics />
      </body>
    </html>
  );
}
