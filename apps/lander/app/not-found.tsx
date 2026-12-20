import type { Metadata } from "next";
import { BookOpen, Download, House, Newspaper } from "lucide-react";
import { PlainPage } from "@/components/PlainPage";

export const metadata: Metadata = {
  title: { absolute: "Page Not Found | Betelgeuse, the Markdown Notes App" },
  description: "This page doesn't exist. Betelgeuse is a free, open-source workspace for notes, docs and databases stored as Markdown in git.",
};

const WAYS = [
  { Icon: House, title: "Home", blurb: "What Betelgeuse is, in a minute.", href: "/" },
  { Icon: BookOpen, title: "Docs", blurb: "Guides, AI agents and plugins.", href: "/docs/" },
  { Icon: Newspaper, title: "Blog", blurb: "Notes on owning your notes.", href: "/blog/" },
  { Icon: Download, title: "Download", blurb: "Mac, Windows, Linux, Android, web.", href: "/#download" },
];

/** Exported as 404.html. */
export default function NotFound() {
  return (
    <PlainPage title="Page not found">
      <p className="kicker">404</p>
      <h1>This page drifted out of orbit</h1>
      <p>There&apos;s nothing at this address. It may have moved, or the link may be mistyped. One of these should get you back on course:</p>
      <div className="docs-cards docs-cards-pairs">
        {WAYS.map(({ Icon, title, blurb, href }) => (
          <a key={href} href={href} className="docs-card">
            <span className="docs-card-icon">
              <Icon size={18} />
            </span>
            <strong>{title}</strong>
            <span>{blurb}</span>
          </a>
        ))}
      </div>
    </PlainPage>
  );
}
