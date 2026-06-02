// app.js — Agent Office renderer (machine-wide, per-session "floors").
// Each Claude Code SESSION is a horizontal floor. Within it: a MANAGER band on
// top (its own lane so its text never collides with workers), then temp workers
// and workshop rooms below. Driven entirely by the WebSocket event stream.
//
// Text layer (locked design):
//   · every character carries a one-line bubble above its head; HOVER previews
//     the full text, CLICK pins it open (full text ≤500 chars in an overlay).
//   · the manager has TWO bubbles: 📥 inbox = your latest instruction, 📤 outbox
//     = its latest reply. Worker result bubbles are ephemeral (leave with them).
//   · AskUserQuestion → a pulsing 举牌 card on the manager, auto-expanded; the
//     camera auto-scrolls that floor into view so it's never missed.

const canvas = document.getElementById('c');
const g = canvas.getContext('2d');
const hudMode = document.getElementById('mode');
const hudStat = document.getElementById('stat');

let W, H, DPR;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * DPR; canvas.height = H * DPR;
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize); resize();

const now = () => performance.now();
const ease = (a, b, t) => a + (b - a) * t;

const ROLE = {
  main:           { body: '#f5c451', dark: '#a9772c', label: '经理' },
  subagent:       { body: '#5fa8ff', dark: '#2f5fa6', label: '临时工' },
  workflow_agent: { body: '#67e6a6', dark: '#2c9663', label: '车间工' },
};
const INBOX_ACCENT = 'rgba(95,168,255,.85)';   // 📥 your instruction
const OUTBOX_ACCENT = 'rgba(245,196,81,.85)';  // 📤 manager's reply
const CONFIRM_ACCENT = '#ff7a6b';              // ❓ needs confirmation

const STALE_MS = 60 * 60 * 1000; // a session idle (no writes) longer than this fades its manager (~cache TTL)
const LINGER_MS = 5000;          // a finished room/crew lingers before packing up

const agents = new Map();  // agentId -> character
const groups = new Map();  // key -> { kind, session, project, label, desc, members, lingerStart }
const wfMeta = new Map();  // wf group -> { name, description }

// camera scroll (the canvas is viewport-sized; we offset all drawing by scrollY)
let scrollY = 0, contentH = 0;
let scrollTarget = null;   // {session} → ease this floor into view; cleared on manual wheel or arrival
// pointer + expand interaction
let mouseX = -1, mouseY = -1;
let pinned = null;         // {key} of a bubble pinned open (stays until re-click / click-away)
let bubbleHits = [];       // rebuilt each frame: {key, x, y, w, h, full, accent} in SCREEN space

addEventListener('wheel', (e) => { scrollY = Math.max(0, scrollY + e.deltaY); scrollTarget = null; }, { passive: true });
addEventListener('mousemove', (e) => { mouseX = e.clientX; mouseY = e.clientY; });
addEventListener('mouseout', (e) => { if (!e.relatedTarget) { mouseX = mouseY = -1; } });
addEventListener('mousedown', (e) => {
  const hit = hitAt(e.clientX, e.clientY);
  pinned = hit ? (pinned && pinned.key === hit.key ? null : { key: hit.key }) : null;
});
function hitAt(mx, my) {
  // last drawn wins (topmost) → scan from the end
  for (let i = bubbleHits.length - 1; i >= 0; i--) {
    const b = bubbleHits[i];
    if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) return b;
  }
  return null;
}

