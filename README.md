# Work Pantry

本机只读扫描与 AI 协作项目收尾工具：在项目基本收工时，列出哪些是**过程文件夹**、哪些是建议可移入废纸篓的**中间文件**，同时按周盘点本机 Skill、MCP、命令行工具与缓存增长。

## 解决什么问题

- **中间文件越积越多**：AI 辅助制作 PPT、文档、配图、视频或代码时，目录里很快堆满 `草稿/`、`渲染预览/`、`previews/`、`*_预览.pdf`、`*_备份.pptx`。Work Pantry 按任务目录自动区分交付稿、原始素材、过程文件夹与散落过程稿，避免误删源稿。
- **过程文件夹先汇总、再安全回收**：区分**纯过程文件夹**（建议整夹移入废纸篓）与**混合文件夹**（混入终稿、讲稿、素材或脚本，禁止整夹删除），确认回收时逐文件校验冻结的 `inode / size / mtime` 与 Git 洁净状态。
- **跨工具能力盘点**：登记本机多个 AI 工具目录中的 Skill、MCP 与常用命令，标记重复副本与单周增长超过 100 MB 的缓存目录。

## 快速开始

需要 Node.js 20+（推荐 22+）。

```bash
npm install
npm run build
npm start
```

打开 `http://127.0.0.1:4174` 查看本机工作台，或在 macOS 上直接双击 `启动 Work Pantry.command`。运行测试：

```bash
npm test
```

## 在 AI 对话窗口里直接使用（Agent Skill）

共享 Skill 位于 [skills/project-closeout/SKILL.md](skills/project-closeout/SKILL.md)。将该目录软链到你的 AI 助手技能目录（如 `~/.agents/skills/project-closeout`、`~/.codex/skills/project-closeout` 或 `~/.claude/skills/project-closeout`），即可在当前对话窗口完成收工核对与回收。

### CLI 命令

```bash
# 1. 生成某个任务目录的中文收尾核对单，并冻结文件快照供确认后回收
node server/cli.mjs project "/任务绝对路径" --plan "/tmp/closeout-plan.json"

# 2. 用户确认后，按纯过程文件夹名或单个文件相对路径安全移入系统废纸篓
node server/cli.mjs recycle "/tmp/closeout-plan.json" --confirmed "渲染预览" "报告_预览.pdf"

# 3. 盘点本机已安装的 Skill、MCP 与常用命令
node server/cli.mjs inventory

# 4. 每周工具版本、重复 Skill 与缓存增长体检
node server/cli.mjs weekly
```

## 安全边界

- **默认只读**：扫描、工作台浏览与周检不会修改项目文件、不会启动第三方 MCP、也不会自动升级工具。
- **隐私与重要目录硬排除**：默认跳过 `.obsidian` 笔记库、`~/Library/Mobile Documents`（iCloud）、照片库、Time Machine、`.env*` 与密钥文件（`.pem` / `.key` / `.p12` / `.pfx`）。
- **回收可逆且有硬拦截**：
  - 仅允许回收冻结核对单中未发生变更的过程稿或纯过程文件夹；
  - 遇到未提交改动或未推送提交的 Git 仓库直接停止；
  - 所有文件按原目录结构移入系统废纸篓 `项目收尾-YYYY-MM-DD-*` 并附带 `回收清单.json`，可随时还原（移入废纸篓时实际释放磁盘空间为 `0 B`）。

## 配置说明

- 公共默认配置在 [work-pantry.config.json](work-pantry.config.json)。
- 如需自定义扫描目录、排除目录或固定保留版本，复制 [work-pantry.local.example.json](work-pantry.local.example.json) 为 `work-pantry.local.json`（已被 `.gitignore` 忽略，不会被提交）：

```json
{
  "scanRoots": ["~/Desktop"],
  "tasks": [
    {
      "root": "~/Desktop/示例项目/汇报",
      "keep": ["汇报_投屏版.pptx"]
    }
  ]
}
```

- 环境变量 `WORK_PANTRY_PORT` 可修改本机服务端口（默认 `4174`）。
- 周报默认保存于 `~/Library/Application Support/WorkPantry/weekly.json`。

## 协议

[MIT License](LICENSE) © 2026 lvyrana
