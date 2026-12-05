//! End-to-end: runs the built server over stdio against a throwaway git workspace, as an agent
//! would, and checks what it answers and what it writes. The steps share one workspace and run in
//! order, each building on the last.

use rmcp::model::{CallToolRequestParams, ClientCapabilities, Implementation, InitializeRequestParams, ReadResourceRequestParams, ResourceContents};
use rmcp::service::{RoleClient, RunningService};
use rmcp::transport::TokioChildProcess;
use rmcp::ServiceExt;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

type Client = RunningService<RoleClient, InitializeRequestParams>;

struct Agent {
    client: Client,
    root: PathBuf,
}

fn re(pattern: &str) -> regex::Regex {
    regex::Regex::new(pattern).unwrap()
}

#[track_caller]
fn assert_match(text: &str, pattern: &str) {
    assert!(re(pattern).is_match(text), "expected /{pattern}/ in:\n{text}");
}

#[track_caller]
fn assert_no_match(text: &str, pattern: &str) {
    assert!(!re(pattern).is_match(text), "didn't expect /{pattern}/ in:\n{text}");
}

impl Agent {
    fn path(&self, rel: &str) -> PathBuf {
        self.root.join(rel)
    }

    fn write(&self, rel: &str, text: &str) {
        let p = self.path(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }

    fn read(&self, rel: &str) -> String {
        fs::read_to_string(self.path(rel)).unwrap()
    }

    fn git(&self, args: &[&str]) -> String {
        let out = Command::new("git").arg("-C").arg(&self.root).args(["-c", "user.name=t", "-c", "user.email=t@t"]).args(args).output().unwrap();
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8(out.stdout).unwrap()
    }

    fn commit_all(&self, message: &str) {
        self.git(&["add", "-A"]);
        self.git(&["commit", "-qm", message]);
    }

    /// Calls a tool; its answer's text and whether it was an error.
    async fn try_call(&self, name: &str, args: Value) -> (String, bool) {
        let Value::Object(args) = args else { panic!("arguments must be an object") };
        let r = self.client.call_tool(CallToolRequestParams::new(name.to_string()).with_arguments(args)).await.unwrap();
        let text = r.content.first().and_then(|c| c.as_text()).map(|t| t.text.clone()).unwrap_or_default();
        (text, r.is_error == Some(true))
    }

    async fn call(&self, name: &str, args: Value) -> String {
        let (text, error) = self.try_call(name, args).await;
        assert!(!error, "{name} failed: {text}");
        text
    }

    async fn call_json(&self, name: &str, args: Value) -> Value {
        serde_json::from_str(&self.call(name, args).await).unwrap()
    }

    async fn fails(&self, name: &str, args: Value) -> String {
        let (text, error) = self.try_call(name, args.clone()).await;
        assert!(error, "{name} {args} should fail");
        text
    }
}

fn names(rows: &Value, key: &str) -> Vec<String> {
    rows.as_array().unwrap().iter().map(|r| r[key].as_str().unwrap().to_string()).collect()
}

/// Titles in a `list_notes` listing, in order.
fn titles(listing: &str) -> Vec<String> {
    re(r"(?m)^\s*- (?:\S+ )?(\w+)  \(").captures_iter(listing).map(|c| c[1].to_string()).collect()
}

fn database(properties: Value) -> String {
    let schema = json!({ "properties": properties, "views": [{ "id": "t", "name": "Table", "type": "table" }] });
    format!("---\ntype: database\n---\n```database\n{schema}\n```\n")
}

async fn start(root: &Path) -> Client {
    let mut cmd = tokio::process::Command::new(env!("CARGO_BIN_EXE_betelgeuse-mcp"));
    cmd.arg("--workspace").arg(root);
    let (transport, _) = TokioChildProcess::builder(cmd).stderr(Stdio::null()).spawn().unwrap();
    InitializeRequestParams::new(ClientCapabilities::default(), Implementation::new("test-agent", "1.0.0")).serve(transport).await.unwrap()
}

#[tokio::test]
async fn an_agent_works_in_a_workspace() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let setup = |rel: &str, text: &str| {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    };
    setup("Projects.md", "---\nicon: 🚀\ntags: [work]\n---\nAll projects. See [[Ideas]].\n");
    setup("Projects/Launch.md", "Ship the comet tracker.\n");
    setup("Ideas.md", "- a telescope app\n");
    setup(
        "Tasks.md",
        "---\ntype: database\n---\n```database\n{\"properties\":[{\"name\":\"Status\",\"type\":\"status\",\"options\":[{\"name\":\"Todo\",\"color\":\"gray\"},{\"name\":\"Done\",\"color\":\"green\"}]},{\"name\":\"Estimate\",\"type\":\"number\"}],\"views\":[{\"id\":\"t\",\"name\":\"Table\",\"type\":\"table\"}]}\n```\n",
    );
    setup("Tasks/Write tests.md", "---\nStatus: Done\nEstimate: 2\n---\n");
    setup("Tasks/Ship it.md", "---\nStatus: Todo\nEstimate: 5\n---\n");
    let a = Agent { client: start(&root).await, root: root.clone() };
    a.git(&["init", "-q", "-b", "main"]);
    a.commit_all("init");

