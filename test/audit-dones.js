// audit-dones.js — find one-shot workers whose transcript has a spawn but no
// agent_done, and report WHY (last line's type / stop_reason / trailing newline).
// Uses parseFile (reads whole file) so it reflects content reality, isolating
// "content has no end_turn" from "live watcher missed it".
const fs = require('fs');
const path = require('path');
const { parseFile } = require('../src/normalize.js');

const ROOT = 'C:\\Users\\Jingyu Shi\\.claude\\projects\\C--Users-Jingyu-Shi-Desktop-AI-SJY-0-claude-projects-2026-06-multi-agent-visualization-a';

function walk(d, out) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

let spawn = 0, done = 0;
const stuck = [];
for (const f of walk(ROOT, [])) {
  const text = fs.readFileSync(f, 'utf8');
  const { ctx, events } = parseFile(f, text);
  if (!ctx || ctx.role === 'main') continue;
  const hasSpawn = events.some((e) => e.kind === 'agent_spawn');
  const hasDone = events.some((e) => e.kind === 'agent_done');
  if (hasSpawn) spawn++;
  if (hasDone) done++;
  if (hasSpawn && !hasDone) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    let o = {}; try { o = JSON.parse(lines[lines.length - 1]); } catch {}
    stuck.push({
      file: path.basename(f), role: ctx.role,
      nLines: lines.length, lastType: o.type,
      stop: o.message && o.message.stop_reason,
      endsWithNewline: /\n$/.test(text),
    });
  }
}
console.log('one-shot workers: spawn =', spawn, ' done =', done, ' stuck =', stuck.length);
for (const s of stuck) console.log(JSON.stringify(s));
