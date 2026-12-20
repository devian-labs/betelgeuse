import { Rss } from "lucide-react";
import { StarButton } from "./GitHub";
import { Logo } from "./Logo";
import { APP_URL, ORG, REPO } from "@/lib/site";

/** The site's footer, the same on every page but the docs: every page of the site is a click away from any other. */
export function SiteFooter({ home = false }: { home?: boolean }) {
  const at = (hash: string) => (home ? hash : `/${hash}`);
  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div>
          <a className="brand" href={home ? "#top" : "/"}>
            <Logo size={22} />
            Betelgeuse
          </a>
          <p>A beautiful workspace that stays yours.</p>
          <StarButton className="button small" />
        </div>
        <nav aria-label="Product">
          <strong>Product</strong>
          <a href={at("#features")}>Features</a>
          <a href="/docs/plugins/">Plugins</a>
          <a href={at("#agents")}>AI agents</a>
          <a href="/docs/">Docs</a>
          <a href="/docs/developers/plugins/">Build a plugin</a>
          <a href={at("#download")}>Download</a>
          <a href={APP_URL}>Web app</a>
        </nav>
        <nav aria-label="Project">
          <strong>Project</strong>
          <a href="/blog/">Blog</a>
          <a href={REPO}>GitHub</a>
          <a href={`${REPO}/releases`}>Releases</a>
          <a href="/stats/">Stats</a>
          <a href={`${REPO}/blob/main/CONTRIBUTING.md`}>Contributing</a>
          <a href={`${REPO}/blob/main/SECURITY.md`}>Security</a>
          <a href="/privacy/">Privacy</a>
        </nav>
        <nav aria-label="Community">
          <strong>Community</strong>
          <a href={`${REPO}/discussions`}>Discussions</a>
          <a href={`${REPO}/issues`}>Issues</a>
          <a href="/sponsor/">Sponsor</a>
          <a href="/blog/rss.xml" className="footer-rss">
            <Rss size={13} /> Blog RSS
          </a>
          <a href={`${REPO}/blob/main/LICENSE`}>MIT License</a>
        </nav>
      </div>
      <div className="wrap legal">
        © 2026 Devian Labs and contributors. Built by <a href={ORG.url}>Devian Labs</a>. Betelgeuse™ is a trademark of Devian Labs.
      </div>
    </footer>
  );
}
