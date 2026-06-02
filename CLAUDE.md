# CLAUDE.md — Agent Office

Guidance for Claude Code (and humans) working in this repo. Read this first.

## What this is
A visualizer that paints a local **Claude Code** machine's activity as a **pixel
office**: each session is a floor — a **manager** (the main agent), **temp workers**
(Task subagents), and **workshop rooms** (workflows). It tails Claude Code's
transcript `.jsonl` files and drives the scene in real time.

**Positioning:** performance-first "reassurance display" for onlookers/yourself —
*not* a developer forensics console. Keep the data layer minimal; spend effort on
the visuals and on reading-at-a-glance.

## Run it
```bash
npm install
npm run watch          # tail the CURRENT project's transcripts
npm run watch:all      # tail the WHOLE machine (~/.claude/projects, 60-min mtime filter)
npm run replay -- recordings/rec-XXXX.ndjson   # replay a recorded stream (4x)
# then open http://localhost:4317
```
Checks without a browser: `npm run test:parse` (offline normalizer), `node test/ws-probe.js` (full watch→ws chain).

## Dev loop (important)
- Edit **`public/*`** (renderer) → just **refresh the browser**. No restart.
- Edit **`src/*`** (data layer) → **restart the server** (the watcher imports `normalize.js`).
- Always `node --check <file>` before relying on a change.
- Restart server (Windows, kill + relaunch from the repo root):
  ```powershell
  (Get-NetTCPConnection -LocalPort 4317 -State Listen).OwningProcess | %{ Stop-Process -Id $_ -Force }
  Start-Process node -ArgumentList 'src\server.js','--all' -WindowStyle Hidden -WorkingDirectory <repo>
  ```
- Verification is **screenshot-driven** (proxied network makes headless browsers heavy here):
  generate activity (spawn a couple of agents that Read/Bash so monitors light up), then ask the human to screenshot.

## Architecture — event stream → renderer
```
Claude Code writes:  <session>.jsonl · subagents/agent-*.jsonl · subagents/workflows/wf_*/agent-*.jsonl
  └─ src/watcher.js   chokidar tail, read appended bytes by offset, + workflow meta + file-idle fallback
  └─ src/normalize.js classifyPath() + lineToEvents()  →  small render events
  └─ src/server.js    HTTP static + WebSocket broadcast + record to recordings/ + replay + --all
  └─ public/app.js    entry — wires public/viz/* (core·constants·state·input·events·layout·scene·text·characters·net) + the frame() loop; pure Canvas, no framework, native ES modules
```
- **Role by path:** `<uuid>.jsonl` = manager (`main`); `…/subagents/agent-*` = temp worker (`subagent`); `…/subagents/workflows/wf_*/agent-*` = workshop worker (`workflow_agent`). Double-checked by content field `attributionAgent`.

## Event schema (what normalize emits — extend this to add features)
- `agent_spawn` `{ts, agentId, role, group, session, project, label}` — `label` = first user line (≤200).
- `agent_step` `{ts, agentId, role, group, session, project, subtype?, skill?, model?, tool?, say?, prompt?, thinking?, turnEnd?}`
  - `say` = assistant text (≤500). `prompt` = a **main** real user instruction (≤500; the 📥 inbox). `tool` = tool name. `thinking`/`turnEnd` = main only.
- `agent_done` `{…}` — a one-shot worker finished (`end_turn`, or the watcher's file-idle fallback). The main is **never** done.
- `needs_confirm` `{ts, agentId(main), …, questions:[{question, header, options:[label]}]}` — main called `AskUserQuestion`.
- `workflow_meta` `{group, session, name, description, phases}`.

## Hard-won pitfalls (do not relearn these the hard way)
- **Completion is not `stop_reason`.** `null` shows up on both intermediate and final lines. Use `end_turn` for immediate done + the watcher's **file-idle 3.5 s** fallback — and the fallback must have **seen at least one step first** (a queued-but-silent agent file is idle too).
- **The manager is never terminal.** Any step revives it. A `/branch` session copies the parent's whole history, so the manager's spawn timestamp can look ancient for a frame — never retire it on that.
- **chokidar v4 has no glob.** Watch the directory, filter by path in the callback.
- **Multi-session staleness is absolute 60 min** (≈ cache TTL), not "relative to the newest" (that wrongly retires idle-but-live sessions).
- **Clearing `needs_confirm`:** `AskUserQuestion` and the text before it are usually the **same** assistant line (so `say` and `needs_confirm` arrive together) — don't clear on `say`. Clear on the next **`thinking`** (the answer's tool_result, or a new prompt, produces a new user line). `AskUserQuestion` blocks the manager, so the next thinking is the resolution.
- **Timestamp eats the bubble:** a leading `[mm-dd hh:mm]` reply prefix would fill a one-line bubble — `stripLeadTs()` removes it from the preview (the expand overlay keeps it).

## Conventions
- The renderer (`public/app.js` entry + `public/viz/*` modules) is **pure Canvas, no framework**, loaded as **browser-native ES modules** (no build step). Keep it that way unless we decide otherwise together. Shared mutable state lives in stable-reference objects (`view`, `cam`, `pointer`, the `agents`/`groups` maps, `bubbleHits`) — mutate them, never rebind across modules.
- Don't truncate aggressively in the renderer — the bubble shows one line; hover/click expands to the full (≤500) text.
- Keep the data layer "performance-first": read only the few fields needed to drive charming animation, not a faithful transcript.

## Status & roadmap
- **Done:** data layer; floor layout; pixel characters; the **text layer** (📥 inbox / 📤 outbox manager bubbles, ephemeral worker result bubbles, hover-preview/click-pin expand, pulsing `AskUserQuestion` 举牌 card with camera auto-follow).
- **Next phase — interactivity:** drive a Claude Code session *from the page* (input + decisions/approvals) via the **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`): streaming input + `canUseTool` for approvals/`AskUserQuestion`. The SDK writes the **same** transcript files, so this viz keeps working unchanged. See `docs/DESIGN.md`.

## Collaboration
- **Trunk-based:** commit small, push to `main`, pull often. The renderer is split into `public/viz/*` modules (core·constants·state·input·events·layout·scene·text·characters·net) behind a thin `public/app.js` entry — split work **backend (`src/` + SDK host) vs frontend (`public/viz/*`)** to avoid conflicts. The interactive phase mostly touches `input.js`/`text.js`/`net.js`/`app.js`.
- **Never commit** `recordings/` (real transcript text, incl. other projects) or `.env` (keys). `.gitignore` enforces both — keep it that way.
- Full design rationale & decisions: **`docs/DESIGN.md`**.
