# 快捷短语（dsh-quick-phrases）

DeepSeek Harness 的输入框插件：把反复要打的指令存成短语，点一下就填进输入框；还会从你最近的会话里找出你常说、总在重复打的话。

## 功能

- 输入框左侧的「短语」按钮打开面板，不离开输入框。
- 「存为短语」把当前输入内容存下来：去掉首尾空白，空内容不能存，最长 2000 字。
- 面板里的「新短语」输入框可以直接打一条短语，「添加」就存进来。
- 「我的短语」点一下填进输入框（替换当前选中的位置）；右侧 × 删除，再点一次确认。
- 「常用说法」从最近 30 天的会话（最多读取 150 个最近会话，不含子 agent 的会话）里，挑出你发过 2 次以上的短指令（6–120 字），最多 8 条。点 ＋ 保存成正式短语。
- 中英文界面，跟随 DSH 的明暗主题。

第一次打开面板时，「常用说法」的计算可能要十几秒（之前已在后台算过则立刻返回）。算出的结果缓存 24 小时；插件加载 5 秒后会在后台开始预计算。

## 安装

在 DeepSeek Harness 里安装本地插件目录即可（插件管理里选择此目录，或让 agent 用 `plugin_manager` 的 `install_bundle` 指向本目录）。装好并加载完成后，输入框左侧会出现「短语」按钮。

插件用到 DSH 的 `webServer` 和 `slots` / `locale` 客户端服务，按 0.3.0-rc.4 的接口开发，在 Windows 上验证。

## 和 Codex 共用短语库

DSH 面板和 Codex 读写同一份 `~/.dsh/quick-phrases.json`，不需要导出导入。

在 Codex 里装上技能：

```
node scripts/install-codex-skill.mjs
```

之后在 Codex 输入 `$quick-phrases 2`（序号按 `list` 的结果）或 `$quick-phrases 提交测试`（按文字找最贴近的一条），Codex 会从短语库里取出那条原文当作指令执行。只输入 `$quick-phrases` 会让它列出编号，问你选哪条。

也可以用命令行直接维护，Codex 会用同样的方法：

```
node bin/quick-phrases.mjs list
node bin/quick-phrases.mjs add "改完提交并合并测试分支"
node bin/quick-phrases.mjs remove 2
```

在 DSH 面板里新增、删除的短语，Codex 下次 `list` 就能看到；Codex 侧用命令行加的词，DSH 面板每次打开都重新读盘，也能马上看到。Codex 技能还会在你说「把这句存成短语」或「从你的记忆里整理常用短语」时按这个命令行维护（先列候选、确认后再写）。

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

`test/host.test.mjs` 起一个本地 HTTP 服务驱动 Host 路由，覆盖保存、删除、去重、鉴权、错误处理和建议挖掘。`test/client.test.mjs` 用一套无 DOM 的迷你 React 运行时驱动真实的 `client.js`，覆盖按钮、面板、填入、保存、删除、Escape 关闭和语言切换。`test/cli.test.mjs` 覆盖命令行的增加、删除，以及 DSH Host 和命令行两个进程互相读到对方的修改（含并发写入）。它们都需要 Node 22+（`zlib.zstdDecompressSync`）。

## 已知限制

- 常用说法按文本原样计数：同一个意思换了说法会分开算，且只取用户消息，不考虑上下文。
- 建议只在本机缓存，不跨设备同步。
- Codex 侧不会自动从 Codex 的会话日志里挖建议短语；让 Codex 从自己的对话或记忆里整理，或直接用命令行加。
- 目前只在同一台机器上共用一份短语文件，不跨设备同步。

## License

MIT
