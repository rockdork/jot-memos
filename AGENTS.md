> 🔴 **本仓只是工作区的一部分——公共内容在上一层 `~/Projects/`，不在这里。**
>
> **每次对话开始，先读 `~/Projects/AGENTS.md`（工作区红线）。** 其余按场景往上找：
>
> | 我正在做 | 去上层 `~/Projects/` 找 |
> |---|---|
> | commit / push / 发版 / 双推 | `infra/remotes.md` + `scripts/publish.sh` |
> | 部署 / nginx / systemd / 换服务器 | `infra/server.md`（另见 `AGENTS.md` 部署红线） |
> | 建仓 / token / SSH key / 远端地址 | `infra/remotes.md` |
> | 新建项目 / 接入新仓 / 换机器 | `AGENTS.md` §九 |
> | 拿不准某个做法是否被禁止 | `AGENTS.md` |
> | 跨产品规划 / 动到别处 | `docs/` |
> | 做插件 / 插件命名·版本·发版 / 插件通用规范 | `docs/plugin-standard.md` |

# AGENTS.md · jot-memos（Jot Memos）

> Obsidian 全局灵感小记插件。产品规格见 [docs/PRD.md](docs/PRD.md)，使用说明见 [README.zh.md](README.zh.md)。
> 通用插件规则见 `~/Projects/docs/plugin-standard.md`，本文件只写本仓专属约束。

## 约束

- **纯 Markdown 存储是底线**：每条小记都是用户指定文件夹里的一个 `.md` 文件，正文可被 Obsidian 直接打开编辑；🚫 不得引入私有数据库或专有格式作为真源。`data.json` 只存设置与草稿。
- **源码形态**：单文件直改——`main.js`（CommonJS）+ `styles.css`，无构建步骤；发版时同步到目标库插件目录。
- **命令与快捷键**：命令前缀一律用 `${this.manifest.id}`，面向用户的命令名/设置文案必须通过 `t(zh, en)` 双语化；分享图与弹窗标题跟随当前 UI 语言。
- **数据安全**：删除必须走确认弹窗，提示文案跟随 Obsidian 的 `trashOption`（系统回收站 / 仓库 `.trash` / 永久删除）；🚫 不得在未确认时改动用户真实小记。
- **文件选择交互**：设置中心选文件夹必须点击选（`FolderSuggest`），不得退化成手输路径。
- **样式与命名**：`styles.css` 类名统一 `.gm-` 前缀，只用 Obsidian 主题变量（分享图 canvas 模板除外）。
