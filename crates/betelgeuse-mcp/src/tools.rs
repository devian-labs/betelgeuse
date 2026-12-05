//! The tools agents call: their definitions (names, descriptions, input schemas, hints) and what
//! each does. Every tool answers with text; a failure is an error result with the reason.

use crate::database::{self, js_string};
use crate::workspace::{iso_utc, Workspace};
use betelgeuse_core::frontmatter::{self, Frontmatter};
use serde_json::{json, Map, Value};

pub const INSTRUCTIONS: &str = include_str!("instructions.md");

/// A tool's definition: name, title, description, JSON schema of its input, and hints.
pub struct ToolDef {
    pub name: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub schema: Value,
    pub read_only: bool,
    pub destructive: bool,
}

const NOTE: &str = "Note path or title";

fn frontmatter_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": {
            "anyOf": [
                { "type": "string" }, { "type": "number" }, { "type": "boolean" },
                { "type": "array", "items": { "type": "string" } }, { "type": "null" }
            ]
        },
        "description": "Frontmatter keys to set, e.g. {\"icon\": \"🚀\", \"tags\": [\"project\"], \"Status\": \"Done\", \"Estimate\": 3}. Set a key to null to remove it."
    })
}

fn object(properties: Value, required: &[&str]) -> Value {
    json!({ "type": "object", "properties": properties, "required": required, "additionalProperties": false })
}

pub fn definitions(read_only: bool) -> Vec<ToolDef> {
    let read = |name, title, description, schema| ToolDef { name, title, description, schema, read_only: true, destructive: false };
    let write = |name, title, description, schema, destructive| ToolDef { name, title, description, schema, read_only: false, destructive };
    let mut tools = vec![
        read("workspace_info", "Workspace info", "Where the workspace is, how many notes it has, its tags and recent git activity.", object(json!({}), &[])),
        read(
            "list_notes",
            "List notes",
            "Lists notes as a page tree with titles, icons and tags, in the same order as the app's sidebar. Optionally filter by folder or tag.",
            object(
                json!({
                    "folder": { "type": "string", "description": "Only notes under this folder, e.g. \"Projects\"" },
                    "tag": { "type": "string", "description": "Only notes with this tag" }
                }),
                &[],
            ),
        ),
        read(
            "search_notes",
            "Search notes",
            "Case-insensitive full-text search over titles, tags and bodies. Returns ranked matches with snippets.",
            object(
                json!({
                    "query": { "type": "string", "minLength": 1 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 100, "default": 20 }
                }),
                &["query"],
            ),
        ),
        read(
            "read_note",
            "Read note",
            "Reads a note's frontmatter and Markdown body, with its outgoing [[links]] and the notes that link to it.",
            object(json!({ "note": { "type": "string", "description": NOTE } }), &["note"]),
        ),
        read(
            "note_history",
            "Note history",
            "Lists git commits that changed a note. Pass a revision to get the note's full content at that commit, e.g. to see what changed or recover text.",
            object(
                json!({
                    "note": { "type": "string", "description": NOTE },
                    "revision": { "type": "string", "description": "Commit hash from the history list" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 200, "default": 20 }
                }),
                &["note"],
            ),
        ),
        read(
            "query_database",
            "Query database",
            "Reads a database: its properties (with select options) and its rows as records of property values. Optionally filter rows by exact property values and sort them.",
            object(
                json!({
                    "database": { "type": "string", "description": "Database page path or title" },
                    "where": {
                        "type": "object",
                        "additionalProperties": { "anyOf": [{ "type": "string" }, { "type": "number" }, { "type": "boolean" }] },
                        "description": "Exact matches, e.g. {\"Status\": \"In progress\"}. For list properties, matches if the list contains the value."
                    },
                    "sort": { "type": "string", "description": "Property to sort by; prefix with - for descending, e.g. \"-Due\"" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 500, "default": 100 }
                }),
                &["database"],
            ),
        ),
    ];
    if read_only {
        return tools;
    }
    tools.extend([
        write(
            "create_note",
            "Create note",
            "Creates a note. The title becomes the file name; pages may share a title (rows of a database often do), in which case the file name is numbered and the title is kept in its frontmatter. Pass parent to create it as a sub-page.",
            object(
                json!({
                    "title": { "type": "string", "minLength": 1 },
                    "body": { "type": "string", "default": "", "description": "Markdown body. Do not repeat the title as a heading." },
                    "parent": { "type": "string", "description": "Path or title of the parent note" },
                    "frontmatter": frontmatter_schema()
                }),
                &["title"],
            ),
            false,
        ),
        write(
            "update_note",
            "Update note",
            "Changes a note's body and/or frontmatter. mode \"append\" (the default) adds to the end, \"prepend\" adds to the start, and \"replace\" overwrites the whole body. Read the note before using \"replace\".",
            object(
                json!({
                    "note": { "type": "string", "description": NOTE },
                    "body": { "type": "string" },
                    "mode": { "type": "string", "enum": ["append", "prepend", "replace"], "default": "append" },
                    "frontmatter": frontmatter_schema(),
                    "summary": { "type": "string", "description": "One-line commit message describing the change" }
                }),
                &["note"],
            ),
            true,
        ),
        write(
            "rename_note",
            "Rename note",
            "Renames a note and its sub-pages folder, and updates every [[link]] to it.",
            object(
                json!({ "note": { "type": "string", "description": NOTE }, "title": { "type": "string", "minLength": 1, "description": "New title" } }),
                &["note", "title"],
            ),
            true,
        ),
        write(
            "move_note",
            "Move note",
            "Moves a note and its sub-pages under another page, or to the top level with parent \"\". Links to it by path are updated. If the parent already has a page with that title, a number is added.",
            object(
                json!({
                    "note": { "type": "string", "description": NOTE },
                    "parent": { "type": "string", "description": "Path or title of the new parent page, or \"\" for the top level" }
                }),
                &["note", "parent"],
            ),
            true,
        ),
        write(
            "delete_note",
            "Delete note",
            "Moves a note and its sub-pages to the Trash, where the user can restore them. Only use this when the user asks for it.",
            object(json!({ "note": { "type": "string", "description": NOTE } }), &["note"]),
            true,
        ),
    ]);
    tools
}

