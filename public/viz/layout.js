// layout.js — assemble per-session structures and compute floor/character positions.
import { groups } from './state.js';
import { g, view, wrapText } from './core.js';
import { CONFIRM_W } from './constants.js';

// assemble per-session structures from the flat group map
export function buildSessions() {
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

export function confirmLayout(confirm) {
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

export function layoutFloors() {
  const shopZoneX = Math.max(view.W * 0.42, 360);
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
      if (cx > shopZoneX && cx + roomW > view.W - 14) { cx = shopZoneX; cy += rowMaxH + 12; rowMaxH = 0; }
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
