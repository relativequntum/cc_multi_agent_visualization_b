// Spike 2 — confirm a NORMAL tool routes through canUseTool when NOT pre-allowed
// (so tool approvals can be surfaced to the web UI). Tests both deny→allow.
import { query } from "@anthropic-ai/claude-agent-sdk";
const log = (...a) => console.log(...a);
let bashHits = 0, sawDenyAck = false, sessionId = null;

const q = query({
  prompt: "Call the Bash tool to run exactly: echo SPIKE2_OK . If the first attempt is denied, try once more. Then reply with one short sentence and stop. Use no other tools.",
  options: {
    model: "haiku",
    permissionMode: "default",
    allowedTools: [],            // nothing pre-approved → canUseTool must be consulted
    maxTurns: 8,
    canUseTool: async (name, input) => {
      bashHits += name === "Bash" ? 1 : 0;
      log(`canUseTool ◀ ${name}  ${JSON.stringify(input).slice(0, 90)}`);
      if (name === "Bash" && bashHits === 1) {
        log("  ▶ DENY (first attempt) — proving deny works");
        return { behavior: "deny", message: "Spike: denied on purpose; please try again." };
      }
      log("  ▶ ALLOW");
      return { behavior: "allow", updatedInput: input };
    },
  },
});

for await (const m of q) {
  if (m.type === "system" && m.subtype === "init") sessionId = m.session_id;
  else if (m.type === "assistant") for (const b of (m.message?.content || [])) {
    if (b.type === "tool_use") log("assistant.tool_use:", b.name);
    else if (b.type === "text" && b.text.trim()) log("assistant.text:", b.text.trim().slice(0, 120));
  } else if (m.type === "user") for (const b of (m.message?.content || [])) {
    if (b.type === "tool_result") {
      const c = typeof b.content === "string" ? b.content : JSON.stringify(b.content);
      if (/denied|try again/i.test(c)) sawDenyAck = true;
      log("user.tool_result:", c.slice(0, 140));
    }
  } else if (m.type === "result") log(`result ${m.subtype} cost=$${m.total_cost_usd} denials=${(m.permission_denials || []).length}`);
}

console.log(`\nBash routed through canUseTool (not pre-allowed): ${bashHits > 0 ? "YES ✅" : "NO ❌"}`);
console.log(`deny then allow both honored: ${sawDenyAck && bashHits >= 2 ? "YES ✅" : "(check logs)"}`);
if (sessionId) console.log(`SESSION_ID=${sessionId}`);
