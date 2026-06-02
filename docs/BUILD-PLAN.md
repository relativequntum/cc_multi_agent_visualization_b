# BUILD-PLAN — page-driven interactive v1

Build to `docs/DESIGN.md` → "v1 architecture (page-driven interactive mode)". Do not
redesign. Milestones are ordered so the **read-only `--all` visualizer keeps working after
every milestone**. Dev loop: edit `public/*` → refresh browser; edit `src/*` → restart server;
`node --check` before relying; verification is screenshot-driven.

> This plan was produced by a fan-out workflow and then hardened by an adversarial review.
> The **Design resolutions** below override the naive first-pass approach — read them first;
> they are the parts most likely to be gotten wrong.

## Design resolutions (from adversarial review — load-bearing)

1. **Hosted-floor identity comes from the SDK `init` message, not `session_start`.** The host
   cannot know the real CC session uuid at start (CC mints it in the first `system{subtype:init}`
   message, ~1–2 s in). So: the cold-start placeholder is emitted under a temporary **`hostId`**
   group key; when `init` arrives the host emits **`session_bound {hostId, sessionId}`** and the
   renderer **re-keys** the placeholder floor to the real `sessionId`. All later host events use
   the real `sessionId`. This is the linchpin — get it wrong and you get two managers on two floors.
2. **Resolved decisions self-heal on replay/reconnect.** `broadcast()` pushes every event to
   `history`, replayed to every (re)connecting client — so a resolved card would be re-raised. On
   resolve (answer / deny / timeout) the host emits **`decision_resolved {toolUseId}`** (also in
   `history`) that clears the card, mirroring the existing `needs_confirm`→`thinking` self-heal.
   `hello.pendingDecisions` carries only **still-open** decisions.
3. **Disconnect grace period.** `ws.on('close')` does **not** deny immediately (a page refresh is a
   close). Start a ~12 s grace timer; if the client re-attaches, cancel it; only on expiry call
   `denyAllPending('disconnected')` (fail-closed for side-effecting tools). Reconnect re-shows open
   decisions via `hello.pendingDecisions`.
4. **A manager blocked on a pending decision is exempt from `STALE_MS` retirement** (app.js:542).
   A manager paused on `canUseTool` emits no steps, so its `lastTs` would go stale and it would
   fade after 60 min *while waiting* — exactly when it must stay. Exempt `a.confirm||a.approval`
   (and the hosted manager generally) from stale-fade.
5. **The placeholder is replaced in place, never via `agent_done`** — the manager is never
   terminal (CLAUDE.md). Re-keying must not route through the done/finished/leave path.
6. **Host-only events are NOT recorded.** `broadcast()` writes everything to `recordings/*.ndjson`;
   replaying a v1 recording would re-emit `needs_approval`/synthetic spawns as cards no live host
   can answer. Add a `record=false` path for host-only kinds (`needs_approval`, `cost_update`,
   `host_crashed`, `session_bound`, synthetic `agent_spawn`, `decision_resolved`). Keeps replay
   honest and keeps approved shell-command inputs out of recordings (privacy).
7. **Every host event sets `session` + `group` exactly as `getGroup()` expects**
   (`group === 'mgr:'+session` for the main role) so bubbles/cards attach to the right floor.
8. **Footer is a DOM overlay; the canvas is NOT resized.** Resizing the canvas to `height-60`
   shifts all three existing hit-test coordinate conventions (`bubbleHits` store `y-scrollY`,
   `hitAt` uses raw `clientY`, `drawBubble` uses `mouseY+scrollY`). Instead keep the canvas
   full-bleed, float a translucent fixed footer over the bottom, and reserve the bottom ~64 px of
   the *scroll range* (a `BOTTOM_GUTTER` added to `contentH`/`maxScroll`) so cards never hide
   behind it. No hit-test math changes.
9. **`decisions.log`** lives at repo root → already covered by the existing `*.log` gitignore rule
   (verified). Keep that name/extension.
10. **Auth hardening details:** server token = `process.env.WS_TOKEN || randomBytes(16).hex` (env
    form lets `test/ws-probe.js` learn it); a socket that doesn't send `{kind:'auth',token}` within
    5 s is closed; a wrong token closes with code 1008.
11. **Repeated `session_start` disposes the prior host** (`interrupt()` + dispose) before creating a
    new one — otherwise Query processes + managers leak.

## Milestones

