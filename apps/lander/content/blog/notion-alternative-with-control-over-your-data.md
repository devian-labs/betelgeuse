---
title: If you know Notion, you can use Betelgeuse, with more control over your data
description: Betelgeuse works like the Notion you know (blocks, slash commands, databases) but keeps every page as a Markdown file on your device. Here's how to move over.
date: 2026-12-18
author: team
tags: [Product, Guides, Local-first]
cover: ./cover.jpg
ogImage: ./og.jpg
coverAlt: A Roadmap database in Betelgeuse shown as a table, with status, priority and due dates
---
Notion taught a lot of us a better way to take notes: everything is a block, `/` gets you anything, and a page can become a database. If that's how you think, you already know how to use Betelgeuse.

The difference is where your work lives. In Notion, your workspace is on Notion's servers, and you reach it through Notion's apps. In Betelgeuse, every page is a plain Markdown file in a folder on your own device, kept in git, and synced through a repository you choose. Same habits, more control.

## What will feel familiar

Most of what you do in Notion every day works the same way in Betelgeuse.

| What you do in Notion | In Betelgeuse |
| --- | --- |
| Type `/` to add a block | Type `/`: headings, to-dos, callouts, toggles, columns, tables, code, images, databases |
| Nest pages inside pages | Sub-pages, as deep as you like |
| Link pages with `@` or `[[` | `[[` links, with backlinks on every page |
| Icons and covers | Icons and covers |
| Text colours and highlights | Text colours and highlights |
| Databases with table, board and calendar views | The same three views, with filters and sorts |
| Properties, relations and rollups | Typed properties, relations and rollups |
| Quick find | `⌘K` (Ctrl K on Windows and Linux) |

![The slash menu in Betelgeuse, listing blocks such as text, to-dos, headings, tables, lists and toggles](./slash-menu.jpg "Type / on an empty line and pick a block. If you've used Notion, your fingers already know this.")

### Databases you'll recognise

Databases are where Notion shines, and where most "Notion alternatives" fall short. In Betelgeuse a database has typed properties (text, number, select, multi-select, status, date, checkbox, URL, email), relations between databases, and rollups that count, sum or show the percentage done. Every row is a full page you can write in.

![A Roadmap database in Betelgeuse shown as a table, with status, priority, estimate and due date columns](./database-table.jpg "A database as a table. Switch to a board or calendar view from the tabs above it.")

The twist: each row is also a Markdown file in a folder, with its properties in the frontmatter. Your project tracker is readable in any text editor.

## What's different, and why it matters

### Your pages are files on your device

There's no workspace on our servers, because we don't run one. A page called *Ideas* is `Ideas.md` in a folder on your computer. Open it in any editor, back it up any way you like, and keep using it even if Betelgeuse disappears tomorrow. No export step, no lock-in.

### Every edit is saved to history

Your workspace is a git repository. Betelgeuse commits your changes as you go, and every page has a full history you can preview and restore from. That history is on your disk, with no plan limit on how far back it goes.

![A page's history in Betelgeuse, with a list of past versions, who made each one, and a Restore button](./page-history.jpg "Every version of every page, on your own disk. Restoring is a new commit, so you can undo that too.")

### Sync through a repository you own

Connect a private repository on GitHub, GitLab or any git host, and your computers and Android phone sync through it in the background. The cloud copy is yours, in your account, and you can see and move it any time.

### AI on your terms

Betelgeuse comes with an MCP server, so Claude, Cursor and other AI agents can search, read and edit your notes. You choose which pages they can see (hide a page in one click, or only share the pages you pick), and every change an agent makes is its own commit you can undo. You bring the AI you already use; there's no AI add-on to buy.

### Free and open source

Betelgeuse is MIT licensed, with no paid tier, no per-seat pricing and no account for the desktop and phone apps. The [code is on GitHub](https://github.com/devian-labs/betelgeuse).

## Moving from Notion in four steps

Betelgeuse imports a Notion export with its pages, sub-pages, databases, icons, covers, colours, callouts, toggles, columns, images and links.

1. **Export from Notion.** Open **Settings → General → Export all workspace content**. Choose **HTML**, set **Include content** to **Everything**, and turn on **Include subpages** and **Create folders for subpages**.
2. **Import into Betelgeuse.** Click **Import** at the bottom of the sidebar, choose **Notion**, and pick the `.zip`. No need to unzip it.
3. **Tidy up.** Everything lands under a new *Notion import* page, as one commit you can undo. Move pages wherever you like; links follow them.
4. **Sync your devices.** Connect a repository in **Settings → Git & sync** to have your workspace on your other computers and phone.

> [!TIP]
> Choose **HTML**, not *Markdown & CSV*. Notion's Markdown export leaves out icons, covers, colours, toggles and columns, and doesn't say what type each database property is.

Images hosted by Notion are downloaded into your workspace, so nothing depends on Notion afterwards. The [full migration guide](/docs/migrate/notion/) covers every detail.

## What to know before you switch

Betelgeuse is an early preview, and some things you may rely on in Notion aren't there yet:

- **No real-time collaboration, sharing or comments.** Betelgeuse is built for your own notes first.
- **No database formulas yet.** Formula values come across from Notion as they were when you exported, but don't recalculate. Rollups work.
- **Notion's views, filters and sorts aren't in its export**, so each database gets a table view (plus a board or calendar where it fits), and you add your own views again.
- **Comments, page history, synced blocks and automations** aren't in Notion's export either, so they stay behind.

If you use Notion mainly as a personal workspace for notes, docs, tasks and trackers, those gaps are small, and what you get in return is your data, on your devices, for good.

## Frequently asked questions

### Is Betelgeuse a Notion alternative?

Yes, for personal notes, docs and databases. It works the way Notion does (blocks, slash commands, databases with table, board and calendar views), but stores everything as Markdown files you own instead of on a company's servers.

### Will my Notion databases come across?

Yes. Each database becomes a Betelgeuse database with every row as a page. Properties keep their type, and relations between databases you imported stay relations.

### Can I try Betelgeuse without leaving Notion?

Yes. Import a copy of your workspace and use both side by side. Importing changes nothing in Notion, and the import is a single commit you can undo.

### Does Betelgeuse work on my phone?

Yes, on Android, from [Google Play](https://play.google.com/store/apps/details?id=com.devianlabs.betelgeuse). The iPhone app builds, but isn't in the App Store yet. In any browser, the [web app](https://app.betelgeuse.pro) opens a GitHub repository as your workspace.

[Download Betelgeuse](/#download) and bring your Notion workspace with you.
