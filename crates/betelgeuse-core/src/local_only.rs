//! Pages kept on this device: never committed, so never pushed or synced.
//!
//! A page is kept here when it or a page above it has `sync: false` in its frontmatter, so the
//! setting moves with the page however it's renamed or moved (in the app, by an agent or in a file
//! manager). Its sub-pages folder is kept here with it, and so are the `.assets/` files that only
//! such pages use.
//!
//! Before every commit the list is written to the repository's `.git/info/exclude`, which git reads
//! like a `.gitignore` but which stays on this device, so not even the pages' names leave it. Pages
//! that were committed before are taken out of the repository (their files stay here; git history
//! keeps their earlier versions). The same file can hold the person's own patterns, outside the
//! block the app manages.

use crate::frontmatter;
use crate::vault::{self, children_dir};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

/// The frontmatter key: `sync: false` keeps a page (and its sub-pages) on this device.
pub const KEY: &str = "sync";

const BEGIN: &str = "# Betelgeuse: pages kept on this device. The app rewrites this block; change it from a page's ••• menu.";
const END: &str = "# End of Betelgeuse's list";

/// What this device keeps to itself.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct LocalOnly {
    /// Pages with `sync: false` that no page above them already covers.
    pub roots: Vec<String>,
    /// Every page kept here: the roots and the pages under them.
    pub pages: BTreeSet<String>,
    /// `.assets/` files used only by pages kept here.
    pub assets: Vec<String>,
}

impl LocalOnly {
    /// Whether a workspace path (a page, a file in a sub-pages folder, an asset) is kept here.
    pub fn contains(&self, rel: &str) -> bool {
        self.pages.contains(rel)
            || self.assets.iter().any(|a| a == rel)
            || self.roots.iter().any(|r| rel.strip_prefix(children_dir(r)).is_some_and(|rest| rest.starts_with('/')))
    }

    pub fn is_empty(&self) -> bool {
        self.roots.is_empty()
    }

    /// The patterns that keep it all out of git.
    fn patterns(&self) -> Vec<String> {
        let mut out = Vec::new();
        for r in &self.roots {
            out.push(format!("/{}", escape(r)));
            out.push(format!("/{}/", escape(children_dir(r))));
        }
        out.extend(self.assets.iter().map(|a| format!("/{}", escape(a))));
        out
    }
}

/// The page above `rel` (`A/B.md` is under `A.md`), whether or not it exists.
fn parent_page(rel: &str) -> Option<String> {
    rel.rsplit_once('/').map(|(dir, _)| format!("{dir}.md"))
}

/// `.assets/…` files a page's text refers to (in its body, or as its icon or cover).
fn asset_refs(text: &str) -> impl Iterator<Item = &str> {
    text.match_indices(".assets/").filter_map(move |(at, _)| {
        // Only a reference that starts the path: not "x.assets/…".
        let before = text[..at].chars().next_back();
        if before.is_some_and(|c| c.is_alphanumeric() || c == '/' || c == '.') {
            return None;
        }
        let rest = &text[at..];
        let end = rest.find(|c: char| c.is_whitespace() || "()[]<>\"'`|,;".contains(c)).unwrap_or(rest.len());
        Some(rest[..end].trim_end_matches(['.', ':']))
    })
}

/// Reads the workspace for pages kept on this device.
pub fn scan(root: &Path) -> LocalOnly {
    let mut flagged = BTreeSet::new();
    let mut texts = Vec::new();
    for abs in vault::markdown_files(root) {
        let rel = vault::rel_string(root, &abs);
        let Ok(text) = fs::read_to_string(&abs) else { continue };
        let fm = frontmatter::split(&text).0;
        if fm.contains(KEY) && frontmatter::parse(fm).get(KEY).and_then(frontmatter::as_flag) == Some(false) {
            flagged.insert(rel.clone());
        }
        texts.push((rel, text));
    }
    if flagged.is_empty() {
        return LocalOnly::default();
    }
    let above = |rel: &str| {
        let mut page = parent_page(rel);
        while let Some(p) = page {
            if flagged.contains(&p) {
                return true;
            }
            page = parent_page(&p);
        }
        false
    };
    let roots: Vec<String> = flagged.iter().filter(|r| !above(r)).cloned().collect();
    let mut pages = BTreeSet::new();
    let (mut kept, mut shared) = (BTreeSet::new(), BTreeSet::new());
    for (rel, text) in &texts {
        let here = flagged.contains(rel) || above(rel);
        if here {
            pages.insert(rel.clone());
        }
        let refs = if here { &mut kept } else { &mut shared };
        refs.extend(asset_refs(text).map(str::to_string));
    }
    let assets = kept.difference(&shared).filter(|a| root.join(a).is_file()).cloned().collect();
    LocalOnly { roots, pages, assets }
}

