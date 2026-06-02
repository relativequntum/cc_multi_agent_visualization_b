// ws-agents.js — record each agent's event SEQUENCE from the live server and
// flag any one-shot worker whose last event isn't agent_done (i.e. would be
// stuck on screen). Reports the reason: NO_DONE or STEP_AFTER_DONE.
const WebSocket = require('ws');
const ws = new WebSocket('ws://localhost:' + (process.env.PORT || 4317));
const seq = new Map();
ws.on('open', () => console.log('connected'));
ws.on('message', (d) => {
  let e; try { e = JSON.parse(d); } catch { return; }
  if (!e.agentId) return;
  if (!seq.has(e.agentId)) seq.set(e.agentId, { role: e.role, group: e.group, ev: [] });
  seq.get(e.agentId).ev.push(e.kind);
});
setTimeout(() => {
  const stuck = [];
  for (const [id, a] of seq) {
    if (a.role === 'main') continue;
    const k = a.ev;
    const lastDone = k.lastIndexOf('agent_done');
    const hasDone = lastDone >= 0;
    const stepAfterDone = hasDone && k.slice(lastDone + 1).includes('agent_step');
    if (!hasDone || k[k.length - 1] !== 'agent_done') {
      stuck.push({ id: id.slice(0, 10), group: a.group, role: a.role,
        reason: !hasDone ? 'NO_DONE' : 'STEP_AFTER_DONE', seq: k.join(',') });
    }
  }
  console.log('one-shot agents:', [...seq.values()].filter((a) => a.role !== 'main').length, ' stuck:', stuck.length);
  for (const s of stuck) console.log(JSON.stringify(s));
  process.exit(0);
}, 3000);
