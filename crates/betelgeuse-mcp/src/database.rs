//! Databases as agents read and write them, the way the app stores them: a database is a page with
//! `type: database` and a ```database JSON block (its properties and views), its rows are its
//! sub-pages, and each row's values are in the row's frontmatter, keyed by property name.
//!
//! A relation value is a list of `[[Title]]` links; the property names its database as
//! `"database": "[[Path/To/Db]]"`. The other side of a two-way relation (`synced`) stores nothing,
//! and rollups are worked out from the related rows. Agents see related rows by title.

use crate::workspace::{compare_names, iso_day, page_title, parse_time, title_of, Result, Workspace};
use betelgeuse_core::frontmatter::{self, Frontmatter};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;

#[derive(Deserialize, Clone, Debug, Default)]
pub struct Property {
    #[serde(default)]
    pub name: String,
    #[serde(default, rename = "type")]
    pub kind: String,
    pub database: Option<String>,
    pub limit: Option<String>,
    pub synced: Option<String>,
    pub relation: Option<String>,
    pub target: Option<String>,
    pub calc: Option<String>,
}

impl Property {
    fn is_relation(&self) -> bool {
        self.kind == "relation"
    }
    /// Values agents can't set: rollups, and the synced side of a two-way relation.
    fn is_computed(&self) -> bool {
        self.kind == "rollup" || (self.is_relation() && self.synced.is_some())
    }
}

/// A database: its schema as written, its properties, and its rows (each a record with `path`,
/// the values, the title column and `_body`, the start of the row's text).
pub struct Table {
    pub schema: Value,
    pub properties: Vec<Property>,
    pub rows: Vec<Map<String, Value>>,
}

impl Table {
    /// The title column: "Name" unless the schema names it (e.g. "Source", from a Notion import).
    fn title_key(&self) -> String {
        title_key(&self.schema)
    }
}

fn title_key(schema: &Value) -> String {
    match schema.get("title") {
        Some(Value::String(t)) if !t.trim().is_empty() => t.clone(),
        _ => "Name".into(),
    }
}

/// The page a link names: `[[Khao|label]]` and plain `Khao` both give `Khao`.
pub fn link_target(s: &str) -> String {
    let t = s.trim();
    if let Some(inner) = t.strip_prefix("[[").and_then(|r| r.strip_suffix("]]")) {
        if !inner.contains(']') {
            return inner.split(['|', '#']).next().unwrap_or("").trim().to_string();
        }
    }
    t.to_string()
}

/// A value as JavaScript's `String()` writes it.
pub fn js_string(v: &Value) -> String {
    match v {
        Value::Null => "null".into(),
        Value::String(s) => s.clone(),
        Value::Array(items) => items.iter().map(|i| if i.is_null() { String::new() } else { js_string(i) }).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
        other => frontmatter::as_text(other).unwrap_or_default(),
    }
}

fn as_list(v: &Value) -> Vec<String> {
    match v {
        Value::Array(items) => items.iter().map(js_string).collect(),
        Value::Null => vec![],
        Value::String(s) if s.is_empty() => vec![],
        other => vec![js_string(other)],
    }
}

pub fn relation_titles(v: &Value) -> Vec<String> {
    as_list(v).iter().map(|s| link_target(s)).filter(|s| !s.is_empty()).collect()
}

/// Whether a link target names a row: by its file name (unique in its database, where its title
/// may be shared) or by its path.
fn links_to(target: &str, path: &str) -> bool {
    let t = target.strip_suffix(".md").unwrap_or(target).to_lowercase();
    let without = path.strip_suffix(".md").unwrap_or(path);
    t == title_of(path).to_lowercase() || t == without.to_lowercase()
}

fn row_path(row: &Map<String, Value>) -> &str {
    row.get("path").and_then(Value::as_str).unwrap_or("")
}

