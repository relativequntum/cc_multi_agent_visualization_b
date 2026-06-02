// core.js — canvas context, viewport dims, and the 2D text/path primitives that
// need the shared drawing context. Everything that draws imports `g` from here.

export const canvas = document.getElementById('c');
export const g = canvas.getContext('2d');
export const hudMode = document.getElementById('mode');
export const hudStat = document.getElementById('stat');

// viewport dims live on a stable object so other modules read live values
// (ES-module bindings can't be reassigned across files — mutate, don't rebind).
export const view = { W: 0, H: 0, DPR: 1 };
export function resize() {
  view.DPR = Math.min(window.devicePixelRatio || 1, 2);
  view.W = window.innerWidth; view.H = window.innerHeight;
  canvas.width = view.W * view.DPR; canvas.height = view.H * view.DPR;
  canvas.style.width = view.W + 'px'; canvas.style.height = view.H + 'px';
  g.setTransform(view.DPR, 0, 0, view.DPR, 0, 0);
}
window.addEventListener('resize', resize); resize();

export const now = () => performance.now();
export const ease = (a, b, t) => a + (b - a) * t;

export function roundRect(x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r); g.closePath();
}

// word/char wrap (CJK-safe: falls back to per-char when a token is too wide).
// Caller must set g.font first.
export function wrapText(text, maxW) {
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
export function oneLine(s, max) { s = String(s == null ? '' : s); return s.length > max ? s.slice(0, max - 1) + '…' : s; }
// a leading "[mm-dd hh:mm]" reply-timestamp would otherwise eat the whole one-line
// bubble; strip it from the preview (the full text in the overlay keeps it).
export function stripLeadTs(s) { return String(s == null ? '' : s).replace(/^\s*\[\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}\]\s*/, ''); }