function getGroup(ev) {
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

function onEvent(ev) {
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
    scrollTarget = { session: ev.session };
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

// assemble per-session structures from the flat group map
function buildSessions() {
  const sessions = new Map();
  for (const grp of groups.values()) {
    const sid = grp.session || 'unknown';
    if (!sessions.has(sid)) sessions.set(sid, { id: sid, project: '', lastTs: 0, mgr: null, office: null, shops: [] });
    const s = sessions.get(sid);
    if (grp.project && !s.project) s.project = grp.project;
    if (grp.kind === 'manager') s.mgr = grp;
    else if (grp.kind === 'office') s.office = grp;
    else if (grp.kind === 'workshop') s.shops.push(grp);
    for (const a of grp.members) if (a.state !== 'gone' && a.lastTs) s.lastTs = Math.max(s.lastTs, a.lastTs);
  }
  return [...sessions.values()].sort((a, b) => b.lastTs - a.lastTs);
}

const CONFIRM_W = 320;            // confirm-card text column width
function confirmLayout(confirm) {
  // wrap questions + option labels into display rows; returns rows + total height
  g.font = '11px Segoe UI';
  const raw = [];
  for (const q of (confirm.questions || [])) {
    raw.push({ t: 'q', text: (q.header ? '【' + q.header + '】 ' : '') + (q.question || '') });
    for (const o of (q.options || [])) raw.push({ t: 'o', text: '▶ ' + o });
  }
  const rows = [];
  for (const r of raw) for (const ln of wrapText(r.text, CONFIRM_W)) rows.push({ t: r.t, text: ln });
  const lineH = 16;
  return { rows, lineH, h: 24 + rows.length * lineH + 10 };
}

function layoutFloors() {
  const shopZoneX = Math.max(W * 0.42, 360);
  let y = 56;
  const floors = [];
  for (const s of buildSessions()) {
    const office = (s.office ? s.office.members : []).filter((a) => a.state !== 'gone');
    const shops = s.shops.map((sh) => ({ sh, m: sh.members.filter((a) => a.state !== 'gone') })).filter((x) => x.m.length);
    const mgr = s.mgr ? s.mgr.members.find((a) => a.state !== 'gone') : null;
    if (!mgr && !office.length && !shops.length) continue;

    const headH = 26;
    const bandTop = y + headH;

    // ---- manager band (its own lane; holds dual bubbles or the confirm card) ----
    let cardH = 0, card = null;
    if (mgr && mgr.confirm) { card = confirmLayout(mgr.confirm); cardH = card.h; }
    const mgrBandH = Math.max(112, cardH + 92);
    if (mgr) { mgr.tx = 74; mgr.ty = bandTop + mgrBandH - 46; mgr._card = card; }

    const contentTop = bandTop + mgrBandH + 4;

    // ---- office grid (room above + beside each worker for its bubble) ----
    // pitch must clear the bubble width (≤116) so neighbours never collide.
    const ROWP = 96, COLP = 126;
    const officeCols = Math.max(1, Math.floor((shopZoneX - 140) / COLP));
    office.forEach((a, i) => { a.tx = 150 + (i % officeCols) * COLP; a.ty = contentTop + 24 + Math.floor(i / officeCols) * ROWP; });
    const officeH = office.length ? Math.ceil(office.length / officeCols) * ROWP + 16 : 0;

    // ---- workshop rooms ----
    const roomRects = [];
    let cx = shopZoneX, cy = contentTop, rowMaxH = 0, shopsBottom = cy;
    for (const { sh, m } of shops) {
      const cols = Math.min(Math.max(m.length, 1), 4);
      const rows = Math.ceil(m.length / cols);
      const CELL = 104; // wide enough that each worker's bubble clears its neighbour
      const roomW = cols * CELL + 16, roomH = 64 + rows * 96;
      if (cx > shopZoneX && cx + roomW > W - 14) { cx = shopZoneX; cy += rowMaxH + 12; rowMaxH = 0; }
      roomRects.push({ x: cx, y: cy, w: roomW, h: roomH, label: sh.label, desc: sh.desc });
      m.forEach((a, i) => { a.tx = cx + 22 + (i % cols) * CELL; a.ty = cy + 88 + Math.floor(i / cols) * 96; });
      cx += roomW + 12; rowMaxH = Math.max(rowMaxH, roomH);
      shopsBottom = Math.max(shopsBottom, cy + roomH);
    }

    const lowerH = Math.max(officeH, shopsBottom - contentTop);
    const floorH = headH + mgrBandH + lowerH + 14;
    floors.push({ s, y, h: floorH });
    floors[floors.length - 1].roomRects = roomRects;
    y += floorH + 8;
  }
  return floors;
}

function roundRect(x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r); g.closePath();
}

// word/char wrap (CJK-safe: falls back to per-char when a token is too wide).
// Caller must set g.font first.
function wrapText(text, maxW) {
  const lines = [];
  let line = '';
  for (const tok of String(text == null ? '' : text).split(/(\s+)/)) {
    if (g.measureText(line + tok).width <= maxW) { line += tok; continue; }
    for (const ch of tok) {
      if (g.measureText(line + ch).width <= maxW) line += ch;
      else { if (line) lines.push(line); line = ch; }
    }
  }
  if (line) lines.push(line);
  return lines;
}
function oneLine(s, max) { s = String(s == null ? '' : s); return s.length > max ? s.slice(0, max - 1) + '…' : s; }
// a leading "[mm-dd hh:mm]" reply-timestamp would otherwise eat the whole one-line
// bubble; strip it from the preview (the full text in the overlay keeps it).
function stripLeadTs(s) { return String(s == null ? '' : s).replace(/^\s*\[\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}\]\s*/, ''); }

