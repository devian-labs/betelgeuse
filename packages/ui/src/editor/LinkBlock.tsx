/**
 * A web link shown as a bookmark card or an embed (a video, a map, a document…), chosen per link as
 * in Notion: pasting a link on an empty line offers Link, Bookmark or Embed, the / menu has both, and
 * the block's toolbar or ••• menu switches between the three later.
 *
 * On disk it stays Markdown any viewer shows as a link, with a title naming the view:
 *   [Page title](https://example.com/article "bookmark")
 *   ![Video title](https://www.youtube.com/watch?v=… "embed")
 * A plain `![title](url)` whose address is a known player (YouTube, Vimeo, maps… as Obsidian embeds
 * them) opens as an embed too, and is written back unchanged. Links without a marker stay links.
 */
import { Node, type Editor as TiptapEditor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Bookmark, Copy, ExternalLink, Globe, Link2, MonitorPlay, Play, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { open } from "../lib/links";
import { cachedPreview, embedFor, getPreview, hostOf, isWebUrl, type Embed, type Preview } from "../lib/linkPreview";
import { useSettings } from "../lib/settings";

export type LinkView = "link" | "bookmark" | "embed";

/** Sent on the editor's DOM when a link is pasted on an empty line: the editor offers the views. */
export const LINK_PASTED = "betelgeuse:link-pasted";
export type LinkPasted = { pos: number; url: string };

// ---------- Markdown ----------

const LINE = /^(!?)\[((?:\\.|[^\\\]\n])*)\]\(\s*(<[^>\n]*>|[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)(?:\s+"(bookmark|embed)")?\s*\)[ \t]*(?:\n|$)/;
const unescape = (s: string) => s.replace(/\\(.)/g, "$1");
const escapeTitle = (s: string) => s.replace(/([\\[\]])/g, "\\$1").replace(/\n/g, " ");
const writeUrl = (url: string) => (/[\s()<>]/.test(url) ? `<${url}>` : url);

/** A link block's line at the start of `src`, as a token; undefined for anything else. */
function readLine(src: string) {
  const m = LINE.exec(src);
  if (!m) return undefined;
  const [raw, bang, title, rawUrl, marker] = m;
  const url = rawUrl.startsWith("<") ? rawUrl.slice(1, -1) : rawUrl;
  // Written by hand, an address may have spaces (in <angle brackets>): any http(s) address will do.
  if (!/^https?:\/\/[^\s/]/i.test(url.trim())) return undefined;
  if (marker) return { type: "linkBlock", raw, url, title: unescape(title), view: marker, plain: false };
  // Unmarked: only an image-style link to a known player is an embed; anything else stays as it is.
  const player = bang ? embedFor(url) : null;
  if (player && player.provider !== "PDF") return { type: "linkBlock", raw, url, title: unescape(title), view: "embed", plain: true };
  return undefined;
}

export function linkBlockMarkdown(attrs: { url: string; title: string; view: string; plain?: boolean }): string {
  // A plain embed keeps an empty title as written; otherwise a link shows its address at least.
  const title = escapeTitle(attrs.title || (attrs.plain ? "" : attrs.url));
  const url = writeUrl(attrs.url);
  if (attrs.view === "embed") return attrs.plain ? `![${title}](${url})` : `![${title}](${url} "embed")`;
  return `[${title}](${url} "bookmark")`;
}

export const LinkBlock = Node.create({
  name: "linkBlock",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      url: { default: "", parseHTML: (el) => el.getAttribute("data-url") ?? "" },
      title: { default: "", parseHTML: (el) => el.getAttribute("data-title") ?? "" },
      view: { default: "bookmark", parseHTML: (el) => (el.getAttribute("data-view") === "embed" ? "embed" : "bookmark") },
      // Opened from `![title](url)` with no marker: written back the same way.
      plain: { default: false, rendered: false },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-link-block]" }];
  },
  renderHTML({ node }) {
    return ["div", { "data-link-block": "", "data-url": node.attrs.url, "data-title": node.attrs.title, "data-view": node.attrs.view }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(LinkBlockView, { stopEvent: ({ event }) => (event.target as HTMLElement)?.closest?.("input, form, button") != null });
  },
  markdownTokenizer: {
    name: "linkBlock",
    level: "block",
    // Only where a link block really starts: a paragraph is cut short wherever this points.
    start: (src: string) => {
      for (const m of src.matchAll(/^!?\[/gm)) if (readLine(src.slice(m.index))) return m.index;
      return -1;
    },
    tokenize: (src) => readLine(src),
  },
  parseMarkdown: (token) => ({ type: "linkBlock", attrs: { url: token.url, title: token.title, view: token.view, plain: token.plain } }),
  renderMarkdown: (node) => linkBlockMarkdown(node.attrs as { url: string; title: string; view: string; plain?: boolean }),
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("linkPaste"),
        props: {
          // A link pasted on an empty line goes in as a link, and the editor offers to show it as a
          // bookmark or an embed instead (Editor.tsx). Anywhere else, pasting works as before.
          handlePaste: (view, event) => {
            const text = event.clipboardData?.getData("text/plain").trim() ?? "";
            const { $from, empty } = view.state.selection;
            if (!empty || !isWebUrl(text) || $from.parent.type.name !== "paragraph" || $from.parent.content.size > 0) return false;
            const link = view.state.schema.marks.link;
            if (!link) return false;
            event.preventDefault();
            const pos = $from.before();
            view.dispatch(view.state.tr.insert($from.pos, view.state.schema.text(text, [link.create({ href: text })])).scrollIntoView());
            view.dom.dispatchEvent(new CustomEvent<LinkPasted>(LINK_PASTED, { detail: { pos, url: text } }));
            return true;
          },
        },
      }),
    ];
  },
});