/// A database's schema and its rows with their stored values (relations still as links).
pub fn raw(ws: &Workspace, rel: &str) -> Result<Table> {
    let text = ws.read_text(rel)?;
    let (fm, body) = frontmatter::split(&text);
    if frontmatter::parse(fm).get("type").and_then(Value::as_str) != Some("database") {
        return Err(format!("\"{rel}\" is not a database"));
    }
    let schema: Value = match schema_block(body) {
        Some(block) => serde_json::from_str(block).map_err(|e| format!("The database block of \"{rel}\" isn't valid JSON: {e}"))?,
        None => json!({ "properties": [], "views": [] }),
    };
    let properties: Vec<Property> = schema.get("properties").and_then(|p| serde_json::from_value(p.clone()).ok()).unwrap_or_default();
    let key = title_key(&schema);
    let dir = crate::workspace::children_dir(rel).to_string();
    let visible: HashSet<String> = ws.files().into_iter().collect();
    let mut rows = Vec::new();
    if let Ok(entries) = fs::read_dir(ws.root.join(&dir)) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !entry.path().is_file() || !name.ends_with(".md") || name.starts_with('.') {
                continue;
            }
            let row_rel = format!("{dir}/{name}");
            if !visible.contains(&row_rel) {
                continue;
            }
            let Ok(text) = ws.read_text(&row_rel) else { continue };
            let (rfm, rbody) = frontmatter::split(&text);
            let mut values = frontmatter::parse(rfm);
            // The row's name (`title`, where rows share one) fills the title column.
            let name = values.shift_remove("title");
            let mut named = Frontmatter::new();
            if let Some(n) = name {
                named.insert("title".into(), n);
            }
            let mut row = Map::new();
            row.insert("path".into(), json!(row_rel));
            for (k, v) in values {
                row.insert(k, v);
            }
            row.insert(key.clone(), json!(page_title(&row_rel, &named)));
            row.insert("_body".into(), json!(rbody.trim().chars().take(200).collect::<String>()));
            rows.push(row);
        }
    }
    // The app's row order: by `order` (e.g. Notion's), then the rest A–Z.
    rows.sort_by(|a, b| {
        let order = |r: &Map<String, Value>| r.get("order").and_then(frontmatter::as_number);
        match (order(a), order(b)) {
            (Some(x), Some(y)) if x != y => x.total_cmp(&y),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            _ => compare_names(&js_string(&a[&key]), &js_string(&b[&key])),
        }
    });
    Ok(Table { schema, properties, rows })
}

fn schema_block(body: &str) -> Option<&str> {
    let start = body.find("```database")?;
    let rest = &body[start + "```database".len()..];
    let line_end = rest.find('\n')?;
    if !rest[..line_end].trim_matches([' ', '\t']).is_empty() {
        return None;
    }
    let inner = &rest[line_end + 1..];
    let end = inner.find("\n```")?;
    Some(&inner[..end])
}

/// The database a relation points at, if agents can see it.
pub fn related_database(ws: &Workspace, p: &Property) -> Option<String> {
    let db = ws.find(&link_target(p.database.as_deref()?)).ok()?;
    ws.is_database(&db).then_some(db)
}

/// A database with relations read as the titles of linked rows, and rollups worked out.
pub fn query(ws: &Workspace, rel: &str) -> Result<Table> {
    let table = raw(ws, rel)?;
    let mut related: HashMap<String, Table> = HashMap::new();
    let mut targets: HashMap<String, Option<String>> = HashMap::new();
    for p in table.properties.iter().filter(|p| p.is_relation()) {
        let db = related_database(ws, p);
        if let Some(db) = &db {
            if db != rel && !related.contains_key(db) {
                related.insert(db.clone(), raw(ws, db)?);
            }
        }
        targets.insert(p.name.clone(), db);
    }
    let lookup = |db: &str| -> &Table { if db == rel { &table } else { &related[db] } };

    // Rows of the related database `row` links to through `p` (or that link to it, two-way).
    let linked = |row: &Map<String, Value>, p: &Property| -> (Vec<Map<String, Value>>, String) {
        let Some(Some(db)) = targets.get(&p.name) else { return (vec![], "Name".into()) };
        let other = lookup(db);
        let key = other.title_key();
        let hits = match &p.synced {
            Some(synced) => {
                let me = row_path(row);
                other.rows.iter().filter(|r| relation_titles(r.get(synced).unwrap_or(&Value::Null)).iter().any(|t| links_to(t, me))).cloned().collect()
            }
            None => relation_titles(row.get(&p.name).unwrap_or(&Value::Null))
                .iter()
                .filter_map(|t| other.rows.iter().find(|r| links_to(t, row_path(r))).cloned())
                .collect(),
        };
        (hits, key)
    };

    let mut out = Vec::new();
    for row in &table.rows {
        let mut next = row.clone();
        for p in &table.properties {
            if p.is_relation() {
                let (hits, key) = linked(row, p);
                if !hits.is_empty() || p.synced.is_some() {
                    next.insert(p.name.clone(), Value::Array(hits.iter().map(|r| json!(js_string(r.get(&key).unwrap_or(&Value::Null)))).collect()));
                } else {
                    next.shift_remove(&p.name);
                }
            } else if p.kind == "rollup" {
                let Some(via) = table.properties.iter().find(|r| Some(&r.name) == p.relation.as_ref() && r.is_relation()) else { continue };
                let Some(target) = &p.target else { continue };
                let (hits, _) = linked(row, via);
                let values: Vec<Value> = hits.iter().map(|r| r.get(target).cloned().unwrap_or(Value::Null)).collect();
                next.insert(p.name.clone(), rollup(&values, p.calc.as_deref().unwrap_or("show_original")));
            }
        }
        out.push(next);
    }
    Ok(Table { schema: table.schema, properties: table.properties, rows: out })
}

