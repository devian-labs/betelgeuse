---
icon: 🧱
tags: [guide, editor]
---
Everything on a page is a block: a paragraph, a heading, a list, a table. Add them, move them, nest them, colour them. Each one is saved as Markdown you could read in Notepad.

## Adding blocks

- **Type `/`** and pick from the menu. Keep typing to filter: `/todo`, `/col`, `/emb`.
- **Hover a block and click `+`** to add one below it.
- **Or type Markdown** at the start of a line, if your fingers already know it:

| Type                             | To get            |
| -------------------------------- | ----------------- |
| `#`, `##` or `###`, then a space | Heading 1, 2 or 3 |
| `-`, then a space                | Bulleted list     |
| `1.`, then a space               | Numbered list     |
| `[]`, then a space               | To-do list        |
| `>`, then a space                | Quote             |
| Three backticks, then a space    | Code block        |
| `---`                            | Divider           |

## Moving and changing blocks

Hover a block and grab the `⋮⋮` handle on its left.

- **Drag** it to move the block.
- **Click** it for **Turn into**, **Color**, **Duplicate** (`⌘D`) and **Delete**. The menu has a search box, too.
- `⌘⌥0` to `⌘⌥8` switch the block's type without the mouse. See [[Keyboard shortcuts]].

## Every block

### Text and headings

Plain text is a paragraph. Three levels of heading build the outline on the right.

### Lists

- Bulleted lists
  - Tab nests an item, Shift-Tab brings it back
- Another item

1. Numbered lists
2. Count for you

- [ ] To-do lists
- [x] Click a box to tick it

### Toggle

<details>
<summary>Click the arrow to open this toggle</summary>

Toggles keep things tucked away until you need them. Anything fits inside, and open or closed is remembered.

</details>

### Quote

> Quotes set words apart from the rest of the page.

### Callout

> [!yellow] 💡
> Callouts make things stand out. Click the icon to change it, and pick a background under **Color** in the block menu. See [[Formatting and colours]].

### Divider

A line across the page:

---

### Table

`/Table` adds one with a header row. Tab moves to the next cell, and adds a row at the end.

| Star       | Constellation | Colour |
| ---------- | ------------- | ------ |
| Betelgeuse | Orion         | Red    |
| Rigel      | Orion         | Blue   |
| Sirius     | Canis Major   | White  |

### Code

```js
// Pick the language from the menu at the top of this block.
// Hover the block for Wrap and Copy. Tab indents.
const greet = (name) => `Hello, ${name}!`;
```

### Image

Paste an image or drag one in, and it's copied into the workspace's hidden `.assets/` folder, so it lives (and syncs) with your pages. `/Image` works too: **Upload** a file, or paste a link and click **Embed image**.

### Bookmarks and embeds

Paste a link on an empty line and Betelgeuse asks how you'd like it:

- **Link** keeps it as text. Keep typing or press `Esc` and that's what you get.
- **Bookmark** turns it into a card with the page's title, description and image.
- **Embed** puts the thing itself in your page: YouTube, Vimeo, Loom, Spotify, Figma, CodePen, Google Docs and Maps, OpenStreetMap, PDFs, or any site that allows it. Sites that refuse get a bookmark instead.

`/Bookmark` and `/Embed` ask for the address. Changed your mind? Hover the card and pick another view, or use **Show as** in the block menu.

Cards fetch their title and image from the linked site (the web app asks our server, since browsers can't read other sites). Prefer not? **Settings → Privacy** can stop that, and make embeds wait for a click.

### Columns

<div class="columns">
<div class="column">

`/2 columns`, `/3 columns` and `/4 columns` put blocks side by side.

</div>
<div class="column">

Each column takes any blocks you like: lists, callouts, code.

</div>
</div>

### Pages, links and databases

- `/Page` makes a sub-page right where you typed. See [[Pages and sub-pages]].
- `/Link to page` links an existing page, same as typing `[[`. See [[Links and backlinks]].
- `/Database – Inline` puts a database inside the page; `/Database – Full page` makes it a sub-page. See [[Databases]].
- `/Date or reminder` drops in today's date.

## How blocks are stored

Every block has a Markdown form that other apps understand. Open this page's file in a text editor and see for yourself.

| Block           | Markdown                                                 |
| --------------- | -------------------------------------------------------- |
| Heading         | `## Heading`                                             |
| Bulleted list   | `- item`                                                 |
| Numbered list   | `1. item`                                                |
| To-do           | `- [ ] task` and `- [x] done`                            |
| Quote           | `> text`                                                 |
| Callout         | `> [!yellow] 💡`, then `> text` lines                    |
| Toggle          | `<details><summary>…</summary>…</details>`               |
| Columns         | `<div class="columns"><div class="column">…</div></div>` |
| Divider         | `---`                                                    |
| Code            | Three backticks and the language                         |
| Image           | `![description](link)`                                   |
| Bookmark        | `[Page title](link "bookmark")`                          |
| Embed           | `![Video title](link "embed")`                           |
| Page link       | `[[Ideas]]`                                              |
| Inline database | `![[Roadmap]]`                                           |
| Colour          | `<span data-color="red">…</span>`                        |

> [!gray] 📁
> Opening and saving a page never reformats it, so your git history shows only real changes. See [[Your files on disk]].
