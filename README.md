# 快捷短语（dsh-quick-phrases）

DeepSeek Harness 的输入框插件：把反复要打的指令存成短语，点一下就填进输入框；还会从你最近的会话里找出你常说、总在重复打的话。

另外带一个 Windows 桌面悬浮小窗，给 Codex 等没有 DSH 输入框插槽的应用用：点一下短语，就把它填进当前焦点窗口的输入框。

## 功能

- 输入框左侧的「短语」按钮打开面板，不离开输入框。
- 「存为短语」把当前输入内容存下来：去掉首尾空白，空内容不能存，最长 2000 字。
- 面板里的「新短语」输入框可以直接打一条短语，「添加」就存进来。
- 「我的短语」点一下填进输入框（替换当前选中的位置）；右侧 × 删除，再点一次确认。
- 按住「我的短语」左侧的手柄上下拖，松开后新顺序就存下来；DSH 面板和桌面悬浮窗共用这一顺序。
- 「常用说法」从最近 30 天的会话（最多读取 150 个最近会话，不含子 agent 的会话）里，挑出你发过 2 次以上的短指令（6–120 字），最多 8 条。点 ＋ 保存成正式短语。
- 中英文界面，跟随 DSH 的明暗主题。

第一次打开面板时，「常用说法」的计算可能要十几秒（之前已在后台算过则立刻返回）。算出的结果缓存 24 小时；插件加载 5 秒后会在后台开始预计算。

## 安装

需要 DeepSeek Harness 0.3.0-rc.4 或更新版本（0.4.0-rc.1 也验证过），目前只在 Windows 上验证。

1. 克隆仓库：

```
git clone https://github.com/suzhengda/dsh-quick-phrases.git
```

2. 在 DeepSeek Harness 里把这个目录作为本地插件安装：插件页的安装入口，或者让 agent 调 `plugin_manager` 的 `install_bundle`，`target` 填克隆下来的 `dsh-quick-phrases` 目录。桌面端的 profile 由应用自己管理，直接在应用里装。

由命令行管理的 profile 也可以用 `dsh plugin --profile <name> add github:suzhengda/dsh-quick-phrases` 安装。

装好并加载完成后，输入框左侧会出现「短语」按钮。更新时在插件目录里 `git pull`，再重启或重新启用插件。版本包在 [Releases](https://github.com/suzhengda/dsh-quick-phrases/releases)。

插件用到 DSH 的 `webServer` 和 `slots` / `locale` 客户端服务。

## 在 Codex 里用：桌面悬浮窗

Codex 桌面端没有 DSH 那样的输入框插槽，所以用一个独立的置顶小窗把短语库放到桌面上。点一条短语，它会向当前焦点窗口发送 Ctrl+V，把原文填进 Codex 的输入框。

安装并启动（Windows，用系统自带的 .NET Framework 编译器）：

```
powershell -ExecutionPolicy Bypass -File scripts/install-desktop-overlay.ps1
```

脚本会编译出 `desktop\bin\QuickPhrasesOverlay.exe`，在「启动」文件夹创建 `QuickPhrasesOverlay.lnk`，然后启动悬浮窗。

- 桌面上出现蓝色「短语」小条，总是置顶。按住「短语」条拖动，或展开后按住标题/空白处拖动，都能挪位置。拖动时不会跑出屏幕，也不会掉到任务栏下面；松手后自动收到最近的左/右屏幕边并收起，位置记在 `~/.dsh/quick-phrases-overlay.txt`。
- 点「短语」或按 `Ctrl+Alt+Q` 展开、收起。每次展开都重新读取 `~/.dsh/quick-phrases.json`。
- 先让 Codex 窗口停在焦点上、光标在输入框里，再点悬浮窗里的短语：面板收起，原文进剪贴板并粘到输入框，0.5 秒后剪贴板恢复成原来的内容。悬浮窗不抢焦点。
- 展开后按住一条短语上下拖可以调整顺序，拖到某条的下半部分就放到它后面；轻点仍然是填入。松手后新顺序写回同一个短语库，DSH 面板下次打开也会按这个顺序显示。
- 右键菜单可以「退出」。要重新打开，再运行 `desktop\bin\QuickPhrasesOverlay.exe` 或执行上面的安装脚本。
- 悬浮窗只负责使用短语；新增、删除仍然在 DSH 面板里做，或者用下面的命令行。

短语库三个地方共用 `~/.dsh/quick-phrases.json`，不需要导出导入。DSH 面板和悬浮窗每次打开都重新读盘；命令行直接改这个文件。

命令行：

```
node bin/quick-phrases.mjs list
node bin/quick-phrases.mjs add "改完提交并合并测试分支"
node bin/quick-phrases.mjs remove 2
```

也可以给 Codex 装一个维护短语的技能：

```
node scripts/install-codex-skill.mjs
```

之后对 Codex 说「把这句存成短语」或「从你的记忆里整理常用短语」，它会调用上面的命令行读写同一个短语库（整理时先列候选，确认后再写）。这个技能只做维护，日常点短语用桌面悬浮窗。

## 数据

- `~/.dsh/quick-phrases.json`：你保存的短语。
- `~/.dsh/quick-phrases-suggestions.json`：常用说法的缓存。
- `~/.agents/skills/quick-phrases/SKILL.md`：Codex 用的技能文件（安装脚本生成）。
- 常用说法只在本机读取 DSH 自己的会话日志里的用户消息，不上传任何内容，不读取子 agent 会话。

## 开发与测试

```
node test/host.test.mjs
node test/client.test.mjs
node test/cli.test.mjs
```

`test/host.test.mjs` 起一个本地 HTTP 服务驱动 Host 路由，覆盖保存、删除、排序、去重、鉴权、错误处理和建议挖掘。`test/client.test.mjs` 用一套无 DOM 的迷你 React 运行时驱动真实的 `client.js`，覆盖按钮、面板、填入、保存、删除、拖拽排序、Escape 关闭和语言切换。`test/cli.test.mjs` 覆盖命令行的增加、删除，以及 DSH Host 和命令行两个进程互相读到对方的修改（含并发写入）。它们都需要 Node 22+（`zlib.zstdDecompressSync`）。

## 已知限制

- 常用说法按文本原样计数：同一个意思换了说法会分开算，且只取用户消息，不考虑上下文。
- 建议只在本机缓存，不跨设备同步。
- 桌面悬浮窗目前只支持 Windows。它恢复剪贴板时只保留常用的文本、RTF、图片和文件列表，其他剪贴板格式可能丢失。
- 桌面悬浮窗的点击粘贴靠全局 Ctrl+V：如果输入框禁用粘贴，或者当时焦点不在可输入的窗口上，短语不会进去。
- Codex 侧不会自动从 Codex 的会话日志里挖建议短语；让 Codex 从自己的对话或记忆里整理，或直接用命令行加。
- 目前只在同一台机器上共用一份短语文件，不跨设备同步。

## License

MIT
