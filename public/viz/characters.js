// characters.js — the code-authored pixel people: sprite blit, per-tool monitor
// colour/glyph, and drawChar (sprite + accessory + desk/monitor + name + bubbles).
import { g } from './core.js';
import { ROLE, BODY, SKIN, EYE, HAIR, PANT, SHOE, INBOX_ACCENT, OUTBOX_ACCENT } from './constants.js';
import { drawBubble, drawConfirmCard } from './text.js';

export function blit(grid, ox, oy, px, pal) {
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

export function toolColor(t) {
  if (!t) return '#7fe3c0';
  if (/read|glob/i.test(t)) return '#6ca8ff';
  if (/bash|powershell/i.test(t)) return '#67e6a6';
  if (/edit|write|notebook/i.test(t)) return '#ffb86b';
  if (/grep|search/i.test(t)) return '#c79bff';
  if (/web|fetch/i.test(t)) return '#5fd0e0';
  if (/task|workflow|agent|skill|ask/i.test(t)) return '#f5c451';
  return '#7fe3c0';
}

export function drawToolGlyph(x, y, tool, s) {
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

export function drawChar(a, tNow) {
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
