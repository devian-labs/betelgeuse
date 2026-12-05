// Builds the MCP server (crates/betelgeuse-mcp) and puts it where Tauri bundles it from:
// src-tauri/binaries/betelgeuse-mcp-<target triple>[.exe] (`bundle.externalBin`). Installed apps
// then have it next to their own executable, and `tauri dev` copies it next to the dev build.
//
// Tauri runs this before every build with TAURI_ENV_TARGET_TRIPLE and TAURI_ENV_DEBUG set; run by
// hand (`npm run mcp:build`) it makes a debug build for this computer. `--release` forces a release build.

import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(desktop, "../..");
const targetDir = process.env.CARGO_TARGET_DIR || join(root, "target");
const host = execFileSync("rustc", ["-vV"], { encoding: "utf8" }).match(/^host: (\S+)/m)[1];
const target = process.env.TAURI_ENV_TARGET_TRIPLE || host;
const release = process.argv.includes("--release") || process.env.TAURI_ENV_DEBUG === "false";
const profile = release ? "release" : "debug";
const exe = (triple) => (triple.includes("windows") ? ".exe" : "");

/** Builds for one target; the path of the program it made. */
function build(triple) {
  const args = ["build", "-p", "betelgeuse-mcp", ...(release ? ["--release"] : [])];
  // Build for this computer without --target, so the app's own build reuses the shared crates.
  if (triple !== host) args.push("--target", triple);
  execFileSync("cargo", args, { cwd: root, stdio: "inherit" });
  return join(targetDir, ...(triple === host ? [] : [triple]), profile, `betelgeuse-mcp${exe(triple)}`);
}

const out = join(desktop, "src-tauri/binaries", `betelgeuse-mcp-${target}${exe(target)}`);
mkdirSync(dirname(out), { recursive: true });
if (target === "universal-apple-darwin") {
  // One program for both Mac architectures.
  const parts = ["aarch64-apple-darwin", "x86_64-apple-darwin"].map(build);
  execFileSync("lipo", ["-create", "-output", out, ...parts], { stdio: "inherit" });
} else {
  copyFileSync(build(target), out);
}
console.log(`MCP server (${profile}) → ${out.slice(root.length + 1)}`);
