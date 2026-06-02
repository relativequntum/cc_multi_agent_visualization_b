# Agent Office 🏢

把 Claude Code 的**主 agent / 子 agent / workflow** 的干活情况，画成一间**像素办公室**：
经理坐镇中央、临时工在开放工位、workflow 自成"车间"。给路演围观者和自己看，降低"它到底在不在干活"的等待焦虑。

**定位**：表演优先的「安心展示」，不是开发者取证台。数据层最小、力气砸在视觉上。

## 跑起来

```bash
npm install
npm run watch      # live：监听当前工程的 CC 转录，浏览器开 http://localhost:4317
npm run watch:all  # live：监听整机 ~/.claude/projects（60 分钟 mtime 过滤）
npm run replay -- recordings/rec-XXXX.ndjson   # 回放一段录好的事件流（4x）
```

- `npm run test:parse` — 用真实探针文件验证 normalizer（路径分类 + 事件折叠）
- `node test/ws-probe.js` — 扮演浏览器，验证 watch→ws 全链路
- live 模式会把事件同时录到 `recordings/`，可直接拿去 replay。

## 架构（事件流 → 渲染器）

```
CC 写盘  <session>.jsonl · subagents/agent-*.jsonl · subagents/workflows/wf_*/agent-*.jsonl
   │  chokidar 监听 + 按 offset 读增量 (src/watcher.js)
   ▼
normalize (src/normalize.js)  → {agent_spawn, agent_step, agent_done}
   │  WebSocket / 录制 ndjson (src/server.js)
   ▼
Canvas 渲染 (public/app.js)   经理 · 临时工 · 车间
```

**角色判别**（Step 0 实测，CC v2.1.158）：
- 路径：`subagents/workflows/wf_*/` = workflow 工人；平铺 `subagents/agent-*` = 临时工；`<uuid>.jsonl` = 经理。
- 内容：`attributionAgent`（`workflow-subagent` vs `general-purpose`/…）双保险；`attributionSkill` = 正在跑哪个技能（挂牌用）。

## 现状 / 路线

- [x] **数据层**：路径分类、JSONL→事件、live tail、回填、录制/回放、WS 推送 — 真实数据验证通过
- [x] **渲染**：代码手绘像素小人、楼层布局、显示器按工具发光、相机滚动
- [x] **文本层**：经理 📥/📤 双气泡、工人成果气泡（短暂）、悬停预览/点击钉住展开、`AskUserQuestion` 脉冲举牌 + 镜头自动跟随
- [ ] **下一阶段·交互**：用 Agent SDK 在页面上驱动会话（输入 + 决策/审批）。详见 `docs/DESIGN.md`

> **新接手？先读 [`docs/PROJECT.md`](docs/PROJECT.md)——一篇读完就懂全貌（设计 + 计划）。**
> 细分：设计决策与 spike 证据 `docs/DESIGN.md`；下一阶段构建步骤 `docs/BUILD-PLAN.md`；Claude Code 操作速查 `CLAUDE.md`。
> 阅读顺序：README → `docs/PROJECT.md`（完整设计+计划）→ `docs/DESIGN.md`（原理，可选）→ `docs/BUILD-PLAN.md`（写码时按里程碑查）。

## 协作 / Contributing

- **上手**：`git clone` → `npm install` → `npm run watch:all` → 打开 http://localhost:4317。
- **流程**：trunk-based——小步提交、直推 `main`、勤拉同步。`public/app.js` 是单个大文件，
  建议按 **后端（`src/` + 未来 SDK 宿主） / 前端（`public/`）** 分工，避免同改冲突。
- **改动须知**：改 `public/*` 刷新浏览器即可；改 `src/*` 需重启服务（watcher 依赖 `normalize.js`）。
- **隐私铁律**：`recordings/`（真实转录原文，`--all` 下含他人项目）和 `.env`（密钥）**绝不入库**，
  已由 `.gitignore` 拦截，请保持。
