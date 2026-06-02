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
- Cost of the whole spike: ~$0.25 across 4 `haiku` runs.
