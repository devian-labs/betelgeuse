"use client";

import { Check, Link2 } from "lucide-react";
import { useState } from "react";
import { copyText } from "@/components/docs/DocsChrome";

/** Share a post: X, LinkedIn, Hacker News, Reddit, or copy its link. Plain links: no third-party scripts. */
export function ShareLinks({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  const targets = [
    { name: "X", href: `https://x.com/intent/post?url=${u}&text=${t}` },
    { name: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { name: "Hacker News", href: `https://news.ycombinator.com/submitlink?u=${u}&t=${t}` },
    { name: "Reddit", href: `https://www.reddit.com/submit?url=${u}&title=${t}` },
  ];
  return (
    <div className="post-share">
      <span>Share</span>
      {targets.map((s) => (
        <a key={s.name} href={s.href} target="_blank" rel="noopener nofollow">
          {s.name}
        </a>
      ))}
      <button
        type="button"
        onClick={() =>
          void copyText(url).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? <Check size={14} /> : <Link2 size={14} />}
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
