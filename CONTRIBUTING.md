# Contributing

Thanks for helping! Bug reports, ideas, docs and code are all welcome. For bigger changes, open an issue or a [discussion](https://github.com/devian-labs/betelgeuse/discussions) first so we can agree on the approach.

## Set up

You need [Node.js 20+](https://nodejs.org), [Rust](https://rustup.rs) and git. On macOS, also run `xcode-select --install`. On Linux, install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/#linux).

```sh
git clone https://github.com/devian-labs/betelgeuse && cd betelgeuse
npm install      # installs every app and package (npm workspaces)
npm run app      # start the desktop app with hot reload
npm run lander   # start the website
npm test         # run all tests
```

To try things without touching your own notes, use a throwaway workspace: `BETELGEUSE_WORKSPACE=/tmp/bg-dev npm run app`.

### The mobile app

The mobile app keeps its workspace in the app's own storage on the phone, and syncs it with a git repository (**Settings → Sync**). You need the [Tauri mobile prerequisites](https://v2.tauri.app/start/prerequisites/#configure-for-mobile-targets): Xcode and CocoaPods for iOS; Android Studio's SDK and NDK and JDK 17 for Android.

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android

npm run ios -w @betelgeuse/mobile        # iOS simulator (or a connected iPhone) with hot reload

export ANDROID_HOME=~/Library/Android/sdk NDK_HOME=$ANDROID_HOME/ndk/<version>
export JAVA_HOME=<a JDK 17>
npm run android -w @betelgeuse/mobile    # Android emulator (or a connected phone) with hot reload
```

`npm run dev -w @betelgeuse/mobile` runs the mobile interface in a browser at http://localhost:1430, but pages only load inside the app. If `pod install` fails with a `gem list` error under rbenv, run the iOS commands with `RBENV_VERSION=system`.

## Where things are

| Folder | What's in it |
| --- | --- |
| `apps/desktop/` | The desktop app (Tauri). |
| `apps/desktop/src/` | The desktop app's entry point. Its interface is shared: see `packages/ui/`. |
| `apps/desktop/src-tauri/` | The desktop app's Rust side: its commands, file watching, import from Notion and Obsidian. |
| `apps/desktop/src-tauri/seed/` | The guide published as the website's "Using Betelgeuse" docs. |
| `apps/desktop/tests/` | Tests of the shared editor, databases and plugin runtime. |
| `apps/mobile/` | The iOS and Android app (Tauri). Its screens are its own and reuse the shared editor and databases; `src-tauri/gen/` holds the Xcode and Android Studio projects. |
| `apps/web/` | The web app (Next.js): the shared interface over a GitHub repository. `lib/vault.ts` is its copy of the workspace rules, `lib/workspace.ts` its sync. See its [README](apps/web/README.md). |
| `packages/starter-pages/` | The pages every new workspace starts with, in all the apps. They must stay exactly as the editor saves them: a test checks this. |
| `packages/ui/` | The interface all three apps share: the editor (`src/editor/`), databases (`src/database/`), sidebar and settings, and the plugin runtime. It reaches its host only through `src/platform/`, and must not import `@tauri-apps/*` anywhere else. |
| `apps/lander/` | The website ([betelgeuse.pro](https://betelgeuse.pro)). Run it with `npm run lander`. |
| `crates/betelgeuse-core/` | The workspace engine every app shares (Rust): pages, frontmatter, databases, links, trash and git. |
| `crates/betelgeuse-mcp/` | The MCP server that AI agents connect to (Rust, on the core). The desktop app bundles it; `tests/e2e.rs` drives it as an agent would. |
| `docs/content/` | The website's docs: installing, plugins, moving from Notion and Obsidian. |
| `brand/`, `scripts/` | Logos, the install-from-source scripts, versioning, plugin packaging and the daily stats (`scripts/stats.mjs`). |

New clients (a browser extension, say) go in `apps/`. Code shared between them goes in `packages/` (TypeScript) or `crates/` (Rust). All Rust crates form one Cargo workspace at the repo root, so `cargo test --workspace` tests them all and builds land in `target/`. Run a script in one workspace with `npm run <script> -w <name>`, e.g. `npm run typecheck -w @betelgeuse/desktop`.

## A few rules

- **Keep files readable.** Everything Betelgeuse saves must be plain Markdown that a person could edit by hand. A new block needs a Markdown form and a test in `apps/desktop/tests/markdown.test.mjs`.
- **Keep the apps in sync.** Changes to how pages, links or AI visibility work go in `crates/betelgeuse-core/` (the desktop app and the MCP server) and `apps/web/lib/vault.ts`.
- **Agents never see hidden pages.** New MCP tools must reach pages through `Workspace::files()` or `Workspace::find()` (`crates/betelgeuse-mcp/src/workspace.rs`).
- **Keep pull requests small**, and add light and dark screenshots for UI changes.
- **Telemetry never carries content.** Usage events (`track()` in `packages/ui/src/lib/telemetry.ts`) take only counts, versions and fixed labels: never a page's text, name or path, a folder, a repository or a person. Errors go through `scrub()` (`packages/ui/src/lib/scrub.ts`, with tests in `apps/desktop/tests/scrub.test.mjs`). Anything new that's sent must be described on the [privacy page](apps/lander/app/privacy/page.tsx) in the same pull request.

## Sign your commits (DCO)

Every commit needs a `Signed-off-by` line, which certifies you wrote the change or otherwise have the right to submit it under the project's MIT license, as set out in the [Developer Certificate of Origin](https://developercertificate.org). Git adds it for you:

```sh
git commit -s -m "Fix the board's drop target"
```

That appends `Signed-off-by: Your Name <you@example.com>` using your git name and email. Forgot? `git commit --amend -s` fixes the last commit, and `git rebase --signoff main` fixes every commit on your branch.

## Using AI tools

You're welcome to use AI coding tools, but you're the author: review everything they write, and leave out `Co-Authored-By` trailers and "Generated with" lines for the tool, in commits and in the pull request description. Commits that credit an AI tool can't be merged into `main`. If you use Claude Code, the `.claude/settings.json` in this repository already turns that attribution off.

## Releasing

```bash
git switch -c release/v0.2.0
npm run version:set 0.2.0          # writes the version everywhere it appears
git add -A && git commit -s -m "release: v0.2.0"
git push -u origin release/v0.2.0  # open a pull request and merge it once the checks pass
git switch main && git pull
git tag v0.2.0 && git push origin v0.2.0
```

`main` only takes changes through pull requests, so the version bump goes through one too. Only maintainers can push `v*` tags.

The tag starts the Release workflow. It runs the tests, checks that the tag matches the app version, then builds macOS (Apple Silicon and Intel), Windows, Linux (x64 and ARM64) and Android, and attaches the installers to a draft GitHub release. Review the draft and click **Publish**. A tag with a suffix, like `v0.2.0-beta.1`, makes a pre-release.

To try the builds without releasing, run the workflow by hand (**Actions → Release → Run workflow**): the installers are attached to the run as artifacts and nothing is published.

The release also packages every plugin in `plugins/` for the plugin store: `plugin-<id>-<version>.zip` and `plugins.json`, attached to the same release. Each zip is signed with the store key; the app only installs plugins signed with it.

The workflows use these Actions secrets. The first two rows are required for a release; without the others, that part is left out of the build rather than failing it.

| Secret | What |
|---|---|
| `PLUGIN_SIGNING_KEY` | The private key (PEM) made by `node scripts/plugin-keys.mjs`. Its public half is `apps/desktop/src-tauri/plugin-signing.pub`. |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Signs the in-app updates: the contents of the key file (`gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/betelgeuse-updater.key`), and its password if it has one. Its public half is in `tauri.conf.json`; a new key would need a new public key there, and apps already installed would refuse its updates. **Required for a tagged release**: without it, the release has no `latest.json`, and installed apps never hear about it. |
| `ANDROID_KEYSTORE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Signs the Android APK. |
| `UNSPLASH_ACCESS_KEY` | Built into the apps for cover photo search. |
| `POSTHOG_KEY` | Anonymous usage counts and error reports, and the daily stats (see [Telemetry and monitoring](#telemetry-and-monitoring)). Set `POSTHOG_HOST` as an Actions *variable* for an EU project. |
| `STATS_TOKEN` | A fine-grained token with *Administration: read* on this repository, for the GitHub traffic in the daily stats. |

## Microsoft Store

The Windows app is also in the Microsoft Store as **Betelgeuse Notes** (Partner Center product `9N4HT5BDLW75`, published by Devian Labs Studio). The Store build is an MSIX package:

- It is built with the `store` feature and `VITE_STORE_BUILD`, which leave out the in-app updater: the Store delivers updates.
- AI agents reach its MCP server through the package's command alias, `%LOCALAPPDATA%\Microsoft\WindowsApps\betelgeuse-mcp.exe`, which keeps working across updates. The Connect agents dialog shows it.
- It is unsigned; the Store signs it when you submit it.

Every run of the Release workflow builds it (job **Build (Microsoft Store)**, artifact `microsoft-store-msix`). On a Windows machine with the Windows SDK, `npm run store:build -w @betelgeuse/desktop` builds it into `dist-store/`.

To publish a version: download the artifact, then in Partner Center open **Betelgeuse Notes → Start update / submission → Packages**, upload the `.msix`, and submit. The package identity in `apps/desktop/scripts/msix.mjs` comes from **Product identity** in Partner Center and must not change.

To install the package before submitting it, sign it with a self-signed certificate whose subject is the package's Publisher (`CN=A22A8FF6-…`, in `msix.mjs`), trust that certificate, and open the `.msix`.

## Snap Store

The Linux app is also in the Snap Store (Ubuntu's App Center) as **betelgeuse**. The snap wraps a `.deb` of the app:

- It is built with the `store` feature and `VITE_STORE_BUILD`, which leave out the in-app updater: the Snap Store delivers updates.
- It is strictly confined, with access to non-hidden files in your home folder (`home`) and, once connected, external drives (`snap connect betelgeuse:removable-media`). The workspace defaults to the real `~/Betelgeuse`, not the snap's own `~/snap/betelgeuse/…`.
- AI agents reach its MCP server through the snap's command, `/snap/bin/betelgeuse.mcp`, which keeps working across updates. The Connect agents dialog shows it.

Every run of the Release workflow builds it for amd64 and arm64 (job **Build (Snap, …)**, artifacts `snap-amd64` and `snap-arm64`). On Linux, `npm run snap:build -w @betelgeuse/desktop` builds it into `dist-snap/` (it needs `snapcraft` and LXD or Multipass).

To publish a version: with the repository secret `SNAPCRAFT_STORE_CREDENTIALS` (the output of `snapcraft export-login --snaps=betelgeuse --acls=package_access,package_push,package_update,package_release -`), a release tag uploads both snaps to the `edge` channel. Try it with `sudo snap install betelgeuse --edge`, then promote it at [snapcraft.io](https://snapcraft.io/betelgeuse/releases) or with `snapcraft release betelgeuse <revision> stable`. Without the secret, download the artifacts and run `snapcraft upload --release=edge <file>.snap`.

The store listing (icon, screenshots, contact, categories) is edited at snapcraft.io under **Listing**; the summary and description come from `snap/snapcraft.yaml`.

## Plugins

Plugins live in `plugins/<id>/` and build against `packages/plugin-api`. `npm run plugins` typechecks and builds them all (CI runs it); a development build of the app (`npm run app`) loads them from their `dist/` folders. See the [plugin docs](https://betelgeuse.pro/docs/developers/plugins/).

## Updating the screenshots

`npm run screenshots -w @betelgeuse/lander` captures the app in light and dark for the README and website.

## Telemetry and monitoring

Release builds send anonymous usage counts and error reports to PostHog, unless the person turns them off in **Settings → Privacy**. What's sent is listed on the [privacy page](https://betelgeuse.pro/privacy/). Builds without the keys, including every build from source, send nothing.

| What | Where it's set up |
| --- | --- |
| Errors in the interface (all apps) | `packages/ui/src/lib/telemetry.ts`, started in each app's entry point |
| Rust panics (desktop and phone) | `crates/betelgeuse-core/src/telemetry.rs`, behind the `telemetry` feature |
| Errors in the web app's server | `apps/web/instrumentation.ts` |
| Usage counts | `track()` in `telemetry.ts`; the website's page views and download clicks are in `apps/lander/components/Analytics.tsx` |
| Downloads, stars and GitHub traffic | `scripts/stats.mjs`, daily in the **Stats** workflow. Run it yourself with `GITHUB_TOKEN=$(gh auth token) npm run stats`. |
| Health | `GET /api/health` on the web app (`?deep=1` also reaches GitHub and the plugin store), checked every 30 minutes with the website, the plugin store and the updater by the **Uptime** workflow, which opens an `outage` issue and closes it again |

The web app and the website send through their own address (`/ingest`), so their content security policies stay locked to themselves. To set up your own deployment, see `apps/web/.env.example`.

**Setting up PostHog.** One project holds everything. In its settings, turn on *Discard client IP data*, *Cookieless server hash mode* (the website relies on it) and *Error tracking*; the privacy page promises the first. Then add `POSTHOG_KEY` (the project API key) as an Actions secret, `POSTHOG_HOST` as an Actions variable if the project is in the EU (`https://eu.i.posthog.com`), and `NEXT_PUBLIC_POSTHOG_KEY` (plus `POSTHOG_REGION=eu` for the EU) on the two Vercel projects. For an EU project, also change `us` to `eu` in `apps/lander/vercel.json`.
