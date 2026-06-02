// Spike 3 — with settingSources:[] (isolation: no user/project allow-rules loaded),
// confirm a NORMAL tool (Bash) routes through canUseTool, and deny→retry→allow both work.
import { query } from "@anthropic-ai/claude-agent-sdk";
const log = (...a) => console.log(...a);
let bashHits = 0, denyAck = false, sid = null;

const q = query({
  prompt: "Call the Bash tool to run exactly: echo SPIKE3_OK . If the first attempt is denied, run the SAME command once more. Then reply with one short sentence and stop. Use no other tools.",
  options: {
    model: "haiku",
    permissionMode: "default",
    settingSources: [],     // isolation — don't load filesystem allow-rules
    allowedTools: [],       // nothing pre-approved
    maxTurns: 8,
    canUseTool: async (name, input) => {
      if (name === "Bash") bashHits++;
      log(`canUseTool ◀ ${name}  ${JSON.stringify(input).slice(0, 90)}`);
      if (name === "Bash" && bashHits === 1) { log("  ▶ DENY (first attempt)"); return { behavior: "deny", message: "Spike: denied on purpose; run the same command again." }; }
      log("  ▶ ALLOW"); return { behavior: "allow", updatedInput: input };
    },
  },
});

for await (const m of q) {
  if (m.type === "system" && m.subtype === "init") sid = m.session_id;
  else if (m.type === "assistant") for (const b of (m.message?.content || [])) {
    if (b.type === "tool_use") log("assistant.tool_use:", b.name);
    else if (b.type === "text" && b.text.trim()) log("assistant.text:", b.text.trim().slice(0, 120));
  } else if (m.type === "user") for (const b of (m.message?.content || [])) {
    if (b.type === "tool_result") { const c = typeof b.content === "string" ? b.content : JSON.stringify(b.content); if (/denied|try.*again|run the same/i.test(c)) denyAck = true; log("user.tool_result:", c.slice(0, 140)); }
  } else if (m.type === "result") log(`result ${m.subtype} cost=$${m.total_cost_usd} denials=${(m.permission_denials || []).length}`);
}

console.log(`\nBash routed through canUseTool (settings isolated): ${bashHits > 0 ? "YES ✅" : "NO ❌"}`);
console.log(`deny → retry → allow both honored: ${denyAck && bashHits >= 2 ? "YES ✅" : "(check logs)"}`);
if (sid) console.log(`SESSION_ID=${sid}`);
