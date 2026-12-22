---
name: quick-phrases
description: 用户要求新增、删除、查看或整理快捷短语时使用。快捷短语同时供 DSH 输入框面板和桌面悬浮窗使用；用户不需要输入 $quick-phrases。
---

# 快捷短语维护

快捷短语存放在 `~/.dsh/quick-phrases.json`。DSH 的输入框面板和桌面悬浮窗每次打开都重新读这个文件。用下面的命令行程序读写它，三条命令都会返回包含 `phrases` 的 JSON，新短语在前：

- `node "{{CLI_PATH}}" list`
- `node "{{CLI_PATH}}" add "<短语原文>"`
- `node "{{CLI_PATH}}" remove "<从 1 开始的序号、id 或短语原文>"`

## 维护短语

- 用户说“把这句话存成短语”“记住这个说法”：用用户原话（去掉首尾空白，最多 2000 字）运行 add。
- 用户要删除：先 list，按序号或 id 运行 remove；有歧义时问清楚是哪一条。
- 用户要你从对话或记忆里整理常用短语：翻你自己的记忆（如 `~/.codex/memories_v2/memory_summary.md`）或本会话里用户反复说的指令，提炼成能直接执行的短语候选，先列给用户确认，再逐条 add。
- 每次以 list 的当前结果为准。在 DSH 面板或桌面悬浮窗里做的增删这里也能看到，这里写入的短语那边下次打开也能看到。
