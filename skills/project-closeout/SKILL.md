---
name: project-closeout
description: Review local project versions when asked to wrap up a project, review drafts or decide what to keep. Move only a specific approved batch to the Trash. 用户说“这个项目可以收尾了”“帮我判断哪些值得留”“整理过程稿”时，核对文件并给出分组方案，明确确认后才移入废纸篓。Also supports project setup and local tool inventory on request.
---

# Work Pantry · 项目收尾

Use the user's requested language, otherwise follow their message. Read **only the matching guide** before proceeding. Use that language for the conversation, the CLI and the reasons in `choices.json`.

- **English** — For “Wrap up this project” or “Which drafts should I keep?”, follow [the English workflow](references/en.md). Use `--lang en` before the command.
- **简体中文** — 用户说“这个项目可以收尾了”或“帮我判断哪些值得留”时，按[中文流程](references/zh.md)操作。命令前用 `--lang zh`，用中文说明取舍。

A request to wrap up starts a review only. Show the proposal, keep uncertain files, and wait for explicit approval of that exact batch. Never move files just because a review was requested. If the scope, files or proposal change, review again and obtain fresh approval.

收尾请求只启动核对。存疑项留在原处，展示方案并等用户明确同意这批文件后才执行。范围、文件或方案有变化，重新核对并确认。
