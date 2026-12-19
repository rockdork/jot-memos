# Jot Memos · Quick-Capture Inspiration Memos for Obsidian

[简体中文](README.zh.md) | **English**

Jot Memos is a flomo-style inspiration inbox that lives in Obsidian's right sidebar. Hit one hotkey, jot down a thought, and get back to what you were doing. Every memo is saved as plain Markdown in your vault — no proprietary database, no folder-bound "project pages", no friction.

> **Keywords:** Obsidian quick capture · inspiration memos · idea inbox · flomo alternative · scratchpad notes · sticky notes · right sidebar notes · Markdown notes · #tags · share as image

![Jot Memos panel](assets/jot-memos-panel.png)

## Why Jot Memos?

Obsidian is great for long-form notes, but a fleeting idea shouldn't need a filename, a folder, or a decision about where it belongs.

- **Capture first, organize later** — one hotkey opens a small quick-capture window; Enter saves immediately.
- **Global by design** — memos don't belong to a folder or a project. They live in one memo folder you choose, with `#tags` for cross-cutting themes.
- **Plain Markdown, your data** — each memo is a normal `.md` file with a tiny YAML header (`created`, optional `pinned` / `archived`). Search, link, sync, or back it up with your existing vault tools.
- **Feels like flomo, stays in Obsidian** — pin, archive, tag filter, full-text search, inline editing, `[[wikilinks]]`, task checkboxes, and share-worthy image cards.

## Features

### ⚡ Quick capture

- Global command **Quick memo** (default `Mod+Shift+M`, configurable in Obsidian Hotkeys) opens a lightweight capture modal from anywhere.
- The panel's top input is always ready: type and press `Enter` to save, `Shift+Enter` for a new line.
- Drafts are saved automatically, so closing Obsidian mid-thought doesn't lose it.
- Format toolbar: `#tag`, bold, bullet list, numbered list, task checkbox, `[[wikilink]]`.

### 🗂️ A calm, global memo stream

- **Tags**: use standard Markdown `#tags`, including Obsidian nested tags such as `#reading/cognitive-science`. Both parent and child tags appear in the tag bar; selecting a parent also filters all of its child tags. The arrow at the end of the tag bar stays visible and opens tag management: rename a tag across all memos (including its child tags), or remove it and its child tags from memo bodies while keeping the memos.
- **Pin**: keep important memos at the top.
- **Archive**: one icon toggles the archive; restore anytime, with no visual clutter in the main stream.
- **Search**: a permanent search icon sits next to the archive icon; filter by keyword across active or archived memos.
- **Long memos**: cards collapse by default (or show full text by default — your choice). Hover an expandable card to see **Expand**; when expanded, a floating **Collapse** button stays at the bottom-left of the panel.
- **Card actions**: hover a card for Pin, Archive, and a **More** menu that holds Edit, Open in main editor, Share, and Delete. The menu opens on hover or click.
- **Edit in place**: double-click any card — including its time row — or use **More → Edit** to edit. Only one card can be edited at a time. `Enter` saves, `Shift+Enter` adds a line, `Esc` cancels.
- **Delete safely**: deletion always asks for confirmation; the message reflects your Obsidian file deletion setting (system trash, vault `.trash`, or permanent delete).

### 🔗 Wikilinks & tasks

- Write `[[Note name]]` in the capture box, editor, or quick-capture modal. Typing `[[` suggests notes in your vault; rendered cards show clickable links that open the note.
- Write `- [ ] task` or `- [x] done`; click the checkbox on a card to toggle it and write the change back to the Markdown file. `Shift+Enter` continues lists and tasks.

### 🖼️ Share as image

Turn any memo into a clean image card for social posts or chat:

- Single-layer preview card with four templates: **Paper**, **Warm Paper**, **Ink Dark**, **Mint Note**; pick the default template in Settings.
- **Copy image** to clipboard or **Save image** as PNG.
- Note: wikilinks and task checkboxes are rendered as plain text in shared images.

### 🌏 Bilingual by default

- Interface language: **Auto (follow Obsidian)**, **简体中文**, or **English**.
- Switching language refreshes open panels, the settings page, and command labels immediately.

## Installation

Jot Memos is published on GitHub; community plugin directory submission is pending. Until it appears in the Obsidian community plugin directory, use one of these methods:

