"use client";

import { Check, ChevronDown, Copy, ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { copyText } from "./DocsChrome";

/**
 * "Copy page": the page as Markdown on the clipboard, ready to paste to an AI agent. The menu also
 * opens ChatGPT or Claude with the page's address and a question to start from.
 */
export function CopyPage({ markdown, url, title }: { markdown: string; url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => (document.removeEventListener("mousedown", away), document.removeEventListener("keydown", esc));
  }, [open]);

  const copy = () =>
    void copyText(markdown).then(() => {
      setCopied(true);
      setOpen(false);
      setTimeout(() => setCopied(false), 1600);
    });
  const prompt = encodeURIComponent(`Read ${url} (the Betelgeuse docs page "${title}") so I can ask you about it.`);

  return (
    <div className="copy-page" ref={box}>
      <button type="button" className="copy-page-main" onClick={copy} title="Copy this page as Markdown, to paste into an AI agent">
        {copied ? <Check size={14} /> : <Copy size={14} />}
        {copied ? "Copied" : "Copy page"}
      </button>
      <button type="button" className="copy-page-more" onClick={() => setOpen((o) => !o)} aria-label="More ways to use this page" aria-expanded={open}>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="copy-page-menu" role="menu">
          <button type="button" role="menuitem" onClick={copy}>
            <Copy size={15} />
            <span>
              <strong>Copy page</strong>
              <small>As Markdown, for your AI agent</small>
            </span>
          </button>
          <a role="menuitem" href={`https://chatgpt.com/?q=${prompt}`} target="_blank" rel="noopener">
            <ExternalLink size={15} />
            <span>
              <strong>Open in ChatGPT</strong>
              <small>Ask questions about this page</small>
            </span>
          </a>
          <a role="menuitem" href={`https://claude.ai/new?q=${prompt}`} target="_blank" rel="noopener">
            <ExternalLink size={15} />
            <span>
              <strong>Open in Claude</strong>
              <small>Ask questions about this page</small>
            </span>
          </a>
        </div>
      )}
    </div>
  );
}
