// Spike 5 — the load-bearing unknown for "where the 举牌 card comes from":
// while canUseTool is PAUSED on an AskUserQuestion, does the tool_use line hit
// the on-disk transcript (so the existing watcher could emit needs_confirm)
// BEFORE the user answers? Poll the transcript during the pause to find out.
// Bonus: confirm the multiSelect answer shape (comma-joined string per the d.ts).
import { query } from "@anthropic-ai/claude-agent-sdk";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const PROJ = path.join(os.homedir(), ".claude", "projects");
function findTranscript(sid) {
  try { for (const d of fs.readdirSync(PROJ)) { const p = path.join(PROJ, d, sid + ".jsonl"); if (fs.existsSync(p)) return p; } } catch {}
  return null;
}
function transcriptHas(sid, needle) {
  const p = findTranscript(sid); if (!p) return { found: false, has: false, lines: 0 };
  let txt = ""; try { txt = fs.readFileSync(p, "utf8"); } catch {}
  return { found: true, has: txt.includes(needle), lines: txt.split(/\r?\n/).filter(Boolean).length };
}

let sid = null;
const log = (...a) => console.log(...a);
const seen = { firstSeenMs: null, finalText: null };

const q = query({
  prompt: 'Call the AskUserQuestion tool exactly once: a SINGLE question with multiSelect=true, header "Toppings", question "Which toppings should the pizza have?", three options labelled "Cheese", "Olives", "Mushrooms" (each with a one-line description). After you receive the answer, reply with ONE short sentence naming exactly which toppings were chosen, then stop. Use no other tools.',
  options: {
    model: "haiku",
    permissionMode: "default",
    allowedTools: ["AskUserQuestion"],
    maxTurns: 6,
    canUseTool: async (name, input, opts) => {
      if (name === "AskUserQuestion") {
        // TIMING PROBE: poll the on-disk transcript for ~1.6s (simulating the
        // window in which a human would be reading/deciding) and record when —
        // if ever — the AskUserQuestion tool_use line shows up.
        const t0 = Date.now();
        for (let i = 0; i < 8; i++) {
          if (transcriptHas(sid, "AskUserQuestion").has) { seen.firstSeenMs = Date.now() - t0; break; }
          await new Promise((r) => setTimeout(r, 200));
        }
        log(`[TIMING] during pause, AskUserQuestion tool_use on disk after: ${seen.firstSeenMs === null ? ">1600ms (NOT seen within the pause)" : "~" + seen.firstSeenMs + "ms"}`);
        // MULTISELECT: answers value is a comma-joined string (per AskUserQuestionOutput d.ts)
        const questions = input.questions || [];
        const answers = {};
        for (const qq of questions) answers[qq.question] = "Cheese, Olives";
        log(`[MULTISELECT] returning answers=${JSON.stringify(answers)}`);
        return { behavior: "allow", updatedInput: { questions, answers } };
      }
      return { behavior: "allow", updatedInput: input };
    },
  },
});

for await (const m of q) {
  if (m.type === "system" && m.subtype === "init") sid = m.session_id;
  else if (m.type === "assistant") for (const b of (m.message?.content || [])) {
    if (b.type === "text" && b.text.trim()) log("assistant.text:", b.text.trim().slice(0, 160));
    else if (b.type === "tool_use") log("assistant.tool_use:", b.name);
  } else if (m.type === "user") for (const b of (m.message?.content || [])) {
    if (b.type === "tool_result") { const c = typeof b.content === "string" ? b.content : JSON.stringify(b.content); log("user.tool_result:", c.slice(0, 200)); }
  } else if (m.type === "result") { if (m.subtype === "success") seen.finalText = m.result; log(`result ${m.subtype} cost=$${m.total_cost_usd}`); if (m.result) log("result.text:", m.result); }
}

const after = transcriptHas(sid, "AskUserQuestion");
console.log("\n==================== TIMING VERDICT ====================");
console.log(`session: ${sid}`);
console.log(`WHILE PAUSED: AskUserQuestion tool_use reached disk after ${seen.firstSeenMs === null ? ">1.6s (NOT within the deciding window)" : "~" + seen.firstSeenMs + "ms"}`);
console.log(`AFTER answered: "AskUserQuestion" on disk? ${after.has} (transcript lines=${after.lines})`);
console.log(`→ firstSeen within ~1s  ⇒ watcher-only 举牌 is VIABLE (card shows before you answer).`);
console.log(`→ firstSeen null/late    ⇒ watcher-only is TOO LATE ⇒ the SDK host must emit the card directly.`);
console.log(`MULTISELECT round-trip: final reply names the chosen toppings? -> ${JSON.stringify(seen.finalText)}`);
console.log("=======================================================");
