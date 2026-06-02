// watcher.js — live tail of a Claude Code project's transcripts.
//
// Watches <project>/**/*.jsonl, reads only the bytes appended since last time
// (offset + carry for half-written lines), and emits normalized render events.
// Backfill is free: chokidar's initial 'add' replays existing files.

const fs = require('fs');
const path = require('path');
const os = require('os');
const chokidar = require('chokidar');
const { EventEmitter } = require('events');
const { classifyPath, lineToEvents } = require('./normalize.js');

// a one-shot worker that has PRODUCED OUTPUT and then stops growing for this
// long is "done". (Must require output — a freshly-spawned but still-queued
// agent's file is idle too, and must NOT be mistaken for finished.)
const IDLE_MS = 3500;

// in machine-wide (--all) mode, ignore sessions not touched within this window
// so we don't replay the entire history of every project on the machine.
const RECENT_MS = 60 * 60 * 1000;

// Claude Code encodes a project's abs path into its ~/.claude/projects folder
// name by replacing each of : \ / . _ and space with a dash. (Verified.)
function encodeProjectDir(cwd) {
  return cwd.replace(/[:\\/._ ]/g, '-');
}
function defaultProjectDir(cwd) {
  return path.join(os.homedir(), '.claude', 'projects', encodeProjectDir(cwd));
}

// A workflow saves its script at <session>/workflows/scripts/<name>-<runId>.js,
// starting with `export const meta = { name, description, phases }`. Pull that
// out so the workshop room can show a meaningful name instead of a hash.
function readWorkflowMeta(sessionDir, group) {
  try {
    const dir = path.join(sessionDir, 'workflows', 'scripts');
    const file = fs.readdirSync(dir).find((n) => n.endsWith(group + '.js'));
    if (!file) return null;
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    const start = text.indexOf('{', text.indexOf('meta'));
    if (start < 0) return null;
    let depth = 0, end = start;
    for (; end < text.length; end++) {
      const ch = text[end];
      if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) { end++; break; }
    }
    const meta = Function('"use strict";return (' + text.slice(start, end) + ')')();
    return {
      name: meta && meta.name,
      description: meta && meta.description,
      phases: ((meta && meta.phases) || []).map((p) => p && p.title).filter(Boolean),
    };
  } catch { return null; }
}

class Watcher extends EventEmitter {
  constructor(projectDir, opts = {}) {
    super();
    this.projectDir = projectDir;
    this.allMode = !!opts.all; // watching the whole ~/.claude/projects tree?
    this.files = new Map(); // abs -> { offset, carry, state, ctx }
    this.metaSeen = new Set(); // workflow groups whose meta we've already emitted
  }

  start() {
    // chokidar v4 dropped glob support — watch the dir recursively and filter
    // by path in _scan (classifyPath returns null for anything that isn't a
    // transcript .jsonl, so non-matching files are ignored cheaply).
    this.cw = chokidar
      .watch(this.projectDir, { ignoreInitial: false })
      .on('add', (abs) => this._scan(abs))
      .on('change', (abs) => this._scan(abs));
    return this;
  }

  _emit(st, e) {
    if (e.kind === 'agent_spawn') st.spawnEmitted = true;
    else if (e.kind === 'agent_step') { st.stepEmitted = true; st.doneEmitted = false; } // late output re-arms idle
    else if (e.kind === 'agent_done') st.doneEmitted = true;
    this.emit('event', e);
  }

  _scan(abs) {
    const ctx = classifyPath(abs);
    if (!ctx) return;
    // machine-wide mode: on first sight, skip transcripts not touched recently
    // (avoids replaying every project's whole history). Already-tracked files,
    // and any file that later gets a live write, are processed normally.
    if (this.allMode && !this.files.has(abs)) {
      let mt; try { mt = fs.statSync(abs).mtimeMs; } catch { return; }
      if (Date.now() - mt > RECENT_MS) return;
    }
    // first time we see a workflow's worker → publish the workshop's friendly name
    if (ctx.role === 'workflow_agent' && !this.metaSeen.has(ctx.group)) {
      this.metaSeen.add(ctx.group);
      // derive the session dir from the agent file path (works in both single-
      // project and machine-wide mode, where projectDir is the projects root).
      const sessionDir = abs.replace(/\\/g, '/').split('/subagents/')[0];
      const meta = readWorkflowMeta(sessionDir, ctx.group);
      this.emit('event', {
        kind: 'workflow_meta', group: ctx.group, session: ctx.session,
        name: (meta && meta.name) || null,
        description: (meta && meta.description) || null,
        phases: (meta && meta.phases) || [],
      });
    }
    let st = this.files.get(abs);
    if (!st) { st = { offset: 0, carry: '', state: {}, ctx, spawnEmitted: false, stepEmitted: false, doneEmitted: false, timer: null }; this.files.set(abs, st); }

    let size;
    try { size = fs.statSync(abs).size; } catch { return; }
    if (size === st.offset) return;
    if (size < st.offset) { st.offset = 0; st.carry = ''; st.state = {}; } // truncated/rotated

    let buf;
    try {
      const fd = fs.openSync(abs, 'r');
      buf = Buffer.alloc(size - st.offset);
      fs.readSync(fd, buf, 0, buf.length, st.offset);
      fs.closeSync(fd);
    } catch { return; }
    st.offset = size;

    const lines = (st.carry + buf.toString('utf8')).split(/\r?\n/);
    st.carry = lines.pop(); // keep trailing partial line for next append
    for (const line of lines) {
      if (!line.trim()) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }
      for (const e of lineToEvents(obj, ctx, st.state)) this._emit(st, e);
    }
    // A worker's FINAL line (the end_turn that makes it leave) often has no
    // trailing newline, so it would sit in carry forever. If carry is already a
    // complete JSON object, flush it now. Safe: we clear carry once consumed, and
    // a later lone '\n' read produces no duplicate.
    if (st.carry && st.carry.trim()) {
      try {
        const obj = JSON.parse(st.carry);
        st.carry = '';
        for (const e of lineToEvents(obj, ctx, st.state)) this._emit(st, e);
      } catch { /* genuinely partial — wait for more bytes */ }
    }

    // file-idle fallback: a one-shot worker that finished WITHOUT an end_turn
    // (e.g. stop_reason null) gets no content-based done — so emit one once its
    // transcript has stopped growing for IDLE_MS.
    if (ctx.role !== 'main') {
      if (st.timer) clearTimeout(st.timer);
      st.timer = setTimeout(() => {
        if (st.spawnEmitted && st.stepEmitted && !st.doneEmitted) {
          st.doneEmitted = true;
          this.emit('event', {
            ts: Date.now(), kind: 'agent_done', agentId: ctx.agentId, role: ctx.role,
            group: ctx.group, session: ctx.session,
            subtype: st.state.subtype || null, skill: st.state.skill || null,
          });
        }
      }, IDLE_MS);
    }
  }
}

module.exports = { Watcher, defaultProjectDir, encodeProjectDir };
