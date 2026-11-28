# Work Pantry（AI 工具盘点与项目收尾）

让项目从开工就放好草稿。验收时，按这一次任务找交付稿、原始素材、可编辑文件和待复核的过程稿。每周记录工具版本、重复安装和缓存变化。

双击 macOS 上的 `启动 Work Pantry.command` 打开本机工作台。命令行也可以运行 `npm install`、`npm run build`、`npm start`，地址为 `http://127.0.0.1:4174`。验证用 `npm test`。

## 在聊天里用

共享 Skill 在 `skills/project-closeout/SKILL.md`。将这个目录链接到 Codex 和 Claude Code 的技能目录，两边就能调用同一份脚本。开工优先复用工具和下载缓存，各项目保留锁文件与版本边界。试排、预览和临时导出集中放入本次任务的草稿目录。

- `node server/cli.mjs project "/任务绝对路径"` 输出中文清单。指定任意已登记根目录下的任务，范围止于这个文件夹。加 `--plan "/临时路径/清单.json"` 可以冻结当时的文件身份，供确认后回收。
- `node server/cli.mjs recycle "/临时路径/清单.json" --confirmed "选中的相对路径"` 仅供用户验收最终稿、逐项确认后调用。目标变动、工作树有修改、上游未知或有未推送提交时停止。回收记录位于系统废纸篓对应的“项目收尾”目录，按原目录结构保存。移入时实际释放为零。
- `node server/cli.mjs inventory` 登记 Skill、MCP 和常用命令。实体路径相同的 Skill 合并使用方，独立副本分别登记。没有证据的版本与权限保留为未知。
- `node server/cli.mjs weekly` 读取本机安装信息，向已登记的公开来源查询元数据。GitHub 的说明内容不同可能来自本地修改，只列为需核对。周报固定保存于 `~/Library/Application Support/Keepstate/weekly.json`。扫描和周检不会启动第三方 MCP、执行升级或清理项目。

## 两个版本

Work Pantry 的开源版在 `main` 开发，包含本机工作台、项目收尾 Skill、扫描器和周检。私人版在 `personal` 维护，沿用通用代码，并在 `site/` 保存私人 GPT 站点的前端与发布配置。通用功能可从 `main` 合入 `personal`。发布开源版时只推送 `main`。

## 本机配置与私人站点

`keepstate.config.json` 提供公共默认值。把自己的 `scanRoots` 和任务放在被 Git 忽略的 `keepstate.local.json`。可配置 `tasks: [{"root":"~/Desktop/课题/汇报","keep":["投屏版.pptx"]}]`。keep 指定需要保留的版本，支持与显式命名的其他终稿并列比对。文件名无法证明作者交付意向，版本、备份和试做都先列供核对。

私人 GPT 站点使用 `/api/brief` 导出的摘要，只有数量和时间。真实路径、稿件、讲稿及工具配置保存在本机。站点注明摘要时间；可导入最新摘要在浏览器查看。
