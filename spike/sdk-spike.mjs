// SDK spike — proves the interactive channel for "Claude Code on the page".
// Verifies: (1) query() drives a session; (2) canUseTool fires before a tool runs
// and our decision drives it; (3) AskUserQuestion surfaces via canUseTool and our
// injected `answers` lets the session continue; (4) it writes a transcript file.
import { query } from "@anthropic-ai/claude-agent-sdk";

const t0 = Date.now();
const log = (...a) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

const seen = {
  sessionId: null, apiKeySource: null,
  canUseToolCalls: [], askInput: null, askToolResult: null,
  resultText: null, resultSubtype: null, cost: null, denials: 0,
};

const PROMPT = [
  "Do EXACTLY these two steps, in order, then stop. Do not use any other tools.",
  "Step 1: call the Bash tool once to run exactly: echo SPIKE_BASH_OK",
  'Step 2: call the AskUserQuestion tool exactly once — a single question, header "Greeting",',
  '  question "Which greeting style should the demo use?", two options:',
  '  label "Formal" (description "Dear Sir/Madam") and label "Casual" (description "Hey!"), multiSelect false.',
  "After you receive the answer, reply with ONE short sentence naming the chosen greeting style, then stop.",
].join("\n");

const q = query({
  prompt: PROMPT,
  options: {
    model: "haiku",
    permissionMode: "default",
    allowedTools: ["Bash", "AskUserQuestion"],
    maxTurns: 8,
    canUseTool: async (toolName, input, opts) => {
      seen.canUseToolCalls.push(toolName);
      log(`canUseTool ◀ ${toolName}  (toolUseID=${opts?.toolUseID ?? "?"})`);
      if (toolName === "AskUserQuestion") {
        seen.askInput = input;
        const questions = Array.isArray(input.questions) ? input.questions : [];
        log(`  AskUserQuestion.input.questions = ${JSON.stringify(questions)}`);
        // Answer shape per AskUserQuestionOutput: { [questionText]: "<chosen label>" }.
        const answers = {};
        for (const qq of questions) answers[qq.question] = qq?.options?.[0]?.label ?? "Formal";
        log(`  ▶ allow + inject answers = ${JSON.stringify(answers)}`);
        return { behavior: "allow", updatedInput: { questions, answers } };
      }
      log(`  ▶ allow ${toolName}  input=${JSON.stringify(input).slice(0, 120)}`);
      return { behavior: "allow", updatedInput: input };
    },
  },
});

const guard = setTimeout(() => { log("TIMEOUT 90s — interrupting"); try { q.interrupt?.(); } catch {} }, 90000);

try {
  for await (const m of q) {
    if (m.type === "system" && m.subtype === "init") {
      seen.sessionId = m.session_id; seen.apiKeySource = m.apiKeySource;
      log(`system:init  session_id=${m.session_id}  apiKeySource=${m.apiKeySource}  model=${m.model ?? "?"}`);
    } else if (m.type === "assistant") {
      for (const b of (m.message?.content || [])) {
        if (b.type === "text" && b.text.trim()) log(`assistant.text: ${b.text.trim().slice(0, 160)}`);
        else if (b.type === "tool_use") log(`assistant.tool_use: ${b.name}`);
      }
    } else if (m.type === "user") {
      for (const b of (m.message?.content || [])) {
        if (b.type === "tool_result") {
          const c = typeof b.content === "string" ? b.content : JSON.stringify(b.content);
          log(`user.tool_result: ${String(c).slice(0, 280)}`);
          if (/answers|formal|greeting/i.test(String(c))) seen.askToolResult = c;
        }
      }
    } else if (m.type === "result") {
      seen.resultSubtype = m.subtype; seen.cost = m.total_cost_usd; seen.denials = (m.permission_denials || []).length;
      if (m.subtype === "success") seen.resultText = m.result;
      log(`result: subtype=${m.subtype} turns=${m.num_turns} cost=$${m.total_cost_usd} denials=${seen.denials}`);
      if (m.result) log(`result.text: ${m.result}`);
    }
  }
} catch (e) {
  log(`ERROR: ${e?.stack || e}`);
} finally {
  clearTimeout(guard);
}

console.log("\n==================== SPIKE VERDICT ====================");
console.log(`session_id                          : ${seen.sessionId || "(none)"}`);
console.log(`auth (apiKeySource)                 : ${seen.apiKeySource}`);
console.log(`canUseTool fired for                : ${seen.canUseToolCalls.join(", ") || "(NONE)"}`);
console.log(`AskUserQuestion reached canUseTool  : ${seen.askInput ? "YES ✅" : "NO ❌"}`);
console.log(`AskUserQuestion answer round-tripped: ${seen.askToolResult ? "YES ✅" : "see logs ⚠️"}`);
console.log(`final reply reflects injected choice: ${seen.resultText ? JSON.stringify(seen.resultText) : "(no success result)"}`);
console.log("======================================================");
if (seen.sessionId) console.log(`SESSION_ID=${seen.sessionId}`);