function drawFloorBg() {
  g.fillStyle = '#15122a'; g.fillRect(0, 0, W, H);
  const t = 40;
  for (let yy = 0; yy < H; yy += t) for (let xx = 0; xx < W; xx += t) {
    g.fillStyle = ((xx / t + yy / t) & 1) ? '#191634' : '#171430';
    g.fillRect(xx, yy, t, t);
  }
}

function drawFloorHeader(fl) {
  g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(14, fl.y); g.lineTo(W - 14, fl.y); g.stroke();
  const name = fl.s.project || fl.s.id.slice(0, 8);
  g.textAlign = 'left';
  g.fillStyle = '#efe9ff'; g.font = 'bold 14px Segoe UI';
  g.fillText('🗂 ' + name, 18, fl.y + 19);
  g.textAlign = 'right';
  g.fillStyle = '#615a8c'; g.font = '10px Segoe UI';
  g.fillText('· ' + fl.s.id.slice(0, 8), W - 18, fl.y + 18);
  g.textAlign = 'left';
}

function drawPlant(x, y) {
  g.fillStyle = '#8a5a2b'; g.fillRect(x, y - 4, 9, 5);
  g.fillStyle = '#6b421f'; g.fillRect(x, y + 1, 9, 2);
  g.fillStyle = '#3fa45f'; g.fillRect(x + 1, y - 11, 7, 7);
  g.fillStyle = '#52c777'; g.fillRect(x + 2, y - 13, 4, 3);
  g.fillStyle = '#52c777'; g.fillRect(x - 1, y - 9, 3, 3);
  g.fillStyle = '#52c777'; g.fillRect(x + 6, y - 9, 3, 3);
}

function drawRoom(r) {
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(103,230,166,.06)'; roundRect(r.x, r.y, r.w, r.h, 10); g.fill();
  const barH = r.desc ? 44 : 28;
  g.fillStyle = 'rgba(103,230,166,.15)'; roundRect(r.x, r.y, r.w, barH, 10); g.fill();
  g.fillStyle = 'rgba(103,230,166,.10)'; g.fillRect(r.x, r.y + barH - 5, r.w, 5);
  g.strokeStyle = 'rgba(103,230,166,.55)'; g.lineWidth = 1.5;
  roundRect(r.x, r.y, r.w, r.h, 10); g.stroke();
  g.textAlign = 'left';
  g.fillStyle = '#b6f7d6'; g.font = 'bold 12px Segoe UI';
  g.fillText('⚙️ ' + r.label, r.x + 11, r.y + 18);
  if (r.desc) {
    g.fillStyle = '#8fb6a4'; g.font = '10px Segoe UI';
    g.fillText(r.desc.length > 48 ? r.desc.slice(0, 47) + '…' : r.desc, r.x + 11, r.y + 35);
  }
  drawPlant(r.x + r.w - 18, r.y + r.h - 7);
}

