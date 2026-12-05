//! The workspace as agents see it: the pages they may see (see `visible`), found by path or
//! title, read with their links, searched, and changed through the core's own page operations,
//! each change committed to git as the agent.
//!
//! Frontmatter is cached by file timestamp and size, so a tool call reads only pages that changed
//! since the last one, not the whole workspace.

use crate::database;
use betelgeuse_core::frontmatter::{self, Frontmatter};
use betelgeuse_core::{git_lib, vault};
use serde_json::{json, Map, Value};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

pub type Result<T> = std::result::Result<T, String>;

pub struct Workspace {
    pub root: PathBuf,
    cache: Mutex<HashMap<String, Cached>>,
    /// One change at a time: a write reads, changes and commits several files.
    pub writing: Mutex<()>,
}

struct Cached {
    stamp: (SystemTime, u64),
    fm: Arc<Frontmatter>,
}

/// What a listing says about a page.
#[derive(Clone, Debug)]
pub struct Meta {
    pub path: String,
    pub title: String,
    pub icon: Option<String>,
    pub tags: Vec<String>,
    pub order: Option<f64>,
    pub modified: SystemTime,
}

/// Case-insensitive comparison, the way the app sorts names (`localeCompare` with base sensitivity).
pub fn compare_names(a: &str, b: &str) -> Ordering {
    a.to_lowercase().cmp(&b.to_lowercase())
}

pub fn title_of(rel: &str) -> String {
    vault::title_of(rel)
}

pub fn children_dir(rel: &str) -> &str {
    vault::children_dir(rel)
}

/// A page's name: its `title` frontmatter when it has one, else its file name.
pub fn page_title(rel: &str, fm: &Frontmatter) -> String {
    match fm.get("title") {
        Some(Value::String(t)) if !t.trim().is_empty() => t.trim().to_string(),
        _ => title_of(rel),
    }
}

/// The name a page is given: spaces collapsed, and "Untitled" when nothing is left.
fn name_from(title: &str) -> String {
    let t = title.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.is_empty() { "Untitled".into() } else { t }
}

fn without_md(s: &str) -> &str {
    s.strip_suffix(".md").unwrap_or(s)
}

/// The page above `rel` (`A/B.md` is under `A.md`).
fn parent_page(rel: &str) -> Option<String> {
    rel.rsplit_once('/').map(|(dir, _)| format!("{dir}.md"))
}

/// Whether agents may see `rel` under `policy`, from its own and its parent pages' `ai` flags.
pub fn is_visible(rel: &str, policy: &str, flag_of: impl Fn(&str) -> Option<bool>) -> bool {
    let mut shared = false;
    let mut page = Some(rel.to_string());
    while let Some(p) = page {
        match flag_of(&p) {
            Some(false) => return false,
            Some(true) => shared = true,
            None => {}
        }
        page = parent_page(&p);
    }
    policy != "shared" || shared
}

impl Workspace {
    pub fn new(root: PathBuf) -> Self {
        Workspace { root, cache: Mutex::default(), writing: Mutex::default() }
    }

    fn abs(&self, rel: &str) -> Result<PathBuf> {
        let rel = rel.replace('\\', "/");
        if rel.split('/').any(|p| p.starts_with(".git")) {
            return Err(format!("Invalid note path \"{rel}\". Use a workspace-relative path such as \"Projects/Plan.md\"."));
        }
        let abs = vault::resolve(&self.root, &rel)
            .map_err(|_| format!("Invalid note path \"{rel}\". Use a workspace-relative path such as \"Projects/Plan.md\"."))?;
        // A link inside the workspace that points out of it doesn't take agents with it.
        if let (Ok(real), Ok(root)) = (abs.canonicalize(), self.root.canonicalize()) {
            if !real.starts_with(&root) {
                return Err(format!("No note matches \"{rel}\". Use list_notes or search_notes to find it."));
            }
        }
        Ok(abs)
    }

