---
title: Install Betelgeuse
description: Get Betelgeuse for macOS, Windows (Microsoft Store or installer), Linux or Android (Google Play), or build it from source with one command, then open your first workspace of Markdown notes.
---
Pick your device. You'll be writing in a minute.

## Windows

Get it from the [Microsoft Store](https://apps.microsoft.com/detail/9N4HT5BDLW75), where it's called *Betelgeuse Notes*. No warnings, and it updates itself.

Prefer an installer? Grab the `.exe` or `.msi` from the [releases page](https://github.com/devian-labs/betelgeuse/releases/latest). It isn't code-signed yet, so Windows asks once: click **More info**, then **Run anyway**.

## macOS

Download the `.dmg` for Apple Silicon or Intel from the [releases page](https://github.com/devian-labs/betelgeuse/releases/latest). It isn't code-signed yet, so the first launch needs a nudge: open it once, then go to **System Settings → Privacy & Security** and click **Open Anyway**.

## Linux

The [releases page](https://github.com/devian-labs/betelgeuse/releases/latest) has an AppImage, plus `.deb` and `.rpm` packages. For the AppImage, make it executable and open it.

## Android

Get it from [Google Play](https://play.google.com/store/apps/details?id=com.devianlabs.betelgeuse), which keeps it up to date. Or sideload `Betelgeuse_*_android.apk` from the [releases page](https://github.com/devian-labs/betelgeuse/releases/latest).

Your pages, databases and phone-friendly plugins like [Finance](/docs/plugins/finance/) all come along. To share one workspace with your computer, connect both to the same repository: see [History and sync](/docs/guide/history-and-sync/#on-your-phone).

An iPhone app builds, but isn't in the App Store yet. Publishing it needs an Apple developer account, which [sponsors](/sponsor/) would fund.

## In your browser

The [web app](https://app.betelgeuse.pro) is a preview with nothing to install. Sign in with GitHub, pick a repository, and it becomes your workspace. Your browser talks to GitHub directly, so your pages never pass through us. AI agents and importing need the desktop app.

## Build it yourself

No warnings, no waiting for a release. You need [git](https://git-scm.com), [Node.js 20+](https://nodejs.org) and [Rust](https://rustup.rs); the script checks for the rest.

```sh
git clone https://github.com/devian-labs/betelgeuse && cd betelgeuse
./scripts/install.sh          # macOS and Linux
.\scripts\install.ps1         # Windows (PowerShell)
```

## Your first workspace

On first launch you get a workspace, a folder of Markdown files kept in git, with a few sample pages to play with. Connect a repository that already has pages and those replace the samples, keeping anything you've written. Already have an Obsidian vault? Point Betelgeuse at it under **Settings → Workspace → Open another…**

Moving house? See [Move from Notion](/docs/migrate/notion/) or [Move from Obsidian](/docs/migrate/obsidian/). Otherwise, on to [Writing and blocks](/docs/guide/writing-and-blocks/).