/// Checks and normalises values written to a row of `database`: relations may be given as titles
/// ("Khao" or ["Khao", "Axon"]) and are stored as `[[File name]]` links to rows that exist.
pub fn row_values(ws: &Workspace, database: Option<&str>, patch: Option<Frontmatter>) -> Result<Option<Frontmatter>> {
    let Some(patch) = patch else { return Ok(None) };
    let Some(db) = database else { return Ok(Some(patch)) };
    if !ws.is_database(db) {
        return Ok(Some(patch));
    }
    let table = raw(ws, db)?;
    let mut out = patch.clone();
    for p in &table.properties {
        let Some(value) = patch.get(&p.name) else { continue };
        if p.is_computed() {
            let how = match &p.synced {
                Some(s) => format!("set \"{s}\" on the pages of the related database instead"),
                None => "it is calculated from related pages".into(),
            };
            return Err(format!("\"{}\" can't be set directly: {how}.", p.name));
        }
        if !p.is_relation() || value.is_null() {
            continue;
        }
        let other_db = related_database(ws, p).ok_or_else(|| format!("\"{}\" relates to a database that doesn't exist.", p.name))?;
        let other = raw(ws, &other_db)?;
        let key = other.title_key();
        let mut links = Vec::new();
        for t in relation_titles(value) {
            // By file name or path, else by name (stored by file name: rows may share a name).
            let hit = other
                .rows
                .iter()
                .find(|r| links_to(&t, row_path(r)))
                .or_else(|| other.rows.iter().find(|r| js_string(r.get(&key).unwrap_or(&Value::Null)).to_lowercase() == t.to_lowercase()))
                .ok_or_else(|| format!("\"{t}\" is not a page in {}. Create it there first, or use an existing title.", title_of(&other_db)))?;
            links.push(json!(format!("[[{}]]", title_of(row_path(hit)))));
        }
        if p.limit.as_deref() == Some("one") && links.len() > 1 {
            return Err(format!("\"{}\" links to one page only.", p.name));
        }
        out.insert(p.name.clone(), if links.is_empty() { Value::Null } else { Value::Array(links) });
    }
    Ok(Some(out))
}

fn num(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) if !s.trim().is_empty() => s.trim().parse::<f64>().ok(),
        _ => None,
    }
    .filter(|n| n.is_finite())
}

fn day(v: &Value) -> Option<i64> {
    match v {
        Value::String(s) => parse_time(s),
        Value::Number(n) => n.as_f64().map(|f| f as i64),
        _ => None,
    }
}

fn round(n: f64) -> Value {
    frontmatter::number((n * 1e6).round() / 1e6)
}

fn checked(v: &Value) -> bool {
    matches!(v, Value::Bool(true)) || matches!(v.as_str(), Some("true" | "yes"))
}

