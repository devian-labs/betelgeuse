import type { Viewport } from "next";
import type { ReactNode } from "react";
import { DocsChrome } from "@/components/docs/DocsChrome";
import { DocsNav } from "@/components/docs/DocsNav";
import { navTitles } from "@/lib/docs";
import { REPO } from "@/lib/site";

/** The docs are always light (the app's default look), so the browser's bar on phones is too. */
export const viewport: Viewport = { themeColor: "#fffdfb", colorScheme: "light" };

/**
 * Around every docs page: the sidebar, search and the phone drawer. Being a layout, it stays put while the reader
 * moves between pages (no reload), so the sidebar keeps its scroll and folded groups.
 */
export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <DocsChrome>
      <DocsNav sections={navTitles()} repo={REPO} />
      {children}
    </DocsChrome>
  );
}