// ---------- switching between link, bookmark and embed ----------

/** The link a paragraph holds, when the paragraph is nothing but one link. */
export function loneLink(node: PMNode): { url: string; title: string } | null {
  if (node.type.name !== "paragraph" || node.childCount !== 1) return null;
  const text = node.firstChild!;
  const mark = text.isText ? text.marks.find((m) => m.type.name === "link") : undefined;
  const href = mark?.attrs.href as string | undefined;
  return href && isWebUrl(href) ? { url: href, title: text.text === href ? "" : (text.text ?? "") } : null;
}

/** Shows the block at `pos` (a lone-link paragraph or a link block) as `view`. */
export function setLinkView(editor: TiptapEditor, pos: number, view: LinkView): boolean {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return false;
  const link = node.type.name === "linkBlock" ? { url: node.attrs.url as string, title: node.attrs.title as string } : loneLink(node);
  if (!link) return false;
  const { schema } = editor.state;
  const replacement =
    view === "link"
      ? schema.nodes.paragraph.create(null, schema.text(link.title || link.url, [schema.marks.link.create({ href: link.url })]))
      : schema.nodes.linkBlock.create({ url: link.url, title: link.title, view, plain: false });
  editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + node.nodeSize, replacement));
  return true;
}

// ---------- the block ----------

function LinkBlockView({ node, updateAttributes, deleteNode, selected, editor, getPos }: NodeViewProps) {
  const url = node.attrs.url as string;
  const view = node.attrs.view as "bookmark" | "embed";
  if (!url) return <LinkInput view={view} onSubmit={(u) => updateAttributes({ url: u })} onCancel={deleteNode} />;
  const switchTo = (v: LinkView) => {
    const pos = getPos();
    if (typeof pos === "number") setLinkView(editor, pos, v);
  };
  return (
    <NodeViewWrapper className={`group/link relative my-1.5 ${selected ? "rounded-lg ring-2 ring-[var(--blue)]/50" : ""}`} data-drag-handle>
      {view === "embed" ? <EmbedView node={node} editor={editor} getPos={getPos} /> : <BookmarkCard node={node} editor={editor} getPos={getPos} />}
      <Toolbar view={view} url={url} onSwitch={switchTo} onDelete={deleteNode} visible={selected} />
    </NodeViewWrapper>
  );
}

type BlockBits = Pick<NodeViewProps, "node" | "editor" | "getPos">;

/** The preview for the block's link: cached, fetched when previews are on, or on request. */
function usePreview({ node, editor, getPos }: BlockBits) {
  const url = node.attrs.url as string;
  const { linkPreviews } = useSettings();
  const [preview, setPreview] = useState<Preview | null>(() => cachedPreview(url));
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    setPreview(cachedPreview(url));
    setState("idle");
  }, [url]);
  useEffect(() => {
    if (preview || !(linkPreviews || asked)) return;
    let alive = true;
    setState("loading");
    getPreview(url).then(
      (p) => alive && (setPreview(p), setState("idle")),
      () => alive && setState("failed"),
    );
    return () => {
      alive = false;
    };
  }, [url, preview, linkPreviews, asked]);
  // A block made from a bare address takes the page's title once it's known (kept in the Markdown).
  useEffect(() => {
    const title = node.attrs.title as string;
    if (!preview?.title || (title && title !== url) || !editor.isEditable) return;
    const pos = getPos();
    if (typeof pos !== "number" || editor.state.doc.nodeAt(pos)?.attrs.url !== url) return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, title: preview.title }).setMeta("addToHistory", false));
  }, [preview, node.attrs, url, editor, getPos]);
  return { preview, state, load: () => setAsked(true), enabled: linkPreviews || asked };
}

