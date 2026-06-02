// normalize.js — the heart of the data layer.
//
// Turns Claude Code transcript .jsonl files into a small, render-friendly event
// stream. Two responsibilities:
//   1. classifyPath(): decide whether a file is the manager (main), a temp
//      worker (plain Task subagent), or a workshop worker (workflow agent) —
//      purely from its path. (Verified against real on-disk layout, Step 0.)
//   2. parseFile() / lineToEvents(): fold the raw JSONL lines into
//      agent_spawn / agent_step / agent_done events.
//
// "Performance-first": we deliberately read only the few fields needed to drive
// charming animation (who/when/what-kind/busy/done) — NOT a faithful transcript.

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const RE_WORKFLOW = new RegExp(`/(${UUID})/subagents/workflows/(wf_[^/]+)/agent-([0-9a-z]+)\\.jsonl$`);
const RE_SUBAGENT = new RegExp(`/(${UUID})/subagents/agent-([0-9a-z]+)\\.jsonl$`);
const RE_MAIN = new RegExp(`/(${UUID})\\.jsonl$`);

// Classify a transcript file by its absolute path.
// Returns { role, session, group, agentId } or null if not a transcript we care about.
//   role:  'main' | 'subagent' | 'workflow_agent'
//   group: the cluster a character belongs to — session id (main/subagent) or
//          workflow run id (workflow_agent). Drives "which room".
function classifyPath(absPath) {
  const p = String(absPath).replace(/\\/g, '/');
  let m;
  if ((m = p.match(RE_WORKFLOW))) {
    return { role: 'workflow_agent', session: m[1], group: m[2], agentId: m[3] };
  }
  if ((m = p.match(RE_SUBAGENT))) {
    return { role: 'subagent', session: m[1], group: m[1], agentId: m[2] };
  }
  if ((m = p.match(RE_MAIN))) {
    return { role: 'main', session: m[1], group: m[1], agentId: 'main:' + m[1] };
  }
  return null;
}

function truncate(s, n = 80) {
  s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter((x) => x && x.type === 'text').map((x) => x.text || '').join(' ');
  return '';
}

// Fold a single parsed JSONL object into 0..n events.
// `state` is a per-file scratch object (carries spawned flag, subtype, skill).
function lineToEvents(obj, ctx, state) {
  const events = [];
  const ts = obj.timestamp ? Date.parse(obj.timestamp) : null;
  const project = obj.cwd ? String(obj.cwd).split(/[\\/]/).filter(Boolean).pop() : null;
  const base = { ts, agentId: ctx.agentId, role: ctx.role, group: ctx.group, session: ctx.session, project };

  if (obj.type === 'user') {
    // textOf returns '' for tool_result-only lines (no text block) — that's how
    // we tell a REAL user instruction apart from a mid-turn tool_result.
    const utext = textOf(obj.message && obj.message.content);
    if (!state.spawned) {
      // First user line = the spawn prompt. The character walks in here.
      state.spawned = true;
      events.push({ ...base, kind: 'agent_spawn', label: truncate(utext, 200) });
    }
    // A main 'user' line = a new prompt (or a tool_result mid-turn) → the manager
    // is busy "thinking" until its turn ends. (Thinking isn't written to disk, so
    // this is the only way to show the manager busy before it starts replying.)
    // Attach the instruction text (type 1, the manager's 📥 inbox) only when this
    // is a real prompt — tool_result lines yield utext='' and just mark "thinking".
    if (ctx.role === 'main') {
      const step = { ...base, kind: 'agent_step', thinking: true };
      if (utext) step.prompt = truncate(utext, 500);
      events.push(step);
    }
    return events;
  }

  if (obj.type === 'assistant' && obj.message) {
    const subtype = obj.attributionAgent || (ctx.role === 'main' ? 'main' : null);
    const skill = obj.attributionSkill || null;
    const model = obj.message.model || null;
    if (subtype && !state.subtype) state.subtype = subtype;
    if (skill && !state.skill) state.skill = skill;

    const content = Array.isArray(obj.message.content) ? obj.message.content : [];
    for (const block of content) {
      if (block.type === 'tool_use') {
        // type 3: the manager calling AskUserQuestion = "needs your confirmation".
        // Carry the question(s) + option labels so the renderer can raise the
        // pulsing 举牌 card. (Verified on-disk: input.questions[].{question,header,options[].label}.)
        if (ctx.role === 'main' && block.name === 'AskUserQuestion') {
          const questions = (((block.input || {}).questions) || []).map((q) => ({
            question: truncate(q && q.question, 200),
            header: truncate(q && q.header, 24),
            options: ((q && q.options) || []).map((o) => truncate(o && o.label, 40)),
          }));
          if (questions.length) events.push({ ...base, kind: 'needs_confirm', questions });
        }
        events.push({ ...base, kind: 'agent_step', tool: block.name, subtype: state.subtype, skill: state.skill, model });
      }
    }
    const say = textOf(content);
    if (say) {
      // type 2 (main → you, the 📤 outbox) and type 4 (sub → main result). Was
      // capped at 60 for a one-line label; now ~500 so the expand overlay shows a
      // full paragraph. The renderer truncates to one line for the bubble itself.
      events.push({ ...base, kind: 'agent_step', tool: null, say: truncate(say, 500), subtype: state.subtype, skill: state.skill, model });
    }
    // A one-shot worker is done once it emits a TERMINAL assistant message —
    // i.e. it stopped producing. stop_reason 'tool_use' means "more coming";
    // anything else (end_turn — or even null, which some workflow agents
    // finalize with) means finished → it walks out.
    // The MAIN manager stops every conversational turn but is never "done", so
    // it is excluded (else the office would lose its manager).
    // end_turn is the only RELIABLE "finished" marker. stop_reason null shows up
    // on BOTH final and intermediate assistant lines, so treating it as done
    // retired workers mid-task. Workers that finish without an end_turn are
    // caught by the watcher's file-idle fallback instead.
    if (ctx.role !== 'main' && obj.message.stop_reason === 'end_turn' && !state.done) {
      state.done = true;
      events.push({ ...base, kind: 'agent_done', subtype: state.subtype, skill: state.skill, model });
    }
    // the manager's turn finished → stop "thinking", it may go idle until next prompt
    if (ctx.role === 'main' && obj.message.stop_reason === 'end_turn') {
      events.push({ ...base, kind: 'agent_step', turnEnd: true });
    }
  }
  return events;
}

// Parse a whole file's text into an ordered event list (used for backfill,
// replay-recording, and tests). For live tailing we feed appended lines through
// lineToEvents() one at a time with a persisted state.
function parseFile(absPath, text) {
  const ctx = classifyPath(absPath);
  if (!ctx) return { ctx: null, events: [] };
  const state = {};
  const events = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    let obj;
    try { obj = JSON.parse(line); } catch { continue; } // tolerate half-written last line
    for (const e of lineToEvents(obj, ctx, state)) events.push(e);
  }
  return { ctx, events };
}

module.exports = { classifyPath, parseFile, lineToEvents, truncate };
