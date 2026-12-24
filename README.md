# Jot Memos · Quick-Capture Inspiration Memos / 快速记灵感小记

## English

Jot Memos is a flomo-style inspiration inbox that lives in Obsidian's right sidebar. Hit one hotkey, jot down a thought, and get back to what you were doing. Every memo is saved as plain Markdown in a folder you choose — with tags, pin, archive, search, inline editing, wikilinks, task checkboxes, and shareable image cards. No proprietary database, no folder-bound project pages.

**Keywords:** Obsidian quick capture · inspiration memos · idea inbox · flomo alternative · scratchpad notes · right sidebar notes · #tags · share as image

![Jot Memos right sidebar with capture box, tag filters, and memo cards](assets/jot-memos-sidebar.png)

*Right-sidebar memo panel: always-ready capture box, tag filters, pin, archive, search, and inline editing.*

### Highlights

- **Quick capture**: the global command **Quick memo** (default `Mod+Shift+M`, configurable in Obsidian Hotkeys) opens a lightweight capture modal from anywhere; the panel's top input is always ready. `Enter` saves, `Shift+Enter` adds a line, and drafts are saved automatically.
- **Global memo stream**: memos live in one folder you choose and are organized across projects with `#tags`, including Obsidian nested tags (e.g. `#reading/cognitive-science`); selecting a parent tag also filters its child tags.
- **Tag management**: the arrow at the end of the tag bar stays visible and opens tag management to rename a tag across all memos (including child tags), or remove tags from memo bodies while keeping the memos.
- **Organize and search**: pin important memos, archive / restore them, and search active or archived memos by keyword. Long memos collapse by default, expand on hover, and show a floating **Collapse** button at the bottom-left when expanded.
- **Inline editing and safe delete**: double-click a card or use **More → Edit**; only one card edits at a time, `Enter` saves, `Esc` cancels. Deletion always asks for confirmation and follows Obsidian's file deletion setting (system trash / vault `.trash` / permanent delete).
- **Wikilinks and tasks**: type `[[` to suggest vault notes, and click rendered links to open them; write `- [ ] task` and click the checkbox on a card to write the change back to Markdown. `Shift+Enter` continues lists and tasks.
- **Share as image**: turn any memo into a clean image card with four templates (Paper / Warm Paper / Ink Dark / Mint Note); copy the image to the clipboard or save it as PNG. Wikilinks and tasks render as plain text in shared images.
- **Plain Markdown storage**: each memo is a `.md` file with a tiny YAML header (`created`, optional `pinned` / `archived`); existing search, wikilink, sync, and backup tools keep working.
- **Bilingual UI**: Auto (follow Obsidian), 简体中文, or English; switching refreshes open panels, settings, and command labels immediately.

### Installation

Manual: copy `main.js`, `manifest.json`, and `styles.css` into `<your-vault>/.obsidian/plugins/jot-memos/`, restart Obsidian, and enable **Jot Memos** under Community plugins.

```text
<your-vault>/.obsidian/plugins/jot-memos/
├── main.js
├── manifest.json
└── styles.css
```

Or use BRAT and add `rockdork/jot-memos` (requires a published GitHub release matching `manifest.json`). Until it appears in the Obsidian community plugin directory, use one of the methods above.

### Usage

1. Click the ribbon icon or run **Open / close memos panel** to open Jot Memos in the right sidebar.
2. Type in the top input and press `Enter` to save; `Shift+Enter` adds a line. The format toolbar inserts `#tags`, bold, lists, tasks, and `[[wikilinks]]`.
3. Click a tag chip to filter, or **All** to clear; open the tag-bar arrow to rename or delete a tag.
4. Hover a card to pin or archive it; the **More** menu holds Edit, Open in main editor, Share, and Delete.
5. Press `Mod+Shift+M` anywhere to open the quick-capture modal.

### Platform and privacy

- Desktop only, Obsidian 1.5.0 or later.
- Each memo is stored as a Markdown file in your chosen memo folder; settings and drafts live in `.obsidian/plugins/jot-memos/data.json`.
- No network requests, telemetry, accounts, or external services.

### Known limitations

- Desktop only; not a full Markdown editor: callouts, embeds, tables, and live-preview formatting are not supported inside the memo editor — only wikilinks and task checkboxes.
- Wikilinks and tasks render as plain text in shared images; tags are `#tag` text in memo bodies, not Obsidian properties.
- Changing the memo folder in settings does not move existing memos.

Feedback: <https://github.com/rockdork/jot-memos/issues> · Product spec: [docs/PRD.md](docs/PRD.md) · [MIT License](LICENSE)

---

## 简体中文

