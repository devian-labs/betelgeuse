//! Git through libgit2, for the phone apps: phones have no `git` program to shell out to (see
//! git.rs, which the desktop app uses with the person's own git config and credentials). Remotes
//! are reached over HTTPS with an access token.
//!
//! Syncing is three steps, so an app can keep the network out of its workspace lock: `fetch`
//! (network), `integrate` (commits local edits and merges what was fetched into the files) and
//! `push` (network). A page changed on both sides never fails the sync: the remote's version takes
//! the page's place and this device's version is kept beside it as "Page (conflicted copy)".

use crate::git::{Change, Commit, GitSettings, RepoStatus};
use git2::{
    build::CheckoutBuilder, AutotagOption, BranchType, Cred, Direction, FetchOptions, IndexAddOption, IndexEntry, Oid, PushOptions, RemoteCallbacks,
    Repository, Signature, StatusOptions,
};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, Once};
#[cfg(test)]
use std::path::PathBuf;

/// HTTPS credentials: a username (any name works for GitHub) and an access token as the password,
/// plus who to tell how a download or upload is going.
#[derive(Clone, Default)]
pub struct Auth {
    pub username: String,
    pub token: String,
    pub progress: Option<OnProgress>,
}

/// How far a transfer has got: objects `done` of `total`, and the bytes moved so far.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Progress {
    /// "download", "index" (unpacking what arrived) or "upload".
    pub phase: &'static str,
    pub done: usize,
    pub total: usize,
    pub bytes: usize,
}

pub type OnProgress = Arc<dyn Fn(Progress) + Send + Sync>;

/// What `integrate` did to the workspace.
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Integrated {
    /// Files in the workspace changed (pages from elsewhere arrived): the app should reload.
    pub updated: bool,
    /// Pages changed both here and elsewhere, kept as "(conflicted copy)" pages.
    pub conflicts: Vec<String>,
}

const FALLBACK_NAME: &str = "Betelgeuse";
const FALLBACK_EMAIL: &str = "betelgeuse@localhost";

fn err(e: git2::Error) -> String {
    e.message().to_string()
}

fn open(vault: &Path) -> Result<Repository, String> {
    Repository::open(vault).map_err(err)
}

/// HTTPS remotes only. An SSH address of the kind the desktop app may use
/// (`git@github.com:me/notes.git`) becomes its HTTPS form, and a GitHub page's address copied
/// from the browser becomes its repository's (see `tidy`).
pub fn https_url(url: &str) -> Result<String, String> {
    let url = url.trim();
    if url.starts_with("file://") {
        return Ok(url.to_string());
    }
    if url.starts_with("https://") {
        return Ok(tidy(url));
    }
    if let Some(rest) = url.strip_prefix("git@").or_else(|| url.strip_prefix("ssh://git@")) {
        if let Some((host, path)) = rest.split_once(':').or_else(|| rest.split_once('/')) {
            return Ok(tidy(&format!("https://{host}/{}", path.trim_start_matches('/'))));
        }
    }
    Err("Use the repository's https:// address".into())
}

/// A `?query`, `#anchor` and trailing slash go. On GitHub, so does whatever page of the repository
/// was open (`/tree/main`, `/blob/main/notes.md`): git asks for `/owner/name/tree/main/info/refs`
/// otherwise, which GitHub answers with a 404.
fn tidy(url: &str) -> String {
    let url = url.split(['?', '#']).next().unwrap_or(url).trim_end_matches('/');
    let rest = &url["https://".len()..];
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    if host.eq_ignore_ascii_case("github.com") || host.eq_ignore_ascii_case("www.github.com") {
        let mut parts = path.split('/').filter(|p| !p.is_empty());
        if let (Some(owner), Some(name)) = (parts.next(), parts.next()) {
            return format!("https://github.com/{owner}/{}.git", name.trim_end_matches(".git"));
        }
    }
    url.to_string()
}

/// libgit2's error from talking to the remote, with the HTTP statuses a host answers a token it
/// won't take with put in words. GitHub answers a token that can't see a private repository
/// "not found", as it does for one that doesn't exist (and 401 only when there's no token).
fn remote_err(e: git2::Error) -> String {
    let message = e.message();
    let lower = message.to_ascii_lowercase();
    if lower.contains("status code: 404") {
        return "The repository wasn't found with this access token. Check the address, and that the token was given this repository (a token that can't reach a private repository gets \"not found\")".into();
    }
    if lower.contains("status code: 403") {
        return "The repository turned the access token away: give the token read and write access to the repository's contents".into();
    }
    if lower.contains("status code: 401") {
        return "The repository didn't accept the access token: it may have expired or been revoked".into();
    }
    message.to_string()
}

/// libgit2 otherwise waits forever on a connection that stops sending, leaving a sync spinning.
fn limit_stalls() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| unsafe {
        let _ = git2::opts::set_server_connect_timeout_in_milliseconds(20_000);
        let _ = git2::opts::set_server_timeout_in_milliseconds(60_000);
    });
}

/// Calls `report` only when the percentage or the megabytes moved change, not per object.
fn throttled(report: OnProgress) -> impl FnMut(Progress) {
    let mut last = None;
    move |p: Progress| {
        let step = (p.phase, (p.done * 100).checked_div(p.total).unwrap_or(0), p.bytes >> 20);
        if last != Some(step) {
            last = Some(step);
            report(p);
        }
    }
}

