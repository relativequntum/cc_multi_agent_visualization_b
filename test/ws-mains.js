// ws-mains.js — per-session manager (main) diagnostics from the live server.
// Shows whether each session has a main spawn, how many steps, and how long ago
// its last main event was (to explain stale-retire).
const WebSocket = require('ws');
const ws = new WebSocket('ws://localhost:' + (process.env.PORT || 4317));
const mains = new Map();
ws.on('open', () => console.log('connected'));
ws.on('message', (d) => {
  let e; try { e = JSON.parse(d); } catch { return; }
  if (e.role !== 'main') return;
  if (!mains.has(e.session)) mains.set(e.session, { project: e.project, spawn: 0, step: 0, lastTs: 0, lastKind: '' });
  const m = mains.get(e.session);
  if (e.project && !m.project) m.project = e.project;
  if (e.kind === 'agent_spawn') m.spawn++;
  if (e.kind === 'agent_step') m.step++;
  if (e.ts) m.lastTs = Math.max(m.lastTs, e.ts);
  m.lastKind = e.kind + (e.thinking ? '+think' : '') + (e.turnEnd ? '+end' : '');
});
setTimeout(() => {
  const nowMs = Date.now();
  for (const [s, m] of mains) {
    console.log(JSON.stringify({
      session: s.slice(0, 8), project: m.project,
      spawn: m.spawn, step: m.step,
      lastEventAgeMin: m.lastTs ? +((nowMs - m.lastTs) / 60000).toFixed(1) : null,
      lastKind: m.lastKind,
    }));
  }
  console.log('main sessions:', mains.size);
  process.exit(0);
}, 2500);