    pub fn read_text(&self, rel: &str) -> Result<String> {
        fs::read_to_string(self.abs(rel)?).map_err(|e| e.to_string())
    }

    /// Every page on disk, hidden ones too: only for bookkeeping, never shown to agents.
    fn all_files(&self) -> Vec<String> {
        let mut files: Vec<String> = vault::markdown_files(&self.root).map(|p| vault::rel_string(&self.root, &p)).collect();
        files.sort_by(|a, b| compare_names(a, b).then_with(|| a.cmp(b)));
        files
    }

    /// A page's frontmatter, read again only when the file changed.
    pub fn frontmatter(&self, rel: &str) -> Arc<Frontmatter> {
        let Ok(abs) = self.abs(rel) else { return Arc::default() };
        let Ok(meta) = fs::metadata(&abs) else { return Arc::default() };
        let stamp = (meta.modified().unwrap_or(SystemTime::UNIX_EPOCH), meta.len());
        if let Some(hit) = self.cache.lock().unwrap().get(rel).filter(|c| c.stamp == stamp) {
            return hit.fm.clone();
        }
        let text = fs::read_to_string(&abs).unwrap_or_default();
        let fm = Arc::new(frontmatter::parse(frontmatter::split(&text).0));
        self.cache.lock().unwrap().insert(rel.to_string(), Cached { stamp, fm: fm.clone() });
        fm
    }

    pub fn policy(&self) -> String {
        vault::ai_policy(&self.root)
    }

    fn flag(&self, rel: &str) -> Option<bool> {
        self.frontmatter(rel).get("ai").and_then(frontmatter::as_flag)
    }

    /// The pages agents may see. Everything an agent reaches goes through this.
    pub fn files(&self) -> Vec<String> {
        let policy = self.policy();
        self.all_files().into_iter().filter(|f| is_visible(f, &policy, |p| self.flag(p))).collect()
    }

    /// Whether `rel` is a page on disk that agents may not see.
    pub fn is_hidden(&self, rel: &str) -> bool {
        let rel = if rel.ends_with(".md") { rel.to_string() } else { format!("{rel}.md") };
        self.abs(&rel).is_ok_and(|p| p.is_file()) && !self.files().contains(&rel)
    }

    pub fn meta(&self, rel: &str) -> Meta {
        let fm = self.frontmatter(rel);
        let modified = self.abs(rel).ok().and_then(|p| fs::metadata(p).ok()).and_then(|m| m.modified().ok()).unwrap_or(SystemTime::UNIX_EPOCH);
        Meta {
            path: rel.to_string(),
            title: page_title(rel, &fm),
            icon: match fm.get("icon") {
                Some(Value::String(s)) => Some(s.clone()),
                _ => None,
            },
            tags: fm.get("tags").map(frontmatter::as_list).unwrap_or_default(),
            order: fm.get("order").and_then(frontmatter::as_number),
            modified,
        }
    }

    /// Visible pages in the sidebar's order.
    pub fn list(&self) -> Vec<Meta> {
        tree_order(self.files().iter().map(|f| self.meta(f)).collect())
    }

    /// Finds a visible page by path or title, case-insensitively, as `[[links]]` resolve. Hidden
    /// pages read as missing, so agents can't probe for them.
    pub fn find(&self, reference: &str) -> Result<String> {
        let files = self.files();
        let key = without_md(reference.trim()).to_lowercase();
        let hit = files
            .iter()
            .find(|f| without_md(f).to_lowercase() == key)
            .or_else(|| files.iter().find(|f| title_of(f).to_lowercase() == key))
            .cloned()
            .or_else(|| files.iter().find(|f| page_title(f, &self.frontmatter(f)).to_lowercase() == key).cloned());
        hit.ok_or_else(|| format!("No note matches \"{reference}\". Use list_notes or search_notes to find it."))
    }

