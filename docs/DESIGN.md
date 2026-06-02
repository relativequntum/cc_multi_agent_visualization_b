# DESIGN — Agent Office

The rationale behind the code. `CLAUDE.md` is the quick operational guide; this is
the "why". Read both before making large changes.

## Positioning (locked)
- **Audience:** demo onlookers + the author's own use. Not a developer forensics tool.
- **Fidelity:** *performance-first / vibe*. The data layer is deliberately minimal;
  effort goes into visuals and "understand-at-a-glance". Activity may be dramatized,
  but never fabricated to contradict the real logs.
- **Form:** pixel-people office, web app, **pure Canvas** (no game framework).
- **Drive:** unified "event stream → renderer". Live = tail transcripts; replay = feed
  the same event stream from a recorded file. The renderer never knows which.
- **Metaphor:** manager (central, big desk) = main agent; temp worker (one desk, leaves
  when done) = Task subagent; workshop room = a workflow (its `meta.phases` name the room).

## On-disk facts (verified, Claude Code v2.1.x)
- Main transcript: `~/.claude/projects/<encoded-cwd>/<sessionUuid>.jsonl`.
- Plain subagent: `…/<sessionUuid>/subagents/agent-<id>.jsonl`.
- Workflow agent: `…/<sessionUuid>/subagents/workflows/wf_<runId>/agent-<id>.jsonl`.
- Workflow script (has `meta.phases`): `…/<sessionUuid>/workflows/scripts/<name>-<runId>.js`.
- Project dir name = the abs cwd with each of `: \ / . _` and space replaced by `-`.
- Each JSONL line: `type` (user | assistant | …), `timestamp` (ISO), `sessionId`,
  `message` (with `model`, `usage`, `content[]`, `stop_reason`), and attribution fields
  `attributionAgent` / `attributionSkill`.
- A real user instruction has **string / text-block** content; a mid-turn tool_result
  is an array of `tool_result` blocks → `textOf()` returns `''`. That's how we tell them apart.
- `AskUserQuestion` is logged in the **main** transcript as an assistant `tool_use`
  with `input.questions[] = {question, header, multiSelect, options:[{label, description, preview}]}`.

## Text-layer decisions (locked 2026-06-01, via a grill session)
The author repeatedly **rejected** a docked "activity log" in favor of bubbles. Final:
1. **Form = head bubbles.** Each character carries a one-line summary bubble.
2. **Expand = hover-preview + click-pin.** Full text capped at **~500 chars** in an overlay.
3. **Worker results are ephemeral.** A finished worker lingers ~5 s then leaves *with* its
   bubble. To re-read, open the manager (its transcript holds the history). (Re-threading
   `tool_result` into the manager is deferred — see Roadmap.)
4. **Manager = text hub, dual bubbles:** 📥 inbox (your latest instruction, type 1) +
   📤 outbox (its latest reply, type 2). Click either to expand that direction.
5. **`AskUserQuestion` = an in-world 举牌 card** on the manager: pulsing red border,
   auto-expanded question + options, occupies the manager's top band (other text yields),
   and the camera auto-scrolls that floor into view so it's never missed.
