---
title: Betelgeuse is the best open-source notes app that works across all your devices
description: A free, open-source notes app for Mac, Windows, Linux, Android and the web. Your pages are Markdown files you own, synced through git, with AI on your terms.
date: 2026-12-21
author: team
tags: [Product, Open source, Local-first]
cover: ./cover.jpg
ogImage: ./og.jpg
coverAlt: The Betelgeuse editor on a Mac, with the Welcome page open beside a sidebar of pages
featured: true
---
Most notes apps make you choose. The polished ones keep your notes on their servers, behind a subscription. The private ones store plain files, but look and feel like a text editor, and getting them onto your phone is a weekend project.

Betelgeuse is built so you don't have to choose. It's a block-based workspace for notes, docs and databases that's pleasant to write in, runs on every device you own, and keeps every page as a plain Markdown file that's yours. It's free, open source under the MIT license, and has no account to sign up for.

Here's what we think the best notes app has to get right, and how Betelgeuse does each.

## 1. It should work on every device you use

Your notes are only useful if they're with you. Betelgeuse runs on:

| Device | How to get it |
| --- | --- |
| **Windows** | The [Microsoft Store](https://apps.microsoft.com/detail/9N4HT5BDLW75) (as *Betelgeuse Notes*), or an `.exe` / `.msi` installer |
| **macOS** | A `.dmg` for Apple Silicon and Intel |
| **Linux** | AppImage, `.deb` and `.rpm` |
| **Android** | [Google Play](https://play.google.com/store/apps/details?id=com.devianlabs.betelgeuse), or the `.apk` |
| **Any browser** | The [web app](https://app.betelgeuse.pro) (in preview), on a GitHub repository |

All of them open the same workspace. Connect a private git repository on GitHub, GitLab or any git host, and your computers and phone keep themselves in step: Betelgeuse pulls and pushes in the background once you stop typing. If you edit the same page on two devices before they sync, both versions are kept, so nothing is silently overwritten.

![The Betelgeuse Android app's sync screen, showing a GitHub repository and that it last synced just now](./phone-sync.jpg "On Android, sync takes a GitHub sign-in and a repository. GitLab and other hosts work with an access token.")

There's no Betelgeuse server in the middle. Your devices talk to *your* repository, so the copy in the cloud is one you control, and you can see, clone or move it any time.

## 2. Your notes should be files you own

Every page in Betelgeuse is a `.md` file in a folder on your computer. A page's sub-pages live in a folder of the same name. Icons, tags and covers sit in a few lines of frontmatter at the top of the file. Databases are folders too, with each row a page.

That sounds like a technical detail, but it's the whole point:

- **You can open your notes in anything.** VS Code, Vim, Obsidian, `grep`. Nothing is locked in a format only one app can read.
- **You can leave whenever you like.** There's no export step, because there's nothing to export. The folder *is* your notes.
- **Your notes outlive the app.** Plain text from the 1970s still opens today. A proprietary database from five years ago often doesn't.

## 3. It should never lose anything

The workspace folder is a git repository. Pages save as you type, and every few seconds of quiet, Betelgeuse commits what changed. Click the clock on any page and you'll see every version of it, newest first. Restoring an old version is itself a new commit, so even an undo can be undone.

You don't need to know anything about git to get this. It just means you have a full history of every page, for free, on your own disk.

## 4. It should be easy, not just powerful

Open Betelgeuse and it feels like the block editors you already know:

- **Type `/`** on an empty line for any block: headings, to-dos, callouts, toggles, tables, columns, code, images and databases.
- **Press `⌘K`** (Ctrl K on Windows and Linux) to jump to any page.
- **Type `[[`** to link to another page. Every link is also a backlink on the page it points to.
- **Drag blocks** to move them, and give text a colour or highlight.

![The Betelgeuse editor with the Welcome page open: a sidebar of pages, and a page with a callout and a to-do list](./editor.jpg "The editor: blocks, callouts and to-dos, stored as Markdown.")

### Databases, still in plain Markdown

Projects, reading lists, habit trackers and content calendars need more than a page. Betelgeuse databases have typed properties (text, number, select, status, date, checkbox, URL and more), relations and rollups, and three views: **table**, **board** and **calendar**.

![A Roadmap database in Betelgeuse shown as a board, with cards grouped into Not started, In progress and Done](./databases.jpg "A database as a board. Each card is a page, and each page is a Markdown file.")

## 5. AI should work for you, on your terms

Betelgeuse comes with an MCP server, so AI agents like Claude Code, Claude Desktop and Cursor can search, read and update your notes. Click **Connect agents**, copy the setup for your client, and that's it.

![The Connect your AI agents dialog, with setup for Claude Code, Claude Desktop, Cursor and HTTP, and lists of read and write tools](./agents.jpg "Copy-paste setup for any MCP client, with a read-only switch.")

Two things make this safe to use with your real notes:

1. **You choose what agents can see.** Hide any page (and its sub-pages) from AI in one click, or switch the workspace to *only pages I share*. Hidden pages are left out of every search, listing and tool.
2. **Every change an agent makes is its own commit.** You can see exactly what it did, and undo it like any other edit.

## 6. It should be open source

A notes app holds some of the most personal things you'll ever write. You shouldn't have to take anyone's word for what happens to them. Betelgeuse's [source code](https://github.com/devian-labs/betelgeuse) is public, MIT licensed, and you can build it yourself with one command. The desktop and phone apps send anonymous usage counts and error reports, which you can turn off in **Settings → Privacy**, and never your pages. [Our privacy page](/privacy/) lists exactly what's sent.

## What Betelgeuse doesn't do yet

Being honest about the gaps matters more than a feature list. Betelgeuse is an early preview, and today:

- there's no real-time collaboration, sharing or comments
- databases have rollups but no formulas yet
- search is basic
- the iPhone app builds, but isn't in the App Store yet

If those are deal-breakers for you right now, that's fair. If they aren't, you get a notes app that's free, private, fast and yours.

## Get started

1. **[Download Betelgeuse](/#download)** for your computer, or get it on [Google Play](https://play.google.com/store/apps/details?id=com.devianlabs.betelgeuse).
2. Start writing. Your first workspace comes with a short guide to everything above.
3. When you want it on another device, [connect a repository](/docs/guide/history-and-sync/).

Coming from somewhere else? Betelgeuse imports from [Notion](/docs/migrate/notion/), and opens an [Obsidian](/docs/migrate/obsidian/) vault as it is.

## Frequently asked questions

### Is Betelgeuse really free?

Yes. It's open source under the MIT license, with no subscription, paid tier or account. You can [sponsor](/sponsor/) the project if you'd like to support it.

### Does Betelgeuse work offline?

Yes. The desktop and phone apps work entirely on your device, and sync when you're back online.

### Where are my notes stored?

In a folder on your computer (`~/Betelgeuse` by default), as Markdown files in a git repository. They only leave your device if you connect a git remote to sync, and then they go to the repository you chose.

### Can I use Betelgeuse with my Obsidian vault?

Yes. Open your vault under **Settings → Workspace → Open another…**. Your files stay as they are.
