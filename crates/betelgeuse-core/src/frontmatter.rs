//! A page's YAML frontmatter: read as values (leniently, so one malformed entry doesn't spoil the
//! rest) and edited in place (keys that aren't changed keep the text they were written with).
//!
//! The YAML is read with the 1.2 core schema, as the app and agents expect: `2026-10-04` and `yes`
//! stay text. Values come back as JSON values in the order they were written.

use serde_json::{Map, Number, Value};
use yaml_rust2::{Yaml, YamlLoader};

pub type Frontmatter = Map<String, Value>;

/// Splits `---` frontmatter from the body: `(frontmatter, body)`, the frontmatter without its
/// fences and its last line break. `("", content)` when there is none.
pub fn split(content: &str) -> (&str, &str) {
    let Some(rest) = content.strip_prefix("---\n").or_else(|| content.strip_prefix("---\r\n")) else {
        return ("", content);
    };
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end() == "---" {
            let fm = rest[..offset].strip_suffix('\n').unwrap_or(&rest[..offset]);
            return (fm.strip_suffix('\r').unwrap_or(fm), &rest[offset + line.len()..]);
        }
        offset += line.len();
    }
    ("", content)
}

/// Frontmatter and body back together; no fences when the frontmatter is empty.
pub fn join(frontmatter: &str, body: &str) -> String {
    let fm = frontmatter.trim();
    if fm.is_empty() {
        body.to_string()
    } else {
        format!("---\n{fm}\n---\n{body}")
    }
}

/// The values in `raw` (frontmatter without its fences). Malformed YAML is read one top-level
/// entry at a time: a value YAML can't read, like `Idea: "Wrong video": on a call`, is kept as the
/// text written. Anything that isn't a mapping reads as empty.
pub fn parse(raw: &str) -> Frontmatter {
    if raw.trim().is_empty() {
        return Map::new();
    }
    match load(raw) {
        Ok(Some(Yaml::Hash(h))) => hash_to_map(h),
        Ok(_) => Map::new(),
        Err(()) => parse_leniently(raw),
    }
}

/// Parses `raw` as one YAML document; `Ok(None)` when it holds nothing.
fn load(raw: &str) -> Result<Option<Yaml>, ()> {
    let docs = YamlLoader::load_from_str(raw).map_err(|_| ())?;
    Ok(docs.into_iter().next())
}

fn parse_leniently(raw: &str) -> Frontmatter {
    let mut out = Map::new();
    for entry in entries(raw).into_iter().filter_map(|e| e.key.clone().map(|k| (k, e))) {
        let (key, entry) = entry;
        let text = entry.lines.join("\n");
        let value = match load(&text) {
            Ok(Some(Yaml::Hash(h))) => hash_to_map(h).remove(&key),
            _ => None,
        };
        let value = value.unwrap_or_else(|| {
            let first = entry.lines[0].split_once(':').map_or("", |(_, v)| v);
            let rest = entry.lines[1..].iter().map(String::as_str);
            Value::String(std::iter::once(first).chain(rest).collect::<Vec<_>>().join("\n").trim().to_string())
        });
        out.insert(key, value);
    }
    out
}

fn hash_to_map(h: yaml_rust2::yaml::Hash) -> Frontmatter {
    h.into_iter().filter_map(|(k, v)| Some((key_string(k)?, to_json(v)))).collect()
}

fn key_string(k: Yaml) -> Option<String> {
    match k {
        Yaml::String(s) | Yaml::Real(s) => Some(s),
        Yaml::Integer(i) => Some(i.to_string()),
        Yaml::Boolean(b) => Some(b.to_string()),
        Yaml::Null => Some("null".into()),
        _ => None,
    }
}

fn to_json(y: Yaml) -> Value {
    match y {
        Yaml::String(s) => Value::String(s),
        Yaml::Integer(i) => Value::Number(i.into()),
        Yaml::Real(s) => real(&s),
        Yaml::Boolean(b) => Value::Bool(b),
        Yaml::Array(a) => Value::Array(a.into_iter().map(to_json).collect()),
        Yaml::Hash(h) => Value::Object(hash_to_map(h)),
        _ => Value::Null,
    }
}