    pub fn read(&self, rel: &str) -> Result<Value> {
        let text = self.read_text(rel)?;
        let (fm, body) = frontmatter::split(&text);
        let visible = self.files();
        let shown = |t: &str| {
            let key = without_md(t).to_lowercase();
            visible.iter().any(|f| title_of(f).to_lowercase() == key || without_md(f).to_lowercase() == key)
        };
        let mut links: Vec<String> = Vec::new();
        for t in vault::wikilinks(body) {
            if !links.iter().any(|l| l == t) && shown(t) {
                links.push(t.to_string());
            }
        }
        let meta = self.meta(rel);
        Ok(json!({
            "path": rel,
            "title": meta.title,
            "frontmatter": frontmatter::parse(fm),
            "links": links,
            "backlinks": self.backlinks(rel).into_iter().map(|m| m.path).collect::<Vec<_>>(),
            "modified": iso_utc(meta.modified),
            "body": body,
        }))
    }

    pub fn backlinks(&self, rel: &str) -> Vec<Meta> {
        let title = title_of(rel).to_lowercase();
        let stem = children_dir(rel).to_lowercase();
        self.files()
            .into_iter()
            .filter(|f| f != rel)
            .filter(|f| {
                self.read_text(f).is_ok_and(|text| {
                    vault::wikilinks(&text).any(|t| {
                        let t = without_md(t).to_lowercase();
                        t == title || t == stem
                    })
                })
            })
            .map(|f| self.meta(&f))
            .collect()
    }

    /// Full-text search over titles, tags and bodies: 100 for a title hit, 50 for a tag, one per
    /// match in the body.
    pub fn search(&self, query: &str, limit: usize) -> Vec<Value> {
        let q: Vec<char> = query.trim().to_lowercase().chars().collect();
        if q.is_empty() {
            return vec![];
        }
        let q_text: String = q.iter().collect();
        let mut hits: Vec<(u64, Value)> = Vec::new();
        for f in self.files() {
            let Ok(text) = self.read_text(&f) else { continue };
            let (raw, body) = frontmatter::split(&text);
            let fm = frontmatter::parse(raw);
            let chars: Vec<char> = body.chars().collect();
            let lower: Vec<char> = chars.iter().map(|c| c.to_lowercase().next().unwrap_or(*c)).collect();
            let (mut count, mut first, mut i) = (0u64, None, 0usize);
            while i + q.len() <= lower.len() {
                if lower[i..i + q.len()] == q[..] {
                    count += 1;
                    first.get_or_insert(i);
                    i += q.len();
                } else {
                    i += 1;
                }
            }
            let title = page_title(&f, &fm);
            let tags = fm.get("tags").map(frontmatter::as_list).unwrap_or_default();
            let bare = q_text.trim_start_matches('#');
            let score = count + if title.to_lowercase().contains(&q_text) { 100 } else { 0 } + if tags.iter().any(|t| t.to_lowercase() == bare) { 50 } else { 0 };
            if score == 0 {
                continue;
            }
            let snippet = match first {
                Some(at) => {
                    let start = at.saturating_sub(60);
                    let end = (at + q.len() + 100).min(chars.len());
                    let piece: String = chars[start..end].iter().collect();
                    format!("{}{}…", if at > 60 { "…" } else { "" }, piece.split_whitespace().collect::<Vec<_>>().join(" "))
                }
                None => body.trim().chars().take(160).collect(),
            };
            hits.push((score, json!({ "path": f, "title": title, "score": score, "snippet": snippet })));
        }
        hits.sort_by_key(|h| std::cmp::Reverse(h.0));
        hits.into_iter().take(limit).map(|(_, v)| v).collect()
    }

    /// How many visible pages carry each tag.
    pub fn tags(&self) -> Map<String, Value> {
        let mut counts: Map<String, Value> = Map::new();
        for n in self.list() {
            for t in n.tags {
                let c = counts.get(&t).and_then(Value::as_u64).unwrap_or(0);
                counts.insert(t, json!(c + 1));
            }
        }
        counts
    }

    // ---------- changes ----------