### Manual install

1. Download or clone this repository.
2. Copy `main.js`, `manifest.json`, and `styles.css` into:

   ```text
   <your-vault>/.obsidian/plugins/jot-memos/
   ```

3. In Obsidian, open **Settings → Community plugins**, reload the plugin list if needed, and enable **Jot Memos**.

### BRAT (beta)

If you use the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin, add `rockdork/jot-memos` as a beta plugin. Requires a published GitHub release that matches `manifest.json`.

## Usage

| Action | How |
|---|---|
| Open / close the panel | Ribbon icon, or command `Open / close memos panel` |
| Quick capture anywhere | `Mod+Shift+M` → type → `Enter` (command `Quick memo`) |
| Search memos | Command `Search memos`, or the search icon in the panel header |
| Save a memo | `Enter` in the capture box; `Shift+Enter` for a new line |
| Format text | Toolbar icons above the input: tag, bold, bullet list, numbered list, task, wikilink |
| Filter by tag | Click a tag chip; click `All` to clear; open the tag-bar arrow to rename or delete a tag |
| Pin / archive / share / delete | Hover a card → Pin, Archive, and the **More** menu; switch archives with the header archive icon |
| Edit a memo | Double-click the card (content or time row), or **More → Edit**; `Enter` saves, `Esc` cancels |
| Expand / collapse long memo | Hover the card → **Expand**; floating **Collapse** at the bottom-left |
| Open a linked note | Click a rendered `[[wikilink]]` |
| Toggle a task | Click the checkbox on the card |
| Show shortcuts | Panel **⋯ → Shortcuts** |
| Refresh list | Panel **⋯ → Refresh** |

### Shortcuts

| Action | Default / key |
|---|---|
| Quick memo | `Mod+Shift+M` (configurable) |
| Save memo | `Enter` |
| New line / continue list or task | `Shift+Enter` |
| Bold | `Mod+B` |
| Cancel edit / close search / close modal | `Esc` |
| Navigate tag or wikilink suggestions | `↑` / `↓` |
| Accept tag or wikilink suggestion | `Enter` / `Tab` |

> Change the quick-capture hotkey in **Settings → Hotkeys**, searching for `Jot Memos`.

## Settings

Open **Settings → Community plugins → Jot Memos**, or use the panel's **⋯ → Settings**:

| Setting | Description |
|---|---|
| Interface language | Auto (follow Obsidian), 简体中文, or English |
| Memo folder | Click to pick a vault folder; defaults to `小记` in the vault root. Existing memos are not migrated when changed |
| Default card display | Collapsed by default, or Full text by default (synced with the panel menu) |
| Default share template | Paper / Warm Paper / Ink Dark / Mint Note (switching in the share dialog also remembers it) |
| Shortcuts | View shortcut list; jump to Obsidian Hotkeys settings |
| About & feedback | Version, GitHub repository, issue tracker |

## Data & privacy

- Each memo is stored as a Markdown file in your chosen memo folder, e.g. `小记/Chapter idea-20261217-231500.md`.
- Frontmatter fields: `created` (ISO local time), optional `pinned: true`, optional `archived: true`.
- The body is ordinary Markdown with `#tags`, lists, bold, `- [ ]` tasks, and `[[wikilinks]]`.
- Plugin settings (folder, default display, share template, UI language, draft) live in `.obsidian/plugins/jot-memos/data.json`.
- No network requests, telemetry, accounts, or external services.

## Known limitations

- Desktop only (`isDesktopOnly: true`).
- Not a full Markdown editor: no callout rendering, embeds, tables, or live-preview formatting inside the memo editor. Wikilinks and task checkboxes only.
- Shared images render wikilinks and tasks as plain text.
- Tags use `#tag` text in memo bodies; they are not presented as Obsidian properties.
- Renaming or moving the memo folder from Settings does not move existing memos.

## Development

No build step — `main.js` and `styles.css` are the source.

```bash
node --check main.js
```

- Product spec: [docs/PRD.md](docs/PRD.md)
- Repository conventions: [AGENTS.md](AGENTS.md)
- License: MIT — see [LICENSE](LICENSE)

## Feedback

Found a bug or have an idea? Open an issue at <https://github.com/rockdork/jot-memos/issues>.