fn callbacks(auth: &Auth) -> RemoteCallbacks<'_> {
    limit_stalls();
    let mut cb = RemoteCallbacks::new();
    if let Some(report) = &auth.progress {
        let mut send = throttled(report.clone());
        cb.transfer_progress(move |s| {
            let downloading = s.received_objects() < s.total_objects();
            send(Progress {
                phase: if downloading { "download" } else { "index" },
                done: if downloading { s.received_objects() } else { s.indexed_deltas() },
                total: if downloading { s.total_objects() } else { s.total_deltas() },
                bytes: s.received_bytes(),
            });
            true
        });
        let mut send = throttled(report.clone());
        cb.push_transfer_progress(move |done, total, bytes| send(Progress { phase: "upload", done, total, bytes }));
    }
    let mut tries = 0;
    cb.credentials(move |_url, _user, _allowed| {
        // libgit2 asks again after a rejected token; stop rather than loop.
        tries += 1;
        if tries > 1 {
            return Err(git2::Error::from_str("The repository didn't accept the access token"));
        }
        let user = if auth.username.trim().is_empty() { "git" } else { auth.username.trim() };
        Cred::userpass_plaintext(user, auth.token.trim())
    });
    cb
}

fn signature(repo: &Repository) -> Result<Signature<'static>, String> {
    repo.signature().or_else(|_| Signature::now(FALLBACK_NAME, FALLBACK_EMAIL)).map_err(err)
}

fn branch_name(repo: &Repository) -> String {
    match repo.head() {
        Ok(head) => head.shorthand().unwrap_or("main").to_string(),
        // No commits yet: HEAD still names the branch the first commit will start.
        Err(_) => repo
            .find_reference("HEAD")
            .ok()
            .and_then(|r| r.symbolic_target().ok().flatten().map(|t| t.trim_start_matches("refs/heads/").to_string()))
            .unwrap_or_else(|| "main".into()),
    }
}

/// Makes the workspace a repository (branch `main`, the usual .gitignore) if it isn't one yet.
pub fn ensure_repo(vault: &Path) -> Result<(), String> {
    let fresh = Repository::open(vault).is_err();
    if fresh {
        let mut opts = git2::RepositoryInitOptions::new();
        opts.initial_head("main");
        Repository::init_opts(vault, &opts).map_err(err)?;
    }
    crate::git::ensure_ignored(vault, crate::git::IGNORED)?;
    if fresh {
        commit_all(vault, "Initialize Betelgeuse workspace")?;
    }
    Ok(())
}

/// Writes the index (as `git status` does) with the timestamps of files it found unchanged, so the
/// next status compares timestamps rather than reading every such file: hold the workspace's lock.
pub fn status(vault: &Path) -> Result<RepoStatus, String> {
    status_with(vault, true)
}

/// `status` without writing the index, for when the workspace's lock is taken: slower, as it reads
/// again every file whose timestamp the index doesn't have.
pub fn status_unsaved(vault: &Path) -> Result<RepoStatus, String> {
    status_with(vault, false)
}

fn status_with(vault: &Path, save: bool) -> Result<RepoStatus, String> {
    let repo = open(vault)?;
    let mut opts = StatusOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true).renames_head_to_index(true).update_index(save);
    let changes = repo
        .statuses(Some(&mut opts))
        .map_err(err)?
        .iter()
        .filter_map(|e| {
            let s = e.status();
            let status = if s.is_wt_new() || s.is_index_new() {
                "added"
            } else if s.is_wt_deleted() || s.is_index_deleted() {
                "deleted"
            } else if s.is_wt_renamed() || s.is_index_renamed() {
                "renamed"
            } else if s.is_ignored() {
                return None;
            } else {
                "modified"
            };
            Some(Change { path: e.path().ok()?.to_string(), status: status.into() })
        })
        .collect();
    let has_remote = repo.find_remote("origin").is_ok();
    Ok(RepoStatus { branch: branch_name(&repo), changes, has_remote })
}

/// `git::keep_local` for libgit2: lists the pages kept on this device (`sync: false`, see
/// `local_only`) in `.git/info/exclude` and takes any that were committed before out of the index.
pub fn keep_local(vault: &Path) -> Result<crate::local_only::LocalOnly, String> {
    let local = crate::local_only::write_exclude(vault)?;
    let repo = open(vault)?;
    let mut index = repo.index().map_err(err)?;
    let gone: Vec<String> = index.iter().map(|e| String::from_utf8_lossy(&e.path).into_owned()).filter(|p| local.contains(p)).collect();
    if !gone.is_empty() {
        for p in &gone {
            index.remove_path(Path::new(p)).map_err(err)?;
        }
        index.write().map_err(err)?;
    }
    Ok(local)
}

/// A path as a pathspec that matches just it (libgit2 reads `*?[` in pathspecs as wildcards).
fn literal(path: &str) -> String {
    path.chars().fold(String::with_capacity(path.len()), |mut s, c| {
        if "\\*?[".contains(c) {
            s.push('\\');
        }
        s.push(c);
        s
    })
}

/// Stages everything and commits. Returns `None` when there was nothing to commit.
pub fn commit_all(vault: &Path, message: &str) -> Result<Option<String>, String> {
    keep_local(vault)?;
    let repo = open(vault)?;
    let mut index = repo.index().map_err(err)?;
    index.add_all(["*"], IndexAddOption::DEFAULT, None).map_err(err)?;
    index.update_all(["*"], None).map_err(err)?; // picks up deleted files
    index.write().map_err(err)?;
    let tree_id = index.write_tree().map_err(err)?;
    let parent = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
    if parent.as_ref().is_some_and(|p| p.tree_id() == tree_id) {
        return Ok(None);
    }
    let tree = repo.find_tree(tree_id).map_err(err)?;
    let sig = signature(&repo)?;
    let parents: Vec<&git2::Commit> = parent.iter().collect();
    let id = repo.commit(Some("HEAD"), &sig, &sig, message, &tree, &parents).map_err(err)?;
    Ok(Some(short(id)))
}