    fn write(&self, rel: &str, content: &str) -> Result<()> {
        let abs = self.abs(rel)?;
        if let Some(dir) = abs.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let content = if content.ends_with('\n') { content.to_string() } else { format!("{content}\n") };
        fs::write(abs, content).map_err(|e| e.to_string())
    }

    /// Creates a page (under `parent`, a visible page, when given). Its name needn't be free: the
    /// file is numbered ("Salary 2.md") and the name kept in `title`. In "only shared pages" mode,
    /// pages an agent creates are shared with agents.
    pub fn create(&self, title: &str, body: &str, parent: Option<&str>, values: Option<Frontmatter>) -> Result<String> {
        let dir = match parent {
            Some(p) => children_dir(&self.find(p)?).to_string(),
            None => String::new(),
        };
        let name = name_from(title);
        let rel = vault::unique_path(&self.root, &dir, &vault::sanitize_title(&name), None);
        let mut patch = Frontmatter::new();
        if title_of(&rel) != name {
            patch.insert("title".into(), json!(name));
        }
        if self.policy() == "shared" {
            patch.insert("ai".into(), json!(true));
        }
        for (k, v) in values.unwrap_or_default() {
            patch.insert(k, v);
        }
        self.write(&rel, &frontmatter::join(&frontmatter::patch("", &patch)?, body))?;
        Ok(rel)
    }

    /// Changes a page's body (`append`, `prepend` or `replace`) and/or frontmatter.
    pub fn update(&self, rel: &str, body: Option<&str>, mode: &str, values: Option<&Frontmatter>) -> Result<()> {
        let text = self.read_text(rel)?;
        let (fm, old) = frontmatter::split(&text);
        let next = match (body, mode) {
            (None, _) => old.to_string(),
            (Some(b), "replace") => b.to_string(),
            (Some(b), "prepend") => format!("{b}\n\n{}", old.trim_start()),
            (Some(b), _) => format!("{}\n\n{b}", old.trim_end()),
        };
        let fm = frontmatter::patch(fm, values.unwrap_or(&Frontmatter::new()))?;
        self.write(rel, &frontmatter::join(&fm, &next))
    }

    pub fn rename(&self, rel: &str, title: &str) -> Result<vault::Changed> {
        vault::rename_note_tracked(&self.root, rel, title)
    }

    /// Moves a page and its sub-pages under `parent` (a visible page), or to the top level for "".
    pub fn move_to(&self, rel: &str, parent: &str) -> Result<vault::Changed> {
        let dest = if parent.trim().is_empty() { String::new() } else { children_dir(&self.find(parent)?).to_string() };
        vault::move_note_tracked(&self.root, rel, &dest)
    }

    pub fn delete(&self, rel: &str) -> Result<Vec<String>> {
        vault::delete_note_tracked(&self.root, rel).map(|(_, moved)| moved)
    }

    // ---------- git ----------

    pub fn is_repo(&self) -> bool {
        self.root.join(".git").exists()
    }

    /// Commits just `paths`, authored by the agent so its changes stand out in history.
    pub fn commit(&self, paths: &[String], message: &str, agent: &str) -> Result<Option<String>> {
        if !self.is_repo() {
            return Ok(None);
        }
        let author = format!("{agent} via Betelgeuse MCP");
        git_lib::commit_paths(&self.root, paths, &format!("mcp: {message}"), (&author, "mcp@betelgeuse.local"))
    }

    /// The path to read history for: a visible page, or a page that's gone if agents could see it
    /// when it was last there. Hidden pages read as missing, deleted or not.
    pub fn history_path(&self, note: &str) -> Result<String> {
        match self.find(note) {
            Ok(rel) => Ok(rel),
            Err(e) => {
                let rel = if note.ends_with(".md") { note.to_string() } else { format!("{note}.md") };
                self.abs(&rel).map_err(|_| e.clone())?;
                if self.is_hidden(&rel) || !self.was_visible(&rel) {
                    return Err(e);
                }
                Ok(rel)
            }
        }
    }

