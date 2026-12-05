// End-to-end: spawn the built server over stdio against a throwaway git vault.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

// BETELGEUSE_MCP_BIN runs the same suite against a built server binary (the Rust one) instead of dist/index.js.
const server = process.env.BETELGEUSE_MCP_BIN
  ? { command: path.resolve(process.env.BETELGEUSE_MCP_BIN), args: [] }
  : { command: "node", args: [path.resolve("dist/index.js")] };
const vault = mkdtempSync(path.join(os.tmpdir(), "betelgeuse-test-"));
const git = (...a) => execFileSync("git", ["-C", vault, ...a], { encoding: "utf8" });
let client;

const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  assert.ok(!r.isError, r.content[0].text);
  return r.content[0].text;
};

before(async () => {
  mkdirSync(path.join(vault, "Projects"));
  writeFileSync(path.join(vault, "Projects.md"), "---\nicon: 🚀\ntags: [work]\n---\nAll projects. See [[Ideas]].\n");
  writeFileSync(path.join(vault, "Projects/Launch.md"), "Ship the comet tracker.\n");
  writeFileSync(path.join(vault, "Ideas.md"), "- a telescope app\n");
  mkdirSync(path.join(vault, "Tasks"));
  writeFileSync(
    path.join(vault, "Tasks.md"),
    '---\ntype: database\n---\n```database\n{"properties":[{"name":"Status","type":"status","options":[{"name":"Todo","color":"gray"},{"name":"Done","color":"green"}]},{"name":"Estimate","type":"number"}],"views":[{"id":"t","name":"Table","type":"table"}]}\n```\n',
  );
  writeFileSync(path.join(vault, "Tasks/Write tests.md"), "---\nStatus: Done\nEstimate: 2\n---\n");
  writeFileSync(path.join(vault, "Tasks/Ship it.md"), "---\nStatus: Todo\nEstimate: 5\n---\n");
  git("init", "-q", "-b", "main");
  git("-c", "user.name=t", "-c", "user.email=t@t", "add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
  client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({ ...server, args: [...server.args, "--workspace", vault], stderr: "ignore" }),
  );
});

after(() => client?.close());

test("lists tools and instructions", async () => {
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    "create_note", "delete_note", "list_notes", "move_note", "note_history", "query_database", "read_note", "rename_note", "search_notes", "update_note", "workspace_info",
  ]);
  assert.match(client.getInstructions(), /wikilinks/);
});