// ---- code-authored pixel-art character (nearest-neighbour rects) ----
const SKIN = '#f1c9a5', EYE = '#241f33', HAIR = '#6b4a2b', PANT = '#3a3658', SHOE = '#211d36';
const BODY = [
  "...HHHH...",
  "..HHHHHH..",
  "..HSSSSH..",
  "..HSESEH..",
  "..HSSSSH..",
  "...SSSS...",
  "...CCCC...",
  "..CCCCCC..",
  ".ACCCCCCA.",
  ".ACCCCCCA.",
  "..CCCCCC..",
  "..PPPPPP..",
  "..PP..PP..",
  "..OO..OO..",
];
function blit(grid, ox, oy, px, pal) {
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    for (let col = 0; col < row.length; col++) {
      const fill = pal[row[col]];
      if (!fill) continue;
      g.fillStyle = fill;
      g.fillRect(Math.round(ox + col * px), Math.round(oy + r * px), Math.ceil(px), Math.ceil(px));
    }
  }
}
function toolColor(t) {
  if (!t) return '#7fe3c0';
  if (/read|glob/i.test(t)) return '#6ca8ff';
  if (/bash|powershell/i.test(t)) return '#67e6a6';
  if (/edit|write|notebook/i.test(t)) return '#ffb86b';
  if (/grep|search/i.test(t)) return '#c79bff';
  if (/web|fetch/i.test(t)) return '#5fd0e0';
  if (/task|workflow|agent|skill|ask/i.test(t)) return '#f5c451';
  return '#7fe3c0';
}
function drawToolGlyph(x, y, tool, s) {
  s = s || 2;
  g.fillStyle = '#10101c';
  const p = (dx, dy, w = 1, h = 1) => g.fillRect(Math.round(x + dx * s), Math.round(y + dy * s), Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)));
  const t = (tool || '').toLowerCase();
  if (/read|glob/.test(t)) { p(-3, -2, 7, 1); p(-3, 0, 7, 1); p(-3, 2, 5, 1); }
  else if (/bash|powershell/.test(t)) { p(-3, -2, 1, 1); p(-2, -1, 1, 1); p(-3, 0, 1, 1); p(0, 2, 4, 1); }
  else if (/edit|write|notebook/.test(t)) { p(2, -3, 1, 1); p(1, -2, 1, 1); p(0, -1, 1, 1); p(-1, 0, 1, 1); p(-2, 1, 2, 1); }
  else if (/grep|search/.test(t)) { p(-3, -2, 3, 1); p(-4, -1, 1, 2); p(0, -1, 1, 2); p(-3, 1, 3, 1); p(1, 2, 2, 2); }
  else if (/web|fetch/.test(t)) { p(-3, -2, 6, 1); p(-4, -1, 1, 3); p(3, -1, 1, 3); p(-3, 2, 6, 1); p(0, -2, 1, 5); }
  else if (/task|workflow|agent|skill|ask/.test(t)) { p(0, -3, 1, 7); p(-3, 0, 7, 1); p(-2, -2, 1, 1); p(2, 2, 1, 1); p(2, -2, 1, 1); p(-2, 2, 1, 1); }
  else { p(-3, 1, 1, 1); p(0, 1, 1, 1); p(3, 1, 1, 1); }
}

// one-line bubble whose tail points down at (wx, tipY) in WORLD space. Registers
// a SCREEN-space hit rect so hover/click can expand it. `full` is the long text.
function drawBubble(wx, tipY, text, key, accent, full, emoji, charCap, wCap) {
  if (!text) return;
  const label = (emoji ? emoji + ' ' : '') + oneLine(stripLeadTs(text), charCap || 15);
  g.font = '11px Segoe UI';
  const tw = g.measureText(label).width;
  const w = Math.min(Math.max(36, tw + 16), wCap || 230), h = 20;
  const x = Math.round(wx - w / 2), y = Math.round(tipY - h - 6);
  const active = (pinned && pinned.key === key) || (mouseX >= x && mouseX <= x + w && (mouseY + scrollY) >= y && (mouseY + scrollY) <= y + h);
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(20,18,40,.94)'; roundRect(x, y, w, h, 7); g.fill();
  g.strokeStyle = active ? accent : 'rgba(255,255,255,.16)'; g.lineWidth = active ? 1.5 : 1; roundRect(x, y, w, h, 7); g.stroke();
  g.beginPath(); g.moveTo(wx - 4, y + h - 1); g.lineTo(wx + 4, y + h - 1); g.lineTo(wx, y + h + 5); g.closePath();
  g.fillStyle = 'rgba(20,18,40,.94)'; g.fill();
  g.fillStyle = '#d7d2f0'; g.textAlign = 'left'; g.fillText(label, x + 8, y + 14);
  bubbleHits.push({ key, x, y: y - scrollY, w, h, full: full || text, accent });
}