/// A YAML float as a JSON number; a whole number reads as an integer (`3.0` is `3`), as in
/// JavaScript. Infinity and NaN have no JSON form and read as null.
fn real(s: &str) -> Value {
    let n = match s.trim_start_matches('+') {
        ".inf" | ".Inf" | ".INF" => f64::INFINITY,
        "-.inf" | "-.Inf" | "-.INF" => f64::NEG_INFINITY,
        t => t.parse::<f64>().unwrap_or(f64::NAN),
    };
    number(n)
}

/// A JSON number for `n`, an integer when it is whole.
pub fn number(n: f64) -> Value {
    if n.is_finite() && n.fract() == 0.0 && n.abs() < 9.0e15 {
        Value::Number((n as i64).into())
    } else {
        Number::from_f64(n).map_or(Value::Null, Value::Number)
    }
}

/// A top-level entry: its key (`None` for comments and stray lines before the first key) and its
/// lines, the key's own and the indented ones under it.
struct Entry {
    key: Option<String>,
    lines: Vec<String>,
}

fn entry_key(line: &str) -> Option<String> {
    let first = line.chars().next()?;
    if first.is_whitespace() || first == '#' || first == '-' {
        return None;
    }
    let (k, _) = line.split_once(':')?;
    let k = k.trim();
    let unquoted = k
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .or_else(|| k.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')))
        .unwrap_or(k);
    Some(unquoted.to_string())
}

fn entries(raw: &str) -> Vec<Entry> {
    let mut out: Vec<Entry> = Vec::new();
    for line in raw.lines() {
        match entry_key(line) {
            Some(key) => out.push(Entry { key: Some(key), lines: vec![line.to_string()] }),
            None => match out.last_mut() {
                Some(last) => last.lines.push(line.to_string()),
                None => out.push(Entry { key: None, lines: vec![line.to_string()] }),
            },
        }
    }
    out
}

/// Whether a patch value removes its key: null, "" and [] do.
fn removes(v: &Value) -> bool {
    match v {
        Value::Null => true,
        Value::String(s) => s.is_empty(),
        Value::Array(a) => a.is_empty(),
        _ => false,
    }
}

/// `raw` with top-level keys set (or removed, for null, "" and []), every other line kept as
/// written. A changed key keeps its place; a new one goes at the end. Frontmatter with YAML errors
/// is rewritten from the values as read, which repairs it.
pub fn patch(raw: &str, patch: &Frontmatter) -> Result<String, String> {
    let mut doc: Vec<Entry> = if raw.trim().is_empty() {
        Vec::new()
    } else {
        match load(raw) {
            Ok(Some(Yaml::Hash(_))) | Ok(None) => entries(raw),
            Ok(Some(_)) => return Err("Frontmatter is not a YAML mapping".into()),
            Err(()) => parse_leniently(raw)
                .into_iter()
                .map(|(k, v)| Entry { lines: vec![entry_line(&k, &v)], key: Some(k) })
                .collect(),
        }
    };
    for (key, value) in patch {
        let at = doc.iter().position(|e| e.key.as_deref() == Some(key.as_str()));
        // Comment lines at the top level after an entry aren't part of its value: they stay.
        let comments = |e: &Entry| e.lines[1..].iter().filter(|l| l.starts_with('#')).cloned().collect::<Vec<_>>();
        match (at, removes(value)) {
            (Some(i), true) => {
                let kept = comments(&doc[i]);
                doc[i] = Entry { key: None, lines: kept };
            }
            (Some(i), false) => {
                let kept = comments(&doc[i]);
                doc[i].lines = std::iter::once(entry_line(key, value)).chain(kept).collect();
            }
            (None, true) => {}
            (None, false) => doc.push(Entry { key: Some(key.clone()), lines: vec![entry_line(key, value)] }),
        }
    }
    if !doc.iter().any(|e| e.key.is_some()) {
        return Ok(String::new());
    }
    let text = doc.iter().flat_map(|e| e.lines.iter().map(String::as_str)).collect::<Vec<_>>().join("\n");
    Ok(text.trim_end().to_string())
}

/// The frontmatter of `content` patched, put back with its body.
pub fn patch_content(content: &str, values: &Frontmatter) -> Result<String, String> {
    let (fm, body) = split(content);
    Ok(join(&patch(fm, values)?, body))
}

fn entry_line(key: &str, value: &Value) -> String {
    format!("{}: {}", scalar(key, false), emit(value, false))
}

/// A value in YAML, lists in flow style (`[a, b]`).
pub fn emit(value: &Value, in_flow: bool) -> String {
    match value {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => js_number(n),
        Value::String(s) => scalar(s, in_flow),
        Value::Array(items) => format!("[{}]", items.iter().map(|v| emit(v, true)).collect::<Vec<_>>().join(", ")),
        Value::Object(map) => {
            let inner: Vec<String> = map.iter().map(|(k, v)| format!("{}: {}", scalar(k, true), emit(v, true))).collect();
            format!("{{ {} }}", inner.join(", "))
        }
    }
}

/// A number as JavaScript writes it: `3`, `0.5`, `-1`.
pub fn js_number(n: &Number) -> String {
    if let Some(i) = n.as_i64() {
        return i.to_string();
    }
    if let Some(u) = n.as_u64() {
        return u.to_string();
    }
    let f = n.as_f64().unwrap_or(0.0);
    if f.fract() == 0.0 && f.abs() < 1e21 {
        format!("{}", f as i64)
    } else {
        format!("{f}")
    }
}

/// A string as a plain scalar where YAML reads it back as the same string, else quoted: single
/// quotes when it holds `"` (and no `'`), double quotes otherwise.
fn scalar(s: &str, in_flow: bool) -> String {
    if plain_ok(s, in_flow) {
        return s.to_string();
    }
    if s.contains('"') && !s.contains('\'') && !s.contains('\n') {
        return format!("'{s}'");
    }
    serde_json::to_string(s).unwrap_or_default()
}

fn plain_ok(s: &str, in_flow: bool) -> bool {
    let Some(first) = s.chars().next() else { return false };
    if s.trim() != s || s.contains('\n') || s.contains('\t') || s.contains('\r') {
        return false;
    }
    if "-?:,[]{}#&*!|>'\"%@`".contains(first) {
        return false;
    }
    if s.contains(": ") || s.contains(" #") || s.ends_with(':') {
        return false;
    }
    if in_flow && s.contains([',', '[', ']', '{', '}']) {
        return false;
    }
    // Text that would read back as something else: null, a boolean or a number.
    !matches!(Yaml::from_str(s), Yaml::Null | Yaml::Boolean(_) | Yaml::Integer(_) | Yaml::Real(_))
        && !matches!(s, "Null" | "NULL")
        && !looks_numeric(s)
}

/// Numbers YAML 1.2 reads that `Yaml::from_str` may not: `.5`, `1e3`, `-.inf`, `.NaN`.
fn looks_numeric(s: &str) -> bool {
    let t = s.trim_start_matches(['-', '+']);
    matches!(t, ".inf" | ".Inf" | ".INF" | ".nan" | ".NaN" | ".NAN") || (t.starts_with('.') && t[1..].parse::<f64>().is_ok())
}

/// Reads a scalar value as text, the way frontmatter helpers want it: numbers and booleans as
/// they'd be written, lists and maps not at all.
pub fn as_text(v: &Value) -> Option<String> {
    match v {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(js_number(n)),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
}

/// Reads a flag: `true`/`false`, also written `yes`/`no`.
pub fn as_flag(v: &Value) -> Option<bool> {
    match v {
        Value::Bool(b) => Some(*b),
        Value::String(s) => match s.to_ascii_lowercase().as_str() {
            "true" | "yes" => Some(true),
            "false" | "no" => Some(false),
            _ => None,
        },
        _ => None,
    }
}

/// Reads a finite number; numeric text counts too.
pub fn as_number(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) if !s.trim().is_empty() => s.trim().parse::<f64>().ok(),
        _ => None,
    }
    .filter(|n| n.is_finite())
}