    // Lists tools and instructions.
    let mut tools: Vec<String> = a.client.list_all_tools().await.unwrap().into_iter().map(|t| t.name.to_string()).collect();
    tools.sort();
    assert_eq!(
        tools,
        ["create_note", "delete_note", "list_notes", "move_note", "note_history", "query_database", "read_note", "rename_note", "search_notes", "update_note", "workspace_info"]
    );
    assert_match(a.client.peer_info().unwrap().instructions.as_deref().unwrap_or(""), "wikilinks");

    // Lists the tree and reads notes by title, with backlinks.
    assert_match(&a.call("list_notes", json!({})).await, r"🚀 Projects.*#work[\s\S]*  - Launch");
    let ideas = a.call("read_note", json!({ "note": "ideas" })).await;
    assert_match(&ideas, r#""backlinks": \[\s*"Projects.md""#);
    assert_match(&ideas, "a telescope app");

    // Search ranks title hits and returns snippets.
    let hits = a.call_json("search_notes", json!({ "query": "comet" })).await;
    assert_eq!(hits[0]["path"], "Projects/Launch.md");
    assert_match(hits[0]["snippet"].as_str().unwrap(), "comet tracker");

    // Writes are committed as the agent.
    let created = a.call_json("create_note", json!({ "title": "Roadmap", "parent": "Projects", "body": "Q1: [[Launch]]", "frontmatter": { "tags": ["plan"] } })).await;
    assert_eq!(created["path"], "Projects/Roadmap.md");
    assert!(created["commit"].is_string());
    a.call("update_note", json!({ "note": "Roadmap", "body": "Q2: scale", "summary": "add Q2 to roadmap" })).await;
    assert_eq!(a.read("Projects/Roadmap.md"), "---\ntags: [plan]\n---\nQ1: [[Launch]]\n\nQ2: scale\n");
    assert_match(&a.git(&["log", "-1", "--format=%an|%s"]), r"^test-agent via Betelgeuse MCP\|mcp: add Q2 to roadmap");
    assert_eq!(a.git(&["status", "--porcelain"]), "");

    // Renaming rewrites links; history reads old revisions under the old name.
    let r = a.call_json("rename_note", json!({ "note": "Launch", "title": "Comet launch" })).await;
    assert_eq!(r["path"], "Projects/Comet launch.md");
    assert_match(&a.read("Projects/Roadmap.md"), r"\[\[Comet launch\]\]");
    let history = a.call_json("note_history", json!({ "note": "Comet launch" })).await;
    assert_eq!(history.as_array().unwrap().len(), 2);
    let old = a.call("note_history", json!({ "note": "Comet launch", "revision": history[1]["rev"] })).await;
    assert_eq!(old, "Ship the comet tracker.\n");
    assert_eq!(a.git(&["status", "--porcelain"]), "");

    // Paths outside the workspace are refused.
    a.fails("read_note", json!({ "note": "../../etc/passwd" })).await;

    // Notes are served as resources.
    let resources = a.client.list_all_resources().await.unwrap();
    let uri = resources.iter().find(|r| r.name == "Ideas").unwrap().uri.clone();
    let contents = a.client.read_resource(ReadResourceRequestParams::new(uri)).await.unwrap().contents;
    let ResourceContents::TextResourceContents { text, .. } = &contents[0] else { panic!("not text") };
    assert_match(text, "telescope");

    // Queries a database and adds a row with typed properties.
    let all = a.call_json("query_database", json!({ "database": "Tasks", "sort": "-Estimate" })).await;
    assert_eq!(names(&all["rows"], "Name"), ["Ship it", "Write tests"]);
    assert_eq!(all["properties"][0]["options"].as_array().unwrap().len(), 2);
    a.call("create_note", json!({ "title": "Review", "parent": "Tasks", "frontmatter": { "Status": "Todo", "Estimate": 1 } })).await;
    assert_eq!(a.read("Tasks/Review.md"), "---\nStatus: Todo\nEstimate: 1\n---\n");
    a.call("update_note", json!({ "note": "Tasks/Review", "frontmatter": { "Status": "Done" } })).await;
    let done = a.call_json("query_database", json!({ "database": "Tasks", "where": { "Status": "Done" } })).await;
    let mut done = names(&done["rows"], "Name");
    done.sort();
    assert_eq!(done, ["Review", "Write tests"]);

    // Rows of a database can share a title; their files are numbered.
    let first = a.call_json("create_note", json!({ "title": "Payday", "parent": "Tasks" })).await;
    let second = a.call_json("create_note", json!({ "title": "Payday", "parent": "Tasks", "frontmatter": { "Estimate": 3 } })).await;
    assert_eq!([&first["path"], &second["path"]], [&json!("Tasks/Payday.md"), &json!("Tasks/Payday 2.md")]);
    assert_eq!(a.read("Tasks/Payday 2.md"), "---\ntitle: Payday\nEstimate: 3\n---\n");
    let rows = a.call_json("query_database", json!({ "database": "Tasks" })).await;
    let paydays: Vec<_> = rows["rows"].as_array().unwrap().iter().filter(|r| r["path"].as_str().unwrap().contains("Payday")).collect();
    assert_eq!(paydays.len(), 2);
    assert!(paydays.iter().all(|r| r["Name"] == "Payday" && r.get("title").is_none()));
    // Renamed to a free name, the file follows and the stored title goes.
    let renamed = a.call_json("rename_note", json!({ "note": "Tasks/Payday 2", "title": "Bonus" })).await;
    assert_eq!(renamed["path"], "Tasks/Bonus.md");
    assert_eq!(a.read("Tasks/Bonus.md"), "---\nEstimate: 3\n---\n");
    for p in ["Payday", "Bonus"] {
        a.call("delete_note", json!({ "note": format!("Tasks/{p}") })).await;
    }

    // Updating a row with malformed frontmatter repairs it instead of failing.
    a.write("Tasks/Trailer.md", "---\nStatus: Todo\nIdea: \"Wrong video\": on a call\n---\nbody\n");
    a.call("update_note", json!({ "note": "Tasks/Trailer", "frontmatter": { "Status": "Done" } })).await;
    assert_eq!(a.read("Tasks/Trailer.md"), "---\nStatus: Done\nIdea: '\"Wrong video\": on a call'\n---\nbody\n");

    // Pages hidden from AI are invisible and untouchable.
    a.write("Diary.md", "---\nai: false\n---\nmy secret thoughts about comets\n");
    a.write("Diary/Monday.md", "secret monday\n");
    a.write("Ideas.md", "- a telescope app\n- see [[Diary]]\n");
    assert_no_match(&a.call("list_notes", json!({})).await, "Diary|Monday");
    assert_eq!(a.call_json("search_notes", json!({ "query": "secret" })).await, json!([]));
    let ideas = a.call("read_note", json!({ "note": "Ideas" })).await;
    assert_no_match(ideas.split("----- body").next().unwrap(), "Diary");
    for (name, args) in [
        ("read_note", json!({ "note": "Diary" })),
        ("read_note", json!({ "note": "Diary/Monday" })),
        ("update_note", json!({ "note": "Diary", "body": "x" })),
        ("delete_note", json!({ "note": "Diary/Monday" })),
        ("note_history", json!({ "note": "Diary" })),
        ("create_note", json!({ "title": "Tuesday", "parent": "Diary" })),
    ] {
        a.fails(name, args).await;
    }
    assert!(!a.client.list_all_resources().await.unwrap().iter().any(|r| r.uri.contains("Diary")));

    // A deleted hidden page stays hidden: its history doesn't show it.
    a.commit_all("diary");
    fs::remove_file(a.path("Diary/Monday.md")).unwrap();
    a.commit_all("remove monday");
    a.fails("note_history", json!({ "note": "Diary/Monday" })).await;

    // In shared-only mode agents see just shared pages, and pages they create are shared.
    a.write(".betelgeuse/config.json", r#"{"ai":{"policy":"shared"}}"#);
    a.write("Public.md", "---\nai: true\n---\nhello\n");
    let listing = a.call("list_notes", json!({})).await;
    assert_match(&listing, "Public");
    assert_no_match(&listing, "Ideas|Projects");
    let created = a.call_json("create_note", json!({ "title": "Agent notes", "body": "hi" })).await;
    assert_match(&a.read(created["path"].as_str().unwrap()), "^---\nai: true\n---");
    assert_match(&a.call("list_notes", json!({})).await, "Agent notes");
    a.write(".betelgeuse/config.json", r#"{"ai":{"policy":"all"}}"#);

    // Deleting moves a page to the Trash with its sub-pages.
    a.write("Old.md", "old page\n");
    a.write("Old/Sub.md", "sub page\n");
    let r = a.call_json("delete_note", json!({ "note": "Old" })).await;
    assert_eq!(r["movedToTrash"], json!(["Old.md", "Old"]));
    let trash = fs::read_dir(a.path(".trash"))
        .unwrap()
        .flatten()
        .find(|d| fs::read_to_string(d.path().join("meta.json")).unwrap_or_default().contains("Old.md"))
        .unwrap();
    assert_eq!(fs::read_to_string(trash.path().join("Old/Sub.md")).unwrap(), "sub page\n");
    assert_no_match(&a.call("list_notes", json!({})).await, "Old");

    // Pages list in the sidebar's order: by `order`, then A–Z.
    a.write("Shelf.md", "---\norder: -1\n---\n");
    a.write("Shelf/Apple.md", "a\n");
    a.write("Shelf/Banana.md", "---\norder: 2\n---\nb\n");
    a.write("Shelf/Cherry.md", "---\nicon: 🍒\norder: 1\n---\nc\n");
    a.write("Shelf/Date.md", "d\n");
    a.write("Shelf/Elder.md", "---\norder: 1.5\n---\ne\n");
    assert_eq!(titles(&a.call("list_notes", json!({ "folder": "Shelf" })).await), ["Cherry", "Elder", "Banana", "Apple", "Date"]);
    // The ordered top-level page comes first, ahead of the A–Z ones, with its sub-pages under it.
    assert_eq!(titles(&a.call("list_notes", json!({})).await)[..6], ["Shelf", "Cherry", "Elder", "Banana", "Apple", "Date"]);
    assert_match(&a.call("list_notes", json!({ "folder": "Shelf" })).await, r"Banana  \(Shelf/Banana\.md  order: 2\)");
    // Agents reorder with a frontmatter patch.
    a.call("update_note", json!({ "note": "Shelf/Date", "frontmatter": { "order": 0.5 } })).await;
    assert_eq!(a.read("Shelf/Date.md"), "---\norder: 0.5\n---\nd\n");
    assert_eq!(titles(&a.call("list_notes", json!({ "folder": "Shelf" })).await), ["Date", "Cherry", "Elder", "Banana", "Apple"]);

    // Relations read as titles, rollups are calculated, and writes take titles.
    a.write(
        "Areas/Products.md",
        &database(json!([
            { "name": "Work", "type": "relation", "database": "[[Work]]", "synced": "Product" },
            { "name": "Points", "type": "rollup", "relation": "Work", "target": "Points", "calc": "sum" },
        ])),
    );
    a.write("Areas/Products/Khao.md", "");
    a.write("Areas/Products/Axon.md", "");
    a.write(
        "Work.md",
        &database(json!([{ "name": "Product", "type": "relation", "database": "[[Areas/Products]]", "reverse": "Work" }, { "name": "Points", "type": "number" }])),
    );
    a.write("Work/Menu.md", "---\nProduct: [\"[[Khao]]\"]\nPoints: 3\n---\n");
    a.commit_all("relations");
    a.call("create_note", json!({ "title": "Login", "parent": "Work", "frontmatter": { "Product": ["khao", "Axon"], "Points": 5 } })).await;
    assert_eq!(a.read("Work/Login.md"), "---\nProduct: [\"[[Khao]]\", \"[[Axon]]\"]\nPoints: 5\n---\n");
    let work = a.call_json("query_database", json!({ "database": "Work", "where": { "Product": "Khao" } })).await;
    let mut rows: Vec<(Value, Value)> = work["rows"].as_array().unwrap().iter().map(|r| (r["Name"].clone(), r["Product"].clone())).collect();
    rows.sort_by_key(|r| r.0.to_string());
    assert_eq!(rows, [(json!("Login"), json!(["Khao", "Axon"])), (json!("Menu"), json!(["Khao"]))]);
    let products = a.call_json("query_database", json!({ "database": "Products", "sort": "Name" })).await;
    let rows: Vec<(Value, Vec<String>, Value)> = products["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| {
            let mut work: Vec<String> = r["Work"].as_array().unwrap().iter().map(|w| w.as_str().unwrap().to_string()).collect();
            work.sort();
            (r["Name"].clone(), work, r["Points"].clone())
        })
        .collect();
    assert_eq!(rows, [(json!("Axon"), vec!["Login".to_string()], json!(5)), (json!("Khao"), vec!["Login".into(), "Menu".into()], json!(8))]);
    assert_match(&a.fails("update_note", json!({ "note": "Work/Menu", "frontmatter": { "Product": ["Nope"] } })).await, "not a page in Products");
    assert_match(&a.fails("update_note", json!({ "note": "Areas/Products/Khao", "frontmatter": { "Work": ["Menu"] } })).await, r#"set "Product" on the pages"#);
    // Renaming the related database keeps the relation pointing at it.
    a.call("rename_note", json!({ "note": "Areas/Products", "title": "Apps" })).await;
    assert_match(&a.read("Work.md"), r#""database":"\[\[Areas/Apps\]\]""#);
    a.call("rename_note", json!({ "note": "Areas/Apps/Khao", "title": "Khaoo" })).await;
    let renamed = a.call_json("query_database", json!({ "database": "Work", "where": { "Product": "Khaoo" } })).await;
    assert_eq!(renamed["rows"].as_array().unwrap().len(), 2);

    // Moving a page takes its sub-pages along and updates path links.
    a.write("Inbox.md", "");
    a.write("Inbox/Trip.md", "Plan.\n");
    a.write("Inbox/Trip/Day 1.md", "Hike.\n");
    a.write("Areas.md", "");
    a.write("Links.md", "[[Inbox/Trip]], [[Inbox/Trip/Day 1|day one]] and [[Trip]]\n");
    a.commit_all("move setup");
    let r = a.call_json("move_note", json!({ "note": "Inbox/Trip", "parent": "Areas" })).await;
    assert_eq!(r["path"], "Areas/Trip.md");
    assert_eq!(a.read("Areas/Trip/Day 1.md"), "Hike.\n");
    assert_eq!(a.read("Links.md"), "[[Areas/Trip]], [[Areas/Trip/Day 1|day one]] and [[Trip]]\n");
    assert!(!a.path("Inbox").exists(), "the emptied folder is removed");
    assert_eq!(a.git(&["status", "--porcelain"]), "");
    // A page whose sub-pages have all moved away leaves an empty folder behind; moving it still works.
    a.call("move_note", json!({ "note": "Areas/Trip/Day 1", "parent": "" })).await;
    fs::create_dir_all(a.path("Areas/Trip/Old/Empty")).unwrap();
    assert_eq!(a.call_json("move_note", json!({ "note": "Areas/Trip", "parent": "" })).await["path"], "Trip.md");
    assert_eq!(a.git(&["status", "--porcelain"]), "");
    a.call("move_note", json!({ "note": "Trip", "parent": "Areas" })).await;
    a.call("move_note", json!({ "note": "Day 1", "parent": "Areas/Trip" })).await;
    assert_match(&a.fails("move_note", json!({ "note": "Areas/Trip", "parent": "Areas/Trip/Day 1" })).await, "inside itself");

    // A read-only server has no write tools.
    a.client.cancel().await.unwrap();
    let mut cmd = tokio::process::Command::new(env!("CARGO_BIN_EXE_betelgeuse-mcp"));
    cmd.arg("--workspace").arg(&root).arg("--read-only");
    let (transport, _) = TokioChildProcess::builder(cmd).stderr(Stdio::null()).spawn().unwrap();
    let ro = ().serve(transport).await.unwrap();
    let tools: Vec<String> = ro.list_all_tools().await.unwrap().into_iter().map(|t| t.name.to_string()).collect();
    assert!(tools.contains(&"read_note".to_string()) && !tools.iter().any(|t| t.ends_with("_note") && t != "read_note"));
    ro.cancel().await.unwrap();
}