// the pulsing 举牌 card (auto-expanded question + options), in WORLD space.
function drawConfirmCard(a, tNow) {
  const card = a._card || confirmLayout(a.confirm);
  const w = CONFIRM_W + 22;
  const x = Math.round(a.x - 12);
  const bottom = a.y - 30;            // sit just above the manager's head
  const top = Math.round(bottom - card.h);
  const pulse = 0.55 + 0.45 * Math.sin(tNow / 280);
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(40,16,18,.96)'; roundRect(x, top, w, card.h, 11); g.fill();
  g.globalAlpha = pulse; g.strokeStyle = CONFIRM_ACCENT; g.lineWidth = 2.5; roundRect(x, top, w, card.h, 11); g.stroke();
  g.globalAlpha = 1;
  g.textAlign = 'left';
  g.fillStyle = CONFIRM_ACCENT; g.font = 'bold 12px Segoe UI';
  g.fillText('❓ 需你确认', x + 12, top + 17);
  let yy = top + 24 + 13;
  for (const r of card.rows) {
    g.font = r.t === 'q' ? 'bold 11px Segoe UI' : '11px Segoe UI';
    g.fillStyle = r.t === 'q' ? '#ffe0db' : '#ffb3a8';
    g.fillText(r.text, x + 14, yy);
    yy += card.lineH;
  }
  // tail
  g.fillStyle = 'rgba(40,16,18,.96)';
  g.beginPath(); g.moveTo(a.x - 5, bottom - 1); g.lineTo(a.x + 5, bottom - 1); g.lineTo(a.x, bottom + 5); g.closePath(); g.fill();
}

function drawChar(a, tNow) {
  const c = ROLE[a.role] || ROLE.subagent;
  const working = (a.state === 'work' || a.state === 'enter') &&
    (a.role !== 'main' || a.thinking || a.confirm || (tNow - a.lastActive) < 1500);
  const px = a.role === 'main' ? 3.4 : 3;
  const sprW = 10 * px, sprH = 14 * px;
  const bob = working ? Math.round(Math.sin(tNow / 130 + a.bob) * 2) : 0;
  const feetY = a.y + 16;
  const ox = a.x - sprW / 2, oy = feetY - sprH - bob;
  const pal = { H: HAIR, S: SKIN, E: EYE, C: c.body, D: c.dark, A: SKIN, P: PANT, O: SHOE };

  g.globalAlpha = a.alpha;
  g.fillStyle = 'rgba(0,0,0,.30)'; g.beginPath(); g.ellipse(a.x, feetY + 2, sprW * 0.5, 5, 0, 0, 6.2832); g.fill();

  blit(BODY, ox, oy, px, pal);

  if (a.role === 'main') {
    g.fillStyle = '#c0392b'; g.fillRect(Math.round(a.x - px / 2), Math.round(oy + 6 * px), Math.ceil(px), Math.ceil(px * 3));
  } else if (a.role === 'workflow_agent') {
    g.fillStyle = '#ffd23f';
    g.fillRect(Math.round(ox + 2 * px), Math.round(oy), Math.ceil(6 * px), Math.ceil(2 * px));
    g.fillRect(Math.round(ox + px), Math.round(oy + 2 * px), Math.ceil(8 * px), Math.ceil(px));
  } else {
    g.fillStyle = '#2a2335';
    g.fillRect(Math.round(ox + px), Math.round(oy + 2 * px), Math.ceil(8 * px), Math.ceil(px));
    g.fillRect(Math.round(ox + px), Math.round(oy + 3 * px), Math.ceil(px), Math.ceil(2 * px));
    g.fillRect(Math.round(ox + 8 * px), Math.round(oy + 3 * px), Math.ceil(px), Math.ceil(2 * px));
  }

  const deskY = a.y + 8, deskW = sprW + 14;
  g.fillStyle = '#2a2746'; g.fillRect(a.x - deskW / 2, deskY, deskW, 10);
  g.fillStyle = '#201d38'; g.fillRect(a.x - deskW / 2, deskY + 10, deskW, 3);
  const monW = 26, monH = 18, monX = a.x - monW / 2, monY = deskY - monH + 2;
  g.fillStyle = '#15131f'; g.fillRect(monX - 2, monY - 2, monW + 4, monH + 3);
  g.fillStyle = working ? toolColor(a.tool) : '#3b3760';
  g.fillRect(monX, monY, monW, monH - 3);
  if (working && a.tool) drawToolGlyph(a.x, monY + 7, a.tool, 2.2);
  g.fillStyle = '#201d38'; g.fillRect(a.x - 2, monY + monH - 3, 4, 4);

  if (working) {
    const up = Math.sin(tNow / 90 + a.bob) > 0 ? 1 : 0;
    g.fillStyle = SKIN;
    g.fillRect(a.x - 7, deskY - 2 - up, 3, 3);
    g.fillRect(a.x + 4, deskY - 2 - (1 - up), 3, 3);
  }

  if (a.state === 'finished') {
    g.fillStyle = '#67e6a6'; g.font = 'bold 11px Segoe UI'; g.textAlign = 'center';
    g.fillText('✓', a.x, oy - 1);
  }

  g.globalAlpha = a.alpha * 0.92; g.textAlign = 'center';
  g.font = '11px Segoe UI'; g.fillStyle = '#c9c6e8';
  const name = a.role === 'main' ? c.label : (a.skill ? a.skill : `${c.label} ${a.idx + 1}`);
  g.fillText(name, a.x, a.y + 34);
  if (a.role === 'main' && a.skill) {
    g.font = '10px Segoe UI'; g.fillStyle = '#9a92c8';
    g.fillText('▶ ' + a.skill, a.x, a.y + 47);
  }

  // ---- text bubbles (drawn last so they sit above the sprite) ----
  g.globalAlpha = 1;
  const tipY = oy - 2; // just above the head
  if (a.role === 'main') {
    if (a.confirm) {
      drawConfirmCard(a, tNow); // needs-confirm takes over; other text yields
    } else {
      // two bubbles side by side above the head, pulled apart so they never touch:
      // 📥 inbox (left, centred a.x+8) + 📤 outbox (right, centred a.x+176).
      drawBubble(a.x + 8, tipY, a.prompt, a.id + ':in', INBOX_ACCENT, a.prompt, '📥', 12, 150);
      drawBubble(a.x + 176, tipY, a.say, a.id + ':out', OUTBOX_ACCENT, a.say, '📤', 12, 150);
    }
  } else if (a.alpha > 0.2) {
    drawBubble(a.x, tipY, a.say || a.label, a.id + ':w', c.body, a.say || a.label, '', 9, 116);
  }
  g.globalAlpha = 1;
}

