"use client";

import { useEffect, useState } from "react";

/**
 * Category chips over the post list. Every post is in the page's HTML (for search engines); a chip only hides the
 * cards in other categories (each card carries its category, its first tag, in `data-category`).
 */
export function TopicFilter({ tags }: { tags: string[] }) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const cards = document.querySelectorAll<HTMLElement>(".blog-list [data-category]");
    let shown = 0;
    cards.forEach((c) => {
      const match = !active || c.dataset.category === active;
      c.hidden = !match;
      if (match) shown++;
    });
    document.querySelector(".blog-list")?.toggleAttribute("data-filtered", !!active);
    document.querySelector<HTMLElement>(".blog-list-none")?.toggleAttribute("hidden", shown > 0);
  }, [active]);
  return (
    <div className="blog-topics" role="group" aria-label="Filter by category">
      {[null, ...tags].map((t) => (
        <button key={t ?? "all"} type="button" aria-pressed={active === t} onClick={() => setActive(t)}>
          {t ?? "All posts"}
        </button>
      ))}
    </div>
  );
}
