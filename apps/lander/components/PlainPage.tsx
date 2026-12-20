import type { ReactNode } from "react";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

/**
 * A plain page (Privacy, Support, Stats, 404): the site's header and footer around a page set like the docs.
 * `title` and `href` put the page's name beside the brand; `wide` gives a page with charts or cards (Stats,
 * Support) more room than reading text needs.
 */
export function PlainPage({ title, href, wide, children }: { title: string; href?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className="plain-page">
      <SiteHeader section={href ? { label: title, href } : undefined} />
      <div className="docs docs-plain">
        <main className={`docs-main doc${wide ? " docs-main-wide" : ""}`}>{children}</main>
      </div>
      <SiteFooter />
    </div>
  );
}