// expand overlay (screen space) for the hovered or pinned bubble
function drawOverlay(hit) {
  const pad = 11, maxW = 340, lineH = 17;
  g.font = '12px Segoe UI';
  const lines = wrapText(hit.full, maxW);
  const w = maxW + pad * 2, h = pad * 2 + lines.length * lineH;
  let x = Math.min(Math.max(8, hit.x + hit.w / 2 - w / 2), W - w - 8);
  let y = hit.y - h - 8;
  if (y < 8) y = Math.min(hit.y + hit.h + 8, H - h - 8);
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(12,10,26,.98)'; roundRect(x, y, w, h, 10); g.fill();
  g.strokeStyle = hit.accent || 'rgba(180,190,255,.5)'; g.lineWidth = 1.5; roundRect(x, y, w, h, 10); g.stroke();
  g.fillStyle = '#e9e6fb'; g.textAlign = 'left';
  lines.forEach((ln, i) => g.fillText(ln, x + pad, y + pad + 13 + i * lineH));
  if (pinned && pinned.key === hit.key) {
    g.fillStyle = hit.accent || '#b4beff'; g.font = '9px Segoe UI'; g.textAlign = 'right';
    g.fillText('📌 点击别处收起', x + w - pad, y + h - 6);
  }
}

function frame() {
  const tNow = now();
  const tWall = Date.now();

  // group linger (office + workshops): keep a finished crew on screen briefly
  for (const grp of groups.values()) {
    if (grp.kind === 'manager') continue;
    const live = grp.members.filter((a) => a.state !== 'gone');
    if (!live.length) { grp.lingerStart = null; continue; }
    if (live.some((a) => a.state === 'enter' || a.state === 'work')) grp.lingerStart = null;
    else if (live.some((a) => a.state === 'finished')) {
      if (grp.lingerStart == null) grp.lingerStart = tNow;
      else if (tNow - grp.lingerStart > LINGER_MS)
        for (const a of live) if (a.state === 'finished') { a.state = 'leave'; a.leaveAt = tNow; }
    }
  }

  const floors = layoutFloors();
  contentH = floors.length ? floors[floors.length - 1].y + floors[floors.length - 1].h + 24 : H;
  const maxScroll = Math.max(0, contentH - H);

  // auto-scroll a floor into view when it raised a needs-confirm
  if (scrollTarget) {
    const fl = floors.find((f) => f.s.id === scrollTarget.session);
    if (fl) {
      const want = Math.max(0, Math.min(fl.y - 40, maxScroll));
      scrollY = ease(scrollY, want, 0.18);
      if (Math.abs(scrollY - want) < 2) { scrollY = want; scrollTarget = null; }
    } else scrollTarget = null;
  }
  scrollY = Math.max(0, Math.min(scrollY, maxScroll));

  let working = 0, total = 0;
  for (const a of agents.values()) {
    if (a.state === 'gone') continue;
    total++;
    if (!a.placed) { a.x = a.tx; a.y = a.ty + 40; a.placed = true; }
    a.x = ease(a.x, a.tx, 0.16); a.y = ease(a.y, a.ty, 0.16);

    if (a.role === 'main' && a.state !== 'leave' && a.lastTs && tWall - a.lastTs > STALE_MS) {
      a.state = 'leave'; a.leaveAt = tNow;
    }
    if (a.state === 'leave') {
      a.alpha = ease(a.alpha, 0, 0.08);
      if (a.alpha < 0.04) { a.state = 'gone'; continue; }
    } else {
      a.alpha = ease(a.alpha, a.state === 'finished' ? 0.72 : 1, 0.12);
      if (a.role === 'main' && a.state === 'work' && !a.thinking && !a.confirm && (tNow - a.lastActive) > 1500) a.state = 'idle';
    }
    if (a.state === 'work' || a.state === 'enter') working++;
  }

  // draw — everything except the background scrolls with the camera
  bubbleHits = [];
  drawFloorBg();
  g.save();
  g.translate(0, -Math.round(scrollY));
  floors.forEach((fl) => {
    g.fillStyle = 'rgba(126,150,255,.03)'; roundRect(8, fl.y + 2, W - 16, fl.h - 4, 12); g.fill();
    drawFloorHeader(fl); fl.roomRects.forEach(drawRoom);
  });
  for (const a of agents.values()) if (a.state !== 'gone') drawChar(a, tNow);
  g.restore();

  // expand overlay: pinned wins, else whatever the mouse is over
  const active = (pinned && bubbleHits.find((b) => b.key === pinned.key)) ||
    (mouseX >= 0 ? hitAt(mouseX, mouseY) : null);
  if (active) drawOverlay(active);
  canvas.style.cursor = (mouseX >= 0 && hitAt(mouseX, mouseY)) ? 'pointer' : 'default';

  // scrollbar when content overflows the viewport
  if (maxScroll > 0) {
    const trackY = 48, trackH = H - trackY - 12, trackX = W - 7;
    g.fillStyle = 'rgba(255,255,255,.05)'; roundRect(trackX, trackY, 4, trackH, 2); g.fill();
    const thumbH = Math.max(28, trackH * (H / contentH));
    const thumbY = trackY + (trackH - thumbH) * (maxScroll ? scrollY / maxScroll : 0);
    g.fillStyle = 'rgba(180,190,255,.4)'; roundRect(trackX, thumbY, 4, thumbH, 2); g.fill();
  }

  hudStat.textContent = `· ${working} 在忙 / ${total} 在场 · ${floors.length} 会话`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function connect() {
  const ws = new WebSocket(`ws://${location.host}`);
  ws.onmessage = (m) => { try { onEvent(JSON.parse(m.data)); } catch {} };
  ws.onopen = () => { hudMode.textContent = 'CONNECTED'; };
  ws.onclose = () => { hudMode.textContent = 'disconnected'; setTimeout(connect, 1500); };
}
connect();