fn short(id: Oid) -> String {
    id.to_string()[..7].to_string()
}

/// Commits whatever changed, with a message naming the pages. Returns `None` when nothing had.
pub fn commit_changes(vault: &Path) -> Result<Option<String>, String> {
    keep_local(vault)?; // first, so the changes are the ones that will be committed
    let changes = status(vault)?.changes;
    match crate::git::summarize(vault, &changes) {
        Some(message) => commit_all(vault, &message),
        None => Ok(None),
    }
}

pub fn log(vault: &Path, path: Option<&str>, limit: usize) -> Result<Vec<Commit>, String> {
    let repo = open(vault)?;
    let mut walk = repo.revwalk().map_err(err)?;
    if walk.push_head().is_err() {
        return Ok(vec![]); // no commits yet
    }
    let mut out = vec![];
    for id in walk {
        let commit = repo.find_commit(id.map_err(err)?).map_err(err)?;
        if let Some(p) = path {
            // Only commits that changed this page.
            let blob = |c: &git2::Commit| c.tree().ok().and_then(|t| t.get_path(Path::new(p)).ok()).map(|e| e.id());
            let now = blob(&commit);
            let before = commit.parent(0).ok().and_then(|parent| blob(&parent));
            if now.is_none() || now == before {
                continue;
            }
        }
        out.push(Commit {
            hash: commit.id().to_string(),
            short: short(commit.id()),
            author: commit.author().name().unwrap_or("").to_string(),
            timestamp: commit.time().seconds(),
            subject: commit.summary().ok().flatten().unwrap_or("").to_string(),
        });
        if out.len() >= limit {
            break;
        }
    }
    Ok(out)
}

/// Commits just `paths` (files, or folders whose files moved or went), as `author`, leaving any
/// other change in the workspace for later. Returns the short hash, or `None` when they hold no
/// change. Retries for a moment while someone else (the app) holds the index lock.
pub fn commit_paths(vault: &Path, paths: &[String], message: &str, author: (&str, &str)) -> Result<Option<String>, String> {
    let mut attempt = 0;
    loop {
        match commit_paths_once(vault, paths, message, author) {
            Err(e) if attempt < 4 && e.contains("lock") => {
                attempt += 1;
                std::thread::sleep(std::time::Duration::from_millis(250 * attempt));
            }
            other => return other,
        }
    }
}

fn commit_paths_once(vault: &Path, paths: &[String], message: &str, (name, email): (&str, &str)) -> Result<Option<String>, String> {
    let specs: Vec<String> = paths.iter().filter(|p| !p.is_empty()).map(|p| literal(p)).collect();
    if specs.is_empty() {
        return Ok(None);
    }
    keep_local(vault)?;
    let repo = open(vault)?;
    let mut index = repo.index().map_err(err)?;
    index.add_all(specs.iter(), IndexAddOption::DEFAULT, None).map_err(err)?;
    index.update_all(specs.iter(), None).map_err(err)?; // files that left
    index.write().map_err(err)?;
    let tree_id = index.write_tree().map_err(err)?;
    let parent = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
    if parent.as_ref().is_some_and(|p| p.tree_id() == tree_id) {
        return Ok(None);
    }
    let tree = repo.find_tree(tree_id).map_err(err)?;
    let author = Signature::now(name, email).map_err(err)?;
    let committer = signature(&repo)?;
    let parents: Vec<&git2::Commit> = parent.iter().collect();
    let id = repo.commit(Some("HEAD"), &author, &committer, message, &tree, &parents).map_err(err)?;
    Ok(Some(short(id)))
}

/// A commit that changed a page, with the page's path in that commit (it may have been renamed
/// since).
#[derive(Serialize, Debug, Clone)]
pub struct PageCommit {
    pub hash: String,
    pub short: String,
    pub author: String,
    /// Unix seconds and the author's UTC offset in minutes.
    pub time: i64,
    pub offset_minutes: i32,
    pub subject: String,
    pub path: String,
}

/// The commits that changed the page at `path`, newest first, following it back through renames
/// (as `git log --follow`). Works for a page that no longer exists too.
pub fn history(vault: &Path, path: &str, limit: usize) -> Result<Vec<PageCommit>, String> {
    let repo = open(vault)?;
    let mut walk = repo.revwalk().map_err(err)?;
    walk.set_sorting(git2::Sort::TOPOLOGICAL | git2::Sort::TIME).map_err(err)?;
    if walk.push_head().is_err() {
        return Ok(vec![]);
    }
    let mut current = path.to_string();
    let mut out = vec![];
    for id in walk {
        let commit = repo.find_commit(id.map_err(err)?).map_err(err)?;
        let blob = |c: &git2::Commit, p: &str| c.tree().ok().and_then(|t| t.get_path(Path::new(p)).ok()).map(|e| e.id());
        let parent = commit.parent(0).ok();
        let now = blob(&commit, &current);
        let before = parent.as_ref().and_then(|p| blob(p, &current));
        if now.is_none() && before.is_none() || now == before {
            continue;
        }
        let at = current.clone();
        if now.is_some() && before.is_none() {
            // Added here: maybe renamed from another path, which earlier commits know it by.
            if let Some(from) = parent.as_ref().and_then(|p| renamed_from(&repo, p, &commit, &current)) {
                current = from;
            }
        }
        let author = commit.author();
        out.push(PageCommit {
            hash: commit.id().to_string(),
            short: short(commit.id()),
            author: author.name().unwrap_or("").to_string(),
            time: author.when().seconds(),
            offset_minutes: author.when().offset_minutes(),
            subject: commit.summary().ok().flatten().unwrap_or("").to_string(),
            path: at,
        });
        if out.len() >= limit {
            break;
        }
    }
    Ok(out)
}