// ---------- arguments ----------

type Args = Map<String, Value>;

fn string(args: &Args, key: &str) -> Result<Option<String>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s.clone())),
        Some(_) => Err(format!("\"{key}\" must be a string")),
    }
}

fn required(args: &Args, key: &str, non_empty: bool) -> Result<String, String> {
    let s = string(args, key)?.ok_or_else(|| format!("\"{key}\" is required"))?;
    if non_empty && s.is_empty() {
        return Err(format!("\"{key}\" can't be empty"));
    }
    Ok(s)
}

fn limit(args: &Args, default: u64, max: u64) -> Result<usize, String> {
    match args.get("limit") {
        None | Some(Value::Null) => Ok(default as usize),
        Some(v) => match v.as_u64() {
            Some(n) if (1..=max).contains(&n) => Ok(n as usize),
            _ => Err(format!("\"limit\" must be a whole number from 1 to {max}")),
        },
    }
}

fn values(args: &Args) -> Result<Option<Frontmatter>, String> {
    match args.get("frontmatter") {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Object(map)) => {
            for (k, v) in map {
                let ok = match v {
                    Value::Array(items) => items.iter().all(Value::is_string),
                    Value::Object(_) => false,
                    _ => true,
                };
                if !ok {
                    return Err(format!("frontmatter \"{k}\" must be text, a number, true/false, a list of text or null"));
                }
            }
            Ok(Some(map.clone()))
        }
        Some(_) => Err("\"frontmatter\" must be an object".into()),
    }
}

fn pretty(v: &Value) -> String {
    serde_json::to_string_pretty(v).unwrap_or_default()
}

/// A number the way JavaScript prints it.
fn js_num(n: f64) -> String {
    match frontmatter::number(n) {
        Value::Number(n) => frontmatter::js_number(&n),
        _ => n.to_string(),
    }
}

// ---------- calls ----------

