# Agent Office — Full Design & Plan

The single document a new contributor reads to understand the **whole** project: what it
is, how it runs, how it's built, what's done, the traps, and where it's going next (a
page-driven interactive mode). Focused companions: `CLAUDE.md` (operational quick-ref for
Claude Code), `docs/DESIGN.md` (decisions & spike evidence), `docs/BUILD-PLAN.md`
(milestone-by-milestone build steps). **This is the main doc — read it top to bottom;** the
companions are optional on a first pass (DESIGN.md = the *why* and spike evidence;
BUILD-PLAN.md = read while coding a milestone).

---

## 1. What this is

A visualizer that paints a local **Claude Code** machine's activity as a **pixel office**.
Each Claude Code *session* is a floor; on it:

- a **manager** (the session's main agent),
- **temp workers** (Task subagents — they walk in, do a job, leave),
- **workshop rooms** (Opus workflows — a foreman runs a crew through `meta.phases`).

It tails Claude Code's transcript `.jsonl` files and drives the scene in real time.

**Positioning (locked):** a *performance-first "reassurance display"* for onlookers and for
yourself — it answers "is it actually working right now?" at a glance. It is **not** a
developer forensics console. The data layer stays minimal; effort goes into the visuals and
into reading-at-a-glance. Activity may be dramatized but never fabricated to contradict the
real logs.

---

## 2. Status at a glance

| Area | State |
|---|---|
| Data layer (tail → normalize → WebSocket) | ✅ done, verified on real data |
| Floors / layout / pixel characters / tool-lit monitors | ✅ done |
| **Text layer** (manager 📥/📤 bubbles, worker bubbles, hover/click expand, pulsing 举牌 + camera follow) | ✅ done, screenshot-verified |
| Next phase: **page-driven interactive mode** (input + decisions from the page) | 🔬 feasibility verified by spikes; 📐 architecture locked; 🗺️ build plan written; ⛏️ not yet built |

Where the detail lives: **design decisions & spike evidence** → `docs/DESIGN.md`;
**step-by-step build** → `docs/BUILD-PLAN.md`; **operational quick-ref** → `CLAUDE.md`.

---

## 3. Run it & dev loop

```bash
npm install
npm run watch          # tail the CURRENT project's transcripts
npm run watch:all      # tail the WHOLE machine (~/.claude/projects, 60-min mtime filter)
npm run replay -- recordings/rec-XXXX.ndjson   # replay a recorded stream (4x)
# then open http://localhost:4317
```

On start the server logs `agent-office  http://localhost:4317  (live)` — open it. **The canvas
is blank until a Claude Code session is active**; run one in another terminal (or use
`watch:all`) to populate floors. If nothing renders, `npm run test:parse` confirms the
normalizer is intact.

Headless checks: `npm run test:parse` (offline normalizer over probe fixtures),
`node test/ws-probe.js` (full watch→ws chain).

**Dev loop (important):**
- Edit **`public/*`** (renderer) → just **refresh the browser**. No restart.
- Edit **`src/*`** (data layer) → **restart the server** (the watcher imports `normalize.js`).
- Always `node --check <file>` before relying on a change.
- Verification is **screenshot-driven** (a proxied network makes headless browsers heavy
  here): generate activity (spawn a couple of agents that Read/Bash so monitors light up),
  then have a human screenshot.

---

## 4. Architecture — one event stream, two ends

```
Claude Code writes:  <session>.jsonl · subagents/agent-*.jsonl · subagents/workflows/wf_*/agent-*.jsonl
  └─ src/watcher.js    chokidar tail; read appended bytes by offset; + workflow meta + file-idle fallback
  └─ src/normalize.js  classifyPath() + lineToEvents()  →  small render events
  └─ src/server.js     HTTP static + WebSocket broadcast + record to recordings/ + replay + --all
  └─ public/app.js     pure-Canvas renderer (no framework): floors, pixel characters, bubbles, camera
```

Live and replay feed the **same** event stream; the renderer never knows which. The single
abstraction is "**event stream → renderer**", which is also what makes the next phase compose
(the SDK host writes the same transcripts, so this pipeline keeps working unchanged).

**Role classification (by file path, double-checked by content):**
- `<uuid>.jsonl` → **main** (manager), agentId `main:<uuid>`.
- `…/<uuid>/subagents/agent-*.jsonl` → **subagent** (temp worker).
- `…/<uuid>/subagents/workflows/wf_*/agent-*.jsonl` → **workflow_agent** (workshop worker),
  grouped by the `wf_*` run id.
- Content cross-check: `attributionAgent` (`workflow-subagent` vs `general-purpose`/…);
  `attributionSkill` = which skill is running (a name tag).

---

## 5. Data layer (`src/`)

**`normalize.js`** — `classifyPath(absPath)` decides role/session/group/agentId from the path;
`lineToEvents(obj, ctx, state)` folds one JSONL line into 0..n render events. It deliberately
reads only the few fields needed to drive charming animation, not a faithful transcript.

**`watcher.js`** — `chokidar` watches the project dir (chokidar v4 has no glob → watch the
directory, filter in the callback); reads only bytes appended since last offset (carrying a
half-written trailing line); publishes `workflow_meta` from the workflow's saved script; and
supplies the file-idle "done" fallback. In `--all` mode it watches `~/.claude/projects` and
ignores sessions untouched for 60 min (≈ cache TTL).

**`server.js`** — serves `public/`, broadcasts events over WebSocket, records every event to
`recordings/*.ndjson` (for replay), and supports `--replay` and `--all`. On connect it replays
the in-memory `history` so a fresh/reconnecting client catches up.

### Event schema (what `normalize` emits — extend THIS to add features)
- `agent_spawn` `{ts, agentId, role, group, session, project, label}` — `label` = first user
  line (≤200).
- `agent_step` `{ts, agentId, role, group, session, project, subtype?, skill?, model?, tool?,
  say?, prompt?, thinking?, turnEnd?}` — `say` = assistant text (≤500); `prompt` = a **main**
  real user instruction (≤500; the 📥 inbox); `tool` = tool name; `thinking`/`turnEnd` = main
  only.
- `agent_done` `{ts, agentId, role, group, session, project?, subtype?, skill?, model?}` — a
  one-shot worker finished (`end_turn`, or the watcher's file-idle fallback, which omits
  `project`/`model`). **The main is never done.**
- `needs_confirm` `{ts, agentId(main), …, questions:[{question (≤200), header (≤24),
  options:[label (≤40)]}]}` — the main called `AskUserQuestion`.
- `workflow_meta` `{group, session, name, description, phases}`.

---

## 6. Renderer (`public/viz/*`, pure Canvas)

The renderer is **native ES modules** (no build step): a thin `public/app.js` entry imports
`public/viz/*` (core · constants · state · input · events · layout · scene · text · characters ·
net) and runs the `frame()` loop. Shared mutable state lives in stable-reference objects
(`view`, `cam`, `pointer`, the `agents`/`groups` maps, `bubbleHits`) — mutate, never rebind.


- **Floors:** each session is a horizontal floor, labelled by project name + a short session
  id; camera scroll (wheel + scrollbar); manager occupies its own top band so its text never
  competes with workers.
- **Pixel characters (code-authored, nearest-neighbour rects):** manager (red tie), temp
  worker (headset), workshop worker (hard hat); desk + **monitor that glows by tool type and
  shows a tiny tool glyph** (`toolColor()`; document/terminal/magnifier/globe/asterisk…); typing-hand
  animation; a `✓` on finish; a crew lingers ~5 s then leaves.
- **Workshop rooms:** a signboard (title + description) over a tinted floor with a potted plant.
- **Text layer (locked design, done):**
  - Every character carries a **one-line bubble** above its head. **Hover** previews the full
    text; **click** pins it open (full text ≤500 chars in an overlay).
  - The **manager has two bubbles**: 📥 inbox = your latest instruction (type 1), 📤 outbox =
    its latest reply (type 2). Worker result bubbles (type 4) are **ephemeral** — they leave
    with the worker (~5 s linger); to re-read, open the manager. While an `AskUserQuestion`
    card is up it takes over the manager's top band, hiding the 📥/📤 bubbles; they reappear
    once it resolves.
  - **`AskUserQuestion` → a pulsing red 举牌 card** on the manager, auto-expanded with the
    question + options (display-only today; wired to clickable answers in the interactive phase,
    milestone M4), occupying the manager's top band (other text yields);
    the camera **auto-scrolls** that floor into view (`scrollTarget`) so it's never missed.
  - `stripLeadTs()` removes a leading `[m-d h:mm]`/`[mm-dd hh:mm]` reply-timestamp from the one-line preview
    (it would otherwise fill the bubble); the expand overlay keeps the full text.
  - Anti-overlap is the #1 visual rule: worker column pitch and room cell sizes are widened so
    neighbouring bubbles can't collide; when in doubt, widen spacing rather than shrink text.

---

## 7. Hard-won pitfalls (do not relearn these the hard way)

These come from the read-only visualizer; for the interactive phase the first three
(completion ≠ `stop_reason`, manager-never-terminal, chokidar-v4) apply directly — the rest are
watcher-specific.

- **Completion is not `stop_reason`.** `null` shows up on both intermediate and final lines.
  Use `end_turn` for an immediate "done" **plus** the watcher's file-idle 3.5 s fallback — and
  the fallback must have **seen at least one step first** (a queued-but-silent agent file is
  idle too).
- **The manager is never terminal.** Any step revives it. A `/branch` session copies the
  parent's whole history, so the manager's spawn timestamp can look ancient for a frame — never
  retire it on that.
- **chokidar v4 has no glob.** Watch the directory, filter by path in the callback.
- **Multi-session staleness is absolute 60 min** (≈ cache TTL), not "relative to the newest"
  (that wrongly retires idle-but-live sessions).
- **Clearing `needs_confirm`:** `AskUserQuestion` and the text before it are usually the **same**
  assistant line (so `say` and `needs_confirm` arrive together) — don't clear on `say`. Clear on
  the next **`thinking`** (the answer's tool_result, or a new prompt, produces a new user line).
  `AskUserQuestion` blocks the manager, so the next thinking is the resolution.
- **Timestamp eats the bubble:** see `stripLeadTs()` above.

---

## 8. Next phase — page-driven interactive mode

**Goal (user's words):** "move the whole Claude Code onto the page" — type input, make
decisions/approvals, and answer questions **from the web page**, while a backend hosts &
drives the actual Claude Code session.

### Feasibility — VERIFIED by spikes (`spike/*.mjs`, Agent SDK `@anthropic-ai/claude-agent-sdk` 0.3.160)
- **Drive a session:** `query({prompt, options})` → an async-iterable `Query` with
  `.interrupt()` / `.setPermissionMode()` / `.streamInput(asyncIterable)` for multi-turn input.
  Messages: `system`(init → `session_id`), `assistant`, `user`(tool_results),
  `result`(→ `.result` text, `.total_cost_usd`).
- **Decisions/approvals:** the **`canUseTool(toolName, input, {toolUseID,…})`** callback fires
  before a tool that needs a decision and the stream **pauses** until it returns
  `{behavior:'allow', updatedInput}` or `{behavior:'deny', message}`. Perfect for routing an
  approval to the page and sending the choice back. (allow AND deny both proven.)
- **`AskUserQuestion` → `canUseTool`:** the client receives `questions+options` and answers by
  returning `{behavior:'allow', updatedInput:{questions, answers}}` where
  **`answers = {[questionText]: label}`** (multi-select = comma-joined string). Proven.
- **Timing (the load-bearing check):** while `canUseTool` is paused on an `AskUserQuestion`,
  the tool_use line is on disk in **~1 ms** — so the existing watcher can render the 举牌
  *before* the user answers. **The 举牌 can stay sourced from the transcript; no host-emitted
  card needed for AskUserQuestion.**
- **Auth:** no API key — uses the existing Claude Code login (`apiKeySource:'none'`).
- **Same transcripts:** writes the same `~/.claude/projects/<encoded cwd>/<session_id>.jsonl`,
  so this visualizer keeps working unchanged. The new piece is only the reverse input/decision
  channel. (Set `options.cwd` to choose which project "floor" the driven session lands on.)
- **Constraint:** you can only inject input into a session **your own process started** —
  arbitrary already-running terminal sessions cannot be remote-controlled.

### v1 architecture (LOCKED, via grill)
**Positioning:** *primary mode* — the page becomes the main way to run Claude Code; `--all`
observation demotes to a read-only "other sessions" view. v1 closed loop = **free-form input +
AskUserQuestion answers + side-effecting tool approval**, for **one** hosted session.

- **Process / modules:** in-process host; new **`src/sdk-host.js`** (class:
  `start({cwd})` / `sendInput(text)` / `respondDecision(toolUseId, answers|behavior)` /
  `interrupt()`). `server.js` instantiates it and relays its events to the WS. One persistent
  `Query` fed via `streamInput()` so `interrupt()`/`setModel()` stay available.
  watcher = read, sdk-host = drive, server = route.
- **Render source:** the **AskUserQuestion 举牌 comes from the watcher** (verified ~1 ms).
  Side-effecting **tool-approval cards are NOT in the transcript → the host emits a new
  `needs_approval` event**. **Cold start:** the host emits a synthetic placeholder manager on
  start and re-keys it to the real session id once the SDK `init` message arrives (see the
  build plan — this dedup is the trickiest piece).
- **Bidirectional protocol** (same single WS + a `kind` field): ↑ `auth`, `session_start{cwd?}`,
  `user_input{text}`, `decision_answer{toolUseId, answers|behavior}`, `session_interrupt`;
  ↓ existing events + `needs_approval` + `decision_resolved{toolUseId}` (self-heal) +
  `cost_update` + `session_bound`; the `hello` snapshot carries still-open `pendingDecisions`.
- **Permissions:** load the user's **real settings** (not `settingSources:[]`) so trusted tools
  don't nag; only unapproved side-effecting tools + AskUserQuestion surface. The resolver
  **holds while connected**; a ~12 s **disconnect grace period** distinguishes a refresh from a
  real leave; on real disconnect, **auto-deny side-effecting tools** (fail-closed). **No blanket
  timeout** (a timer-deny would trip the "thinking clears 举牌" pitfall and silently deny).
- **Safety rails:** `maxTurns` cap (~30) + live cost HUD (`total_cost_usd`) + a soft cost cap
  that pauses and asks "continue?" + an append-only `decisions.log` of every allow/deny.
- **Model:** inherit the CC default (no model UI in v1).
- **Network / auth:** `listen(PORT,'127.0.0.1')` + WS Origin allowlist + a per-launch random
  token delivered via the **URL fragment** (`#token=`, kept out of Referer/server logs);
  the client sends it as the first WS frame.
- **UI:** reuse the 举牌 card with clickable options + a `needs_approval` approve/deny card; a
  **DOM footer** (input + Send + Stop + cost/turns HUD) — DOM, not canvas, so the renderer stays
  pure Canvas.
- **Robustness:** the host loop is isolated — a host crash must NOT take down the WS broadcaster
  (read-only floors keep rendering); on crash, auto-deny pending and ghost the hosted manager.
  Multi-tab = multiple views, last-write-wins + idempotent resolve.

---

## 9. Build plan (M0 → M7)

Ordered so the read-only visualizer keeps working after **every** milestone. Full detail (exact
files/functions, acceptance checks, the adversarial-review resolutions) is in
**`docs/BUILD-PLAN.md`**. **M0 → M0.5 are hard blockers** (SDK setup + a proof it works); M1–M7
land in order on `main` but can overlap in development. Summary:

| Milestone | Delivers |
|---|---|
| **M0** | Add the Agent SDK; offline construction self-test. |
| **M0.5** | **One-live-turn smoke** — verify the SDK runtime contract (`block.id === canUseTool.toolUseID`, when `init` gives `session_id`, the real-settings option, `total_cost_usd`) **before** building UI. |
| **M1** | Network hardening: 127.0.0.1 bind + WS Origin allowlist + `#token=` auth-first-frame. No behaviour change. |
| **M2a** | SDK host runs a Query under the **real session id** + crash-isolation. |
| **M2b** | Cold-start placeholder + `session_bound` re-key/dedup. |
| **M3** | DOM footer input + `user_input` round-trip + Stop. |
| **M4** | AskUserQuestion 举牌 made clickable → `decision_answer` → resolve; `decision_resolved` self-heal. |
| **M5** | `needs_approval` approve/deny card + grace-period fail-closed deny. |
| **M6** | Cost HUD + `maxTurns` + `decisions.log`. |
| **M6.5** | Soft cost-cap pause-and-continue. |
| **M7** | Reconnect re-show, multi-tab idempotency, host-crash ghosting, `--all` "其他会话" demotion. |

**Adversarial-review resolutions already folded into the plan** (the parts most likely to be
gotten wrong): hosted-floor identity learned from the SDK `init` message (`session_bound`
re-key — naive session-id dedup is impossible); `decision_resolved` so replay/reconnect never
re-raise an answered card; a disconnect grace period reconciling fail-closed-deny with
reconnect re-show; a manager blocked on a pending decision is exempt from `STALE_MS`; host-only
events are not recorded (replay + privacy); the footer is a DOM overlay (no canvas resize, so
hit-test math is untouched); the placeholder is replaced in place, never via `agent_done`.

---

## 10. Collaboration & conventions

- **Trunk-based:** commit small, push to `main`, pull often. Public repo:
  `https://github.com/relativequntum/cc_multi_agent_visualization_b` (note: the GitHub id is
  `relativequntum` — intentional spelling).
- **Split to avoid conflicts:** the renderer is modularized into `public/viz/*` behind a thin
  `public/app.js` entry. Work **backend (`src/` + the new SDK host) vs frontend
  (`public/viz/*`)**; the interactive phase mostly touches `input.js`/`text.js`/`net.js`/`app.js`.
- **Conventions:** `public/app.js` is **pure Canvas, no framework** — keep it that way; the
  interactive footer/HUD live in the DOM, not the canvas. Don't truncate aggressively in the
  renderer (one-line bubble; hover/click expands to the ≤500 full text). Keep the data layer
  "performance-first".
- **Privacy / never commit:** `recordings/` (real transcript text — in `--all` it includes
  *other* projects' content), `.env` (keys), and `decisions.log` (audit text). `.gitignore`
  enforces these — keep it that way. Host-only events are also kept out of `recordings/`.

---

## 11. Repo map

```
README.md            short intro + quickstart + this doc's pointer
CLAUDE.md            operational quick-ref auto-loaded by Claude Code (run/architecture/pitfalls)
docs/
  PROJECT.md         ← you are here: the full design + plan
  DESIGN.md          design decisions, on-disk facts, spike evidence, locked v1 architecture
  BUILD-PLAN.md      M0–M7 milestones: exact files/functions, acceptance, review resolutions
src/
  normalize.js       classifyPath + lineToEvents (transcript JSONL → render events)
  watcher.js         chokidar tail + offset reads + workflow meta + file-idle fallback + --all
  server.js          HTTP static + WebSocket broadcast + record/replay + --all
  (sdk-host.js)      NEW in the interactive phase — the Agent-SDK host
public/
  index.html         shell + HUD (+ DOM footer in the interactive phase); loads app.js as a module
  app.js             thin entry: wires viz/* + the frame() loop
  viz/               renderer modules (native ES modules, pure Canvas):
                       core·constants·state·input·events·layout·scene·text·characters·net
test/                offline normalizer + ws-probe chain checks
spike/               throwaway Agent-SDK feasibility scripts (node_modules git-ignored)
recordings/          recorded event streams — git-ignored (privacy)
```
