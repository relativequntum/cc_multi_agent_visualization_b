// text.js — the text layer: one-line bubbles (+ hit registration), the pulsing
// AskUserQuestion 举牌 card, and the hover/pin expand overlay.
import { g, view, oneLine, stripLeadTs, roundRect, wrapText } from './core.js';
import { pointer, cam, bubbleHits } from './state.js';
import { CONFIRM_W, CONFIRM_ACCENT } from './constants.js';
import { confirmLayout } from './layout.js';

// one-line bubble whose tail points down at (wx, tipY) in WORLD space. Registers
// a SCREEN-space hit rect so hover/click can expand it. `full` is the long text.
export function drawBubble(wx, tipY, text, key, accent, full, emoji, charCap, wCap) {
  if (!text) return;
  const label = (emoji ? emoji + ' ' : '') + oneLine(stripLeadTs(text), charCap || 15);
  g.font = '11px Segoe UI';
  const tw = g.measureText(label).width;
  const w = Math.min(Math.max(36, tw + 16), wCap || 230), h = 20;
  const x = Math.round(wx - w / 2), y = Math.round(tipY - h - 6);
  const active = (pointer.pinned && pointer.pinned.key === key) || (pointer.x >= x && pointer.x <= x + w && (pointer.y + cam.scrollY) >= y && (pointer.y + cam.scrollY) <= y + h);
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(20,18,40,.94)'; roundRect(x, y, w, h, 7); g.fill();
  g.strokeStyle = active ? accent : 'rgba(255,255,255,.16)'; g.lineWidth = active ? 1.5 : 1; roundRect(x, y, w, h, 7); g.stroke();
  g.beginPath(); g.moveTo(wx - 4, y + h - 1); g.lineTo(wx + 4, y + h - 1); g.lineTo(wx, y + h + 5); g.closePath();
  g.fillStyle = 'rgba(20,18,40,.94)'; g.fill();
  g.fillStyle = '#d7d2f0'; g.textAlign = 'left'; g.fillText(label, x + 8, y + 14);
  bubbleHits.push({ key, x, y: y - cam.scrollY, w, h, full: full || text, accent });
}

// the pulsing 举牌 card (auto-expanded question + options), in WORLD space.
export function drawConfirmCard(a, tNow) {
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

// expand overlay (screen space) for the hovered or pinned bubble
export function drawOverlay(hit) {
  const pad = 11, maxW = 340, lineH = 17;
  g.font = '12px Segoe UI';
  const lines = wrapText(hit.full, maxW);
  const w = maxW + pad * 2, h = pad * 2 + lines.length * lineH;
  let x = Math.min(Math.max(8, hit.x + hit.w / 2 - w / 2), view.W - w - 8);
  let y = hit.y - h - 8;
  if (y < 8) y = Math.min(hit.y + hit.h + 8, view.H - h - 8);
  g.globalAlpha = 1;
  g.fillStyle = 'rgba(12,10,26,.98)'; roundRect(x, y, w, h, 10); g.fill();
  g.strokeStyle = hit.accent || 'rgba(180,190,255,.5)'; g.lineWidth = 1.5; roundRect(x, y, w, h, 10); g.stroke();
  g.fillStyle = '#e9e6fb'; g.textAlign = 'left';
  lines.forEach((ln, i) => g.fillText(ln, x + pad, y + pad + 13 + i * lineH));
  if (pointer.pinned && pointer.pinned.key === hit.key) {
    g.fillStyle = hit.accent || '#b4beff'; g.font = '9px Segoe UI'; g.textAlign = 'right';
    g.fillText('📌 点击别处收起', x + w - pad, y + h - 6);
  }
}
