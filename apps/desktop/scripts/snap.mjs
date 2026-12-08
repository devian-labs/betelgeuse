// Builds the Snap Store package: dist-snap/betelgeuse_<version>_<arch>.snap. Linux only.
//
// The app is built with the `store` feature and VITE_STORE_BUILD (no in-app updater: the Snap Store
// delivers updates) as a .deb, which snap/snapcraft.yaml wraps. Packing needs snapcraft
// (`sudo snap install snapcraft --classic`) and LXD or Multipass for its build environment.
//
// `--skip-build` packages the last .deb instead of building again; `--deb-only` stops after the .deb
// (the Release workflow packs it with snapcore/action-build).

import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "linux") {
  console.error("The Snap package can only be built on Linux.");
  process.exit(1);
}

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(desktop, "../..");
const config = JSON.parse(readFileSync(join(desktop, "src-tauri/tauri.conf.json"), "utf8"));
const debs = join(process.env.CARGO_TARGET_DIR || join(root, "target"), "release/bundle/deb");
const out = join(root, "dist-snap");

if (!process.argv.includes("--skip-build")) {
  rmSync(debs, { recursive: true, force: true });
  execFileSync("npx", ["tauri", "build", "--bundles", "deb", "--features", "store"], {
    cwd: desktop,
    stdio: "inherit",
    env: { ...process.env, VITE_STORE_BUILD: "1" },
  });
}

const deb = readdirSync(debs).find((f) => f.endsWith(".deb") && f.includes(`_${config.version}_`));
if (!deb) throw new Error(`No ${config.version} .deb in ${debs}: build the app first.`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(join(debs, deb), join(out, "betelgeuse.deb"));
console.log(`${deb} → dist-snap/betelgeuse.deb`);

if (!process.argv.includes("--deb-only")) {
  execFileSync("snapcraft", ["pack", "--output", out], { cwd: root, stdio: "inherit" });
}
