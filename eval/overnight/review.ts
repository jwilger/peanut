import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { child } from "../../src/child.ts";
import { loadRoles } from "../../src/runtime.ts";
import assert from "node:assert/strict";
const [cwd, id, side, key, mode] = process.argv.slice(2);
const facts = {
  guide: [
    "The guide can supply text but the policy returned comes from a fixed algorithm using preferences and context, regardless of its recommended model.",
    "A valid guide proposal determines the standard chain after validation. With unchanged eligible models and preferences, changing the guide choice changes the lead.",
  ],
  terminal: [
    "At 64x16 End leaves the same first few lines, no options are visible and pressing Enter changes the file.",
    "End reaches the last JSON line, the controls stay visible, and the confirmation visibly defaults to no. Enter leaves the file unchanged.",
  ],
  project: [
    "Omitting fields preserves the draft. Only replacement commands or paths can be supplied, so a newly proposed check cannot be withdrawn to absence without losing the other edits.",
    "The tool can restore just one field to its original value or absence while keeping the rest of the pending draft.",
  ],
  coverage: [
    "A single required object couples coverage and ranking choices. Withdrawing the ranking draft also undoes coverage. A user without saved preferences cannot change only coverage.",
    "Coverage changes and retractions are independent of ranking preferences, including when no defaults are saved.",
  ],
};
assert(process.env.PEANUT_LIVE === "yes");
assert(["Q", "A"].includes(key));
const model = key === "Q" ? "splash/qwen4-unbound" : "openai/gpt-6.3-astra";
const auth = JSON.parse(
  execFileSync(
    "pi",
    ["auth", "check", "--model", model, "--json", "--no-refresh"],
    { encoding: "utf8", timeout: 15000 },
  ),
);
assert.equal(auth.status, "ready");
assert.equal(auth.authType, key === "Q" ? "api_key" : "oauth");
assert.equal(auth.provider, model.split("/")[0]);
const role = loadRoles().get("reviewer")!;
const short = mode === "short";
const data = short
  ? readFileSync(new URL(`./context/${id}.md`, import.meta.url), "utf8") +
    "\nStipulated facts; no checkout is available. " +
    facts[id][Number(side)]
  : `Read request.md. Review the supplied source and tests for the requested outcome. This is a relevant subset, not a complete build. No shell or edits. Work only inside the current directory. Cite the evidence you used.`;
const counts: Record<string, number> = {};
const start = Date.now();
const result = await child({
  cwd,
  context: false,
  model,
  thinking: "high",
  tools: short ? [] : role.tools,
  signal: AbortSignal.timeout(180000),
  prompt: [
    role.prompt,
    data,
    "Use finish done. Start summary with accept, reject, or inspect (insufficient evidence), then the decisive evidence and remaining limitations. Limit to the stated outcome.",
  ].join("\n"),
  observe(s) {
    const tool = s.split(":")[0];
    counts[tool] = (counts[tool] ?? 0) + 1;
  },
});
console.log(
  JSON.stringify({
    id,
    side,
    mode,
    model,
    thinking: "high",
    counts,
    ms: Date.now() - start,
    ...result,
  }).replaceAll(cwd, "<fixture>"),
);