### M0 — SDK dependency + offline construction harness
- `package.json`: add `@anthropic-ai/claude-agent-sdk`; script `"host:selftest":"node test/host-selftest.js"`. **Don't** touch watch/replay scripts.
- `test/host-selftest.js` (NEW): require the SDK, construct a `query()` (no live key needed), assert it exposes `interrupt()` and is async-iterable, print the SDK version. Guard live stream consumption behind an env flag.
- **Accept:** `npm install` ok; `npm run host:selftest` prints "SDK OK"; `npm run watch:all` read-only viz unchanged (screenshot).

### M0.5 — One-live-turn smoke (NEW, de-risks the SDK runtime contract) ⟵ do before any UI
Extend `spike/` with one script that runs a single real session and **verifies the assumptions M2–M6 are built on**:
- the **`init` message carries `session_id`** and how soon (ms) it arrives after start;
- **`block.id` (transcript tool_use id) === `canUseTool` `opts.toolUseID`** (drive one AskUserQuestion, compare the disk `tool_use.id` to the callback's id) — the whole `decision_answer` correlation depends on this;
- the exact **option name to load the user's real settings** (vs `settingSources:[]`), and that a settings-trusted tool then skips `canUseTool` while an untrusted `Write` still hits it;
- the **`total_cost_usd`** field on the result/usage messages;
- one real **Bash approval** (allow) and one **deny** round-trip.
- **Accept:** a printed table of all five confirmed (or the corrected fact). If `block.id !== toolUseID`, M4 must thread the host's id to the client instead of relying on the disk card's id.

### M1 — Network hardening (no behaviour change)
- `src/server.js`: `listen(PORT,'127.0.0.1',…)`; `const TOKEN = process.env.WS_TOKEN || crypto.randomBytes(16).toString('hex')`; log a ready URL `http://localhost:PORT/#token=<TOKEN>`. On the WS upgrade, check `Origin ∈ {http://localhost:PORT, http://127.0.0.1:PORT}` (else 403). Require the **first frame** `{kind:'auth',token}` before adding to `clients`/sending `hello`; close un-authed sockets after 5 s; wrong token → close 1008.
- `public/app.js` `connect()`: read token from `location.hash`; send `{kind:'auth',token}` in `ws.onopen` before expecting `hello`. No visual change.
- **Accept:** the `#token=` URL connects & renders; bare/wrong-token/foreign-Origin rejected; non-loopback refused; read-only viz byte-identical after auth. Update `test/ws-probe.js` to read `WS_TOKEN` from env and send the auth frame.

### M2a — Host runs a Query under the real session id (no placeholder yet)
- `src/sdk-host.js` (NEW): `class SDKHost extends EventEmitter` — `constructor({cwd})`, `start()` builds a streamInput AsyncIterable queue and calls `query({prompt:<asyncIterable>, options:{<real settings>, permissionMode:'default', allowedTools:[], maxTurns:30, canUseTool:this._canUseTool}})` (no `options.model`). Learn `sessionId` from the `init` message; map SDK messages → `agent_step{role:'main', agentId:'mgr:'+sessionId, session:sessionId, group:'mgr:'+sessionId, say|thinking|turnEnd, ts}` (keys exactly as `getGroup`). `sendInput`, `interrupt`, stub `_canUseTool`→`{behavior:'allow'}`. Wrap the consume loop in try/catch; **a throw must not escape into server.js**.
- `src/server.js`: require SDKHost; on authed `{kind:'session_start',cwd?}` create one host per connection, `host.on('event', e=>broadcast(e,{record:false}))`, dispose any prior host first. `broadcast(ev, {record})` — skip the recStream write when `record===false`.
- **Accept:** `session_start` then `user_input` (devtools) → a manager appears (via the host's real-session events) and a turn renders; **crash-isolation: throwing in the consume loop does NOT stop watcher broadcasts** (other floors keep updating — screenshot); `node --check` passes.

### M2b — Cold-start placeholder + `session_bound` re-key
- `src/sdk-host.js`: on `start()` immediately emit synthetic `agent_spawn{synthetic:true, role:'main', agentId:'mgr:host:'+hostId, session:'host:'+hostId, group:'mgr:host:'+hostId, label:'(待命)', ts}`. When `init` gives the real `sessionId`, emit `session_bound{hostId, sessionId}`.
- `public/app.js`: handle `synthetic` spawn (mark `a.synthetic`); handle `session_bound` (re-key the placeholder agent/group from `host:hostId` to the real `sessionId` **in place**, never via done); when the real transcript spawn arrives it folds into the same floor (no duplicate).
- **Accept:** placeholder manager appears instantly on `session_start`; after `init`/real spawn there is still exactly **one** manager on one floor (screenshot); placeholder never disappears via done.

### M3 — Footer input + `user_input` round-trip + Stop
- `public/index.html`: fixed translucent `#footer` (input + Send + Stop + `#costHud`) over the bottom; **do not resize the canvas**. Wire Send→`sendWS({kind:'user_input',text})`, Enter→Send, Stop→`sendWS({kind:'session_interrupt'})`; define `window.updateCostHud`.
- `public/app.js`: add `sendWS()` + `window.ws`; add `BOTTOM_GUTTER≈64` to `contentH`/`maxScroll` so cards clear the footer. First `user_input` also lights the 📥 inbox (`agent_step{thinking:true, prompt:text}` parity with normalize.js).
- `src/server.js`: `{kind:'user_input'}` → `host.sendInput`; lazily `session_start` if none. `{kind:'session_interrupt'}` → `host.interrupt`.
- **Accept:** type+Send → 📥 fills, manager thinks, 📤 reply; footer never covers the manager band/cards; Stop halts a long reply; read-only floors still scroll.

### M4 — AskUserQuestion 举牌 made clickable → resolve
- `src/normalize.js`: include `toolUseId: block.id` on the `needs_confirm` emission (harmless for read-only floors). *(If M0.5 found `block.id !== toolUseID`, instead have the host map disk-id→callback-id.)*
- `src/sdk-host.js`: `_canUseTool` for `AskUserQuestion` → store `{toolUseId, kind:'ask', input, resolve}` in `pendingDecisions`, return a never-yet-resolved Promise (the watcher renders the card from disk ~1 ms later, **verified**). `respondDecision(toolUseId,{answers})` → idempotent guard; resolve `{behavior:'allow', updatedInput:{questions:pending.input.questions, answers}}`; emit `decision_resolved{toolUseId}`; append to `decisionsLog`.
- `src/server.js`: `{kind:'decision_answer'}` → `host.respondDecision`.
- `public/app.js`: store `a.confirm.toolUseId`; in `drawConfirmCard` register each option row into a new `optionHits[]` (cleared each frame) with `{toolUseId, questionText, label}`; `mousedown` scans `optionHits` first → `sendWS({kind:'decision_answer', toolUseId, answers:{[questionText]:label}})` + optimistic clear; handle `decision_resolved` → clear.
- **Accept:** hosted Ask → 举牌 pops (camera follows); click option → card clears, manager continues on your pick; multi-question keys correctly; **read-only --all cards click = harmless no-op**; reconnect does NOT re-raise an answered card.

### M5 — `needs_approval` card (approve/deny) + grace-period fail-closed
- `src/sdk-host.js`: `_canUseTool` for side-effecting tools (only untrusted ones reach here, real settings loaded) → store `{toolUseId, kind:'approve', tool, input, resolve}`, emit host-only `needs_approval{toolUseId, toolName, agentId:'mgr:'+sessionId, role:'main', session, group, inputSummary, ts}`, return pending Promise. `respondDecision(toolUseId,{behavior})` → resolve `{behavior:'allow'|'deny', message?}` + `decision_resolved`. `denyAllPending(reason)` resolves side-effecting pending as deny (and asks as a benign allow-with-empty). **Grace period:** server `ws.on('close')` starts a ~12 s timer → `denyAllPending` only on expiry; reconnect cancels it.
- `public/app.js`: `needs_approval` branch **above** the `!ev.agentId` guard concerns (it carries agentId); `drawApprovalCard` (mirror of confirm) with Approve/Deny rows into `optionHits` carrying `{toolUseId, behavior}`; click → `sendWS({kind:'decision_answer', toolUseId, behavior})`.
- **Accept:** ask manager to run Bash/Write → "⚙️ 需批准: Bash" card (camera follows); Approve → runs; Deny → manager backs off; a settings-trusted tool runs with **no** card; refresh mid-approval then reconnect within grace → card re-shows (not auto-denied); stay gone > grace → fail-closed deny; `needs_approval` never on read-only floors.

### M6 — Cost HUD + maxTurns + decisions.log
- `src/sdk-host.js`: accumulate `total_cost_usd`/turns from result/usage messages; emit host-only `cost_update{total_cost_usd,total_turns,ts}` per turn; enforce `maxTurns` (clean stop); append each allow/deny to repo-root `decisions.log` (`*.log` already gitignored).
- `src/server.js`: `hello` snapshot also carries current `total_cost_usd`/`total_turns`.
- `public/app.js`: `cost_update` branch (above the agentId guard) → `updateCostHud`; prime HUD from `hello`.
- **Accept:** HUD ticks live; `maxTurns` (set low) halts cleanly without crashing; `decisions.log` has one append-only line per decision; reconnect primes the HUD with current cost; read-only floors unaffected.

### M6.5 — Soft cost-cap pause-and-continue
- `src/sdk-host.js`: when `total_cost_usd` crosses `softCapUsd` (configurable), pause before the next turn and emit a host **`needs_confirm`-style continue card** with a **synthetic `toolUseId`**; only proceed on allow, else `interrupt()`. Because there is no disk-backed `thinking`/`turnEnd` to clear it, the host emits an explicit `decision_resolved{toolUseId}` when answered (do **not** rely on the thinking-clear path — CLAUDE.md pitfall).
- **Accept:** set `softCapUsd` low → crossing it raises "继续？(已花 $X)"; continue resumes, stop interrupts; the card clears only via the explicit resolve.

### M7 — Reconnect re-show + multi-tab + crash ghosting + "其他会话" demotion
- `src/sdk-host.js`: `getPendingDecisions()` → serializable open decisions; on a crash call `denyAllPending('host crashed')`, emit `host_crashed{session}`, stop (never throw out).
- `src/server.js`: `hello.pendingDecisions = host ? host.getPendingDecisions() : []` (open only); relay `host_crashed` (watcher subscription independent → read-only floors keep broadcasting).
- `public/app.js`: on `hello`, re-raise each open pending as `needs_confirm`/`needs_approval`; `host_crashed` branch **above** the agentId guard → set hosted manager `a.ghost=true` (translucent + ⚠, suppress its cards); exempt `a.confirm||a.approval||hosted` from `STALE_MS`; demote watcher-only sessions (not the hosted one) to read-only "👁 其他会话" (gray tint) in `drawFloorHeader`. Multi-tab: idempotent resolve already makes a second tab's answer a no-op (last-write-wins); `decision_resolved` closes the card in all tabs.
- **Accept:** disconnect mid-decision then reconnect (within grace) → pending card re-appears & answerable; two tabs stay in sync on answer; killing the host ghosts ONLY the hosted manager while "其他会话" floors keep updating; a never-`session_start` launch behaves exactly like pre-M1.

## Regression guards (run after EVERY milestone)
- `npm run watch:all` with **no** `session_start` → read-only office (floors, 📥/📤, hover-expand, 举牌 + camera-follow) looks/behaves exactly as the initial commit (screenshot).
- `npm run test:parse` green; `normalize.js` only *gains* `toolUseId` (M4), other outputs unchanged.
- `node test/ws-probe.js` (with `WS_TOKEN` env + auth frame) still receives `hello` + backfill.
- `node --check` every edited `src/*.js`; **restart the server** after any `src/*` edit (CLAUDE.md), refresh only for `public/*`.
- Host throw → watcher broadcasts still reach clients (crash-isolation; proven in **M2a**, re-checked in M7).
- `npm run replay -- recordings/<old file>` still plays (host-only kinds aren't recorded → not present).
- No double manager (M2b dedup) re-verified after each later milestone.
- `.gitignore` still excludes `recordings/`, `*.log` (decisions.log), `.env`.

## Open risks (carried)
- SDK API drift vs the pinned 0.3.160 (M0/M0.5 gate this).
- `block.id` vs `canUseTool.toolUseID` identity — **must** be confirmed in M0.5; M4 branches on the answer.
- Exact "load real settings" option name (over-prompt vs under-prompt) — confirm in M0.5.
- Cost under-count if the SDK crashes mid-turn before a result message.
- Multi-tab > 2 racing: last-write-wins is acceptable for v1; formal controller election is v2.
- A user who bookmarks the bare URL (no `#token=`) appears "disconnected" — log a clear hint.

## Deferred to v2
Multiple concurrent hosted sessions; model picker; token/partial-message streaming; worker-thread
isolation; hard cost ceiling; structured audit store; formal multi-tab controller election.