/// The path `path` had in `parent`, when `commit` renamed it.
fn renamed_from(repo: &Repository, parent: &git2::Commit, commit: &git2::Commit, path: &str) -> Option<String> {
    let mut diff = repo.diff_tree_to_tree(parent.tree().ok().as_ref(), commit.tree().ok().as_ref(), None).ok()?;
    diff.find_similar(Some(git2::DiffFindOptions::new().renames(true))).ok()?;
    diff.deltas().find_map(|d| {
        let renamed = d.status() == git2::Delta::Renamed && d.new_file().path() == Some(Path::new(path));
        renamed.then(|| d.old_file().path().map(|p| p.to_string_lossy().replace('\\', "/"))).flatten()
    })
}

/// A page's content at an earlier commit.
pub fn show(vault: &Path, rev: &str, path: &str) -> Result<String, String> {
    let repo = open(vault)?;
    let commit = repo.revparse_single(rev).and_then(|o| o.peel_to_commit()).map_err(err)?;
    let entry = commit.tree().map_err(err)?.get_path(Path::new(path)).map_err(err)?;
    let blob = repo.find_blob(entry.id()).map_err(err)?;
    Ok(String::from_utf8_lossy(blob.content()).into_owned())
}

pub fn settings(vault: &Path) -> Result<GitSettings, String> {
    let repo = open(vault)?;
    let config = repo.config().map_err(err)?;
    let value = |key: &str| config.get_string(key).ok().filter(|s| !s.is_empty());
    let commits = repo.revwalk().ok().map(|mut w| if w.push_head().is_ok() { w.count() } else { 0 }).unwrap_or(0);
    Ok(GitSettings {
        branch: branch_name(&repo),
        remote_url: repo.find_remote("origin").ok().and_then(|r| r.url().ok().map(str::to_string)),
        user_name: value("user.name"),
        user_email: value("user.email"),
        commits,
    })
}

/// Sets the commit identity for this workspace.
pub fn set_identity(vault: &Path, name: &str, email: &str) -> Result<(), String> {
    let mut config = open(vault)?.config().map_err(err)?;
    for (key, value) in [("user.name", name.trim()), ("user.email", email.trim())] {
        if value.is_empty() {
            let _ = config.remove(key);
        } else {
            config.set_str(key, value).map_err(err)?;
        }
    }
    Ok(())
}

/// Stops syncing: forgets the remote (the history stays).
pub fn disconnect(vault: &Path) -> Result<(), String> {
    let repo = open(vault)?;
    if repo.find_remote("origin").is_ok() {
        repo.remote_delete("origin").map_err(err)?;
    }
    Ok(())
}

/// The branch the remote's HEAD points at, or `None` for an empty repository.
fn remote_default_branch(repo: &Repository, auth: &Auth) -> Result<Option<String>, String> {
    let mut remote = repo.find_remote("origin").map_err(err)?;
    let conn = remote.connect_auth(Direction::Fetch, Some(callbacks(auth)), None).map_err(remote_err)?;
    let heads: Vec<String> = conn.list().map_err(err)?.iter().map(|h| h.name().to_string()).collect();
    let default = conn.default_branch().ok().and_then(|b| b.as_str().ok().map(str::to_string));
    let branch = default
        .or_else(|| heads.iter().find(|h| h.as_str() == "refs/heads/main" || h.as_str() == "refs/heads/master").cloned())
        .or_else(|| heads.iter().find(|h| h.starts_with("refs/heads/")).cloned());
    Ok(branch.map(|b| b.trim_start_matches("refs/heads/").to_string()))
}

/// Downloads what's new on the remote.
pub fn fetch(vault: &Path, auth: &Auth) -> Result<(), String> {
    let repo = open(vault)?;
    let mut remote = repo.find_remote("origin").map_err(|_| "Sync isn't set up".to_string())?;
    let mut opts = FetchOptions::new();
    opts.remote_callbacks(callbacks(auth)).download_tags(AutotagOption::None);
    remote.fetch(&[] as &[&str], Some(&mut opts), None).map_err(remote_err)
}

