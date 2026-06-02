// ws-probe.js — acts like a browser: connect to the server's WS, count the
// events it receives, prove the full chain (watch -> normalize -> ws -> client).
// Run while the server is up:  node test/ws-probe.js
const WebSocket = require('ws');
const ws = new WebSocket('ws://localhost:' + (process.env.PORT || 4317));
const byKind = {}, roles = {}, groups = new Set(), metas = [], projSet = new Set();
ws.on('open', () => console.log('connected'));
ws.on('message', (d) => {
  let e; try { e = JSON.parse(d); } catch { return; }
  byKind[e.kind] = (byKind[e.kind] || 0) + 1;
  if (e.role) roles[e.role] = (roles[e.role] || 0) + 1;
  if (e.group) groups.add(e.group);
  if (e.kind === 'workflow_meta') metas.push(e.name);
  if (e.project) projSet.add(e.project);
});
setTimeout(() => {
  console.log('byKind:', JSON.stringify(byKind));
  console.log('roles :', JSON.stringify(roles));
  console.log('groups:', groups.size, [...groups].slice(0, 6));
  console.log('wfNames:', JSON.stringify(metas));
  console.log('projects:', JSON.stringify([...projSet]));
  process.exit(0);
}, 2500);
