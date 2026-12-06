// Builds the Microsoft Store package: dist-store/Betelgeuse_<version>_x64.msix. Windows only.
//
// The app is built with the `store` feature (no in-app updater: the Store delivers updates) and
// packaged with the identity Partner Center assigned to the product. The package is left unsigned:
// the Store signs it on submission. To install it yourself first, sign it with a test certificate
// whose subject is the Publisher below (see CONTRIBUTING.md, Microsoft Store).
//
// `--skip-build` packages the last build in target/release instead of building again.

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// From Partner Center → Betelgeuse Notes → Product identity (Store ID 9N4HT5BDLW75).
const IDENTITY = {
  name: "DevianLabsStudio.BetelgeuseNotes",
  publisher: "CN=A22A8FF6-708A-40E7-82EA-C8B7FFBBC4D3",
  publisherDisplayName: "Devian Labs Studio",
  // Must be one of the product's reserved names.
  displayName: "Betelgeuse Notes",
};

if (process.platform !== "win32") {
  console.error("The Microsoft Store package can only be built on Windows.");
  process.exit(1);
}

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(desktop, "../..");
const tauri = join(desktop, "src-tauri");
const config = JSON.parse(readFileSync(join(tauri, "tauri.conf.json"), "utf8"));
// The Store wants four parts, the last one 0; a pre-release suffix (0.6.0-beta.1) is dropped.
const version = `${config.version.split(/[-+]/)[0]}.0`;
const release = join(process.env.CARGO_TARGET_DIR || join(root, "target"), "release");

if (!process.argv.includes("--skip-build")) {
  execFileSync("npx", ["tauri", "build", "--no-bundle", "--features", "store"], {
    cwd: desktop,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, VITE_STORE_BUILD: "1" },
  });
}

const layout = join(root, "target", "msix");
rmSync(layout, { recursive: true, force: true });
mkdirSync(join(layout, "Assets"), { recursive: true });
for (const exe of ["betelgeuse.exe", "betelgeuse-mcp.exe"]) {
  if (!existsSync(join(release, exe))) throw new Error(`${exe} isn't in ${release}: build the app first.`);
  copyFileSync(join(release, exe), join(layout, exe));
}
for (const logo of ["StoreLogo.png", "Square44x44Logo.png", "Square150x150Logo.png"]) {
  copyFileSync(join(tauri, "icons", logo), join(layout, "Assets", logo));
}

const xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const description = xml(config.bundle.shortDescription);
const visuals = (name) =>
  `<uap:VisualElements DisplayName="${xml(name)}" Description="${description}" BackgroundColor="transparent" ` +
  `Square150x150Logo="Assets\\Square150x150Logo.png" Square44x44Logo="Assets\\Square44x44Logo.png"/>`;

writeFileSync(
  join(layout, "AppxManifest.xml"),
  `<?xml version="1.0" encoding="utf-8"?>
<Package
  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:uap5="http://schemas.microsoft.com/appx/manifest/uap/windows10/5"
  xmlns:desktop4="http://schemas.microsoft.com/appx/manifest/desktop/windows10/4"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap uap5 desktop4 rescap">
  <Identity Name="${IDENTITY.name}" Publisher="${IDENTITY.publisher}" Version="${version}" ProcessorArchitecture="x64"/>
  <Properties>
    <DisplayName>${xml(IDENTITY.displayName)}</DisplayName>
    <PublisherDisplayName>${xml(IDENTITY.publisherDisplayName)}</PublisherDisplayName>
    <Logo>Assets\\StoreLogo.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0"/>
  </Dependencies>
  <Resources>
    <Resource Language="en-us"/>
  </Resources>
  <Applications>
    <!-- SupportsMultipleInstances: a console alias (below) requires it. Each agent starts its own
         betelgeuse-mcp, and the app could always be opened more than once, as any desktop program. -->
    <Application Id="Betelgeuse" Executable="betelgeuse.exe" EntryPoint="Windows.FullTrustApplication"
      desktop4:SupportsMultipleInstances="true">
      ${visuals(IDENTITY.displayName)}
      <Extensions>
        <!-- The MCP server, for AI agents: a stable command (%LOCALAPPDATA%\\Microsoft\\WindowsApps\\
             betelgeuse-mcp.exe) that survives updates. It belongs to the app's one entry, as wt.exe does
             to Windows Terminal: a second entry without a tile would be a "headless app", which the
             Store refuses. -->
        <uap5:Extension Category="windows.appExecutionAlias" Executable="betelgeuse-mcp.exe" EntryPoint="Windows.FullTrustApplication">
          <uap5:AppExecutionAlias desktop4:Subsystem="console">
            <uap5:ExecutionAlias Alias="betelgeuse-mcp.exe"/>
          </uap5:AppExecutionAlias>
        </uap5:Extension>
      </Extensions>
    </Application>
  </Applications>
  <Capabilities>
    <rescap:Capability Name="runFullTrust"/>
  </Capabilities>
</Package>
`,
);

/** makeappx.exe from the newest Windows SDK installed. */
function makeappx() {
  const kits = join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Windows Kits", "10", "bin");
  const sdks = readdirSync(kits).filter((d) => /^10\./.test(d)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  for (const sdk of sdks.reverse()) {
    const exe = join(kits, sdk, "x64", "makeappx.exe");
    if (existsSync(exe)) return exe;
  }
  throw new Error(`makeappx.exe not found under ${kits}: install the Windows SDK.`);
}

const out = join(root, "dist-store", `Betelgeuse_${config.version}_x64.msix`);
mkdirSync(dirname(out), { recursive: true });
execFileSync(makeappx(), ["pack", "/o", "/h", "SHA256", "/d", layout, "/p", out], { stdio: "inherit" });
console.log(`Microsoft Store package (${version}) → ${out.slice(root.length + 1)}`);