/// Runs tool `name` for the agent called `agent`. Blocking: file and git work.
pub fn call(ws: &Workspace, read_only: bool, name: &str, args: &Args, agent: &str) -> Result<String, String> {
    let writes = ["create_note", "update_note", "rename_note", "move_note", "delete_note"];
    if writes.contains(&name) && read_only {
        return Err(format!("Tool {name} not found"));
    }
    // One change at a time, and no reads of half-made changes.
    let _guard = writes.contains(&name).then(|| ws.writing.lock().unwrap_or_else(|e| e.into_inner()));
    let commit = |paths: &[String], message: &str| ws.commit(paths, message, agent);
    match name {
        "workspace_info" => {
            let notes = ws.list();
            let mut recent = notes.clone();
            recent.sort_by_key(|n| std::cmp::Reverse(n.modified));
            Ok(pretty(&json!({
                "root": ws.root.to_string_lossy(),
                "notes": notes.len(),
                "git": ws.is_repo(),
                "readOnly": read_only,
                "tags": ws.tags(),
                "recentlyModified": recent.iter().take(10).map(|n| json!({ "path": n.path, "modified": iso_utc(n.modified) })).collect::<Vec<_>>(),
            })))
        }
        "list_notes" => {
            let folder = string(args, "folder")?;
            let tag = string(args, "tag")?;
            let lines: Vec<String> = ws
                .list()
                .into_iter()
                .filter(|n| folder.as_ref().is_none_or(|f| n.path.starts_with(&format!("{}/", f.trim_end_matches('/')))))
                .filter(|n| tag.as_ref().is_none_or(|t| n.tags.iter().any(|x| x.to_lowercase() == t.trim_start_matches('#').to_lowercase())))
                .map(|n| {
                    let depth = n.path.matches('/').count();
                    let tags = if n.tags.is_empty() { String::new() } else { format!("#{}", n.tags.join(" #")) };
                    let order = n.order.map(|o| format!("order: {}", js_num(o))).unwrap_or_default();
                    let meta = [tags, n.path.clone(), order].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join("  ");
                    let icon = n.icon.as_ref().map(|i| format!("{i} ")).unwrap_or_default();
                    format!("{}- {icon}{}  ({meta})", "  ".repeat(depth), n.title)
                })
                .collect();
            Ok(if lines.is_empty() { "No notes match.".into() } else { lines.join("\n") })
        }
        "search_notes" => {
            let query = required(args, "query", true)?;
            Ok(pretty(&Value::Array(ws.search(&query, limit(args, 20, 100)?))))
        }
        "read_note" => {
            let rel = ws.find(&required(args, "note", false)?)?;
            let mut note = ws.read(&rel)?;
            let body = note.as_object_mut().and_then(|n| n.shift_remove("body")).and_then(|b| b.as_str().map(String::from)).unwrap_or_default();
            Ok(format!("{}\n\n----- body -----\n{body}", pretty(&note)))
        }
        "note_history" => {
            let rel = ws.history_path(&required(args, "note", false)?)?;
            match string(args, "revision")? {
                Some(rev) => ws.read_at(&rel, &rev),
                None => Ok(pretty(&Value::Array(ws.history(&rel, limit(args, 20, 200)?)?))),
            }
        }
        "query_database" => {
            let rel = ws.find(&required(args, "database", false)?)?;
            let table = ws.database(&rel)?;
            let mut rows = table.rows;
            if let Some(Value::Object(filter)) = args.get("where") {
                for (k, want) in filter {
                    let want = js_string(want);
                    rows.retain(|r| match r.get(k) {
                        Some(Value::Array(items)) => items.iter().any(|i| js_string(i) == want),
                        Some(Value::Null) | None => want.is_empty(),
                        Some(v) => js_string(v) == want,
                    });
                }
            }
            if let Some(sort) = string(args, "sort")? {
                let key = sort.trim_start_matches('-').to_string();
                let descending = sort.starts_with('-');
                rows.sort_by(|a, b| {
                    let (x, y) = (a.get(&key).filter(|v| !v.is_null()), b.get(&key).filter(|v| !v.is_null()));
                    match (x, y) {
                        (None, None) => std::cmp::Ordering::Equal,
                        (None, _) => std::cmp::Ordering::Greater,
                        (_, None) => std::cmp::Ordering::Less,
                        (Some(x), Some(y)) => {
                            let o = match (x, y) {
                                (Value::Number(a), Value::Number(b)) => a.as_f64().unwrap_or(0.0).total_cmp(&b.as_f64().unwrap_or(0.0)),
                                _ => crate::workspace::compare_names(&js_string(x), &js_string(y)),
                            };
                            if descending { o.reverse() } else { o }
                        }
                    }
                });
            }
            rows.truncate(limit(args, 100, 500)?);
            let views: Vec<String> = table
                .schema
                .get("views")
                .and_then(Value::as_array)
                .map(|vs| vs.iter().map(|v| format!("{} ({})", js_string(&v["name"]), js_string(&v["type"]))).collect())
                .unwrap_or_default();
            Ok(pretty(&json!({
                "database": rel,
                "properties": table.schema.get("properties").cloned().unwrap_or(json!([])),
                "views": views,
                "rows": rows,
            })))
        }
        "create_note" => {
            let title = required(args, "title", true)?;
            let body = string(args, "body")?.unwrap_or_default();
            let parent = string(args, "parent")?;
            let parent_rel = match &parent {
                Some(p) => Some(ws.find(p)?),
                None => None,
            };
            let fm = database::row_values(ws, parent_rel.as_deref(), values(args)?)?;
            let rel = ws.create(&title, &body, parent_rel.as_deref(), fm)?;
            let rev = commit(std::slice::from_ref(&rel), &format!("create {rel}"))?;
            Ok(pretty(&json!({ "path": rel, "commit": rev })))
        }
        "update_note" => {
            let rel = ws.find(&required(args, "note", false)?)?;
            let mode = string(args, "mode")?.unwrap_or_else(|| "append".into());
            if !["append", "prepend", "replace"].contains(&mode.as_str()) {
                return Err("\"mode\" must be append, prepend or replace".into());
            }
            let parent = rel.rsplit_once('/').map(|(dir, _)| format!("{dir}.md")).and_then(|p| ws.find(&p).ok());
            let fm = database::row_values(ws, parent.as_deref(), values(args)?)?;
            ws.update(&rel, string(args, "body")?.as_deref(), &mode, fm.as_ref())?;
            let summary = string(args, "summary")?.unwrap_or_else(|| format!("{mode} {rel}"));
            let rev = commit(std::slice::from_ref(&rel), &summary)?;
            Ok(pretty(&json!({ "path": rel, "commit": rev })))
        }
        "rename_note" => {
            let rel = ws.find(&required(args, "note", false)?)?;
            let changed = ws.rename(&rel, &required(args, "title", true)?)?;
            let rev = commit(&changed.touched, &format!("rename {rel} → {}", changed.path))?;
            Ok(pretty(&json!({ "path": changed.path, "updated": changed.touched, "commit": rev })))
        }
        "move_note" => {
            let rel = ws.find(&required(args, "note", false)?)?;
            let changed = ws.move_to(&rel, &required(args, "parent", false)?)?;
            let rev = commit(&changed.touched, &format!("move {rel} → {}", changed.path))?;
            Ok(pretty(&json!({ "path": changed.path, "updated": changed.touched, "commit": rev })))
        }
        "delete_note" => {
            let rel = ws.find(&required(args, "note", false)?)?;
            let removed = ws.delete(&rel)?;
            let rev = commit(&removed, &format!("move {rel} to Trash"))?;
            Ok(pretty(&json!({ "movedToTrash": removed, "commit": rev })))
        }
        other => Err(format!("Tool {other} not found")),
    }
}

