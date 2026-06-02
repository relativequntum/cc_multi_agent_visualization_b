// net.js — the WebSocket connection; feeds every message through onEvent().
import { hudMode } from './core.js';
import { onEvent } from './events.js';

export function connect() {
  const ws = new WebSocket(`ws://${location.host}`);
  ws.onmessage = (m) => { try { onEvent(JSON.parse(m.data)); } catch {} };
  ws.onopen = () => { hudMode.textContent = 'CONNECTED'; };
  ws.onclose = () => { hudMode.textContent = 'disconnected'; setTimeout(connect, 1500); };
}