6. **Privacy:** `--all` shows everything in plaintext, no redaction toggle (single-user
   machine; if you need privacy, don't use `--all`).
7. **Scroll:** manual wheel + scrollbar unchanged; only `needs_confirm` triggers auto-scroll.

### Layout note (anti-overlap is the #1 visual priority)
The manager gets its **own top band/lane** so its text never competes with worker bubbles.
Worker grid pitch and room cell size are widened so neighbouring bubbles can't collide
(office column pitch 126, room cell 104; worker bubble ≤116 px, manager bubbles ≤150 px and
pulled apart). When in doubt, widen spacing rather than shrink text.

## Pitfalls
See `CLAUDE.md` → "Hard-won pitfalls". The big five: completion≠`stop_reason`; the manager
is never terminal; chokidar v4 has no glob; staleness is absolute 60 min; `needs_confirm`
clears on the next `thinking`. Plus `stripLeadTs()` for the timestamp-prefix-eats-bubble issue.

## Roadmap — next phase: interactivity ("Claude Code on the page")
**Goal:** type input, make decisions/approvals, and answer questions from the web page —
i.e. host & drive a real Claude Code session, not just observe one.

**Feasibility (verified against the Agent SDK docs):** achievable via the
**Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`), *not* the one-shot CLI `-p` mode.
- **Input:** `query()` accepts **streaming input** (an async iterable of user messages) →
  multi-turn into the same live session; streamed message/event output.
- **Decisions/approvals:** the **`canUseTool`** callback fires before a tool runs and the
  stream **pauses** until it returns allow / deny / modified-input — perfect for routing an
  approval to the web UI and sending the user's choice back.
- **`AskUserQuestion`:** surfaces in the SDK via `canUseTool` (you receive `questions+options`,
  return an `answers` payload). High doc-confidence; **verify with a small spike** before building.
- **Same transcripts:** the SDK writes the same `~/.claude/projects/.../<sessionId>.jsonl`,
  so this visualizer keeps working unchanged — the new piece is only the reverse input/decision channel.

**Architectural shift / constraints (be honest about these):**
- The app becomes a **host** that spawns & drives its own session. You can only inject input
  into a session **your own process started** — arbitrary already-running terminal sessions
  cannot be remote-controlled. So: keep `--all` as read-only observation; the interactive page
  drives the one session it hosts.
- New backend (SDK host) + auth (`ANTHROPIC_API_KEY` or existing CC auth) + a **security
  surface** (a web page that can run Bash / edit files) → bind to **localhost only**.

**Suggested split:** backend = SDK host + `canUseTool` → WebSocket decision channel + session
lifecycle; frontend = input box + wiring the existing 举牌 card to clickable buttons that POST
the answer back.

### Spike results — VERIFIED 2026-06-02 (`@anthropic-ai/claude-agent-sdk` 0.3.160)
Throwaway scripts in `spike/` (its `node_modules` is git-ignored). Verdict: **GREEN, fully de-risked.**

- **Drive a session:** `query({ prompt, options })` → an async-iterable `Query` (also
  `.interrupt()`, `.setPermissionMode()`, `.streamInput(asyncIterable)` for multi-turn input).
  Iterate messages: `system`(subtype `init` → `session_id`), `assistant`, `user`(tool_results),
  `result`(subtype `success` → `.result` text, `.total_cost_usd`).
- **Auth:** no API key needed — used the existing Claude Code login (`apiKeySource: "none"`).
- **Same transcripts:** wrote `~/.claude/projects/<encoded cwd>/<session_id>.jsonl`. Set
  `options.cwd` to choose which project "floor" a driven session appears under in the viz.
- **`canUseTool(toolName, input, {toolUseID, signal, …}) → PermissionResult`** fires before a
  tool that needs a decision; the stream **pauses** until it returns. Return
  `{ behavior:'allow', updatedInput }` or `{ behavior:'deny', message }` (the deny message is
  surfaced to the model). Both directions proven.
- **`AskUserQuestion` → `canUseTool`:** confirmed. Input is
  `{ questions:[{question, header, options:[{label, description, preview?}], multiSelect}] }`.
  Supply the answer by returning `{ behavior:'allow', updatedInput:{ questions, answers } }`
  where **`answers` is `{ [questionText]: "<chosen label>" }`** (multi-select = comma-separated).
  The session then continues on the injected choice. → wire the 举牌 card's option buttons here.
- **Permission nuance:** auto-safe calls (e.g. `Bash echo`, read-only) are approved by Claude
  Code's built-in classifier and **skip `canUseTool`** — even with `settingSources: []`.
  Side-effecting tools (`Write`/`Edit`, non-safe Bash) **do** route to `canUseTool`. So to make a
  tool's approval surface on the page, don't pre-approve it (keep it out of `allowedTools` and out
  of settings rules); harmless read-only calls won't nag the user. Use `settingSources: []` for a
  clean "SDK isolation" baseline (no host machine allow-rules leaking in).
- **Transcript timing (spike 5) — the load-bearing check:** while `canUseTool` is PAUSED on an
  `AskUserQuestion`, the tool_use line is on disk in **~1 ms**. So the existing watcher can emit
  `needs_confirm` for the 举牌 *before* the user answers — **watcher-only sourcing of the 举牌 is
  viable**, no host-side card needed for AskUserQuestion. Also confirmed: multi-select answer is a
  **comma-joined string** (`{[questionText]: "Cheese, Olives"}`).
- Cost of the whole spike: ~$0.45 across 5 `haiku` runs.

### v1 architecture — page-driven interactive mode (LOCKED 2026-06-02, via grill)
**Positioning:** primary mode — the page becomes the main way to run Claude Code; `--all`
observation demotes to a read-only "other sessions" view. v1 closed loop = **free-form input +
AskUserQuestion answers + side-effecting tool approval**, for ONE hosted session.

- **Process / modules:** in-process host; new **`src/sdk-host.js`** (class: `start({cwd})`,
  `sendInput(text)`, `respondDecision(toolUseId, answers|behavior)`, `interrupt()`). `server.js`
  instantiates it and relays its events to the WS. One persistent `Query` fed via
  `streamInput()` (AsyncIterable prompt) so `interrupt()`/`setModel()` stay available.
  `watcher`=read, `sdk-host`=drive, `server`=route.
- **Render source (verified):** the **AskUserQuestion 举牌 comes from the existing watcher**
  (tool_use on disk ~1 ms). Side-effecting **tool-approval cards are NOT in the transcript → the
  HOST emits a new `needs_approval` event**. **Cold-start:** host emits a synthetic `agent_spawn`
  placeholder on `session_start`, deduped by session id when the real transcript spawn arrives.
- **Bidirectional protocol** (same single WS + a `kind` field): ↑ `session_start{cwd?}`,
  `user_input{text}`, `decision_answer{toolUseId, answers}`, `session_interrupt`. ↓ existing
  events + `needs_approval`; the `hello` snapshot now carries `pendingDecisions[]` for reconnect
  re-show. `answers = {[questionText]: label}` (multiSelect comma-joined). `needs_confirm` must now
  carry a `toolUseId` so `decision_answer` correlates to the paused `canUseTool` resolver.
- **Permissions:** load the user's **real settings** (NOT `settingSources:[]`) so trusted-tool
  rules apply — only unapproved side-effecting tools + AskUserQuestion surface. Resolver **holds
  indefinitely while connected**; **auto-deny side-effecting tools only on disconnect**
  (fail-closed); **no blanket timeout** (a timer-deny would inject a tool_result → `thinking` →
  the renderer's "thinking clears 举牌" pitfall, and silently deny while you decide). Idempotent
  resolve guard.
- **Safety rails:** `maxTurns` cap (~30, adjustable) + live cost HUD (`total_cost_usd`) + a soft
  cost cap that pauses and asks "continue?" + an append-only `decisions.log` of every allow/deny.
- **Model:** inherit the CC default (do not pass `options.model`); no model UI in v1.
- **Network / auth:** `listen(PORT,'127.0.0.1')` + WS Origin allowlist on upgrade + a per-launch
  random token delivered via the **URL fragment** (`#token=`, not query string, so it stays out of
  Referer/server logs); the client reads it and sends it on the WS first frame.
- **UI:** reuse the 举牌 card with clickable option buttons (AskUserQuestion) + a tool-approval
  card (approve/deny) for `needs_approval`. A **DOM footer** holds the persistent input box + Send
  + Stop + the cost/turns HUD (DOM, not canvas — keeps the renderer pure Canvas).
- **Robustness:** wrap the host `query` loop in try/catch; a host crash must NOT take down the WS
  broadcaster (read-only floors keep rendering); on crash auto-deny pending + mark the hosted
  manager a ghost. Multi-tab = multiple views, last-write-wins + idempotent resolve; controller
  election deferred.
- **v2 (deferred):** multiple concurrent sessions, model picker, token streaming, worker-thread
  isolation, hard cost ceiling, structured audit store, controller election.

> A concrete milestone build plan (M1…Mn with exact files/functions + acceptance) lives in
> `docs/BUILD-PLAN.md`.