/// A rollup over the related rows' values of one property; numbers stay numbers for agents.
pub fn rollup(values: &[Value], calc: &str) -> Value {
    let filled = values.iter().filter(|v| !as_list(v).is_empty() || v.is_boolean() || v.is_number()).count();
    let pct = |n: usize| if values.is_empty() { json!(0) } else { round(n as f64 / values.len() as f64 * 100.0) };
    let nums: Vec<f64> = values.iter().filter_map(num).collect();
    let mut dates: Vec<i64> = values.iter().filter_map(day).collect();
    dates.sort_unstable();
    let sum: f64 = nums.iter().sum();
    let min = nums.iter().copied().reduce(f64::min);
    let max = nums.iter().copied().reduce(f64::max);
    match calc {
        "show_original" => Value::Array(
            values
                .iter()
                .flat_map(|v| if v.is_number() || v.is_boolean() { vec![v.clone()] } else { relation_titles(v).into_iter().map(Value::String).collect() })
                .collect(),
        ),
        "count_all" => json!(values.len()),
        "count_values" => json!(values.iter().map(|v| as_list(v).len()).sum::<usize>()),
        "count_empty" => json!(values.len() - filled),
        "count_not_empty" => json!(filled),
        "count_unique" => json!(values.iter().flat_map(as_list).collect::<HashSet<_>>().len()),
        "percent_empty" => pct(values.len() - filled),
        "percent_not_empty" => pct(filled),
        "sum" => round(sum),
        "average" => if nums.is_empty() { Value::Null } else { round(sum / nums.len() as f64) },
        "median" => {
            if nums.is_empty() {
                return Value::Null;
            }
            let mut s = nums.clone();
            s.sort_by(f64::total_cmp);
            let mid = s.len() / 2;
            round(if s.len() % 2 == 1 { s[mid] } else { (s[mid - 1] + s[mid]) / 2.0 })
        }
        "min" => min.map_or(Value::Null, frontmatter::number),
        "max" => max.map_or(Value::Null, frontmatter::number),
        "range" => match (min, max) {
            (Some(a), Some(b)) => round(b - a),
            _ => Value::Null,
        },
        "checked" => json!(values.iter().filter(|v| checked(v)).count()),
        "unchecked" => json!(values.iter().filter(|v| !checked(v)).count()),
        "percent_checked" => pct(values.iter().filter(|v| checked(v)).count()),
        "earliest" => dates.first().map_or(Value::Null, |t| json!(iso_day(*t))),
        "latest" => dates.last().map_or(Value::Null, |t| json!(iso_day(*t))),
        "date_range" => {
            if dates.len() > 1 {
                json!(((dates[dates.len() - 1] - dates[0]) as f64 / 86_400_000.0).round() as i64)
            } else {
                Value::Null
            }
        }
        _ => Value::Null,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_and_targets() {
        assert_eq!(link_target("[[Khao|the app]]"), "Khao");
        assert_eq!(link_target(" Khao "), "Khao");
        assert_eq!(relation_titles(&json!(["[[Khao]]", "", "Axon"])), ["Khao", "Axon"]);
        assert!(links_to("khao", "Areas/Products/Khao.md"));
        assert!(links_to("Areas/Products/Khao", "Areas/Products/Khao.md"));
        assert!(!links_to("Kha", "Areas/Products/Khao.md"));
    }

    #[test]
    fn rollups() {
        let v = [json!(3), json!("5"), json!(null), json!("x")];
        assert_eq!(rollup(&v, "sum"), json!(8));
        assert_eq!(rollup(&v, "average"), json!(4));
        assert_eq!(rollup(&v, "count_empty"), json!(1));
        assert_eq!(rollup(&v, "percent_not_empty"), json!(75));
        assert_eq!(rollup(&[json!(1), json!(2)], "average"), json!(1.5));
        assert_eq!(rollup(&[json!("2026-10-01"), json!("2026-10-04")], "date_range"), json!(3));
        assert_eq!(rollup(&[json!("2026-10-04"), json!("2026-10-01")], "earliest"), json!("2026-10-01"));
        assert_eq!(rollup(&[json!(["[[A]]", "[[B]]"]), json!(2)], "show_original"), json!(["A", "B", 2]));
        assert_eq!(rollup(&[json!(true), json!("no"), json!("yes")], "checked"), json!(2));
    }
}