    /// Whether a page no longer on disk was visible in the last commit that had it.
    fn was_visible(&self, rel: &str) -> bool {
        if !self.is_repo() {
            return false;
        }
        let Some(last) = git_lib::history(&self.root, rel, 1).ok().and_then(|h| h.into_iter().next()) else { return false };
        // The last commit that touched it may be the one that deleted it: read it from just before.
        let rev = if git_lib::show(&self.root, &last.hash, &last.path).is_ok() { last.hash.clone() } else { format!("{}^", last.hash) };
        let policy = self.policy();
        is_visible(rel, &policy, |p| {
            // Pages still here count as they are now; others as they were then.
            let text = if self.abs(p).is_ok_and(|a| a.is_file()) { self.read_text(p).ok() } else { git_lib::show(&self.root, &rev, p).ok() };
            text.and_then(|t| frontmatter::parse(frontmatter::split(&t).0).get("ai").and_then(frontmatter::as_flag))
        })
    }

    pub fn history(&self, rel: &str, limit: usize) -> Result<Vec<Value>> {
        if !self.is_repo() {
            return Ok(vec![]);
        }
        Ok(git_lib::history(&self.root, rel, limit)?
            .into_iter()
            .map(|c| json!({ "rev": c.short, "author": c.author, "date": iso_offset(c.time, c.offset_minutes), "subject": c.subject }))
            .collect())
    }

    /// A page's content at `rev`, under the name it had then.
    pub fn read_at(&self, rel: &str, rev: &str) -> Result<String> {
        if rev.is_empty() || rev.starts_with('-') || !rev.chars().all(|c| c.is_alphanumeric() || "_.^~-".contains(c)) {
            return Err(format!("Invalid revision \"{rev}\""));
        }
        let history = git_lib::history(&self.root, rel, usize::MAX)?;
        match history.iter().find(|c| c.hash.starts_with(rev)) {
            Some(hit) => git_lib::show(&self.root, &hit.hash, &hit.path),
            // A commit that didn't change it: the page as it was then, under its name now.
            None => git_lib::show(&self.root, rev, rel),
        }
    }

    // ---------- databases ----------

    pub fn is_database(&self, rel: &str) -> bool {
        self.frontmatter(rel).get("type").and_then(Value::as_str) == Some("database")
    }

    pub fn database(&self, rel: &str) -> Result<database::Table> {
        database::query(self, rel)
    }
}

/// Sorts pages the way the sidebar shows them: depth-first, a page before its sub-pages, siblings
/// by `order` ascending, unordered ones after, A–Z. A folder without a page sorts as unordered.
pub fn tree_order(notes: Vec<Meta>) -> Vec<Meta> {
    #[derive(Default)]
    struct Node {
        title: String,
        note: Option<Meta>,
        children: Vec<Node>,
    }
    let mut root = Node::default();
    for note in notes {
        let mut node = &mut root;
        for part in without_md(&note.path).split('/') {
            let i = match node.children.iter().position(|c| c.title == part) {
                Some(i) => i,
                None => {
                    node.children.push(Node { title: part.to_string(), ..Default::default() });
                    node.children.len() - 1
                }
            };
            node = &mut node.children[i];
        }
        node.note = Some(note);
    }
    fn walk(node: Node, out: &mut Vec<Meta>) {
        let mut children = node.children;
        children.sort_by(|a, b| {
            let (x, y) = (a.note.as_ref().and_then(|n| n.order), b.note.as_ref().and_then(|n| n.order));
            match (x, y) {
                (Some(x), Some(y)) if x != y => x.total_cmp(&y),
                (Some(_), None) => Ordering::Less,
                (None, Some(_)) => Ordering::Greater,
                _ => compare_names(&a.title, &b.title),
            }
        });
        for mut child in children {
            if let Some(n) = child.note.take() {
                out.push(n);
            }
            walk(child, out);
        }
    }
    let mut out = Vec::new();
    walk(root, &mut out);
    out
}

// ---------- time ----------

