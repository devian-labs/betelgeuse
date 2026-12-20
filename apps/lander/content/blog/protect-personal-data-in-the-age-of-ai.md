---
title: Why it's necessary to protect your personal data in the age of AI
description: AI makes personal data more valuable and easier to mine than ever. Why your notes need protecting now, and practical steps to keep control of them.
date: 2026-12-14
author: team
tags: [Privacy, AI, Local-first]
cover: ./cover.jpg
ogImage: ./og.jpg
coverAlt: Betelgeuse's AI agents settings, choosing which pages AI agents can see
---
Think about what's in your notes app. Plans you haven't told anyone about. Health worries, money, passwords you swore you'd move somewhere safer. Drafts of hard conversations. Notes from meetings at work. For many of us, it's the most honest record of our lives that exists anywhere.

That was already worth protecting. In the age of AI, it's worth protecting much more carefully, for reasons that are new.

## What's changed with AI

### Personal text has become valuable raw material

AI models are built from enormous amounts of text, and the most useful text is the kind people write naturally: questions, explanations, plans, notes. That makes the words in your documents more valuable to companies than ever before.

Many online services reserve the right, in their terms, to use what you store with them to improve their products, and terms can change after you've signed up. Even where a service promises not to train on your content today, your data still sits on their servers, under their policies, for as long as they keep it.

### AI makes it cheap to read everything

Not long ago, a pile of thousands of personal notes was protected partly by being tedious. Nobody would read it all. Today an AI system can read, summarise and search all of it in minutes, and draw conclusions you never wrote down: your routines, your relationships, your finances, your health.

That changes what a leak, a breach or a careless permission means. Exposed data is no longer just exposed; it's instantly understood.

### AI agents act on your behalf

AI assistants increasingly don't just answer questions. They connect to your apps, read your files, and make changes for you. That's genuinely useful, and it's why we built AI support into Betelgeuse. But an agent that can see everything can also be misled: text it reads can try to trick it into revealing or changing things it shouldn't (a problem known as prompt injection). The more an agent can reach, the more there is to lose.

## Principles for keeping control

You don't have to give up AI to protect yourself. You need a few habits, and tools that support them.

### 1. Keep your data where you control it

Prefer tools that store your information on your own devices, in formats you can read without them. If a company holds the only copy of your notes, your privacy depends on its policies, its security and its future. If the files are on your disk, it depends on you.

### 2. Give AI the least access it needs

An AI assistant helping with a project doesn't need your journal. Look for tools that let you decide, page by page, what AI can see, and default to sharing less.

### 3. Make every AI change visible and reversible

If an assistant edits your work, you should be able to see exactly what it changed and undo it. Changes you can't review are changes you can't trust.

### 4. Choose software you can verify

Privacy promises are easy to write. Open-source software lets anyone check what it actually does with your data, and lets you keep using it even if the company behind it changes course.

### 5. Read what's sent, and turn off what you don't want

Apps often send usage data and error reports. That can be harmless, but you should be able to see exactly what's sent and switch it off.

## How Betelgeuse puts this into practice

We built Betelgeuse around these principles, because we wanted a notes app we'd trust with our own lives.

**Your pages stay on your devices.** Every page is a plain Markdown file in a folder on your computer. There's no Betelgeuse account and no Betelgeuse server holding your notes. To sync, you connect a private git repository that *you* own, on GitHub, GitLab or any git host.

**You choose what AI agents can see.** AI agents such as Claude and Cursor connect through Betelgeuse's built-in MCP server. Hide any page, and its sub-pages, from AI in one click, or switch the whole workspace to *only pages I share*, so agents see nothing until you choose. Hidden pages are left out of every search, listing and tool, and commit messages say "private page" instead of naming them.

![Betelgeuse's AI agents settings: a choice between all pages except ones you hide, or only pages you share, and a list of pages hidden from agents](./ai-settings.jpg "Settings → AI agents: decide what agents can see, and review every page you've hidden or shared.")

**Read-only when you want it.** Turn on read-only access and an agent can search and read, but never create, edit or delete.

**Every agent change is its own commit.** Each write an agent makes is saved as a separate git commit under the agent's name, marked with a robot icon in the page's history. See what it did, and restore the earlier version in a click.

![The Connect your AI agents dialog, with a read-only switch and lists of the read and write tools agents can use](./agent-commits.jpg "Every write tool an agent can use is a git commit you can review or undo.")

**Open source, with nothing hidden.** Betelgeuse is MIT licensed, and its [source code](https://github.com/devian-labs/betelgeuse) is public. The apps send anonymous usage counts and error reports, with file paths, page names and text stripped out first, and never the contents of your pages. Turn both off in **Settings → Privacy**. Our [privacy page](/privacy/) lists exactly what's sent, and builds you make from source send nothing at all.

> [!IMPORTANT]
> Page visibility applies to agents that use Betelgeuse's MCP server. An agent or program you give direct access to the workspace folder can still read the files, so connect agents through Betelgeuse, and grant folder access with care. And when an agent reads a page, it may send it to its AI provider, under that provider's terms.

## A quick checklist

- [ ] Know where your notes are stored, and who else can read them
- [ ] Keep a copy of your important notes in a format you can open without the app
- [ ] Before connecting an AI assistant, decide what it should and shouldn't see
- [ ] Prefer AI tools whose changes you can review and undo
- [ ] Check your apps' privacy settings, and turn off what you don't need
- [ ] Read the data policy of any AI provider you connect

## Frequently asked questions

### Can I use AI with my notes without giving up privacy?

Yes, if you control the access. Keep your notes on your own device, share only the pages an assistant needs, and use tools that record every change it makes. In Betelgeuse, you can hide pages from agents or share only the pages you pick, and make agents read-only.

### Does Betelgeuse train AI on my notes?

No. Your pages never reach us: they stay on your devices and in the repository you choose. We don't run AI models, and there's nothing of yours for us to train on.

### Is local-first software more private than the cloud?

Local-first software keeps your primary copy on your own device, so your privacy doesn't depend on a company's servers, policies or security. You can still sync, through a service you choose, such as a private git repository.

---

Your notes are some of the most personal data you'll ever create. [Download Betelgeuse](/#download) and keep them yours, with AI on your terms.
