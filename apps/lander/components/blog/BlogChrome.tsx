import type { ReactNode } from "react";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";

/** The blog's frame: the site's header (with "Blog" beside the brand) and footer, around a page set as a magazine. */
export function BlogChrome({ children }: { children: ReactNode }) {
  return (
    <div className="blog">
      <SiteHeader section={{ label: "Blog", href: "/blog/" }} />
      {children}
      <SiteFooter />
    </div>
  );
}
