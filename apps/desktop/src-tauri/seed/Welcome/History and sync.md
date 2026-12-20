---
icon: 🕰️
tags: [guide, git]
---
Your workspace is a git repository, so every version of every page is kept.

## Saving

Pages save as you type. The top bar shows "Saving…" and then when the page was last edited. There's nothing to press.

## Commits

- After **8 seconds** without changes, Betelgeuse commits everything that changed, with a message such as "Update Welcome".
- Press `⌘S`, or click the commit button at the bottom of the sidebar, to commit right away. Its badge counts the uncommitted changes.
- Every change an agent makes is its own commit. See [[Connect your AI agents]].

**Settings → Git &amp; sync** shows the branch and the number of commits. You can also change the auto-commit delay there, from 5 seconds to 5 minutes, or turn it off, and set the name and email used for commits in this workspace.

## Page history

Click the clock in a page's top bar to open its history: every commit that changed the page, newest first, with who made it and when. Commits made by agents have a robot icon.

1. Click a commit to preview the page as it was.
2. Click **Restore** to bring that version back.
3. The restore is a new commit, so you can undo it the same way.

## Syncing with GitHub, GitLab or any git server

Sync keeps your workspace the same on every computer and phone you use, through a private git repository you control.

1. Create an empty, private repository on GitHub, GitLab or another git host.
2. Open **Settings → Git &amp; sync**, paste the repository's HTTPS or SSH address under **Remote repository** and click **Save**.
3. Click **Test connection**, then **Push** to upload your workspace.

From then on, Betelgeuse **syncs on its own**: once you've stopped editing for a moment, it pulls what changed elsewhere and pushes your changes, every 5 minutes and whenever you come back to the window. Change how often, or turn it off, with **Sync automatically** in **Settings → Git &amp; sync**. To sync right away, click the sync button at the bottom of the sidebar, or **Sync (pull + push)** in Settings.

Betelgeuse uses the git installed on your computer and its credentials, such as SSH keys, a credential helper or the GitHub CLI. Without Git installed, history, commits and restoring versions still work; only syncing needs it, so install it from [git-scm.com](https://git-scm.com) when you want to sync.

### On your phone

The Betelgeuse phone app syncs with the same repository:

1. On your phone, open **Settings → Sync** and tap **Sign in with GitHub**.
2. Enter the code it shows on GitHub, choose the repository, and tap **Connect**. If it isn't in the list, tap **Give access to another repository**.

For GitLab, Bitbucket or another host, tap **Use an access token instead**: paste the repository's HTTPS address and an access token from your host (the app links to the page that makes one).

Your pages download, and from then on the phone syncs every couple of minutes while it's open, and soon after you change something.

### When a page changed in two places

If a page was edited on two devices between syncs, sync never stops half-way and nothing is lost: the other device's version takes the page's place, and yours is kept beside it as "*Page* (conflicted copy)". Betelgeuse tells you when that happens. Copy what you need across, then delete the copy.

> [!orange] ⚠️
> On one computer, if you and an agent edit the same page at the same moment, the last save wins, but git keeps both versions.

## Keeping a page on this computer

Some pages shouldn't leave your computer, even for a private repository: a diary, passwords, notes for your therapist. Open the page's **•••** menu and turn on **Keep on this device only**. A cloud in the top bar and the sidebar marks it.

- The page, its sub-pages and the images only it uses are never committed, so they're never pushed or synced. They stay in your workspace folder.
- If the page was synced before, it leaves the repository, and your other devices remove their copy when they next sync. The versions committed before stay in the repository's history.
- The setting is `sync: false` in the page's frontmatter, so it stays with the page when you rename or move it.
- If another device syncs a page with the same name, yours moves aside as "*Page* (on this device)" rather than being replaced.

**Settings → Git &amp; sync** lists these pages, with **Sync again** for each. You can also keep other files here, with patterns written as in a `.gitignore` file (for example `*.secret`). Those are saved on this computer only.

## Using git yourself

It's an ordinary repository, so any git tool works on it:

```bash
cd ~/Betelgeuse
git log --oneline -5
```

Deleted pages are in git history too. See [[Trash]] and [[Your files on disk]].
