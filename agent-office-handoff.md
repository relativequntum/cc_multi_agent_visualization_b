# Handoff — Agent Office（多 agent 可视化）下一阶段：把"执行中的文本"可视化

> 写给接手的新 agent。**先读这两个已有产物，不要重复**：
> - 设计决策 + 已踩的坑（权威）：`C:\Users\Jingyu Shi\.claude\projects\C--Users-Jingyu-Shi-Desktop-AI-SJY-0-claude-projects-2026-06-multi-agent-visualization-a\memory\multi-agent-viz-design.md`
> - 如何运行 / 架构图：工程根 `README.md`
> 工程根：`C:\Users\Jingyu Shi\Desktop\AI-SJY\0.claude_projects\2026.06-multi_agent_visualization_a`

---

## ✅ 状态更新（2026-06-01，本会话在 `_b` 工程完成；下文 §4/§8 的「下一阶段」已落地）
- **工作目录**：本会话在 `…\2026.06-multi_agent_visualization_b`（`_a` 的完整拷贝 + 本交接文档）里改；服务也从 `_b` 起。后续若回 `_a` 需自行同步。
- **已实现并经用户截图验收**：4 类文本上屏——📥用户指令 / 📤主回复 / 工人成果气泡 / 需确认举牌。
  - 数据层 `normalize.js`：main `user` 行非空 `textOf` → `prompt`(截 500)；`say` 60→**500**；新增 `needs_confirm` 事件（`AskUserQuestion` 的 `input.questions[]`）。
  - 渲染层 `public/app.js`（重写）：每个小人头顶**一行气泡**，**悬停预览 + 点击钉住**展开浮层（≤500 字）；经理**独占顶层 band**＋ 📥/📤 **双气泡**；需确认 = **脉冲红举牌**自动展开 + 镜头 `scrollTarget` 自动带到该层；手动滚轮/滚动条不变。
  - 防重叠：工位列距 84→126、车间格距 72→104，气泡限宽（工人 116 / 经理 150 并拉开）。
  - 两个坑已修：①确认清除靠「下一个 `thinking`」（问与前置文字常同一 assistant 行，不能在 say 上清）；②`stripLeadTs()` 在气泡预览里剥掉用户 hook 的 `[mm-dd hh:mm]` 前缀（否则 13 字时间戳占满气泡）。
- **未做（用户选「先收工」，backlog）**：v2 子→主成果串进经理转录（按 tool_use_id 回溯，当初选「成果短暂」故暂缓）；长文浮层内部滚动；📥📤 emoji 区分度；举牌「自动带到眼前」live 触发的单独细验；气泡字数/配色微调。
- **验收方法**：用 **Agent 工具**后台 spawn 临时工制造活动（**没用 Workflow**——本会话未获显式 workflow opt-in；若要演示车间(workshop)需用户开 workflow）。改 app.js 仅刷新浏览器；改 normalize/watcher/server 要重启服务。

---

## 1. 这是什么（一句话）
把本机 Claude Code 的**主 agent / 子 agent / workflow** 干活情况画成**像素办公室**（每个会话=一层楼，经理+临时工+车间），实时驱动。定位是"表演优先的安心展示"，不是开发者取证台。详见记忆文件。

## 2. 现状：已完成并经用户逐项验收
- **数据层**（`src/normalize.js` + `src/watcher.js` + `src/server.js`）：chokidar tail `~/.claude/projects/**`，路径分类 + JSONL→事件流，WebSocket 推送，录制/回放，`--all` 全机模式 + mtime 60min 过滤。已在真实数据上反复验证。
- **渲染层**（`public/app.js`，纯 Canvas，无框架）：
  - 多会话**楼层**布局：每 session 一层楼，项目名挂牌、短码右对齐；相机式**滚轮滚动**+滚动条（最后一次改动，用户尚未最终确认滚动手感，**请先让用户验证滚动**）。
  - **代码手绘像素小人**：经理(红领带)/临时工(耳机)/车间工(黄安全帽) + 办公桌 + **显示器(按工具类型发光 + 工具图标)** + 打字手动画 + 完工 `✓` + 整组逗留 5s 离场。
  - 车间=带招牌横条(标题+描述同框)+实底+盆栽的房间。
  - 经理"思考态"：用户提交 prompt 即点亮在忙，直到本轮 end_turn。
- 调试脚本（`test/`）：`ws-probe.js`(全链路计数)、`ws-agents.js`(每 agent 事件序列)、`ws-mains.js`(经理诊断)、`parse-probe.js`/`audit-dones.js`(normalizer 离线校验)。

## 3. 事件流 schema（接手必读——下一阶段就靠扩展它）
`src/normalize.js::lineToEvents` 产出，经 `server.js` 广播：
- `agent_spawn` `{ts, agentId, role, group, session, project, label}` — `label`=首个 user 行内容**截断到 80 字**。
- `agent_step` `{ts, agentId, role, group, session, project, subtype, skill, model, tool?, say?, thinking?, turnEnd?}` — `say`=assistant 文本**截断到 60 字**；`tool`=工具名；main 专用 `thinking`/`turnEnd`。
- `agent_done` `{...}` — 一次性工人完工（`end_turn` 或 watcher 文件 idle 兜底；main 永不 done）。
- `workflow_meta` `{group, session, name, description, phases}`。
- role：`main`(=`<uuid>.jsonl`) / `subagent`(=`<uuid>/subagents/agent-*.jsonl`) / `workflow_agent`(=`.../subagents/workflows/wf_*/agent-*.jsonl`)。

