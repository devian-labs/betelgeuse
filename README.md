<img src="brand/app-icon.png" alt="" width="96" align="right">

# Betelgeuse

A beautiful workspace for notes, docs and databases that stays yours. Every page is a plain Markdown file on your computer, and your AI agents can read only the pages you share.

[Website](https://betelgeuse.pro) · [Download](https://github.com/devian-labs/betelgeuse/releases/latest) · [User guide](apps/desktop/src-tauri/seed/Welcome.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

[![CI](https://github.com/devian-labs/betelgeuse/actions/workflows/ci.yml/badge.svg)](https://github.com/devian-labs/betelgeuse/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-orange.svg)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/lander/public/assets/editor-dark-1440.jpg">
  <img alt="The Betelgeuse editor with the Welcome guide open" src="apps/lander/public/assets/editor-light-1440.jpg">
</picture>

## Why Betelgeuse

- **Easy to use.** Type `/` for any block: headings, to-dos, callouts, tables, columns and more. Build databases with table, board and calendar views.
- **Your files, on your disk.** Pages are Markdown files in a folder you own, saved to git as you go. Open them in any editor, any time.
- **On every device.** Connect a private git repository and your computers and phone sync on their own in the background. A page changed in two places keeps both versions.
- **AI on your terms.** Connect Claude, Cursor or any MCP client and they can search, read and update your notes. You choose which pages they see, and you can undo anything they change.
- **Plugins for the rest.** Install what you need from the plugin store, on your computer or phone: [Finance](docs/content/plugins/finance.md) for budgets, investments and net worth, or [Media Library](docs/content/plugins/media-library.md) for your project files. Store plugins are signed, and their data stays in your pages. [Build your own](docs/content/developers/plugins.md) in TypeScript and React.

## Install

**Windows**: get it from the [Microsoft Store](https://apps.microsoft.com/detail/9N4HT5BDLW75) (listed as *Betelgeuse Notes*), which installs without a warning and keeps it up to date.

**Download** the latest version for macOS, Windows or Linux from [Releases](https://github.com/devian-labs/betelgeuse/releases/latest).
These builds aren't code-signed yet, so the first time you open the app, your OS asks you to confirm.

- **macOS:** System Settings → Privacy & Security → **Open Anyway**
- **Windows:** **More info** → **Run anyway**

**Android**: get it from [Google Play](https://play.google.com/store/apps/details?id=com.devianlabs.betelgeuse), or install `Betelgeuse_*_android.apk` from the same release (your phone may ask you to allow installs from your browser or files app). Then open **Settings → Sync** to connect the repository your workspace syncs with. The iOS app builds, but isn't distributed yet.

**[Web](https://app.betelgeuse.pro)** (preview): sign in with GitHub and open a repository as your workspace, with nothing to install. Your browser talks to GitHub directly, and we keep no copy of your pages. [Open it](https://app.betelgeuse.pro), or [run it yourself](apps/web/README.md).

**Or build it yourself.** You need [git](https://git-scm.com), [Node.js 20+](https://nodejs.org) and [Rust](https://rustup.rs). The script checks for anything else it needs.

```sh
git clone https://github.com/devian-labs/betelgeuse && cd betelgeuse
./scripts/install.sh          # macOS and Linux
.\scripts\install.ps1         # Windows (PowerShell)
```

## Connect your AI agents

Click **Connect agents** in the sidebar and copy the setup for Claude Code, Claude Desktop, Cursor or any other MCP client. The server comes with the app, so there's nothing else to install. On a Mac, for example:

```sh
claude mcp add betelgeuse -- /Applications/Betelgeuse.app/Contents/MacOS/betelgeuse-mcp --workspace ~/Betelgeuse
```

Every change an agent makes is saved as its own git commit, so you can review or undo it. Hide any page from agents in its `•••` menu. [More about agents](apps/desktop/src-tauri/seed/Welcome/Connect%20your%20AI%20agents.md).

## Learn more

A new workspace starts with a few sample pages. The full guide explains every feature, and you can [read it here](apps/desktop/src-tauri/seed/Welcome.md):

[Writing and blocks](apps/desktop/src-tauri/seed/Welcome/Writing%20and%20blocks.md) ·
[Databases](apps/desktop/src-tauri/seed/Welcome/Databases.md) ·
[History and sync](apps/desktop/src-tauri/seed/Welcome/History%20and%20sync.md) ·
[What AI agents can see](apps/desktop/src-tauri/seed/Welcome/What%20AI%20agents%20can%20see.md) ·
[Import](apps/desktop/src-tauri/seed/Welcome/Import.md) ·
[Plugins](apps/desktop/src-tauri/seed/Welcome/Plugins.md) ·
[Your files on disk](apps/desktop/src-tauri/seed/Welcome/Your%20files%20on%20disk.md) ·
[Keyboard shortcuts](apps/desktop/src-tauri/seed/Welcome/Keyboard%20shortcuts.md)

## Privacy

Your pages, their names and your repositories never reach us. Release builds send anonymous usage counts and error reports, with paths and names taken out, so we know what breaks. Turn them off in **Settings → Privacy**. Builds from source send nothing. [What's sent](https://betelgeuse.pro/privacy/).

## Status

Betelgeuse is an early preview. Search is basic, databases don't have formulas yet, and there's no sharing or comments. [Ideas and bug reports](https://github.com/devian-labs/betelgeuse/issues) are very welcome.

## Contributing

We'd love your help. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and look for [good first issues](https://github.com/devian-labs/betelgeuse/issues?q=is%3Aopen+label%3A%22good+first+issue%22).

## License

[MIT](LICENSE). Built by [Devian Labs](https://devianlabs.com). If Betelgeuse is useful to you, [sponsoring](https://betelgeuse.pro/sponsor/) helps fund signed builds.
