// parse-probe.js — prove the normalizer against the REAL Step-0 probe files.
// Run: npm run test:parse
//
// Fixtures are the actual transcripts produced by the Step 0 probe (a workflow
// with 2 agents + 1 plain Task subagent) plus this session's main transcript.

const fs = require('fs');
const path = require('path');
const { parseFile, classifyPath } = require('../src/normalize.js');

const ROOT = 'C:\\Users\\Jingyu Shi\\.claude\\projects\\C--Users-Jingyu-Shi-Desktop-AI-SJY-0-claude-projects-2026-06-multi-agent-visualization-a';
const S = 'c48a7e26-4d34-45d2-92fb-c3b384695859';

const FILES = [
  { tag: 'MAIN (manager)', f: path.join(ROOT, `${S}.jsonl`) },
  { tag: 'SUBAGENT (temp worker)', f: path.join(ROOT, S, 'subagents', 'agent-a17c78c556b401036.jsonl') },
  { tag: 'WORKFLOW worker #1', f: path.join(ROOT, S, 'subagents', 'workflows', 'wf_b87c703c-957', 'agent-a27979645c56926f8.jsonl') },
  { tag: 'WORKFLOW worker #2', f: path.join(ROOT, S, 'subagents', 'workflows', 'wf_b87c703c-957', 'agent-a5743a330384a4c0e.jsonl') },
];

function tally(events, key) {
  const out = {};
  for (const e of events) { const k = e[key] || '·'; out[k] = (out[k] || 0) + 1; }
  return out;
}

for (const { tag, f } of FILES) {
  console.log('\n========================================');
  console.log(tag);
  console.log('path-class:', JSON.stringify(classifyPath(f)));
  if (!fs.existsSync(f)) { console.log('  !! MISSING'); continue; }
  const text = fs.readFileSync(f, 'utf8');
  const { events } = parseFile(f, text);
  console.log('events:', events.length, '| byKind:', JSON.stringify(tally(events, 'kind')));

  const spawn = events.find((e) => e.kind === 'agent_spawn');
  const done = events.find((e) => e.kind === 'agent_done');
  if (spawn) console.log('  spawn:', spawn.role, '| label:', JSON.stringify(spawn.label));
  // show subtype/skill attribution captured from first assistant step
  const firstStep = events.find((e) => e.kind === 'agent_step');
  if (firstStep) console.log('  attribution: subtype=', firstStep.subtype, ' skill=', firstStep.skill, ' model=', firstStep.model);
  if (done) console.log('  done @', new Date(done.ts).toISOString());

  // For the big main transcript, show which tools the manager invoked (Task/Workflow = spawns!)
  const tools = tally(events.filter((e) => e.tool), 'tool');
  if (Object.keys(tools).length) console.log('  tools seen:', JSON.stringify(tools));
}
console.log('\n[done]');
