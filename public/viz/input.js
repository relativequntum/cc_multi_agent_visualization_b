// input.js — pointer/wheel listeners + bubble hit-testing. Attaches its listeners
// on import (app.js imports this once).
import { cam, pointer, bubbleHits } from './state.js';

export function hitAt(mx, my) {
  // last drawn wins (topmost) → scan from the end
  for (let i = bubbleHits.length - 1; i >= 0; i--) {
    const b = bubbleHits[i];
    if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) return b;
  }
  return null;
}

addEventListener('wheel', (e) => { cam.scrollY = Math.max(0, cam.scrollY + e.deltaY); cam.scrollTarget = null; }, { passive: true });
addEventListener('mousemove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; });
addEventListener('mouseout', (e) => { if (!e.relatedTarget) { pointer.x = pointer.y = -1; } });
addEventListener('mousedown', (e) => {
  const hit = hitAt(e.clientX, e.clientY);
  pointer.pinned = hit ? (pointer.pinned && pointer.pinned.key === hit.key ? null : { key: hit.key }) : null;
});