function BookmarkCard(bits: BlockBits & { note?: string }) {
  const url = bits.node.attrs.url as string;
  const { preview, state, load, enabled } = usePreview(bits);
  const title = preview?.title || (bits.node.attrs.title as string) || hostOf(url);
  const [imageOk, setImageOk] = useState(true);
  const [iconOk, setIconOk] = useState(true);
  useEffect(() => (setImageOk(true), setIconOk(true)), [preview]);
  return (
    <div
      role="link"
      tabIndex={-1}
      onClick={(e) => (e.metaKey || e.ctrlKey || !bits.editor.isEditable ? open(url) : undefined)}
      onDoubleClick={() => open(url)}
      title={`${url}\nDouble-click to open`}
      className="flex min-h-[92px] w-full cursor-pointer overflow-hidden rounded-lg border border-line bg-raised/40 text-left transition-colors select-none hover:bg-hover/60"
    >
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-4 py-3">
        <div className="truncate text-[14px] leading-snug font-medium text-ink">{title}</div>
        {state === "loading" && !preview ? (
          <div className="h-3.5 w-3/4 animate-pulse rounded bg-hover" />
        ) : preview?.description ? (
          <div className="line-clamp-2 text-[12.5px] leading-snug text-muted">{preview.description}</div>
        ) : null}
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] text-muted">
          {preview?.icon && iconOk ? (
            <img src={preview.icon} alt="" className="size-4 shrink-0 rounded-sm" referrerPolicy="no-referrer" onError={() => setIconOk(false)} draggable={false} />
          ) : (
            <Globe size={14} className="shrink-0 text-faint" />
          )}
          <span className="truncate">{url}</span>
          {!enabled && !preview && (
            <button
              type="button"
              onMouseDown={(e) => (e.preventDefault(), e.stopPropagation(), load())}
              className="ml-auto shrink-0 rounded px-1.5 py-0.5 text-[11.5px] font-medium text-[var(--blue)] hover:bg-hover"
            >
              Show preview
            </button>
          )}
        </div>
        {bits.note && <div className="mt-0.5 text-[11.5px] text-faint">{bits.note}</div>}
      </div>
      {preview?.image && imageOk && (
        <div className="relative hidden w-[32%] max-w-[240px] shrink-0 sm:block">
          <img
            src={preview.image}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImageOk(false)}
            draggable={false}
            className="absolute inset-0 size-full object-cover"
          />
        </div>
      )}
    </div>
  );
}

