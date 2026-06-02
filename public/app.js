// app.js — Agent Office renderer ENTRY. Wires the public/viz/* modules together and
// runs the per-frame loop. Each Claude Code SESSION is a horizontal floor: a manager
// band on top (its own lane so its text never collides with workers), then temp
// workers and workshop rooms below. Driven entirely by the WebSocket event stream.
//
// Text layer: every character carries a one-line bubble (hover previews / click pins
// the full ≤500-char text); the manager has 📥 inbox + 📤 outbox bubbles; an
// AskUserQuestion raises a pulsing 举牌 card and the camera auto-scrolls to it.
//
// Module map: core (canvas/dims/helpers) · constants · state (agents/groups/cam/…) ·
// input (pointer + hitAt) · events (onEvent) · layout · scene · text · characters · net.
import { canvas, g, hudStat, view, now, ease, roundRect } from './viz/core.js';
import { STALE_MS, LINGER_MS } from './viz/constants.js';
import { agents, groups, cam, pointer, bubbleHits } from './viz/state.js';
import { hitAt } from './viz/input.js';
import { layoutFloors } from './viz/layout.js';
import { drawFloorBg, drawFloorHeader, drawRoom } from './viz/scene.js';
import { drawChar } from './viz/characters.js';
import { drawOverlay } from './viz/text.js';
import { connect } from './viz/net.js';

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
  cam.contentH = floors.length ? floors[floors.length - 1].y + floors[floors.length - 1].h + 24 : view.H;
  const maxScroll = Math.max(0, cam.contentH - view.H);

  // auto-scroll a floor into view when it raised a needs-confirm
  if (cam.scrollTarget) {
    const fl = floors.find((f) => f.s.id === cam.scrollTarget.session);
    if (fl) {
      const want = Math.max(0, Math.min(fl.y - 40, maxScroll));
      cam.scrollY = ease(cam.scrollY, want, 0.18);
      if (Math.abs(cam.scrollY - want) < 2) { cam.scrollY = want; cam.scrollTarget = null; }
    } else cam.scrollTarget = null;
  }
  cam.scrollY = Math.max(0, Math.min(cam.scrollY, maxScroll));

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
  bubbleHits.length = 0;
  drawFloorBg();
  g.save();
  g.translate(0, -Math.round(cam.scrollY));
  floors.forEach((fl) => {
    g.fillStyle = 'rgba(126,150,255,.03)'; roundRect(8, fl.y + 2, view.W - 16, fl.h - 4, 12); g.fill();
    drawFloorHeader(fl); fl.roomRects.forEach(drawRoom);
  });
  for (const a of agents.values()) if (a.state !== 'gone') drawChar(a, tNow);
  g.restore();

  // expand overlay: pinned wins, else whatever the mouse is over
  const active = (pointer.pinned && bubbleHits.find((b) => b.key === pointer.pinned.key)) ||
    (pointer.x >= 0 ? hitAt(pointer.x, pointer.y) : null);
  if (active) drawOverlay(active);
  canvas.style.cursor = (pointer.x >= 0 && hitAt(pointer.x, pointer.y)) ? 'pointer' : 'default';

  // scrollbar when content overflows the viewport
  if (maxScroll > 0) {
    const trackY = 48, trackH = view.H - trackY - 12, trackX = view.W - 7;
    g.fillStyle = 'rgba(255,255,255,.05)'; roundRect(trackX, trackY, 4, trackH, 2); g.fill();
    const thumbH = Math.max(28, trackH * (view.H / cam.contentH));
    const thumbY = trackY + (trackH - thumbH) * (maxScroll ? cam.scrollY / maxScroll : 0);
    g.fillStyle = 'rgba(180,190,255,.4)'; roundRect(trackX, thumbY, 4, thumbH, 2); g.fill();
  }

  hudStat.textContent = `· ${working} 在忙 / ${total} 在场 · ${floors.length} 会话`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

connect();