/// Escapes a path for a gitignore pattern, so it matches just that path.
fn escape(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for c in path.chars() {
        if "\\*?[]!#".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    // Trailing spaces are dropped unless escaped.
    let trailing = out.len() - out.trim_end_matches(' ').len();
    if trailing > 0 {
        out.truncate(out.len() - trailing);
        out.push_str(&"\\ ".repeat(trailing));
    }
    out
}

/// The repository's exclude file, if the workspace is a repository.
fn exclude_file(root: &Path) -> Option<PathBuf> {
    let git = root.join(".git");
    git.is_dir().then(|| git.join("info").join("exclude"))
}

/// The exclude file without the app's block: what the person wrote.
fn without_block(text: &str) -> String {
    let mut out = Vec::new();
    let mut inside = false;
    for line in text.lines() {
        match line {
            BEGIN => inside = true,
            END if inside => inside = false,
            _ if !inside => out.push(line),
            _ => {}
        }
    }
    let mut s = out.join("\n").trim_end().to_string();
    if !s.is_empty() {
        s.push('\n');
    }
    s
}

/// The person's own patterns: files to keep on this device besides pages (gitignore syntax).
pub fn user_patterns(root: &Path) -> String {
    exclude_file(root).and_then(|f| fs::read_to_string(f).ok()).map(|t| without_block(&t)).unwrap_or_default()
}

/// Replaces the person's own patterns, keeping the app's block.
pub fn set_user_patterns(root: &Path, patterns: &str) -> Result<(), String> {
    let file = exclude_file(root).ok_or("This workspace isn't a git repository yet")?;
    let current = fs::read_to_string(&file).unwrap_or_default();
    let block = current.find(BEGIN).map(|start| {
        let end = current[start..].find(END).map_or(current.len(), |e| start + e + END.len());
        current[start..end].to_string()
    });
    let mut next = without_block(patterns);
    if let Some(block) = block {
        if !next.is_empty() {
            next.push('\n');
        }
        next.push_str(&block);
        next.push('\n');
    }
    write_if_changed(&file, &next)
}

fn write_if_changed(file: &Path, text: &str) -> Result<(), String> {
    if fs::read_to_string(file).ok().as_deref() == Some(text) {
        return Ok(());
    }
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(file, text).map_err(|e| e.to_string())
}

/// Writes the list into `.git/info/exclude`, so git leaves those files alone. Returns the list.
pub fn write_exclude(root: &Path) -> Result<LocalOnly, String> {
    let local = scan(root);
    let Some(file) = exclude_file(root) else { return Ok(local) };
    let mut next = user_patterns(root);
    if !local.is_empty() {
        if !next.is_empty() {
            next.push('\n');
        }
        next.push_str(&format!("{BEGIN}\n{}\n{END}\n", local.patterns().join("\n")));
    }
    let had = fs::read_to_string(&file).unwrap_or_default();
    if next.is_empty() && !had.contains(BEGIN) {
        return Ok(local); // keep git's sample file as it is
    }
    write_if_changed(&file, &next)?;
    Ok(local)
}

/// Before files from other devices are written into the workspace: a page kept here that is in the
/// way of one coming in (the same path, or something under its sub-pages folder) moves aside, with
/// its sub-pages, to "Name (on this device)". `incoming` says whether the new files have a path.
/// Returns the pages that moved, by their new paths.
pub fn move_aside(root: &Path, incoming: &dyn Fn(&str) -> bool) -> Result<Vec<String>, String> {
    let local = scan(root);
    let mut moved = Vec::new();
    for r in &local.roots {
        let dir = children_dir(r);
        if !incoming(r) && !incoming(dir) {
            continue;
        }
        let (parent, name) = match dir.rsplit_once('/') {
            Some((p, n)) => (format!("{p}/"), n),
            None => (String::new(), dir),
        };
        let mut n = 1;
        let stem = loop {
            let candidate = if n == 1 { format!("{parent}{name} (on this device)") } else { format!("{parent}{name} (on this device {n})") };
            let taken = root.join(format!("{candidate}.md")).exists() || root.join(&candidate).exists() || incoming(&format!("{candidate}.md")) || incoming(&candidate);
            if !taken {
                break candidate;
            }
            n += 1;
        };
        fs::rename(root.join(r), root.join(format!("{stem}.md"))).map_err(|e| e.to_string())?;
        if root.join(dir).is_dir() {
            fs::rename(root.join(dir), root.join(&stem)).map_err(|e| e.to_string())?;
        }
        moved.push(format!("{stem}.md"));
    }
    if !moved.is_empty() {
        write_exclude(root)?;
    }
    Ok(moved)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (rel, text) in files {
            let p = dir.path().join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        }
        dir
    }

    #[test]
    fn pages_sub_pages_and_their_own_assets() {
        let dir = workspace(&[
            ("Diary.md", "---\nsync: false\nicon: .assets/lock-1.png\n---\nSee ![](.assets/passport-2.png) and ![](.assets/shared-3.png)\n"),
            ("Diary/Monday.md", "---\nsync: false\n---\nmonday"),
            ("Diary/Week 2/Tuesday.md", "tuesday"),
            ("Ideas.md", "![](.assets/shared-3.png)"),
            ("Notes [old].md", "---\nsync: no\n---\n"),
            (".assets/lock-1.png", ""),
            (".assets/passport-2.png", ""),
            (".assets/shared-3.png", ""),
        ]);
        let local = scan(dir.path());
        assert_eq!(local.roots, ["Diary.md", "Notes [old].md"]);
        assert_eq!(local.pages.iter().collect::<Vec<_>>(), ["Diary.md", "Diary/Monday.md", "Diary/Week 2/Tuesday.md", "Notes [old].md"]);
        assert_eq!(local.assets, [".assets/lock-1.png", ".assets/passport-2.png"]);
        assert!(local.contains("Diary/Week 2/photo.jpg"));
        assert!(!local.contains("Diary 2.md") && !local.contains("Ideas.md"));
        assert_eq!(
            local.patterns(),
            ["/Diary.md", "/Diary/", "/Notes \\[old\\].md", "/Notes \\[old\\]/", "/.assets/lock-1.png", "/.assets/passport-2.png"]
        );
    }

    #[test]
    fn the_exclude_file_keeps_the_persons_patterns() {
        let dir = workspace(&[("Diary.md", "---\nsync: false\n---\n"), (".git/info/exclude", "# git's sample\n*.secret\n")]);
        let file = dir.path().join(".git/info/exclude");
        write_exclude(dir.path()).unwrap();
        let text = fs::read_to_string(&file).unwrap();
        assert_eq!(text, format!("# git's sample\n*.secret\n\n{BEGIN}\n/Diary.md\n/Diary/\n{END}\n"));
        assert_eq!(user_patterns(dir.path()), "# git's sample\n*.secret\n");
        set_user_patterns(dir.path(), "*.key\n").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), format!("*.key\n\n{BEGIN}\n/Diary.md\n/Diary/\n{END}\n"));
        // Sharing the page again empties the block.
        fs::write(dir.path().join("Diary.md"), "diary").unwrap();
        write_exclude(dir.path()).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "*.key\n");
    }

    #[test]
    fn a_page_in_the_way_of_one_coming_in_moves_aside() {
        let dir = workspace(&[("Diary.md", "---\nsync: false\n---\nmine"), ("Diary/Monday.md", "monday"), (".git/info/exclude", "")]);
        let moved = move_aside(dir.path(), &|p| p == "Diary.md").unwrap();
        assert_eq!(moved, ["Diary (on this device).md"]);
        assert_eq!(fs::read_to_string(dir.path().join("Diary (on this device)/Monday.md")).unwrap(), "monday");
        assert!(!dir.path().join("Diary.md").exists());
        assert!(fs::read_to_string(dir.path().join(".git/info/exclude")).unwrap().contains("/Diary (on this device).md"));
        assert_eq!(move_aside(dir.path(), &|_| false).unwrap(), Vec::<String>::new());
    }

    #[test]
    fn asset_references() {
        let refs: Vec<_> = asset_refs("![a](.assets/a-1.png) cover: .assets/b.jpg, x.assets/no.png <img src=\".assets/c d.png\">").collect();
        assert_eq!(refs, [".assets/a-1.png", ".assets/b.jpg", ".assets/c"]);
    }
}
