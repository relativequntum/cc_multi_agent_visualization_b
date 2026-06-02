// events.js — reduce the WebSocket event stream into render state (agents/groups).
import { agents, groups, wfMeta, cam } from './state.js';
import { hudMode, now } from './core.js';

export function getGroup(ev) {
  const key = ev.role === 'main' ? 'mgr:' + ev.session
    : ev.role === 'subagent' ? 'office:' + ev.session
    : ev.group; // workflow_agent → wf run id (globally unique)
  if (!groups.has(key)) {
    const meta = ev.role === 'workflow_agent' ? wfMeta.get(ev.group) : null;
    groups.set(key, {
      kind: ev.role === 'main' ? 'manager' : ev.role === 'subagent' ? 'office' : 'workshop',
      session: ev.session, project: ev.project || '',
      label: ev.role === 'workflow_agent'
        ? ((meta && meta.name) || ('车间 ' + String(ev.group || '').replace(/^wf_/, '').slice(0, 8)))
        : '',
      desc: (meta && meta.description) || '',
      members: [], lingerStart: null,
    });
  }
  return key;
}

export function onEvent(ev) {
  if (ev.kind === 'hello') { hudMode.textContent = (ev.mode || 'live').toUpperCase(); return; }
  if (ev.kind === 'workflow_meta') {
    wfMeta.set(ev.group, ev);
    const grp = groups.get(ev.group);
    if (grp) { if (ev.name) grp.label = ev.name; grp.desc = ev.description || grp.desc; }
    return;
  }
  if (!ev.agentId) return;
  let a = agents.get(ev.agentId);

  if (ev.kind === 'agent_spawn') {
    if (a) return;
    const gk = getGroup(ev);
    const grp = groups.get(gk);
    if (ev.project && !grp.project) grp.project = ev.project;
    a = {
      id: ev.agentId, role: ev.role, group: gk, session: ev.session, project: ev.project || '',
      skill: ev.skill || '', label: ev.label || '', idx: grp.members.length, lastTs: ev.ts || 0,
      x: 0, y: 0, tx: 0, ty: 0, placed: false,
      state: 'enter', born: now(), lastActive: now(),
      tool: '', toolUntil: 0, bob: Math.random() * 6.28, alpha: 0, leaveAt: 0,
      say: '', prompt: '', confirm: null, thinking: false,
    };
    agents.set(ev.agentId, a);
    grp.members.push(a);
    return;
  }
  if (!a) return;

  if (ev.kind === 'needs_confirm') {
    // the manager is asking the user to choose → raise the pulsing 举牌 card and
    // bring this floor into view. Cleared when the manager's reply-turn ends.
    a.confirm = { questions: ev.questions || [], born: now() };
    a.state = 'work'; a.lastActive = now();
    cam.scrollTarget = { session: ev.session };
    return;
  }
  if (ev.kind === 'agent_step') {
    if (a.role !== 'main' && (a.state === 'leave' || a.state === 'gone')) return;
    if (ev.turnEnd) { a.thinking = false; a.confirm = null; return; } // turn ended → question resolved
    if (a.state === 'leave' || a.state === 'gone') { a.state = 'enter'; a.alpha = 0; a.placed = false; } // manager revived
    a.state = 'work'; a.lastActive = now();
    // AskUserQuestion blocks the manager, so the next 'thinking' (a new user line:
    // the answer's tool_result, or a fresh prompt) means the question is resolved.
    if (ev.thinking) { a.thinking = true; a.confirm = null; }
    if (ev.ts) a.lastTs = Math.max(a.lastTs, ev.ts);
    if (ev.skill && !a.skill) a.skill = ev.skill;
    if (ev.tool) { a.tool = ev.tool; a.toolUntil = now() + 2600; }
    if (ev.say) a.say = ev.say;                    // type 2 (outbox) / type 4 (worker result)
    if (ev.prompt) a.prompt = ev.prompt;           // type 1 (inbox)
  } else if (ev.kind === 'agent_done') {
    if (a.state !== 'leave' && a.state !== 'gone') { a.state = 'finished'; a.doneAt = now(); }
  }
}
