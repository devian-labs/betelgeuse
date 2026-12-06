import type { NoteMeta } from "./api";

export type SyncAccess = {
  /** Kept on this device: not committed, so not synced or pushed. */
  local: boolean;
  /** Why: set on this page, or inherited from a parent page. */
  source: "page" | "parent" | "none";
  /** The parent page the setting comes from, when inherited. */
  from?: NoteMeta;
};

/**
 * Mirrors the core's rule (crates/betelgeuse-core/src/local_only.rs): a page is kept on this device
 * if it or any parent page has `sync: false`.
 */
export function syncAccess(path: string, notes: NoteMeta[]): SyncAccess {
  const byPath = new Map(notes.map((n) => [n.path, n]));
  for (let page: string | null = path; page; page = page.includes("/") ? `${page.slice(0, page.lastIndexOf("/"))}.md` : null) {
    const note = byPath.get(page);
    if (note?.sync === false) return { local: true, source: page === path ? "page" : "parent", from: page === path ? undefined : note };
  }
  return { local: false, source: "none" };
}

export const KEEP_LOCAL_CONFIRM =
  "It and its sub-pages won't be committed, so they never leave this computer and have no new history. Images used only by them stay here too.\n\n" +
  "If it was synced before, it's removed from the repository and from your other devices when they next sync. Earlier versions stay in the repository's history.";
