// scene.js — the static scenery: tiled floor background, per-floor header, rooms.
import { g, view, roundRect } from './core.js';

export function drawFloorBg() {
  g.fillStyle = '#15122a'; g.fillRect(0, 0, view.W, view.H);
  const t = 40;
  for (let yy = 0; yy < view.H; yy += t) for (let xx = 0; xx < view.W; xx += t) {
    g.fillStyle = ((xx / t + yy / t) & 1) ? '#191634' : '#171430';
    g.fillRect(xx, yy, t, t);
  }
}

export function drawFloorHeader(fl) {
  g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(14, fl.y); g.lineTo(view.W - 14, fl.y); g.stroke();
  const name = fl.s.project || fl.s.id.slice(0, 8);
  g.textAlign = 'left';
  g.fillStyle = '#efe9ff'; g.font = 'bold 14px Segoe UI';
  g.fillText('🗂 ' + name, 18, fl.y + 19);
  g.textAlign = 'right';
  g.fillStyle = '#615a8c'; g.font = '10px Segoe UI';
  g.fillText('· ' + fl.s.id.slice(0, 8), view.W - 18, fl.y + 18);
  g.textAlign = 'left';
}

export function drawPlant(x, y) {
  g.fillStyle = '#8a5a2b'; g.fillRect(x, y - 4, 9, 5);
  g.fillStyle = '#6b421f'; g.fillRect(x, y + 1, 9, 2);
  g.fillStyle = '#3fa45f'; g.fillRect(x + 1, y - 11, 7, 7);
  g.fillStyle = '#52c777'; g.fillRect(x + 2, y - 13, 4, 3);
  g.fillStyle = '#52c777'; g.fillRect(x - 1, y - 9, 3, 3);
  g.fillStyle = '#52c777'; g.fillRect(x + 6, y - 9, 3, 3);
}

export function drawRoom(r) {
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