function EmbedView(bits: BlockBits) {
  const url = bits.node.attrs.url as string;
  const known = embedFor(url);
  const { embedsOnClick } = useSettings();
  const [loaded, setLoaded] = useState(false);
  // An unknown site is framed as is, once its headers are known to allow it.
  const { preview, state } = usePreview(bits);
  const generic: Embed | null = !known && preview?.embeddable ? { src: preview.url || url, provider: preview.site, height: 520 } : null;
  const embed = known ?? generic;
  if (!embed) {
    if (!known && state === "loading") return <div className="h-[92px] w-full animate-pulse rounded-lg bg-hover" />;
    return <BookmarkCard {...bits} note={preview ? "This site doesn't allow embedding, so it shows as a bookmark." : undefined} />;
  }
  const title = (bits.node.attrs.title as string) || preview?.title || hostOf(url);
  const box = embed.ratio ? { aspectRatio: String(embed.ratio), maxHeight: embed.ratio < 1 ? 640 : undefined } : { height: embed.height };
  if (embedsOnClick && !loaded) {
    return (
      <button
        type="button"
        onClick={() => setLoaded(true)}
        style={box}
        className="relative flex w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-lg border border-line bg-side text-muted hover:bg-hover"
      >
        {preview?.image && <img src={preview.image} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover opacity-40" draggable={false} />}
        <span className="relative grid size-11 place-items-center rounded-full bg-raised shadow-pop">
          <Play size={18} className="translate-x-px text-ink" />
        </span>
        <span className="relative max-w-[80%] truncate text-[13px] font-medium text-ink">{title}</span>
        <span className="relative text-[11.5px]">Load {embed.provider} · contacts {hostOf(embed.src)}</span>
      </button>
    );
  }
  return (
    <div style={box} className={`w-full overflow-hidden rounded-lg border border-line bg-side ${embed.ratio && embed.ratio < 1 ? "mx-auto max-w-[360px]" : ""}`}>
      <iframe
        src={embed.src}
        title={title}
        loading="lazy"
        className="size-full"
        style={{ border: 0, height: embed.height ?? "100%" }}
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms"
      />
    </div>
  );
}

const VIEWS: { id: LinkView; label: string; icon: React.ReactNode }[] = [
  { id: "link", label: "Link", icon: <Link2 size={13} /> },
  { id: "bookmark", label: "Bookmark", icon: <Bookmark size={13} /> },
  { id: "embed", label: "Embed", icon: <MonitorPlay size={13} /> },
];

function Toolbar({ view, url, onSwitch, onDelete, visible }: { view: LinkView; url: string; onSwitch: (v: LinkView) => void; onDelete: () => void; visible: boolean }) {
  const [copied, setCopied] = useState(false);
  // Act on mouse down, before the editor takes the press as a selection.
  const act = (fn: () => void) => (e: React.MouseEvent) => (e.preventDefault(), e.stopPropagation(), fn());
  return (
    <div
      contentEditable={false}
      className={`absolute top-2 right-2 z-10 flex items-center gap-0.5 rounded-md border border-line bg-raised/95 p-0.5 shadow-pop transition-opacity group-hover/link:opacity-100 ${visible ? "opacity-100" : "opacity-0"}`}
    >
      {VIEWS.map((v) => (
        <button
          key={v.id}
          type="button"
          title={`Show as ${v.label.toLowerCase()}`}
          onMouseDown={act(() => v.id !== view && onSwitch(v.id))}
          className={`flex h-6 items-center gap-1 rounded px-1.5 text-[12px] ${v.id === view ? "bg-hover text-ink" : "text-muted hover:bg-hover hover:text-ink"}`}
        >
          {v.icon}
          {v.label}
        </button>
      ))}
      <span className="mx-0.5 h-4 w-px bg-line" />
      <ToolButton title="Open link" onMouseDown={act(() => open(url))}>
        <ExternalLink size={14} />
      </ToolButton>
      <ToolButton title={copied ? "Copied" : "Copy link"} onMouseDown={act(() => void navigator.clipboard.writeText(url).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1200))))}>
        <Copy size={14} />
      </ToolButton>
      <ToolButton title="Delete" onMouseDown={act(onDelete)}>
        <Trash2 size={14} />
      </ToolButton>
    </div>
  );
}

function ToolButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className="grid size-6 place-items-center rounded text-muted hover:bg-hover hover:text-ink" />;
}

/** An empty block from the / menu: asks for the address. */
function LinkInput({ view, onSubmit, onCancel }: { view: "bookmark" | "embed"; onSubmit: (url: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const noun = view === "embed" ? "Embed" : "Bookmark";
  return (
    <NodeViewWrapper contentEditable={false} className="my-1">
      <div className="rounded-md bg-side p-3">
        <div className="mb-2 flex items-center gap-2 text-sm text-muted">
          {view === "embed" ? <MonitorPlay size={16} /> : <Bookmark size={16} />}
          {view === "embed" ? "Embed a video, map, document or page" : "Add a bookmark"}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const url = /^[\w-]+(\.[\w-]+)+(\/|$)/.test(value.trim()) ? `https://${value.trim()}` : value.trim();
            if (!isWebUrl(url)) return setProblem("Paste a web address, starting with https://");
            onSubmit(url);
          }}
          className="flex gap-2"
        >
          <input
            autoFocus
            value={value}
            onChange={(e) => (setValue(e.target.value), setProblem(null))}
            onKeyDown={(e) => e.key === "Escape" && onCancel()}
            placeholder="Paste the link…"
            className="h-8 min-w-0 flex-1 rounded-md border border-line bg-raised px-2 text-sm text-ink outline-none focus:border-[var(--blue)]"
          />
          <button className="flex h-8 items-center gap-1.5 rounded-md bg-[var(--blue)] px-3 text-sm font-medium text-white">
            {noun}
          </button>
        </form>
        {problem && <p className="mt-2 text-xs text-[var(--c-red-text)]">{problem}</p>}
      </div>
    </NodeViewWrapper>
  );
}