Jot Memos 是住在 Obsidian 右侧栏里的 flomo 式灵感收件箱：按一下快捷键记下一闪而过的想法，然后继续手上的事。每条小记都是你指定文件夹里的普通 Markdown 文件，支持标签、置顶、归档、搜索、原位编辑、双链、任务复选框和分享图片，不需要私有数据库，也不绑定某个项目或目录。

**关键词**：Obsidian 快速记录 · 灵感笔记 · 随手记 · flomo 替代 · 便签插件 · 想法收集箱 · 右侧栏笔记 · #标签 · 分享为图片

![Jot Memos 右侧栏：快速输入区、标签筛选与小记卡片](assets/jot-memos-sidebar.png)

*右侧栏小记面板：顶部随时输入，下方按标签筛选，支持置顶、归档、搜索和原位编辑。*

### 核心能力

- **快速记录**：全局命令「快速记一条小记」（默认 `Mod+Shift+M`，可在 Obsidian 快捷键设置中修改）从任何界面唤起速记弹窗；面板顶部输入区随时可用，`Enter` 保存、`Shift+Enter` 换行；草稿自动保存。
- **全局小记流**：小记统一放在你指定的小记文件夹，用 `#标签` 跨主题组织；支持 Obsidian 嵌套标签（如 `#读书/认知科学`），点父标签同时筛选其全部子标签。
- **标签管理**：标签栏右侧箭头常驻，可重命名标签（同步更新所有小记，含子标签），或从正文移除标签及子标签而保留小记。
- **整理与检索**：置顶、归档 / 还原、全文搜索（当前列表与归档均可搜索）；长小记可折叠，悬停展开，展开后左下角悬浮「收起」。
- **原位编辑与安全删除**：双击卡片或从「更多」菜单进入编辑，同一时间只编辑一张卡片，`Enter` 保存、`Esc` 取消；删除前必须确认，提示跟随 Obsidian 的删除设置（系统回收站 / 仓库 `.trash` / 永久删除）。
- **双链与任务**：输入 `[[` 自动联想库内笔记，卡片上点击即可打开；支持 `- [ ] 任务`，在卡片上点复选框会写回 Markdown 源文件，`Shift+Enter` 自动续接列表与任务。
- **分享为图片**：把小记生成干净的分享卡片，提供纸白 / 暖纸 / 墨黑 / 青笺四套模板，可复制图片或保存 PNG；分享图中双链和任务按纯文本显示。
- **纯 Markdown 存储**：每条小记是一个 `.md` 文件，只带很小的 YAML 头（`created`，可选 `pinned` / `archived`）；现有搜索、双链、同步、备份工具都能直接用。
- **双语界面**：界面语言支持自动跟随 Obsidian、简体中文或 English，切换后面板、设置与命令名称立即刷新。

### 安装

手动：将 `main.js`、`manifest.json`、`styles.css` 复制到 `<你的库>/.obsidian/plugins/jot-memos/`，重启 Obsidian 并在「第三方插件」中启用 **Jot Memos**。

```text
<your-vault>/.obsidian/plugins/jot-memos/
├── main.js
├── manifest.json
└── styles.css
```

或使用 BRAT：添加仓库 `rockdork/jot-memos`（需要与 `manifest.json` 对应的 GitHub Release）。社区插件目录上架前，可使用以上任一方式安装。

### 使用

1. 点击左侧栏图标，或执行命令「打开 / 关闭小记面板」，在右侧栏打开小记。
2. 在顶部输入框输入内容，按 `Enter` 保存；需要换行按 `Shift+Enter`；工具栏可插入 `#标签`、加粗、列表、任务和 `[[双链]]`。
3. 点击标签筛选，点「全部」清除；打开标签栏箭头可重命名或删除标签。
4. 悬停卡片进行置顶、归档，或从「更多」菜单编辑、在主编辑区打开、分享、删除。
5. 需要从任何地方速记时，按 `Mod+Shift+M` 唤起快速记录弹窗。

### 平台与隐私

- 仅桌面端，Obsidian 1.5.0 及以上。
- 每条小记以普通 Markdown 保存在库内的小记文件夹；设置与草稿保存在 `.obsidian/plugins/jot-memos/data.json`。
- 无网络请求、无遥测、无账号、无外部服务。

### 已知限制

- 仅桌面端；不是完整 Markdown 编辑器：小记编辑器不支持 callout、嵌入、表格和实时预览格式，只支持双链与任务复选框。
- 分享图片中的双链和任务以纯文本显示；标签是正文里的 `#tag` 文本，不作为 Obsidian 属性。
- 在小记设置中修改文件夹不会自动迁移已有小记。

反馈与问题：<https://github.com/rockdork/jot-memos/issues> · 产品规格见 [docs/PRD.md](docs/PRD.md) · [MIT License](LICENSE)