// ---------- resources ----------

pub const RESOURCE_PREFIX: &str = "betelgeuse://note/";

/// A path in a resource URI: each segment encoded as `encodeURIComponent` does.
pub fn note_uri(rel: &str) -> String {
    let encode = |seg: &str| {
        seg.bytes()
            .map(|b| match b {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => (b as char).to_string(),
                _ => format!("%{b:02X}"),
            })
            .collect::<String>()
    };
    format!("{RESOURCE_PREFIX}{}", rel.split('/').map(encode).collect::<Vec<_>>().join("/"))
}

pub fn decode_uri(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A note as a resource: its frontmatter as JSON (when it has any), a blank line, its body.
pub fn read_resource(ws: &Workspace, uri: &str) -> Result<String, String> {
    let path = uri.strip_prefix(RESOURCE_PREFIX).ok_or_else(|| format!("Unknown resource {uri}"))?;
    let rel = ws.find(&decode_uri(path))?;
    let text = ws.read_text(&rel)?;
    let (fm, body) = frontmatter::split(&text);
    let fm = frontmatter::parse(fm);
    Ok(if fm.is_empty() { body.to_string() } else { format!("{}\n\n{body}", Value::Object(fm)) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uris_round_trip() {
        let uri = note_uri("Projects/Launch plan (v2).md");
        assert_eq!(uri, "betelgeuse://note/Projects/Launch%20plan%20(v2).md");
        assert_eq!(decode_uri(uri.strip_prefix(RESOURCE_PREFIX).unwrap()), "Projects/Launch plan (v2).md");
        assert_eq!(decode_uri("Caf%C3%A9.md"), "Café.md");
    }
}
