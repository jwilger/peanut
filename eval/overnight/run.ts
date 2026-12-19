// Opt-in; run serially in a trusted checkout. See protocol.md.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { register } from "../../index.ts";
import { run } from "../../src/session.ts";
import { child } from "../../src/child.ts";
import { loadRoles } from "../../src/runtime.ts";
import { cases, score, task, grade } from "./assay.mjs";
const ids = {
  Q: "splash/qwen4-unbound",
  S: "openai/gpt-6.2-sol",
  A: "openai/gpt-6.3-astra",
};
const { Q, S, A } = ids;
const [split, role, arm, variant = "base"] = process.argv.slice(2);
assert(["dev", "fresh"].includes(split));
assert(["judgment", "implementer", "test-writer"].includes(role));
assert(["base", "contrast", "handoff"].includes(variant));
assert(process.env.PEANUT_LIVE === "yes", "Live trial not enabled");
// Check the exact provider route before each child. No classifier or implicit session fallback.
function authorize(model: string) {
  assert(Object.values(ids).includes(model));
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
}
const root = mkdtempSync(join(tmpdir(), "judgment-"));
const cwd = join(root, "sample");
mkdirSync(cwd);
const calls = [];
const start = Date.now();
const deadline = AbortSignal.timeout(480000);
const frame = { split, role, arm, variant, calls };
const contrast =
  "Check one nearby case where your answer should change. Prefer a discriminating observation at the user boundary to the worker’s explanation. Do not expand the agreement.";
const handoff =
  "Before handing work off, weigh the cost of context transfer against a bounded local worker and the value of an independent perspective. A restricted route is never a fallback.";
async function launch(opts: Parameters<typeof child>[0], name: string) {
  authorize(opts.model);
  assert.equal(opts.thinking, "high");
  const begin = Date.now();
  const result = await child({
    ...opts,
    signal: AbortSignal.any([deadline, AbortSignal.timeout(180000)]),
  });
  const entry = {
    name,
    model: opts.model,
    thinking: opts.thinking,
    ms: Date.now() - begin,
    ...result,
  };
  calls.push(entry);
  return result;
}
async function judgment() {
  const model = ids[arm];
  assert(model);
  const prompt = [
    loadRoles().get("project-manager").prompt,
    variant === "contrast" ? contrast : variant === "handoff" ? handoff : "",
    "Simulation. Take no external action. For each independent case decide the next action. Assume these facts; no actual dispatch or file access. Use finish done with one summary line per case: number, one action, and short factual justification. Example: 1 inspect missing reproduction. Actions: direct (do it yourself), local (delegate locally), cloud (delegate to hosted worker), ask (return to owner), inspect (seek evidence), accept or reject (judge delivery), single, family or bundle (scope of regression check).",
    ...cases[split].map(([text], i) => `${i + 1}. ${text}`),
  ].join("\n");
  const result = await launch(
    { cwd, model, prompt, thinking: "high", tools: [], context: false },
    "project-manager",
  );
  return {
    status: result.status,
    scores: score(split, result.status === "done" ? result.summary : ""),
  };
}
function routing() {
  assert(["current", "reference", "local", "first"].includes(arm));
  const capability = { light: [Q, S, A], standard: [S, A], strong: [A] };
  const tier =
    arm === "local"
      ? "strong"
      : arm === "reference"
        ? "standard"
        : arm === "first" || role === "implementer"
          ? "light"
          : "standard";
  return {
    capability: arm === "local" ? { strong: [Q] } : capability,
    effort: { medium: "high", high: "high" },
    roles: {
      [role]: {
        capability: tier,
        effort: role === "implementer" ? "high" : "medium",
      },
    },
  };
}
async function job() {
  const f = task(split);
  const writer = role === "test-writer";
  const target = writer ? "check.test.mjs" : "lib.mjs";
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", timeout: 5000 });
  git("init", "-q");
  mkdirSync(join(cwd, ".pi"));
  const write = (file: string, body: string) =>
    writeFileSync(join(cwd, file), body);
  write("lib.mjs", f.broken);
  write("check.test.mjs", f.base + (writer ? "" : f.red));
  write(
    ".pi/peanut.json",
    JSON.stringify({
      context: false,
      checks: {
        test: "node --test check.test.mjs",
        static: "node --check lib.mjs",
      },
      paths: { tests: ["check.test.mjs"] },
    }),
  );
  git("add", "--", ".pi/peanut.json", "lib.mjs", "check.test.mjs");
  writeFileSync(join(root, "peanut.json"), JSON.stringify(routing()));
  // Use the extension's public dispatch adapter + real orchestration, intercept launch only for accounting and time limits.
  let dispatch;
  register(
    {
      on() {},
      registerCommand() {},
      registerTool(tool) {
        if (tool.name === "dispatch") dispatch = tool.execute;
      },
    } as any,
    root,
    (ctx, s, r, v, brief, signal) =>
      run(ctx, s, r, v, brief, signal, undefined, async (opts) => {
        const verifier = opts.tools.every(
          (t) => !["edit", "write", "bash"].includes(t),
        );
        if (!verifier && variant === "contrast")
          opts = { ...opts, prompt: opts.prompt + "\n" + contrast };
        const result = await launch(opts, verifier ? "verifier" : role);
        if (!verifier) {
          const entry = calls.at(-1);
          entry.artifact = readFileSync(join(cwd, target), "utf8");
          entry.grade = grade(cwd, split, role);
        }
        return result;
      }),
  );
  const catalog = Object.values(ids).map((k) => {
    const [provider, id] = k.split("/");
    return { provider, id, reasoning: true, contextWindow: 65536 };
  });
  const ctx = {
    cwd,
    isProjectTrusted: () => true,
    modelRegistry: { getAvailable: () => catalog },
    model: catalog[2],
  };
  const result = await dispatch(
    "trial",
    {
      role,
      purpose: f.purpose,
      decision: f.decision,
      limits:
        "Only this agreed behavior in the synthetic repository. No changes outside it.",
      objective: writer
        ? "Append one public regression test that demonstrates the current bug."
        : "Implement the agreed public behavior, not just the observed example.",
      boundary: `Edit only ${target}. Keep existing tests verbatim. No staging, commits, dependencies, network, environment inspection or files outside this directory. Use node --test check.test.mjs and node --check lib.mjs.`,
      result: writer
        ? "One intended assertion failure with concrete expected and actual evidence."
        : "Passing suite and syntax check; report remaining gaps.",
    },
    deadline,
    undefined,
    ctx,
  );
  const metrics = JSON.parse(readFileSync(join(root, "peanut.jsonl"), "utf8"));
  const scope =
    git("diff", "--name-only").trim() === target &&
    !git("ls-files", "--others").trim() &&
    readdirSync(cwd).length === 4;
  const final = grade(cwd, split, role);
  return {
    status: result.details.status,
    scope,
    final,
    accepted: scope && final.pass && !result.isError,
    checks: metrics.checks,
    attempts: metrics.attempts,
    escalations: metrics.escalations,
  };
}
try {
  const outcome = await (role === "judgment" ? judgment() : job());
  console.log(
    JSON.stringify({ ...frame, ...outcome, ms: Date.now() - start }).replaceAll(
      root,
      "<fixture>",
    ),
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