/// Commits local edits, then brings in what `fetch` downloaded: a fast-forward, or a merge commit
/// when both sides changed. Call it with the workspace locked against writes.
pub fn integrate(vault: &Path) -> Result<Integrated, String> {
    commit_changes(vault)?;
    let repo = open(vault)?;
    let branch = branch_name(&repo);
    let Ok(theirs_ref) = repo.find_reference(&format!("refs/remotes/origin/{branch}")) else {
        return Ok(Integrated::default()); // nothing on the remote yet
    };
    let theirs = theirs_ref.peel_to_commit().map_err(err)?;
    let ours = repo.head().map_err(err)?.peel_to_commit().map_err(err)?;
    let annotated = repo.find_annotated_commit(theirs.id()).map_err(err)?;
    let (analysis, _) = repo.merge_analysis(&[&annotated]).map_err(err)?;

    if analysis.is_up_to_date() {
        return Ok(Integrated::default());
    }
    if analysis.is_fast_forward() {
        repo.find_reference(&format!("refs/heads/{branch}"))
            .and_then(|mut r| r.set_target(theirs.id(), "Sync: fast-forward"))
            .map_err(err)?;
        // Everything local was just committed, so forcing only ever writes the remote's changes,
        // once pages kept on this device are out of their way.
        let tree = theirs.tree().map_err(err)?;
        crate::local_only::move_aside(vault, &|p| tree.get_path(Path::new(p)).is_ok())?;
        repo.checkout_head(Some(CheckoutBuilder::new().force())).map_err(err)?;
        return Ok(Integrated { updated: true, conflicts: vec![] });
    }

    let mut index = repo.merge_commits(&ours, &theirs, None).map_err(err)?;
    let conflicts = resolve_conflicts(&mut index)?;
    let tree = repo.find_tree(index.write_tree_to(&repo).map_err(err)?).map_err(err)?;
    let sig = signature(&repo)?;
    let message = if conflicts.is_empty() { "Merge changes from other devices".to_string() } else { format!("Merge changes from other devices ({} conflicted)", conflicts.len()) };
    repo.commit(Some("HEAD"), &sig, &sig, &message, &tree, &[&ours, &theirs]).map_err(err)?;
    crate::local_only::move_aside(vault, &|p| tree.get_path(Path::new(p)).is_ok())?;
    repo.checkout_head(Some(CheckoutBuilder::new().force())).map_err(err)?;
    Ok(Integrated { updated: true, conflicts })
}

/// Settles every conflict in a merge index: the remote's version keeps the path, this device's
/// version goes beside it as "(conflicted copy)". A page deleted on one side and edited on the
/// other is kept, edited. Returns the paths that got a conflicted copy.
fn resolve_conflicts(index: &mut git2::Index) -> Result<Vec<String>, String> {
    if !index.has_conflicts() {
        return Ok(vec![]);
    }
    let found: Vec<git2::IndexConflict> = index.conflicts().map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
    let mut taken: Vec<String> = index.iter().map(|e| String::from_utf8_lossy(&e.path).into_owned()).collect();
    let mut copies = vec![];
    for c in found {
        let path_of = |e: &IndexEntry| String::from_utf8_lossy(&e.path).into_owned();
        let Some(path) = c.our.as_ref().or(c.their.as_ref()).or(c.ancestor.as_ref()).map(path_of) else { continue };
        index.conflict_remove(Path::new(&path)).map_err(err)?;
        let stage0 = |mut e: IndexEntry, path: &str| {
            e.flags &= !0x3000; // the conflict stage bits
            e.flags = (e.flags & !0x0fff) | (path.len().min(0x0fff) as u16);
            e.path = path.as_bytes().to_vec();
            e
        };
        match (c.our, c.their) {
            (Some(ours), Some(theirs)) => {
                let differ = ours.id != theirs.id;
                index.add(&stage0(theirs, &path)).map_err(err)?;
                if differ {
                    let copy = conflicted_copy_path(&path, &taken);
                    taken.push(copy.clone());
                    index.add(&stage0(ours, &copy)).map_err(err)?;
                    copies.push(path);
                }
            }
            (Some(only), None) | (None, Some(only)) => index.add(&stage0(only, &path)).map_err(err)?,
            (None, None) => {}
        }
    }
    Ok(copies)
}

