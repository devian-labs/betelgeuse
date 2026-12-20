import { ArrowLeft, ArrowRight, ArrowRightLeft, Bot, Clock, Compass, Database, Download, GitBranch, HardDrive, PenLine, Puzzle, type LucideIcon } from "lucide-react";
import { CopyPage } from "@/components/docs/CopyPage";
import { MenuButton, SearchButton } from "@/components/docs/DocsChrome";
import { ORG, REPO, SITE_NAME, SITE_URL, jsonLd } from "@/lib/site";
import { href, loadDoc, neighbours, sourcePath } from "@/lib/docs";

/** The docs home's shortcuts, one per part of the docs. They go where the home page's Markdown says `<!-- shortcuts -->`. */
const SHORTCUTS: { Icon: LucideIcon; title: string; blurb: string; slug: string }[] = [
  { Icon: Download, title: "Install", blurb: "Mac, Windows, Linux, Android, or just your browser.", slug: "install" },
  { Icon: PenLine, title: "Write", blurb: "Type / and pick a block. That's most of it.", slug: "guide/writing-and-blocks" },
  { Icon: Database, title: "Databases", blurb: "Tables, boards and calendars, still plain Markdown.", slug: "guide/databases" },
  { Icon: Compass, title: "Getting around", blurb: "The sidebar, tabs, ⌘K and finding anything fast.", slug: "guide/getting-around" },
  { Icon: GitBranch, title: "History and sync", blurb: "Every edit is a commit. Every device stays in step.", slug: "guide/history-and-sync" },
  { Icon: HardDrive, title: "Your files", blurb: "Plain .md files in a folder you own. Peek inside.", slug: "guide/your-files-on-disk" },
  { Icon: Bot, title: "AI agents", blurb: "Claude, Cursor & co. see only the pages you share.", slug: "guide/connect-your-ai-agents" },
  { Icon: Puzzle, title: "Plugins", blurb: "Finance, Media Library, or build your own.", slug: "plugins" },
  { Icon: ArrowRightLeft, title: "Moving in?", blurb: "Bring your pages over from Notion or Obsidian.", slug: "migrate/notion" },
];

/** One documentation page: the top bar, the page, and what's on it (the sidebar is the docs layout's). */
export function DocPage({ slug }: { slug: string }) {
  const doc = loadDoc(slug)!;
  const { prev, next } = neighbours(slug);
  const source = sourcePath(slug);
  const home = slug === "";
  const url = `${SITE_URL}${href(slug)}`;
  // Where the page sits (breadcrumbs in search results) and what it is, for search engines and AI assistants.
  const structured = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        "@id": `${url}#article`,
        headline: doc.title,
        description: doc.description,
        url,
        mainEntityOfPage: url,
        inLanguage: "en",
        timeRequired: `PT${doc.minutes}M`,
        articleSection: doc.section,
        image: `${SITE_URL}/opengraph-image.jpg`,
        author: { "@id": `${ORG.url}/#organization` },
        publisher: { "@id": `${ORG.url}/#organization` },
        isPartOf: { "@id": `${SITE_URL}/#website` },
        about: { "@id": `${SITE_URL}/#app` },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name: "Docs", item: `${SITE_URL}/docs/` },
          ...(home ? [] : [{ "@type": "ListItem", position: 3, name: doc.title, item: url }]),
        ],
      },
    ],
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(structured)} />

      <div className="docs-body">
        <div className="docs-topbar">
          <MenuButton />
          <span className="docs-crumb">{doc.section}</span>
          <span className="docs-crumb" aria-hidden>
            /
          </span>
          <span className="docs-topbar-page">{doc.title}</span>
          <div className="docs-topbar-end">
            <SearchButton compact />
            <a href="/blog/" className="docs-topbar-link">
              Blog
            </a>
            <a href="/#download" className="button small primary docs-download">
              <Download size={15} />
              <span>Download</span>
            </a>
          </div>
        </div>
        <div className="docs-columns">
          <main className="docs-main doc">
            <header className="docs-head">
              {!home && <p className="docs-eyebrow">{doc.section}</p>}
              <h1>{home ? "Welcome to Betelgeuse" : doc.title}</h1>
              <div className="docs-meta">
                <span className="docs-read">
                  <Clock size={13} />
                  {doc.minutes} min read
                </span>
                <CopyPage markdown={doc.markdown} url={`${SITE_URL}${href(slug)}`} title={doc.title} />
              </div>
            </header>
            {doc.html.split("<!-- shortcuts -->").map((part, i) => (
              <div key={i}>
                {i > 0 && (
                  <div className="docs-cards">
                    {SHORTCUTS.map(({ Icon, title, blurb, slug: to }) => (
                      <a key={to} href={href(to)} className="docs-card">
                        <span className="docs-card-icon">
                          <Icon size={18} />
                        </span>
                        <strong>{title}</strong>
                        <span>{blurb}</span>
                      </a>
                    ))}
                  </div>
                )}
                <div dangerouslySetInnerHTML={{ __html: part }} />
              </div>
            ))}
            <footer className="docs-footer">
              <div className="docs-pager">
                {prev ? (
                  <a href={href(prev.slug)}>
                    <span>
                      <ArrowLeft size={13} /> Previous
                    </span>
                    {prev.title}
                  </a>
                ) : (
                  <span />
                )}
                {next && (
                  <a href={href(next.slug)} className="next">
                    <span>
                      Next <ArrowRight size={13} />
                    </span>
                    {next.title}
                  </a>
                )}
              </div>
              {source && (
                <p className="docs-edit">
                  Spotted something off? <a href={`${REPO}/edit/main/${source}`}>Edit this page on GitHub</a>
                </p>
              )}
            </footer>
          </main>
          {doc.headings.length > 1 && (
            <aside className="docs-toc" aria-label="On this page">
              <div className="docs-nav-title">On this page</div>
              {doc.headings.map((h) => (
                <a key={h.id} href={`#${h.id}`} className={h.level === 3 ? "sub" : undefined}>
                  {h.text}
                </a>
              ))}
            </aside>
          )}
        </div>
      </div>
    </>
  );
}