/// Reads a list of text: a list, or one value as a list of one.
pub fn as_list(v: &Value) -> Vec<String> {
    match v {
        Value::Array(items) => items.iter().filter_map(as_text).collect(),
        Value::Null => Vec::new(),
        other => as_text(other).filter(|s| !s.is_empty()).into_iter().collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn map(v: Value) -> Frontmatter {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn reads_values_in_order_with_the_core_schema() {
        let fm = parse("icon: 🚀\ntags: [a, \"b\"]\ndue: 2026-10-04\nok: yes\nn: 2\nx: 2.50\nlist:\n  - one\n  - two");
        assert_eq!(Value::Object(fm), json!({ "icon": "🚀", "tags": ["a", "b"], "due": "2026-10-04", "ok": "yes", "n": 2, "x": 2.5, "list": ["one", "two"] }));
    }

    #[test]
    fn nested_keys_are_not_top_level_ones() {
        let fm = parse("meta:\n  ai: false\nai: true");
        assert_eq!(fm["ai"], json!(true));
        assert_eq!(parse("meta:\n  ai: false").get("ai"), None);
    }

    #[test]
    fn one_malformed_value_keeps_the_rest() {
        let fm = parse("Status: Todo\nIdea: \"Wrong video\": on a call\nGoal: - Recursion");
        assert_eq!(Value::Object(fm), json!({ "Status": "Todo", "Idea": "\"Wrong video\": on a call", "Goal": "- Recursion" }));
    }

    #[test]
    fn patches_in_place_keeping_other_lines() {
        let raw = "# keep me\nStatus: Todo\ntags:   [a,b]   # spaced\nEstimate: 1";
        let out = patch(raw, &map(json!({ "Status": "Done", "Estimate": null, "New": [ "[[Khao]]", "x y" ] }))).unwrap();
        assert_eq!(out, "# keep me\nStatus: Done\ntags:   [a,b]   # spaced\nNew: [\"[[Khao]]\", x y]");
    }

    #[test]
    fn quotes_only_what_needs_it() {
        let out = patch("", &map(json!({ "title": "Payday", "a": "yes: no", "b": "\"Wrong video\": on a call", "c": "123", "d": "true", "e": "", "f": 0.5, "g": "- x", "h": "C# is fine", "i": "2026-10-04" }))).unwrap();
        assert_eq!(out, "title: Payday\na: \"yes: no\"\nb: '\"Wrong video\": on a call'\nc: \"123\"\nd: \"true\"\nf: 0.5\ng: \"- x\"\nh: C# is fine\ni: 2026-10-04");
    }

    #[test]
    fn malformed_frontmatter_is_repaired_on_write() {
        let out = patch("Status: Todo\nIdea: \"Wrong video\": on a call", &map(json!({ "Status": "Done" }))).unwrap();
        assert_eq!(out, "Status: Done\nIdea: '\"Wrong video\": on a call'");
    }

    #[test]
    fn removing_the_last_key_removes_the_frontmatter() {
        assert_eq!(patch("title: X", &map(json!({ "title": null }))).unwrap(), "");
        assert_eq!(patch_content("---\ntitle: X\n---\nbody\n", &map(json!({ "title": null }))).unwrap(), "body\n");
    }

    #[test]
    fn what_is_written_reads_back_the_same() {
        let values = json!({ "a": "x: y", "b": "'q'", "c": "multi\nline", "d": ["1", 1, true, "a,b"], "e": "~", "f": ".5", "g": "#tag", "h": "Null" });
        let out = patch("", &map(values.clone())).unwrap();
        assert_eq!(Value::Object(parse(&out)), values, "{out}");
    }

    #[test]
    fn splits_and_joins() {
        assert_eq!(split("---\na: 1\n---\nbody\n"), ("a: 1", "body\n"));
        assert_eq!(split("---\n---\nbody"), ("", "body"));
        assert_eq!(split("no frontmatter"), ("", "no frontmatter"));
        assert_eq!(join("a: 1", "b\n"), "---\na: 1\n---\nb\n");
        assert_eq!(join("  ", "b\n"), "b\n");
    }
}
