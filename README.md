# Keepstate / 留态

本地优先的 AI 工作区生命周期与能力维护工具。V0.1 只做只读扫描与 Dry-run 预案，不删除、不更新、不联网、不启动第三方工具。

代码按“两层产品”组织：仓库内是可开源的通用核心；`keepstate.local.json` 是不进入 Git 的私人 profile。私人版本复用同一内核，可以设置自己的称呼、扫描根目录、排除路径和 Agent 别名。

## 当前功能

- 在明确配置的扫描根目录里识别项目边界。
- 将资产拆成原始材料、成品、工程文件、可重建缓存。
- 空间只给估算范围与置信度，不把逻辑体积写成实际释放。
- 静态登记 Skills、MCP 配置入口、CLI 和 Agent 安装位置。
- Obsidian、iCloud、照片库、Time Machine、Codex 官方缓存、`.env` 与密钥文件命中即跳过。
- 五个本地页面：总览、项目、空间、能力、记录。
- Dry-run 核对抽屉可导出 JSON，执行按钮在 V0.1 永久锁定。

## 运行

```bash
npm install
npm run dev
```

- 界面：`http://127.0.0.1:4173`
- 只读扫描服务：`http://127.0.0.1:4174`

生产式本地运行：

```bash
npm run build
npm start
```

然后打开 `http://127.0.0.1:4174`。

在 macOS 上也可以双击 `启动留态.command`。它只绑定本机 `127.0.0.1`，启动成功后会自动打开浏览器；不会暴露到局域网。

## 扫描范围

公开默认值在 `keepstate.config.json`。复制 `keepstate.local.example.json` 为 `keepstate.local.json` 后填写私人设置；该文件已经加入 `.gitignore`。默认只扫描 `~/Desktop` 下最多三层的项目边界；能力登记读取 `~/.codex/skills` 和 `~/.agents/skills` 的静态目录信息。

扫描器不调用 `child_process`，不会执行 `git`、`--version`、MCP 或 Agent。Git 工作区无法靠静态文件可靠判断时会显示“未验证”，并阻止未来执行。

## 验证

```bash
npm test
npm run build
```
