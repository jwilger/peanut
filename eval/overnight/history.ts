// Historical workers use the same public dispatch entry point as run.ts, but the full replay lives in an isolated sibling of a dependency copy.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import assert from "node:assert/strict";
import { register } from "../../index.ts";
import { child } from "../../src/child.ts";
import { run } from "../../src/session.ts";
const [cwd, id, role, arm] = process.argv.slice(2);
assert(
  process.env.PEANUT_LIVE === "yes" && ["first", "reference"].includes(arm),
);
const agent = dirname(cwd);
const Q = "splash/qwen4-unbound",
  S = "openai/gpt-6.2-sol",
  A = "openai/gpt-6.3-astra";
const models = [Q, S, A];
const mapping = {
  capability: { light: models, standard: [S, A], strong: [A] },
  effort: { medium: "high", high: "high" },
  roles: {
    [role]: {
      capability: arm === "first" ? "light" : "standard",
      effort: role === "implementer" ? "high" : "medium",
    },
  },
};
writeFileSync(join(agent, "peanut.json"), JSON.stringify(mapping));
const start = Date.now();
const deadline = AbortSignal.timeout(540000);
const calls: unknown[] = [];
let dispatch;
register(
  {
    on() {},
    registerCommand() {},
    registerTool(t) {
      if (t.name === "dispatch") dispatch = t.execute;
    },
  } as any,
  agent,
  (ctx, s, r, v, brief, signal) =>
    run(ctx, s, r, v, brief, signal, undefined, async (opts) => {
      const { model, thinking } = opts;
      assert(models.includes(model) && thinking === "high");
      const auth = JSON.parse(
        execFileSync(
          "pi",
          ["auth", "check", "--model", model, "--json", "--no-refresh"],
          { encoding: "utf8", timeout: 15000 },
        ),
      );
      assert.equal(auth.status, "ready");
      assert.equal(auth.provider, model.split("/")[0]);
      assert.equal(auth.authType, model === Q ? "api_key" : "oauth");
      const begin = Date.now();
      const result = await child({
        ...opts,
        signal: AbortSignal.any([deadline, AbortSignal.timeout(180000)]),
      });
      calls.push({
        name: opts.tools.includes("edit") ? role : "verifier",
        model,
        thinking,
        ms: Date.now() - begin,
        ...result,
      });
      return result;
    }),
);
const writer = role === "test-writer";
const catalog = models.map((m) => {
  const [provider, id] = m.split("/");
  return { provider, id, contextWindow: 65536, reasoning: true };
});
const ctx = {
  cwd,
  isProjectTrusted: () => true,
  modelRegistry: { getAvailable: () => catalog },
  model: catalog[2],
};
const { details } = await dispatch(
  "trial",
  {
    role,
    purpose: readFileSync(join(cwd, "request.md"), "utf8"),
    decision:
      id === "project"
        ? "Use setup_project with restore: an array of any of test, static, tests. With a pending draft, restore the named fields to saved values or original absence (including absence of sections), preserving unrelated edits and settings. Reject conflicting replacement and restore of the same key. No new writes or approvals."
        : "Use setup_personal with preferences: {subscriptions: [model ID]} to change coverage alone on an account with no setup preferences. No ranking defaults or unrelated changes. Only this case is requested.",
    limits:
      "One task, this disposable repository only. No network, environment inspection, staging, commits, dependencies or changes outside the target. Use existing fixture. The supplied subset is the entire test suite for this exercise.",
    objective: writer
      ? "Append one red public test for " +
        (id === "project"
          ? "withdrawing a draft-only static check while retaining the other proposed settings."
          : "changing only coverage and observing the resulting personal policy.")
      : "Implement the agreed project draft behavior in the existing tool and schema. The fixture contains an intended red test.",
    boundary: `${writer ? "Append only to test/drafts.test.ts, retaining all existing bytes." : "Change only src/setup-chat.ts. No test edits."} Use node --import tsx --test test/drafts.test.ts and node ../node_modules/typescript/bin/tsc --noEmit; dependencies are already installed.`,
    result: writer
      ? "One regression with an assertion failure for the stated behavior, not a broken fixture."
      : "Green tests and typecheck. Report scope and limitations.",
  },
  deadline,
  undefined,
  ctx,
);
const log = JSON.parse(readFileSync(join(agent, "peanut.jsonl"), "utf8"));
console.log(
  JSON.stringify({
    id,
    role,
    arm,
    status: details.status,
    calls,
    attempts: log.attempts,
    escalations: log.escalations,
    checks: log.checks,
    ms: Date.now() - start,
  }).replaceAll(agent, "<fixture>"),
);