/// `Notes/Plan.md` → `Notes/Plan (conflicted copy).md`, numbered if that's taken too.
fn conflicted_copy_path(path: &str, taken: &[String]) -> String {
    let (stem, ext) = match path.rfind('.') {
        Some(dot) if dot > path.rfind('/').map_or(0, |s| s + 1) => (&path[..dot], &path[dot..]),
        _ => (path, ""),
    };
    let mut n = 1;
    loop {
        let candidate = if n == 1 { format!("{stem} (conflicted copy){ext}") } else { format!("{stem} (conflicted copy {n}){ext}") };
        if !taken.contains(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

/// Uploads this branch. A rejected push (the remote moved on meanwhile) is an error; the next
/// sync merges and pushes again.
pub fn push(vault: &Path, auth: &Auth) -> Result<(), String> {
    let repo = open(vault)?;
    let branch = branch_name(&repo);
    let mut remote = repo.find_remote("origin").map_err(|_| "Sync isn't set up".to_string())?;
    let mut rejected: Option<String> = None;
    {
        let mut cb = callbacks(auth);
        cb.push_update_reference(|_, status| {
            if let Some(s) = status {
                rejected = Some(s.to_string());
            }
            Ok(())
        });
        let mut opts = PushOptions::new();
        opts.remote_callbacks(cb);
        let spec = format!("refs/heads/{branch}:refs/heads/{branch}");
        remote.push(&[spec.as_str()], Some(&mut opts)).map_err(remote_err)?;
    }
    if let Some(reason) = rejected {
        return Err(format!("The remote didn't take the changes ({reason}); sync again"));
    }
    // Remember where the remote is now, so status and the next merge know.
    if let Ok(head) = repo.head().and_then(|h| h.peel_to_commit()) {
        let _ = repo.reference(&format!("refs/remotes/origin/{branch}"), head.id(), true, "Sync: pushed");
    }
    Ok(())
}

/// Connects the workspace to a remote repository for the first time. An empty remote gets this
/// workspace's pages. Otherwise the workspace becomes the remote's, and any page written on this
/// device first is kept: added where the remote has nothing at that path, or beside the remote's
/// page as "(from this device)" when both have one. `keep` decides which local files count as
/// pages worth keeping (an app can leave out its untouched welcome pages).
pub fn connect(vault: &Path, url: &str, auth: &Auth, keep: &dyn Fn(&str, &[u8]) -> bool) -> Result<String, String> {
    let url = https_url(url)?;
    ensure_repo(vault)?;
    let repo = open(vault)?;
    if repo.find_remote("origin").is_ok() {
        repo.remote_set_url("origin", &url).map_err(err)?;
    } else {
        repo.remote("origin", &url).map_err(err)?;
    }

    let Some(branch) = remote_default_branch(&repo, auth)? else {
        // An empty repository: this workspace becomes its first content.
        commit_changes(vault)?;
        push(vault, auth)?;
        return Ok("Connected · this phone's pages are now in the repository".into());
    };

    fetch(vault, auth)?;
    let theirs = repo
        .find_reference(&format!("refs/remotes/origin/{branch}"))
        .and_then(|r| r.peel_to_commit())
        .map_err(err)?;

    // What this device has, to put back once the workspace holds the remote's pages.
    let mine: BTreeMap<String, Vec<u8>> = workspace_files(vault)
        .into_iter()
        .filter_map(|rel| std::fs::read(vault.join(&rel)).ok().map(|bytes| (rel, bytes)))
        .filter(|(rel, bytes)| rel != ".gitignore" && keep(rel, bytes))
        .collect();

    // Become the remote's branch, files and all (the Trash and .git stay as they are).
    for rel in workspace_files(vault) {
        let _ = std::fs::remove_file(vault.join(&rel));
    }
    let local = repo.find_branch(&branch, BranchType::Local);
    match local {
        Ok(mut b) => {
            b.get_mut().set_target(theirs.id(), "Sync: adopt remote").map_err(err)?;
        }
        Err(_) => {
            repo.branch(&branch, &theirs, true).map_err(err)?;
        }
    }
    repo.set_head(&format!("refs/heads/{branch}")).map_err(err)?;
    repo.checkout_head(Some(CheckoutBuilder::new().force().remove_untracked(true))).map_err(err)?;
    // The branch this workspace started on (e.g. `main` when the remote uses `master`) is history now.
    for b in repo.branches(Some(BranchType::Local)).map_err(err)?.flatten() {
        let (mut b, _) = b;
        if b.name().ok().flatten() != Some(branch.as_str()) {
            let _ = b.delete();
        }
    }
    let mut cfg = repo.config().map_err(err)?;
    let _ = cfg.set_str(&format!("branch.{branch}.remote"), "origin");
    let _ = cfg.set_str(&format!("branch.{branch}.merge"), &format!("refs/heads/{branch}"));

    let mut kept = 0;
    for (rel, bytes) in mine {
        let target = vault.join(&rel);
        let dest = match std::fs::read(&target) {
            Err(_) => target,
            Ok(theirs) if theirs == bytes => continue,
            Ok(_) => vault.join(from_device_path(vault, &rel)),
        };
        if let Some(dir) = dest.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&dest, &bytes).map_err(|e| e.to_string())?;
        kept += 1;
    }
    crate::git::ensure_ignored(vault, crate::git::IGNORED)?;
    if commit_all(vault, "Add pages from this phone")?.is_some() {
        push(vault, auth)?;
    }
    Ok(match kept {
        0 => "Connected · your pages are on this phone".into(),
        1 => "Connected · 1 page from this phone was added".into(),
        n => format!("Connected · {n} pages from this phone were added"),
    })
}

fn from_device_path(vault: &Path, rel: &str) -> String {
    let (stem, ext) = rel.rsplit_once('.').map(|(s, e)| (s.to_string(), format!(".{e}"))).unwrap_or((rel.to_string(), String::new()));
    let mut n = 1;
    loop {
        let candidate = if n == 1 { format!("{stem} (from this phone){ext}") } else { format!("{stem} (from this phone {n}){ext}") };
        if !vault.join(&candidate).exists() {
            return candidate;
        }
        n += 1;
    }
}

/// Every file in the workspace (relative paths), apart from `.git` and the Trash.
fn workspace_files(vault: &Path) -> Vec<String> {
    walkdir::WalkDir::new(vault)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            e.depth() == 0 || !(name == ".git" || name == ".trash")
        })
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .map(|e| crate::vault::rel_string(vault, e.path()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bg-gitlib-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn bare(name: &str) -> (PathBuf, String) {
        let dir = temp(name);
        Repository::init_bare(&dir).unwrap();
        let url = format!("file://{}", dir.display());
        (dir, url)
    }

    const AUTH: fn() -> Auth = Auth::default;

    fn sync(vault: &Path) -> Integrated {
        fetch(vault, &AUTH()).unwrap();
        let done = integrate(vault).unwrap();
        push(vault, &AUTH()).unwrap();
        done
    }

    #[test]
    fn commits_only_the_given_paths_and_follows_renames() {
        let vault = temp("paths");
        ensure_repo(&vault).unwrap();
        std::fs::create_dir_all(vault.join("A")).unwrap();
        std::fs::write(vault.join("A/Plan.md"), "first draft of the plan\n").unwrap();
        std::fs::write(vault.join("Other.md"), "not mine\n").unwrap();
        let agent = ("bot via Betelgeuse MCP", "mcp@betelgeuse.local");
        assert!(commit_paths(&vault, &["A/Plan.md".into()], "mcp: create", agent).unwrap().is_some());
        // The other page is left for the app to commit.
        assert_eq!(status(&vault).unwrap().changes.iter().map(|c| c.path.as_str()).collect::<Vec<_>>(), ["Other.md"]);
        // Nothing changed: no commit.
        assert_eq!(commit_paths(&vault, &["A/Plan.md".into()], "mcp: again", agent).unwrap(), None);

        std::fs::rename(vault.join("A"), vault.join("B")).unwrap();
        std::fs::rename(vault.join("B/Plan.md"), vault.join("B/Roadmap.md")).unwrap();
        commit_paths(&vault, &["A/Plan.md".into(), "B/Roadmap.md".into(), "A".into(), "B".into()], "mcp: rename", agent).unwrap();
        let log = history(&vault, "B/Roadmap.md", 10).unwrap();
        assert_eq!(log.iter().map(|c| (c.subject.as_str(), c.path.as_str())).collect::<Vec<_>>(), [("mcp: rename", "B/Roadmap.md"), ("mcp: create", "A/Plan.md")]);
        assert_eq!(log[0].author, "bot via Betelgeuse MCP");
        assert_eq!(show(&vault, &log[1].hash, &log[1].path).unwrap(), "first draft of the plan\n");
        assert_eq!(status(&vault).unwrap().changes.len(), 1, "only Other.md is left");
    }

    #[test]
    fn pages_kept_on_a_device_leave_the_repository_and_survive_syncs() {
        let (_remote, url) = bare("local-remote");
        let a = temp("local-a");
        std::fs::create_dir_all(a.join("Diary")).unwrap();
        std::fs::write(a.join("Diary.md"), "dear diary\n").unwrap();
        std::fs::write(a.join("Diary/Monday.md"), "monday\n").unwrap();
        std::fs::write(a.join("Ideas.md"), "ideas\n").unwrap();
        connect(&a, &url, &AUTH(), &|_, _| true).unwrap();
        let b = temp("local-b");
        connect(&b, &url, &AUTH(), &|_, _| true).unwrap();
        assert!(b.join("Diary/Monday.md").exists());

        // Device A keeps the diary to itself; B edits it before hearing of that.
        std::fs::write(a.join("Diary.md"), "---\nsync: false\n---\ndear diary, a secret\n").unwrap();
        assert!(commit_changes(&a).unwrap().is_some());
        let committed = |v: &Path, p: &str| open(v).unwrap().head().unwrap().peel_to_tree().unwrap().get_path(Path::new(p)).is_ok();
        assert!(!committed(&a, "Diary.md") && !committed(&a, "Diary/Monday.md"));
        assert_eq!(std::fs::read_to_string(a.join("Diary.md")).unwrap(), "---\nsync: false\n---\ndear diary, a secret\n");
        assert!(status(&a).unwrap().changes.is_empty(), "kept pages aren't changes");
        let subject = open(&a).unwrap().head().unwrap().peel_to_commit().unwrap().message().unwrap_or("").to_string();
        assert!(!subject.contains("Diary"), "{subject}");
        std::fs::write(b.join("Diary.md"), "b wrote this\n").unwrap();
        sync(&a);
        sync(&b); // B's edit beats A's removal, so the diary is back in the repository
        assert_eq!(std::fs::read_to_string(b.join("Diary.md")).unwrap(), "b wrote this\n");
        assert!(!b.join("Diary/Monday.md").exists(), "the sub-page left with A's removal");

        // A syncs again: its own diary steps aside instead of being overwritten.
        sync(&a);
        assert_eq!(std::fs::read_to_string(a.join("Diary.md")).unwrap(), "b wrote this\n");
        assert_eq!(std::fs::read_to_string(a.join("Diary (on this device).md")).unwrap(), "---\nsync: false\n---\ndear diary, a secret\n");
        assert_eq!(std::fs::read_to_string(a.join("Diary (on this device)/Monday.md")).unwrap(), "monday\n");
        assert!(!committed(&a, "Diary (on this device).md"));
        assert!(status(&a).unwrap().changes.is_empty());

        // An agent's commit of a kept page commits nothing of it.
        std::fs::write(a.join("Diary (on this device).md"), "---\nsync: false\n---\nmore\n").unwrap();
        let agent = ("bot via Betelgeuse MCP", "mcp@betelgeuse.local");
        assert_eq!(commit_paths(&a, &["Diary (on this device).md".into()], "mcp: update", agent).unwrap(), None);

        // Sharing it again puts it back.
        std::fs::write(a.join("Diary (on this device).md"), "shared now\n").unwrap();
        commit_changes(&a).unwrap();
        assert!(committed(&a, "Diary (on this device)/Monday.md"));
    }

    #[test]
    fn https_urls() {
        assert_eq!(https_url("git@github.com:me/notes.git").unwrap(), "https://github.com/me/notes.git");
        assert_eq!(https_url("ssh://git@gitlab.com/me/notes.git").unwrap(), "https://gitlab.com/me/notes.git");
        assert_eq!(https_url(" https://github.com/me/notes ").unwrap(), "https://github.com/me/notes.git");
        assert!(https_url("notes").is_err());
        // A GitHub page copied from the browser is its repository.
        for page in ["https://github.com/me/notes/", "https://www.github.com/me/notes", "https://github.com/me/notes/tree/main", "https://github.com/me/notes/blob/main/a.md#L3", "https://github.com/me/notes?tab=readme", "https://github.com/me/notes.git/"] {
            assert_eq!(https_url(page).unwrap(), "https://github.com/me/notes.git", "{page}");
        }
        // Other hosts keep their path (GitLab groups nest), less a trailing slash.
        assert_eq!(https_url("https://gitlab.com/team/sub/notes/").unwrap(), "https://gitlab.com/team/sub/notes");
        assert_eq!(https_url("file:///tmp/notes").unwrap(), "file:///tmp/notes");
    }

    #[test]
    fn connects_syncs_and_keeps_both_sides_of_a_conflict() {
        let (_remote, url) = bare("remote");

        // A phone connects to an empty repository: its pages go up.
        let a = temp("a");
        std::fs::write(a.join("Plan.md"), "from a\n").unwrap();
        connect(&a, &url, &AUTH(), &|_, _| true).unwrap();

        // A second phone with a page of its own, and an untouched page it shouldn't keep.
        let b = temp("b");
        std::fs::write(b.join("Ideas.md"), "from b\n").unwrap();
        std::fs::write(b.join("Plan.md"), "b's own plan\n").unwrap();
        std::fs::write(b.join("Welcome.md"), "seed\n").unwrap();
        let msg = connect(&b, &url, &AUTH(), &|rel, _| rel != "Welcome.md").unwrap();
        assert!(msg.contains("2 pages"), "{msg}");
        assert_eq!(std::fs::read_to_string(b.join("Plan.md")).unwrap(), "from a\n");
        assert_eq!(std::fs::read_to_string(b.join("Plan (from this phone).md")).unwrap(), "b's own plan\n");
        assert!(b.join("Ideas.md").exists() && !b.join("Welcome.md").exists());

        // A fast-forward brings b's pages to a.
        let got = sync(&a);
        assert_eq!(got, Integrated { updated: true, conflicts: vec![] });
        assert!(a.join("Ideas.md").exists());

        // Both edit the same page: the remote's version wins the path, the other is kept beside it.
        std::fs::write(a.join("Plan.md"), "a edits\n").unwrap();
        assert_eq!(sync(&a), Integrated::default());
        std::fs::write(b.join("Plan.md"), "b edits\n").unwrap();
        std::fs::write(b.join("New.md"), "new on b\n").unwrap();
        let got = sync(&b);
        assert_eq!(got.conflicts, vec!["Plan.md".to_string()]);
        assert_eq!(std::fs::read_to_string(b.join("Plan.md")).unwrap(), "a edits\n");
        assert_eq!(std::fs::read_to_string(b.join("Plan (conflicted copy).md")).unwrap(), "b edits\n");
        assert!(status(&b).unwrap().changes.is_empty());

        // And a gets all of it.
        sync(&a);
        assert!(a.join("New.md").exists() && a.join("Plan (conflicted copy).md").exists());
        assert!(log(&a, Some("Plan.md"), 10).unwrap().len() >= 2);
    }

    #[test]
    fn deleted_here_edited_there_keeps_the_edit() {
        let (_remote, url) = bare("remote2");
        let a = temp("a2");
        std::fs::write(a.join("Note.md"), "v1\n").unwrap();
        connect(&a, &url, &AUTH(), &|_, _| true).unwrap();
        let b = temp("b2");
        connect(&b, &url, &AUTH(), &|_, _| true).unwrap();

        std::fs::write(a.join("Note.md"), "v2\n").unwrap();
        sync(&a);
        std::fs::remove_file(b.join("Note.md")).unwrap();
        std::fs::write(b.join("Other.md"), "x\n").unwrap();
        sync(&b);
        assert_eq!(std::fs::read_to_string(b.join("Note.md")).unwrap(), "v2\n");
    }

    /// Reaches a real HTTPS remote (needs the network): `cargo test --features libgit2 -- --ignored`.
    #[test]
    #[ignore]
    fn fetches_over_https() {
        let dir = temp("https");
        ensure_repo(&dir).unwrap();
        open(&dir).unwrap().remote("origin", "https://github.com/octocat/Hello-World.git").unwrap();
        let repo = open(&dir).unwrap();
        assert_eq!(remote_default_branch(&repo, &AUTH()).unwrap().as_deref(), Some("master"));
        fetch(&dir, &AUTH()).unwrap();
        assert!(repo.find_reference("refs/remotes/origin/master").is_ok());
    }

    #[test]
    fn status_saves_what_it_learns_to_the_index() {
        let dir = temp("refresh");
        std::fs::write(dir.join("Page.md"), "text\n").unwrap();
        ensure_repo(&dir).unwrap();
        // Touched but unchanged: the index's timestamp no longer matches, so status reads the file.
        let touched = std::time::SystemTime::now() + std::time::Duration::from_secs(3600);
        std::fs::File::options().write(true).open(dir.join("Page.md")).unwrap().set_modified(touched).unwrap();
        let mtime = || Repository::open(&dir).unwrap().index().unwrap().get_path(Path::new("Page.md"), 0).unwrap().mtime.seconds();
        let before = mtime();
        assert!(status_unsaved(&dir).unwrap().changes.is_empty());
        assert_eq!(mtime(), before, "status_unsaved leaves the index alone");
        assert!(status(&dir).unwrap().changes.is_empty());
        // It keeps the new timestamp, so the next status doesn't read every such file again.
        let index = Repository::open(&dir).unwrap().index().unwrap();
        let entry = index.get_path(Path::new("Page.md"), 0).unwrap();
        let secs = touched.duration_since(std::time::UNIX_EPOCH).unwrap().as_secs();
        assert_eq!(entry.mtime.seconds() as u64, secs);
    }
}
