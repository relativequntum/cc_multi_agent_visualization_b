// constants.js — pure data: roles, accent colours, timings, sprite + palette.

export const ROLE = {
  main:           { body: '#f5c451', dark: '#a9772c', label: '经理' },
  subagent:       { body: '#5fa8ff', dark: '#2f5fa6', label: '临时工' },
  workflow_agent: { body: '#67e6a6', dark: '#2c9663', label: '车间工' },
};
export const INBOX_ACCENT = 'rgba(95,168,255,.85)';   // 📥 your instruction
export const OUTBOX_ACCENT = 'rgba(245,196,81,.85)';  // 📤 manager's reply
export const CONFIRM_ACCENT = '#ff7a6b';              // ❓ needs confirmation

export const STALE_MS = 60 * 60 * 1000; // a session idle (no writes) longer than this fades its manager (~cache TTL)
export const LINGER_MS = 5000;          // a finished room/crew lingers before packing up

export const CONFIRM_W = 320;           // confirm-card text column width

// ---- code-authored pixel-art character (nearest-neighbour rects) ----
export const SKIN = '#f1c9a5', EYE = '#241f33', HAIR = '#6b4a2b', PANT = '#3a3658', SHOE = '#211d36';
export const BODY = [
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
