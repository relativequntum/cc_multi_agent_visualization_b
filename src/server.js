// server.js — serves the office UI + streams events over WebSocket.
//
//   node src/server.js                 live: watch this project, record to recordings/
//   node src/server.js --replay <file> replay a recording (4x, gaps capped)
//   node src/server.js --selftest      run live for 3s, print events, exit (no browser)
//
// Same event stream feeds live and replay — the renderer never knows which.

const fs = require('fs');
const path = require('path');
const http = require('http');
const { WebSocketServer } = require('ws');
const { Watcher, defaultProjectDir } = require('./watcher.js');

const PORT = Number(process.env.PORT) || 4317;
const PUBLIC = path.join(__dirname, '..', 'public');
const args = process.argv.slice(2);
const REPLAY = args.includes('--replay') ? args[args.indexOf('--replay') + 1] : null;
const SELFTEST = args.includes('--selftest');
const ALL = args.includes('--all');
const VERBOSE = SELFTEST || args.includes('--verbose');
const SPEED = 4;

const history = [];
const clients = new Set();

const recDir = path.join(__dirname, '..', 'recordings');
fs.mkdirSync(recDir, { recursive: true });
let recStream = null;

function broadcast(ev) {
  history.push(ev);
  if (history.length > 8000) history.shift();
  const msg = JSON.stringify(ev);
  for (const c of clients) { try { c.send(msg); } catch {} }
  if (recStream) recStream.write(msg + '\n');
  if (VERBOSE) {
    const tag = ev.kind === 'agent_spawn' ? '+' : ev.kind === 'agent_done' ? 'v' : '.';
    const who = `${ev.role}/${String(ev.group || '').slice(0, 12)}`;
    console.log(`${tag} ${who} ${ev.kind} ${ev.tool || ev.label || ev.say || ev.subtype || ''}`.slice(0, 130));
  }
}

const server = http.createServer((req, res) => {
  let p = req.url.split('?')[0];
  if (p === '/') p = '/index.html';
  const file = path.join(PUBLIC, path.normalize(p).replace(/^(\.\.[\\/])+/, ''));
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    const mt = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
      '.png': 'image/png', '.json': 'application/json' }[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mt });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  clients.add(ws);
  ws.send(JSON.stringify({ kind: 'hello', mode: REPLAY ? 'replay' : 'live', n: history.length }));
  for (const ev of history) { try { ws.send(JSON.stringify(ev)); } catch {} }
  ws.on('close', () => clients.delete(ws));
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runReplay(file) {
  const evs = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  console.log('REPLAY', path.basename(file), evs.length, 'events');
  let prev = null;
  for (const ev of evs) {
    if (prev != null && ev.ts) await sleep(Math.min(Math.max(ev.ts - prev, 0), 4000) / SPEED);
    if (ev.ts) prev = ev.ts;
    broadcast(ev);
  }
  console.log('[replay done]');
}

server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用——多半已有一个 agent-office 在跑。\n` +
      `  · 看 live：直接开 http://localhost:${PORT}，无需再起进程。\n` +
      `  · 要回放：先停掉那个进程，或换端口： $env:PORT=4318; npm run replay -- <file>  （再开 http://localhost:4318）。`);
    process.exit(1);
  }
  throw e;
});

server.listen(PORT, () => {
  console.log(`agent-office  http://localhost:${PORT}  (${REPLAY ? 'replay' : 'live'})`);
  if (REPLAY) {
    runReplay(REPLAY);
  } else {
    recStream = fs.createWriteStream(path.join(recDir, `rec-${Date.now()}.ndjson`));
    const watchDir = ALL
      ? path.dirname(defaultProjectDir(process.cwd())) // ~/.claude/projects — every session on the machine
      : (process.env.CC_PROJECT_DIR || defaultProjectDir(process.cwd()));
    console.log(ALL ? 'WATCH (all sessions)' : 'WATCH', watchDir);
    new Watcher(watchDir, { all: ALL }).start().on('event', broadcast);
  }
});

if (SELFTEST) setTimeout(() => { console.log('[selftest] history =', history.length); process.exit(0); }, 3000);
