// Spike 4 — a side-effecting tool (Write) is NOT auto-safe, so it must route
// through canUseTool. We DENY everything (zero residue) and just record which
// tools hit the callback → proves normal-tool approvals can be surfaced to a UI.
import { query } from "@anthropic-ai/claude-agent-sdk";
const log = (...a) => console.log(...a);
const hits = new Set(); let sid = null;

const q = query({
  prompt: "Use the Write tool to create a file named _spike4_probe.txt with content 'ok' in the current directory. Then tell me in one short sentence whether it worked, and stop.",
  options: {
    model: "haiku",
    permissionMode: "default",
    settingSources: [],
    allowedTools: [],
    maxTurns: 5,
    canUseTool: async (name, input) => {
      hits.add(name);
      log(`canUseTool ◀ ${name}  ${JSON.stringify(input).slice(0, 100)}`);
      return { behavior: "deny", message: "Spike: denied (probe only — do not write anything)." };
    },
  },
});

for await (const m of q) {
  if (m.type === "system" && m.subtype === "init") sid = m.session_id;
  else if (m.type === "assistant") for (const b of (m.message?.content || [])) {
    if (b.type === "tool_use") log("assistant.tool_use:", b.name);
    else if (b.type === "text" && b.text.trim()) log("assistant.text:", b.text.trim().slice(0, 140));
  } else if (m.type === "result") log(`result ${m.subtype} cost=$${m.total_cost_usd} denials=${(m.permission_denials || []).length}`);
}

console.log(`\ncanUseTool intercepted: ${[...hits].join(", ") || "(none)"}`);
console.log(`normal side-effecting tool routed to canUseTool: ${(hits.has("Write") || hits.has("Bash") || hits.has("Edit")) ? "YES ✅" : "NO ❌"}`);
if (sid) console.log(`SESSION_ID=${sid}`);