test("lists the tree and reads notes by title with backlinks", async () => {
  assert.match(await call("list_notes"), /🚀 Projects.*#work[\s\S]*  - Launch/);
  const ideas = await call("read_note", { note: "ideas" });
  assert.match(ideas, /"backlinks": \[\s*"Projects.md"/);
  assert.match(ideas, /a telescope app/);
});

test("search ranks title hits and returns snippets", async () => {
  const hits = JSON.parse(await call("search_notes", { query: "comet" }));
  assert.equal(hits[0].path, "Projects/Launch.md");
  assert.match(hits[0].snippet, /comet tracker/);
});

test("writes are committed as the agent", async () => {
  const created = JSON.parse(
    await call("create_note", { title: "Roadmap", parent: "Projects", body: "Q1: [[Launch]]", frontmatter: { tags: ["plan"] } }),
  );
  assert.equal(created.path, "Projects/Roadmap.md");
  assert.ok(created.commit);
  await call("update_note", { note: "Roadmap", body: "Q2: scale", summary: "add Q2 to roadmap" });
  const file = readFileSync(path.join(vault, "Projects/Roadmap.md"), "utf8");
  assert.equal(file, "---\ntags: [plan]\n---\nQ1: [[Launch]]\n\nQ2: scale\n");
  assert.match(git("log", "-1", "--format=%an|%s"), /^test-agent via Betelgeuse MCP\|mcp: add Q2 to roadmap/);
  assert.equal(git("status", "--porcelain"), "");
});

test("rename rewrites links, history can read old revisions", async () => {
  const r = JSON.parse(await call("rename_note", { note: "Launch", title: "Comet launch" }));
  assert.equal(r.path, "Projects/Comet launch.md");
  assert.match(readFileSync(path.join(vault, "Projects/Roadmap.md"), "utf8"), /\[\[Comet launch\]\]/);
  const history = JSON.parse(await call("note_history", { note: "Comet launch" }));
  assert.equal(history.length, 2);
  assert.equal(await call("note_history", { note: "Comet launch", revision: history[1].rev }), "Ship the comet tracker.\n");
  assert.equal(git("status", "--porcelain"), "");
});

test("rejects paths outside the vault", async () => {
  const r = await client.callTool({ name: "read_note", arguments: { note: "../../etc/passwd" } });
  assert.ok(r.isError);
});

test("serves notes as resources", async () => {
  const { resources } = await client.listResources();
  const ideas = resources.find((r) => r.name === "Ideas");
  const { contents } = await client.readResource({ uri: ideas.uri });
  assert.match(contents[0].text, /telescope/);
});

test("queries a database and adds a row with typed properties", async () => {
  const all = JSON.parse(await call("query_database", { database: "Tasks", sort: "-Estimate" }));
  assert.deepEqual(all.rows.map((r) => r.Name), ["Ship it", "Write tests"]);
  assert.equal(all.properties[0].options.length, 2);
  await call("create_note", { title: "Review", parent: "Tasks", frontmatter: { Status: "Todo", Estimate: 1 } });
  assert.equal(readFileSync(path.join(vault, "Tasks/Review.md"), "utf8"), "---\nStatus: Todo\nEstimate: 1\n---\n");
  await call("update_note", { note: "Tasks/Review", frontmatter: { Status: "Done" } });
  const done = JSON.parse(await call("query_database", { database: "Tasks", where: { Status: "Done" } }));
  assert.deepEqual(done.rows.map((r) => r.Name).sort(), ["Review", "Write tests"]);
});

test("rows of a database can share a title; their files are numbered", async () => {
  const first = JSON.parse(await call("create_note", { title: "Payday", parent: "Tasks" }));
  const second = JSON.parse(await call("create_note", { title: "Payday", parent: "Tasks", frontmatter: { Estimate: 3 } }));
  assert.deepEqual([first.path, second.path], ["Tasks/Payday.md", "Tasks/Payday 2.md"]);
  assert.equal(readFileSync(path.join(vault, "Tasks/Payday 2.md"), "utf8"), "---\ntitle: Payday\nEstimate: 3\n---\n");
  const rows = JSON.parse(await call("query_database", { database: "Tasks" })).rows.filter((r) => r.path.includes("Payday"));
  assert.deepEqual(rows.map((r) => [r.Name, r.title]), [["Payday", undefined], ["Payday", undefined]]);
  // Renamed to a free name, the file follows and the stored title goes.
  const renamed = JSON.parse(await call("rename_note", { note: "Tasks/Payday 2", title: "Bonus" }));
  assert.equal(renamed.path, "Tasks/Bonus.md");
  assert.equal(readFileSync(path.join(vault, "Tasks/Bonus.md"), "utf8"), "---\nEstimate: 3\n---\n");
  for (const p of ["Payday", "Bonus"]) await call("delete_note", { note: `Tasks/${p}` });
});

test("updating a row with malformed frontmatter repairs it instead of failing", async () => {
  writeFileSync(path.join(vault, "Tasks/Trailer.md"), '---\nStatus: Todo\nIdea: "Wrong video": on a call\n---\nbody\n');
  await call("update_note", { note: "Tasks/Trailer", frontmatter: { Status: "Done" } });
  const text = readFileSync(path.join(vault, "Tasks/Trailer.md"), "utf8");
  assert.equal(text, "---\nStatus: Done\nIdea: '\"Wrong video\": on a call'\n---\nbody\n");
});

test("pages hidden from AI are invisible and untouchable", async () => {
  writeFileSync(path.join(vault, "Diary.md"), "---\nai: false\n---\nmy secret thoughts about comets\n");
  mkdirSync(path.join(vault, "Diary"), { recursive: true });
  writeFileSync(path.join(vault, "Diary/Monday.md"), "secret monday\n");
  writeFileSync(path.join(vault, "Ideas.md"), "- a telescope app\n- see [[Diary]]\n");
  assert.doesNotMatch(await call("list_notes"), /Diary|Monday/);
  assert.equal(JSON.parse(await call("search_notes", { query: "secret" })).length, 0);
  assert.doesNotMatch(await call("read_note", { note: "Ideas" }).then((t) => t.split("----- body")[0]), /Diary/);
  for (const [name, args] of [
    ["read_note", { note: "Diary" }],
    ["read_note", { note: "Diary/Monday" }],
    ["update_note", { note: "Diary", body: "x" }],
    ["delete_note", { note: "Diary/Monday" }],
    ["note_history", { note: "Diary" }],
    ["create_note", { title: "Tuesday", parent: "Diary" }],
  ]) {
    const r = await client.callTool({ name, arguments: args });
    assert.ok(r.isError, `${name} ${JSON.stringify(args)} should fail`);
  }
  const { resources } = await client.listResources();
  assert.ok(!resources.some((r) => /Diary/.test(r.uri)));
});

test("in shared-only mode agents see just shared pages, and pages they create are shared", async () => {
  mkdirSync(path.join(vault, ".betelgeuse"), { recursive: true });
  writeFileSync(path.join(vault, ".betelgeuse/config.json"), JSON.stringify({ ai: { policy: "shared" } }));
  writeFileSync(path.join(vault, "Public.md"), "---\nai: true\n---\nhello\n");
  const listing = await call("list_notes");
  assert.match(listing, /Public/);
  assert.doesNotMatch(listing, /Ideas|Projects/);
  const created = JSON.parse(await call("create_note", { title: "Agent notes", body: "hi" }));
  assert.match(readFileSync(path.join(vault, created.path), "utf8"), /^---\nai: true\n---/);
  assert.match(await call("list_notes"), /Agent notes/);
  writeFileSync(path.join(vault, ".betelgeuse/config.json"), JSON.stringify({ ai: { policy: "all" } }));
});

test("deleting moves a page to the Trash with its sub-pages", async () => {
  mkdirSync(path.join(vault, "Old/Sub"), { recursive: true });
  writeFileSync(path.join(vault, "Old.md"), "old page\n");
  writeFileSync(path.join(vault, "Old/Sub.md"), "sub page\n");
  const r = JSON.parse(await call("delete_note", { note: "Old" }));
  assert.deepEqual(r.movedToTrash, ["Old.md", "Old"]);
  const { readdirSync } = await import("node:fs");
  const [id] = readdirSync(path.join(vault, ".trash")).filter((d) => readFileSync(path.join(vault, ".trash", d, "meta.json"), "utf8").includes("Old.md"));
  assert.equal(readFileSync(path.join(vault, ".trash", id, "Old/Sub.md"), "utf8"), "sub page\n");
  assert.doesNotMatch(await call("list_notes"), /Old/);
});

test("lists pages in the sidebar's order: by `order`, then A–Z", async () => {
  mkdirSync(path.join(vault, "Shelf"), { recursive: true });
  writeFileSync(path.join(vault, "Shelf.md"), "---\norder: -1\n---\n");
  writeFileSync(path.join(vault, "Shelf/Apple.md"), "a\n");
  writeFileSync(path.join(vault, "Shelf/Banana.md"), "---\norder: 2\n---\nb\n");
  writeFileSync(path.join(vault, "Shelf/Cherry.md"), "---\nicon: 🍒\norder: 1\n---\nc\n");
  writeFileSync(path.join(vault, "Shelf/Date.md"), "d\n");
  writeFileSync(path.join(vault, "Shelf/Elder.md"), "---\norder: 1.5\n---\ne\n");
  const titles = (listing) => [...listing.matchAll(/^\s*- (?:\S+ )?(\w+)  \(/gmu)].map((m) => m[1]);
  assert.deepEqual(titles(await call("list_notes", { folder: "Shelf" })), ["Cherry", "Elder", "Banana", "Apple", "Date"]);
  // The ordered top-level page comes first, ahead of the A–Z ones, with its sub-pages under it.
  const all = titles(await call("list_notes"));
  assert.deepEqual(all.slice(0, 6), ["Shelf", "Cherry", "Elder", "Banana", "Apple", "Date"]);
  assert.match(await call("list_notes", { folder: "Shelf" }), /Banana  \(Shelf\/Banana\.md  order: 2\)/);
  // Agents reorder with a frontmatter patch.
  await call("update_note", { note: "Shelf/Date", frontmatter: { order: 0.5 } });
  assert.equal(readFileSync(path.join(vault, "Shelf/Date.md"), "utf8"), "---\norder: 0.5\n---\nd\n");
  assert.deepEqual(titles(await call("list_notes", { folder: "Shelf" })), ["Date", "Cherry", "Elder", "Banana", "Apple"]);
});

test("relations read as titles, rollups are calculated, and writes take titles", async () => {
  const db = (props) => `---\ntype: database\n---\n\`\`\`database\n${JSON.stringify({ properties: props, views: [{ id: "t", name: "Table", type: "table" }] })}\n\`\`\`\n`;
  mkdirSync(path.join(vault, "Areas/Products"), { recursive: true });
  mkdirSync(path.join(vault, "Work"));
  writeFileSync(
    path.join(vault, "Areas/Products.md"),
    db([
      { name: "Work", type: "relation", database: "[[Work]]", synced: "Product" },
      { name: "Points", type: "rollup", relation: "Work", target: "Points", calc: "sum" },
    ]),
  );
  writeFileSync(path.join(vault, "Areas/Products/Khao.md"), "");
  writeFileSync(path.join(vault, "Areas/Products/Axon.md"), "");
  writeFileSync(path.join(vault, "Work.md"), db([{ name: "Product", type: "relation", database: "[[Areas/Products]]", reverse: "Work" }, { name: "Points", type: "number" }]));
  writeFileSync(path.join(vault, "Work/Menu.md"), '---\nProduct: ["[[Khao]]"]\nPoints: 3\n---\n');
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "relations");

  await call("create_note", { title: "Login", parent: "Work", frontmatter: { Product: ["khao", "Axon"], Points: 5 } });
  assert.equal(readFileSync(path.join(vault, "Work/Login.md"), "utf8"), '---\nProduct: ["[[Khao]]", "[[Axon]]"]\nPoints: 5\n---\n');

  const work = JSON.parse(await call("query_database", { database: "Work", where: { Product: "Khao" } }));
  assert.deepEqual(work.rows.map((r) => [r.Name, r.Product]).sort(), [["Login", ["Khao", "Axon"]], ["Menu", ["Khao"]]]);
  const products = JSON.parse(await call("query_database", { database: "Products", sort: "Name" }));
  assert.deepEqual(products.rows.map((r) => [r.Name, r.Work.sort(), r.Points]), [["Axon", ["Login"], 5], ["Khao", ["Login", "Menu"], 8]]);

  const bad = async (args) => (await client.callTool({ name: "update_note", arguments: args })).content[0].text;
  assert.match(await bad({ note: "Work/Menu", frontmatter: { Product: ["Nope"] } }), /not a page in Products/);
  assert.match(await bad({ note: "Areas/Products/Khao", frontmatter: { Work: ["Menu"] } }), /set "Product" on the pages/);

  // Renaming the related database keeps the relation pointing at it.
  await call("rename_note", { note: "Areas/Products", title: "Apps" });
  assert.match(readFileSync(path.join(vault, "Work.md"), "utf8"), /"database":"\[\[Areas\/Apps\]\]"/);
  await call("rename_note", { note: "Areas/Apps/Khao", title: "Khaoo" });
  const after = JSON.parse(await call("query_database", { database: "Work", where: { Product: "Khaoo" } }));
  assert.equal(after.rows.length, 2);
});

test("moving a page takes its sub-pages along and updates path links", async () => {
  mkdirSync(path.join(vault, "Inbox/Trip"), { recursive: true });
  writeFileSync(path.join(vault, "Inbox.md"), "");
  writeFileSync(path.join(vault, "Inbox/Trip.md"), "Plan.\n");
  writeFileSync(path.join(vault, "Inbox/Trip/Day 1.md"), "Hike.\n");
  writeFileSync(path.join(vault, "Areas.md"), "");
  writeFileSync(path.join(vault, "Links.md"), "[[Inbox/Trip]], [[Inbox/Trip/Day 1|day one]] and [[Trip]]\n");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "move setup");
  const r = JSON.parse(await call("move_note", { note: "Inbox/Trip", parent: "Areas" }));
  assert.equal(r.path, "Areas/Trip.md");
  assert.equal(readFileSync(path.join(vault, "Areas/Trip/Day 1.md"), "utf8"), "Hike.\n");
  assert.equal(readFileSync(path.join(vault, "Links.md"), "utf8"), "[[Areas/Trip]], [[Areas/Trip/Day 1|day one]] and [[Trip]]\n");
  assert.ok(!existsSync(path.join(vault, "Inbox")), "the emptied folder is removed");
  assert.equal(git("status", "--porcelain"), "");
  // A page whose sub-pages have all moved away leaves an empty folder behind; moving it still works.
  await call("move_note", { note: "Areas/Trip/Day 1", parent: "" });
  mkdirSync(path.join(vault, "Areas/Trip/Old/Empty"), { recursive: true });
  assert.equal(JSON.parse(await call("move_note", { note: "Areas/Trip", parent: "" })).path, "Trip.md");
  assert.equal(git("status", "--porcelain"), "");
  await call("move_note", { note: "Trip", parent: "Areas" });
  await call("move_note", { note: "Day 1", parent: "Areas/Trip" });
  const bad = await client.callTool({ name: "move_note", arguments: { note: "Areas/Trip", parent: "Areas/Trip/Day 1" } });
  assert.match(bad.content[0].text, /inside itself/);
});
