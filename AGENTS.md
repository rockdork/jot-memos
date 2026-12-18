> 🔴 **本仓是一个本地多项目工作区的一部分**——工作区级约束、公共脚本与基础设施记录只存在于维护者本机，不入任何仓库。若你在该工作区中工作，开工前先读工作区根目录的 `AGENTS.md`；不在该工作区时按本文件与 README 工作即可。

# AGENTS.md · jot-memos（Jot Memos）

> Obsidian 全局灵感小记插件。产品规格见 [docs/PRD.md](docs/PRD.md)，使用说明见 [README.zh.md](README.zh.md)。

## 约束

- **纯 Markdown 存储是底线**：每条小记都是用户指定文件夹里的一个 `.md` 文件，正文可被 Obsidian 直接打开编辑；🚫 不得引入私有数据库或专有格式作为真源。`data.json` 只存设置与草稿。
- **源码形态**：单文件直改——`main.js`（CommonJS）+ `styles.css`，无构建步骤；发版时同步到目标库插件目录。
- **命令与快捷键**：命令前缀一律用 `${this.manifest.id}`，面向用户的命令名/设置文案必须通过 `t(zh, en)` 双语化；分享图与弹窗标题跟随当前 UI 语言。
- **数据安全**：删除必须走确认弹窗，提示文案跟随 Obsidian 的 `trashOption`（系统回收站 / 仓库 `.trash` / 永久删除）；🚫 不得在未确认时改动用户真实小记。
- **文件选择交互**：设置中心选文件夹必须点击选（`FolderSuggest`），不得退化成手输路径。
- **样式与命名**：`styles.css` 类名统一 `.gm-` 前缀，只用 Obsidian 主题变量（分享图 canvas 模板除外）。
