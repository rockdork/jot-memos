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

# AGENTS.md · jot-memos（Jot Memos）

> Obsidian 全局灵感小记插件。产品规格见 [docs/PRD.md](docs/PRD.md)，使用说明见 [README.zh.md](README.zh.md)。

## 约束

- **纯 Markdown 存储是底线**：每条小记都是用户指定文件夹里的一个 `.md` 文件，正文可被 Obsidian 直接打开编辑；🚫 不得引入私有数据库或专有格式作为真源。`data.json` 只存设置与草稿。
- **本仓是源码真源**：插件实现直接维护在 `main.js`（CommonJS 单文件，无构建步骤）+ `styles.css`；🚫 不得只改已安装副本而不回写本仓。发版时把 `main.js`、`styles.css`、`manifest.json` 装进/同步到目标库插件目录。
- **发布元数据一致**：`manifest.json` 的 `id` 为 `jot-memos`，版本与 `package.json` 一致；Obsidian 社区插件 Release tag 必须与 `manifest.json` 的 `version` 逐字一致（无 `v` 前缀），同时保留同提交的 `vX.Y.Z` 工作区 tag。🚫 日常不 bump 版本、不打 tag、不打包发版。
- **命令与快捷键**：命令前缀一律用 `${this.manifest.id}`，面向用户的命令名/设置文案必须通过 `t(zh, en)` 双语化；分享图与弹窗标题跟随当前 UI 语言。
- **数据安全**：删除必须走确认弹窗，提示文案跟随 Obsidian 的 `trashOption`（系统回收站 / 仓库 `.trash` / 永久删除）；🚫 不得在未确认时改动用户真实小记。
- **文件选择交互**：设置中心选文件夹必须点击选（`FolderSuggest`），不得退化成手输路径。
- **验证**：改完先 `node --check main.js`，再在 Obsidian 实机重载插件并检查 `dev:errors`；测试只用临时数据并清理，不触碰真实小记正文。临时文件放仓根 `.tmp/`，用完即删。
- **样式与命名**：`styles.css` 类名统一 `.gm-` 前缀，只使用 Obsidian 主题变量（分享图 canvas 模板除外），不覆盖全局类。
- **运行时零第三方依赖**：只使用 Obsidian API 与标准 Web API；无需构建工具链。