fn civil(days: i64) -> (i64, u32, u32) {
    // Howard Hinnant's days-to-civil.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

fn clock(secs: i64) -> String {
    let (y, m, d) = civil(secs.div_euclid(86_400));
    let s = secs.rem_euclid(86_400);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}", s / 3600, s % 3600 / 60, s % 60)
}

/// `2026-12-05T16:52:18.620Z`, as JavaScript's `toISOString`.
pub fn iso_utc(t: SystemTime) -> String {
    let ms = t.duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
    format!("{}.{:03}Z", clock(ms.div_euclid(1000)), ms.rem_euclid(1000))
}

/// `2026-12-05T22:45:29+05:30`, as git's `%aI`.
pub fn iso_offset(secs: i64, offset_minutes: i32) -> String {
    let sign = if offset_minutes < 0 { '-' } else { '+' };
    let off = offset_minutes.unsigned_abs();
    format!("{}{sign}{:02}:{:02}", clock(secs + i64::from(offset_minutes) * 60), off / 60, off % 60)
}

/// The day of a date or time, `YYYY-MM-DD`, from unix millis.
pub fn iso_day(ms: i64) -> String {
    clock(ms.div_euclid(1000))[..10].to_string()
}

/// Unix millis for `YYYY-MM-DD` or an ISO date-time (UTC unless it says otherwise).
pub fn parse_time(s: &str) -> Option<i64> {
    let s = s.trim();
    let date = s.get(..10)?;
    let mut parts = date.split('-');
    let (y, m, d): (i64, i64, i64) = (parts.next()?.parse().ok()?, parts.next()?.parse().ok()?, parts.next()?.parse().ok()?);
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) || date.as_bytes()[4] != b'-' {
        return None;
    }
    let days = {
        let (y, m) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
        let era = y.div_euclid(400);
        let yoe = y.rem_euclid(400);
        let doy = (153 * m + 2) / 5 + d - 1;
        era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
    };
    let mut ms = days * 86_400_000;
    let rest = &s[10..];
    if rest.is_empty() {
        return Some(ms);
    }
    let rest = rest.strip_prefix(['T', ' '])?;
    let (time, zone) = match rest.find(['Z', '+', '-']) {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, ""),
    };
    let mut hms = time.split(':');
    let h: i64 = hms.next()?.parse().ok()?;
    let mi: i64 = hms.next().unwrap_or("0").parse().ok()?;
    let sec: f64 = hms.next().unwrap_or("0").parse().ok()?;
    ms += h * 3_600_000 + mi * 60_000 + (sec * 1000.0) as i64;
    if let Some(off) = zone.strip_prefix(['+', '-']) {
        let (oh, om) = off.split_once(':').unwrap_or((off.get(..2)?, off.get(2..).unwrap_or("0")));
        let minutes = oh.parse::<i64>().ok()? * 60 + om.parse::<i64>().unwrap_or(0);
        ms -= if zone.starts_with('-') { -minutes } else { minutes } * 60_000;
    }
    Some(ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times() {
        assert_eq!(iso_utc(SystemTime::UNIX_EPOCH + std::time::Duration::from_millis(1_796_487_019_489)), "2026-12-05T16:10:19.489Z");
        assert_eq!(iso_offset(1_796_487_019, 330), "2026-12-05T21:40:19+05:30");
        assert_eq!(parse_time("2026-10-04").map(iso_day).as_deref(), Some("2026-10-04"));
        assert_eq!(parse_time("2026-10-04T23:30:00-02:00").map(iso_day).as_deref(), Some("2026-10-05"));
        assert_eq!(parse_time("soon"), None);
    }

    #[test]
    fn visibility_follows_parent_pages() {
        let flags = |p: &str| match p {
            "Diary.md" => Some(false),
            "Public.md" => Some(true),
            _ => None,
        };
        assert!(!is_visible("Diary/Monday.md", "all", flags));
        assert!(is_visible("Ideas.md", "all", flags));
        assert!(!is_visible("Ideas.md", "shared", flags));
        assert!(is_visible("Public/Notes.md", "shared", flags));
    }
}