## 4. 下一阶段目标（用户原话拆解）
把 4 类**文本**长期显示在界面（"只要工作在跑就一直在"），并**重新设计页面结构以容纳大量文本**：
1. **正在执行的指令** = 用户给主 agent 的指令 / 主 agent 发出的命令。
2. **主 agent 返回用户的消息** + **需要用户确认的内容**。
3. **sub-agent 返回主 agent 的成果**。

### 这些文本数据从哪来（已确认可得，normalize 目前都截断了，需放开）
- 用户指令：主转录 `type:user` 行的 `message.content`（**现在只发了 `agent_step{thinking:true}`，没带文本——需新增捕获**）。
- 主 agent→用户消息：主 `type:assistant` 的 text（现 `say` 截断 60）。
- **需用户确认**：主转录里 `tool_use` 且 `name==='AskUserQuestion'` → 其 input 含问题+选项（**需识别这个工具**）。
- sub-agent→主成果：① 子 agent 自己 `agent-*.jsonl` 的**最后一条 assistant text**（=它的答案）；② 主转录里该 Task/Agent/Workflow 的 `tool_result` 也含返回文本。

### 下一阶段建议做法（务必先与用户对齐——他迭代极快、看重"一眼看懂"和不重叠）
- **架构不变**：仍是"事件流→渲染器"。扩展 normalize 多发**完整/更长文本**（或新事件类型如 `user_prompt`/`assistant_say`/`needs_confirm`/`subagent_result`），renderer 加一个**文本承载面**。
- **布局要重设**：像素办公室擅长"空间状态一眼看懂"，但不擅长塞大段文字。推荐先 grill/头脑风暴出布局，候选：
  - (D, 推荐起点) **办公室 + 停靠式"活动日志"流**：办公室保留做"谁在忙"的概览；底部/侧边一个可滚动的活动日志，按角色配色流式显示（用户指令/经理回复/需确认/工人成果），需确认项高亮置顶。
  - (B) 每个 agent 头顶**累积气泡/卡片**（空间有限，适合短文本）。
  - (C) 点击 agent 打开**转录抽屉**。
- **隐私提醒**：转录含用户真实对话内容（本机单用户，可接受），但全机模式会显示**其他项目**的文本——和用户确认是否要脱敏/可关闭。

## 5. 必须知道的"坑"（详见记忆文件，这里只列名）
- 完工判定：`stop_reason` 不可靠（`null` 中途也出现）→ `end_turn` 即时 + 文件 idle 3.5s 兜底（且兜底必须"先见过 step"）。
- 经理永不"终态"：任何 step 都能复活（分支会话复制旧历史会让经理 spawn 时间戳很旧→曾误判下班）。
- chokidar v4 **不支持 glob**：必须监听目录、回调里过滤。
- 多会话 staleness 用**绝对** 60min（≈缓存 TTL），不要用"相对最新"（会误杀空闲的真实会话）。

## 6. 怎么跑 / 怎么迭代（本会话验证过的高效循环）
- 起服务：`npm run watch:all`（全机）或 `npm run watch`（当前项目）。端口 4317。后台常驻可用 `Start-Process node -ArgumentList 'src\server.js','--all' -WindowStyle Hidden -WorkingDirectory <工程根>`。
- 杀进程：`(Get-NetTCPConnection -LocalPort 4317 -State Listen).OwningProcess | %{Stop-Process -Id $_ -Force}`。
- 改 `public/app.js`（纯前端）→ `node --check public\app.js` → 让**用户刷新浏览器**即可；改 `src/normalize.js`/`watcher.js`/`server.js` 需**重启 server**。
- 验证靠**用户截图**（本环境在代理网，Playwright 下浏览器较重；本会话一直用"我跑个 demo workflow 制造活动 + 用户截图反馈"的循环）。制造活动：用 Workflow 工具跑个小 workflow（agents 写几句话；要看工具图标就让 agents 真的 Read/Bash/Grep）。
- `node test\ws-probe.js` 等可在不开浏览器时验证数据层。

## 7. 建议技能（接手时按需 invoke）
- **grill-me**：先把"文本可视化 + 布局重设"的决策树和用户钉清楚（他喜欢这个流程，本阶段子决策很多：布局形态/文本长度/需确认项交互/隐私）。
- **frontend-design**：布局重设是真·UI 设计活，用它产出有辨识度、不重叠、能塞大文本的方案。
- **webapp-testing**（Playwright）：若想自己截图验证（注意代理网下载浏览器的成本）。
- 文本/排版细节可参考 **document-skills:frontend-design** 同源。

## 8. 立刻可做的第一步
先让用户**验证滚轮滚动**（上一改动未确认），然后用 grill-me 对齐下一阶段布局：活动日志 vs 气泡 vs 抽屉、文本要多长、"需确认"如何醒目、全机模式他人文本是否脱敏。对齐后再动 normalize（放开文本截断 / 加 AskUserQuestion 识别）和 app.js（加文本面 + 重排布局）。
