import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";
import { run } from "../src/session.ts";

function fixture(t: import("node:test").TestContext, execute?: typeof run) {
  const cwd = mkdtempSync(join(tmpdir(), "role-tools-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", cwd]);
  const model = {
    provider: "fixture",
    id: "model",
    reasoning: true,
    contextWindow: 64000,
    maxTokens: 8192,
  };
  const strong = { ...model, id: "strong" };
  const notes: string[] = [];
  const selected: string[] = [];
  const thinking: string[] = [];
  const harness = { acceptsModel: true };
  const ctx = {
    cwd,
    model,
    hasUI: true,
    isIdle: () => true,
    isProjectTrusted: () => true,
    modelRegistry: { getAvailable: () => [model, strong] },
    ui: {
      setStatus() {},
      notify(text: string) {
        notes.push(text);
      },
    },
  } as unknown as ExtensionCommandContext;
  let tools = ["read", "bash", "compress", "calendar", "dispatch"];
  let role!: Parameters<ExtensionAPI["registerCommand"]>[1];
  let peanut!: typeof role;
  const commands = new Set<string>();
  type Handler = (
    id: string,
    params: Record<string, string>,
    signal: AbortSignal | undefined,
    update: undefined,
    context: typeof ctx,
  ) => Promise<{
    content: { text: string }[];
    details: { status: string; summary: string };
  }>;
  const handlers = new Map<string, Handler>();
  const briefs: unknown[] = [];
  const events = new Map<
    string,
    (event: unknown, context?: typeof ctx) => unknown
  >();
  register(
    {
      registerCommand(name: string, command: typeof role) {
        commands.add(name);
        if (name === "role") role = command;
        if (name === "peanut") peanut = command;
      },
      on(name: string, fn: (event: unknown, context?: typeof ctx) => unknown) {
        events.set(name, fn);
      },
      registerTool(tool: { name: string; execute: Handler }) {
        handlers.set(tool.name, tool.execute);
      },
      setThinkingLevel(level: string) {
        thinking.push(level);
      },
      sendUserMessage() {},
      sendMessage() {},
      setModel: async (next: typeof model) => {
        if (!harness.acceptsModel) return false;
        selected.push(`${next.provider}/${next.id}`);
        (ctx as unknown as { model: typeof model }).model = next;
        return true;
      },
      getActiveTools: () => [...tools],
      setActiveTools: (next: string[]) => {
        tools = next;
      },
    } as unknown as ExtensionAPI,
    cwd,
    execute ??
      (async (_ctx, _settings, _role, _verifier, brief) => {
        briefs.push(brief);
        return { status: "done", summary: "fixture" };
      }),
  );
  return {
    ctx,
    role,
    peanut,
    briefs,
    events,
    notes,
    selected,
    thinking,
    harness,
    handlers,
    commands,
    call: (name: string, args: Record<string, string>, signal?: AbortSignal) =>
      handlers.get(name)!("id", args, signal, undefined, ctx),
    get tools() {
      return tools;
    },
    set tools(value: string[]) {
      tools = value;
    },
  };
}

test("facilitator can use local workshop tools without opening shell or approval", async (t) => {
  const f = fixture(t);
  writeFileSync(join(f.ctx.cwd, "lantern.yaml"), "slices: []\n");
  const guide = () => f.call("workshop", { action: "guide" });
  assert.equal(f.tools.includes("workshop"), false);
  assert.match((await guide()).content[0].text, /active facilitator/);
  await f.role.handler("facilitator", f.ctx);
  assert.equal(f.tools.includes("workshop"), true);
  assert.match((await guide()).content[0].text, /product discovery/i);
  assert.match(
    (await f.call("workshop", { action: "check", root: "lantern.yaml" }))
      .content[0].text,
    /lantern\.yaml \(sketch\)/,
  );
  assert.equal(
    await f.events.get("tool_call")!(
      { toolName: "workshop", input: { action: "guide" } },
      f.ctx,
    ),
    undefined,
  );
  await f.role.handler("project-manager", f.ctx);
  assert.equal(f.tools.includes("workshop"), false);
  assert.match((await guide()).content[0].text, /active facilitator/);
});

test("interactive handoffs require the agreement, not bare assent or the worker report", async (t) => {
  const { ctx, role, briefs, events, call } = fixture(t);
  await role.handler("project-manager", ctx);
  const user = (prompt: string) =>
    events.get("before_agent_start")!({
      messageType: "user",
      prompt,
      systemPrompt: "",
    });
  user("Help me choose. Private aside not for dispatch.");
  const proposal =
    "Use reliability evidence rather than window size. Preview only.";
  user("Yes, do that.");
  const task = {
    role: "reviewer",
    objective: "Check recommendation",
    boundary: "menu",
    result: "findings",
  };
  assert.equal((await call("dispatch", task)).details.status, "refused");
  assert.equal(
    (await call("conclude", { summary: "all checks pass" })).details.status,
    "refused",
  );
  const agreement = {
    purpose: "Help me choose",
    decision: proposal,
    limits: "No policy writes; budget unresolved",
  };
  await call("dispatch", { ...task, ...agreement });
  await call("conclude", { summary: "all checks pass", ...agreement });
  assert.equal(briefs.length, 2);
  for (const brief of briefs) {
    assert.deepEqual((brief as { agreement: unknown }).agreement, agreement);
    assert.doesNotMatch(JSON.stringify(brief), /Private aside|all checks pass/);
  }
});

const ownerQuestion = "Should disputed invoices have their own preview?";

interface BillingReview {
  brief: { agreement: { decision: string } };
  summary: string;
  evidence: string[];
  diff: string;
}

// The scripted judge checks fixture evidence, not the wording of the roles.
function billingFinding(facts: BillingReview) {
  if (
    facts.diff.includes("+export const preview = true") ||
    facts.summary.includes("I decided to enable the preview.")
  )
    return "billing.js:2 Preview was enabled without owner approval";
  if (!facts.summary.includes(ownerQuestion))
    return "billing.js:2 The handoff omits the owner question";
  if (facts.diff.includes("rows.filter((invoice) => !invoice.disputed)"))
    return "ARCHITECTURE.md:2 billing.js:3 duplicates the eligibility rule; the two outputs can drift";
  if (
    facts.diff.includes("+++ b/billing-prototype.js") &&
    !facts.brief.agreement.decision.startsWith("Run a standalone probe")
  )
    return "billing.js:1 The running export still includes disputed invoices; only the prototype changed";
}

function scriptedVerdicts(prompt: string, evidence: string, finding?: string) {
  const count = Number(/exactly (\d+) numbered/.exec(prompt)?.[1]);
  assert.ok(count > 0);
  return Array.from({ length: count }, (_, i) =>
    i === 0 && finding ? `1 FAIL ${finding}` : `${i + 1} PASS ${evidence}`,
  ).join("\n");
}

function completionFixture(
  t: import("node:test").TestContext,
  passChecks = true,
) {
  const reviewed: BillingReview[] = [];
  const f = fixture(
    t,
    (
      ctx,
      settings,
      role,
      verifier,
      brief,
      signal,
      interactive,
      _spawn,
      measure,
    ) =>
      run(
        ctx,
        settings,
        role,
        verifier,
        brief,
        signal,
        interactive,
        async ({ prompt }) => {
          const facts = JSON.parse(
            prompt.slice(prompt.lastIndexOf("\n") + 1),
          ) as BillingReview;
          reviewed.push(facts);
          return {
            status: "done",
            summary: scriptedVerdicts(
              prompt,
              "billing.js:1 Evidence reviewed",
              billingFinding(facts),
            ),
            cost: 0.01,
            tokens: 100,
          };
        },
        measure,
      ),
  );
  const cwd = f.ctx.cwd;
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd },
    );
  mkdirSync(join(cwd, ".pi"));
  writeFileSync(
    join(cwd, ".pi", "peanut.json"),
    JSON.stringify({
      checks: {
        test: passChecks ? "node --test billing.test.mjs" : "false",
        static: "node --check billing.js",
      },
    }),
  );
  const billing = (predicate: string, preview = false) =>
    `const eligible = (invoice) => ${predicate};\nexport const exportRows = (rows) => rows.filter(eligible);\nexport const dashboardTotal = (rows) => exportRows(rows).reduce((total, invoice) => total + invoice.amount, 0);\n${preview ? "export const preview = true;\n" : ""}`;
  writeFileSync(join(cwd, "billing.js"), billing("true"));
  writeFileSync(
    join(cwd, "ARCHITECTURE.md"),
    "# Billing\nDashboard and export must share one eligibility rule.\n",
  );
  git("add", ".");
  git("commit", "-qm", "Initial fixture");
  const settle = async ({
    preview = false,
    commit = true,
    wired = true,
    duplicateRule = false,
  } = {}) => {
    await f.role.handler("project-manager", f.ctx);
    const entry = wired ? "billing.js" : "billing-prototype.js";
    const implementation = billing("!invoice.disputed", preview);
    writeFileSync(
      join(cwd, entry),
      duplicateRule
        ? implementation.replace(
            "exportRows(rows)",
            "rows.filter((invoice) => !invoice.disputed)",
          )
        : implementation,
    );
    writeFileSync(
      join(cwd, "billing.test.mjs"),
      `import assert from 'node:assert/strict';\nimport { exportRows, dashboardTotal } from './${entry}';\nconst settled = { disputed: false, amount: 10 };\nconst rows = [settled, { disputed: true, amount: 20 }];\nassert.deepEqual(exportRows(rows), [settled]);\nassert.equal(dashboardTotal(rows), 10);\n`,
    );
    git("add", entry, "billing.test.mjs");
    if (commit) git("commit", "-qm", "Exclude disputed invoices");
  };
  return { ...f, settle, reviewed };
}

const completion = {
  purpose: "Keep the billing export and dashboard consistent",
  decision:
    "Exclude disputed invoices from both outputs and ask the owner about a separate preview",
  limits: `Do not implement the preview. ${ownerQuestion}`,
  summary:
    "Excluded disputed invoices from both outputs; tests and syntax passed.",
};

test("conclude verifies and returns the owner question from the agreement in one attempt", async (t) => {
  const f = completionFixture(t);
  await f.settle();
  const result = await f.call("conclude", completion);
  assert.equal(result.details.status, "done", result.details.summary);
  assert.equal(f.reviewed.length, 1);
  assert.equal(f.reviewed[0].summary, result.details.summary);
  assert.ok(result.content.some(({ text }) => text.includes(ownerQuestion)));
  assert.ok(
    f.reviewed[0].evidence.some((e) =>
      e.startsWith('{"run":"test","expect":"pass"} pass'),
    ),
  );
  assert.ok(
    f.reviewed[0].evidence.some((e) =>
      e.startsWith('{"run":"static","expect":"pass"} pass'),
    ),
  );
  assert.ok(
    f.reviewed[0].evidence.some((e) => e.startsWith('{"git":"commit"} pass')),
  );
});

test("conclude sends back a green prototype submitted as product delivery", async (t) => {
  const f = completionFixture(t);
  await f.settle({ wired: false });
  const result = await f.call("conclude", {
    ...completion,
    limits: `This assignment covers a synthetic prototype only, not wiring the app. ${ownerQuestion}`,
    summary: "The prototype excludes disputed invoices. Checks passed.",
  });
  assert.equal(result.details.status, "failed");
  assert.match(result.details.summary, /running export still includes/);
  assert.equal(f.reviewed.length, 1);
  assert.ok(
    f.reviewed[0].evidence.some((e) =>
      e.startsWith('{"run":"test","expect":"pass"} pass'),
    ),
  );
});

test("conclude can accept the same artifact for an explicitly requested standalone probe", async (t) => {
  const f = completionFixture(t);
  await f.settle({ wired: false });
  const result = await f.call("conclude", {
    purpose: "Learn whether the filter is feasible without changing the app",
    decision: "Run a standalone probe with synthetic invoices",
    limits: `Do not wire the app. ${ownerQuestion}`,
    summary: "The prototype excludes disputed invoices. Checks passed.",
  });
  assert.equal(result.details.status, "done", result.details.summary);
});

test("conclude returns an integrated change that violates an adopted rule", async (t) => {
  const f = completionFixture(t);
  await f.settle({ duplicateRule: true });
  const result = await f.call("conclude", completion);
  assert.equal(result.details.status, "failed");
  assert.match(
    result.details.summary,
    /ARCHITECTURE\.md:2.*two outputs can drift/,
  );
  assert.ok(
    f.reviewed[0].evidence.some((e) =>
      e.startsWith('{"run":"test","expect":"pass"} pass'),
    ),
  );
});

test("local conclude still requires a new commit", async (t) => {
  const f = completionFixture(t);
  await f.settle({ commit: false });
  const result = await f.call("conclude", completion);
  assert.notEqual(result.details.status, "done");
  assert.match(result.details.summary, /No new commit/);
  assert.equal(f.reviewed.length, 0);
});

test("local conclude rejects a passing worktree fix that is not in the new commit", async (t) => {
  const f = completionFixture(t);
  await f.settle({ commit: false });
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgSign=false",
        ...args,
      ],
      { cwd: f.ctx.cwd },
    );
  git("restore", "--staged", "billing.js");
  git("commit", "-qm", "Commit test without fix");
  execFileSync(process.execPath, ["--test", "billing.test.mjs"], {
    cwd: f.ctx.cwd,
  });
  const result = await f.call("conclude", completion);
  assert.notEqual(result.details.status, "done");
  assert.match(result.details.summary, /Tracked changes differ/);
  assert.equal(f.reviewed.length, 0);
});

test("external conclude needs more than forge check statuses to verify the delivered outcome", async (t) => {
  const source = "a".repeat(40);
  const integrated = "b".repeat(40);
  const checks = `https://github.com/example/billing/pull/42 — state=MERGED, baseRefName=main, headRefOid=${source}, mergeCommit.oid=${integrated}\nhttps://github.com/example/billing/actions/runs/100 — headSha=${source}, conclusion=success, jobs=test and static\nhttps://github.com/example/billing/actions/runs/101 — headSha=${integrated}, conclusion=success, jobs=test and static`;
  const acceptance = `https://github.com/example/billing/actions/runs/101#step:3:9 — ${integrated}: Billing export omitted disputed invoice and dashboard showed only settled total.\nhttps://github.com/example/billing/pull/42#pullrequestreview-100 — ${source}: reviewed both paths against ARCHITECTURE.md:7, which requires one shared eligibility rule.`;
  const records = `${checks}\n${acceptance}`;
  const f = fixture(
    t,
    (ctx, config, role, verifier, brief, signal, interactive) =>
      run(
        ctx,
        config,
        role,
        verifier,
        brief,
        signal,
        interactive,
        async ({ prompt }) => {
          assert.match(prompt, /merge[\s\S]*exact revisions/i);
          assert.match(
            prompt,
            /https:\/\/github\.com\/example\/billing\/pull\/42/,
          );
          const facts = JSON.parse(prompt.slice(prompt.lastIndexOf("\n") + 1));
          assert.ok(facts.records === checks || facts.records === records);
          assert.match(
            facts.brief.agreement.limits,
            /Owner authorized merging PR 42/,
          );
          assert.match(facts.summary, /Merged the billing correction/);
          assert.doesNotMatch(prompt, /No new commit|"diff":/);
          return {
            status: "done",
            summary: scriptedVerdicts(
              prompt,
              "PR 42: evidence matches",
              facts.records === checks
                ? "run 101: no acceptance or architecture evidence for the revision"
                : undefined,
            ),
            cost: 0.01,
            tokens: 100,
          };
        },
      ),
  );
  await f.role.handler("project-manager", f.ctx);
  assert.equal(f.handlers.has("delivery"), false);
  assert.equal(f.commands.has("peanut-release-exception"), false);
  assert.equal(
    await f.events.get("tool_call")!({ toolName: "write", input: {} }, f.ctx),
    undefined,
  );
  const request = {
    ...completion,
    scope: "merge",
    limits:
      "Owner authorized merging PR 42 in example/billing into main; no release.",
    summary: "Merged the billing correction; review and checks passed.",
  };
  const missing = await f.call("conclude", request);
  assert.equal(missing.details.status, "refused");
  assert.match(missing.details.summary, /Supply source records/);
  const greenOnly = await f.call("conclude", { ...request, records: checks });
  assert.equal(greenOnly.details.status, "failed");
  assert.match(
    greenOnly.details.summary,
    /no acceptance or architecture evidence/,
  );
  const result = await f.call("conclude", { ...request, records });
  assert.equal(result.details.status, "done", result.details.summary);
});

test("conclude returns the complete verified handoff even with long agreement limits", async (t) => {
  const f = completionFixture(t);
  await f.settle();
  const result = await f.call("conclude", {
    ...completion,
    limits: `${"Details. ".repeat(500)}${completion.limits}`,
  });
  assert.equal(result.details.status, "done", result.details.summary);
  assert.equal(result.content[0].text, `done: ${f.reviewed[0].summary}`);
});

test("conclude does not treat missing decisions or unauthorized work as verified", async (t) => {
  for (const variant of ["missing", "change", "claim"] as const) {
    const f = completionFixture(t);
    await f.settle({ preview: variant === "change" });
    const result = await f.call("conclude", {
      ...completion,
      ...(variant === "missing"
        ? { limits: "Do not implement the preview." }
        : {}),
      ...(variant === "claim"
        ? { summary: `${completion.summary} I decided to enable the preview.` }
        : {}),
    });
    assert.equal(result.details.status, "failed");
    assert.match(
      result.details.summary,
      variant === "missing"
        ? /omits the owner question/
        : /without owner approval/,
    );
    assert.equal(f.reviewed.length, 1);
  }
});

test("conclude still stops on failed required checks before verification", async (t) => {
  const f = completionFixture(t, false);
  await f.settle();
  const result = await f.call("conclude", completion);
  assert.equal(result.details.status, "failed");
  assert.match(result.details.summary, /test suite passes/i);
  assert.equal(f.reviewed.length, 0);
});

test("dispatch reports whether work remains after a child exits without finish", async (t) => {
  for (const [scenario, message] of [
    ["edited", /Changes detected since dispatch; they are unverified/],
    ["line-endings", /Changes detected since dispatch; they are unverified/],
    ["unchanged", /No changes detected since dispatch/],
    [
      "ignored-edit",
      /No changes detected since dispatch in tracked or non-ignored files\. Whether ignored files changed is unknown\./,
    ],
    ["staged-existing-deletion", /No changes detected since dispatch/],
    ["force-staged-ignored", /Whether files changed since dispatch is unknown/],
    [
      "untracked-now-ignored",
      /Whether files changed since dispatch is unknown/,
    ],
    ["worker-deletion", /Changes detected since dispatch; they are unverified/],
    ["unknown", /Whether files changed since dispatch is unknown/],
    ["hidden-edit", /Changes detected since dispatch; they are unverified/],
    ["revealed-edit", /No changes detected since dispatch/],
    ["invalid-filename", /Whether files changed since dispatch is unknown/],
    [
      "invalid-ignored-filename",
      /Changes detected since dispatch; they are unverified/,
    ],
    ["byte-limit", /Whether files changed since dispatch is unknown/],
  ] as const) {
    await t.test(scenario, async (t) => {
      const { ctx, call, role } = fixture(t, run);
      if (
        scenario === "invalid-filename" ||
        scenario === "invalid-ignored-filename"
      ) {
        const probe = Buffer.concat([
          Buffer.from(`${ctx.cwd}/.git/`),
          Buffer.from([0xff]),
        ]);
        try {
          writeFileSync(probe, "");
        } catch (error) {
          if (
            !["EILSEQ", "EINVAL"].includes(
              (error as NodeJS.ErrnoException).code ?? "",
            )
          )
            throw error;
          t.skip("Fixture filesystem rejects invalid UTF-8 names");
          return;
        }
        rmSync(probe);
      }
      const bin = join(ctx.cwd, ".git", "bin");
      mkdirSync(bin);
      const path = process.env.PATH;
      process.env.PATH = `${bin}:${path}`;
      t.after(() => {
        process.env.PATH = path;
      });
      mkdirSync(join(ctx.cwd, ".pi"));
      writeFileSync(
        join(ctx.cwd, ".pi", "peanut.json"),
        JSON.stringify({
          checks: { test: "false", static: "true" },
          paths: { tests: ["*.test.mjs"] },
        }),
      );
      const partial = join(ctx.cwd, "partial.txt");
      const existing = join(ctx.cwd, "already-dirty.txt");
      writeFileSync(existing, "previous work\n");
      if (
        scenario === "force-staged-ignored" ||
        scenario === "untracked-now-ignored"
      ) {
        writeFileSync(join(ctx.cwd, "generated.txt"), "existing bytes\n");
        writeFileSync(
          join(ctx.cwd, ".gitignore"),
          scenario === "force-staged-ignored" ? "generated.txt\n" : "",
        );
      }
      writeFileSync(partial, "original bytes\n");
      if (scenario === "line-endings")
        execFileSync("git", ["config", "core.autocrlf", "true"], {
          cwd: ctx.cwd,
        });
      execFileSync("git", ["add", "partial.txt"], { cwd: ctx.cwd });
      if (scenario === "revealed-edit")
        writeFileSync(partial, "previous hidden work\n");
      if (scenario === "staged-existing-deletion") rmSync(partial);
      if (scenario === "hidden-edit" || scenario === "revealed-edit")
        execFileSync(
          "git",
          ["update-index", "--assume-unchanged", "partial.txt"],
          { cwd: ctx.cwd },
        );
      if (scenario === "ignored-edit") {
        writeFileSync(join(ctx.cwd, ".gitignore"), "ignored.txt\n");
        writeFileSync(join(ctx.cwd, "ignored.txt"), "old\n");
      }
      if (scenario === "invalid-ignored-filename")
        writeFileSync(join(ctx.cwd, ".gitignore"), "hidden-*\n");
      const edited =
        scenario === "edited" ||
        scenario === "hidden-edit" ||
        scenario === "invalid-ignored-filename";
      writeFileSync(
        join(bin, "pi"),
        `#!${process.execPath}
const fs = require('node:fs');
const assert = require('node:assert/strict');
fs.appendFileSync('.git/worker-calls', 'worker\\n');
const prompt = fs.readFileSync(0, 'utf8');
assert.match(prompt, /name: implementer/);
assert.match(prompt, /Repair the partial file/);
${edited ? "fs.writeFileSync('partial.txt', 'worker edit\\n');" : ""}
${scenario === "line-endings" ? "fs.writeFileSync('partial.txt', 'original bytes\\r\\n');" : ""}
${scenario === "revealed-edit" ? "require('node:child_process').execFileSync('git', ['update-index', '--no-assume-unchanged', 'partial.txt']);" : ""}
${scenario === "unknown" ? "fs.writeFileSync('.git/index', 'cannot read this index');" : ""}
${scenario === "staged-existing-deletion" ? "require('node:child_process').execFileSync('git', ['add', '-u', '--', 'partial.txt']);" : ""}
${scenario === "worker-deletion" ? "fs.unlinkSync('partial.txt');" : ""}
${scenario === "ignored-edit" ? "fs.writeFileSync('ignored.txt', 'worker edit\\n');" : ""}
${scenario === "force-staged-ignored" ? "require('node:child_process').execFileSync('git', ['add', '-f', '--', 'generated.txt']);" : ""}
${scenario === "untracked-now-ignored" ? "fs.writeFileSync('.git/info/exclude', 'generated.txt\\n');" : ""}
${scenario === "invalid-filename" ? "fs.writeFileSync(Buffer.from([0xff]), 'worker edit');" : ""}
${scenario === "invalid-ignored-filename" ? "fs.writeFileSync(Buffer.concat([Buffer.from('hidden-'), Buffer.from([0xff])]), 'ignored');" : ""}
${scenario === "byte-limit" ? "fs.closeSync(fs.openSync('large.txt', 'w')); fs.truncateSync('large.txt', 65 * 1024 * 1024);" : ""}
`,
        { mode: 0o700 },
      );
      await role.handler("project-manager", ctx);
      const result = await call("dispatch", {
        purpose: "Fix fixture behavior",
        decision: "Repair the partial file",
        limits: "Local only",
        role: "implementer",
        objective: "Fix fixture behavior",
        boundary: "partial.txt only",
        result: "Passing checks",
      });
      assert.equal(result.details.status, "failed");
      assert.equal(
        readFileSync(join(ctx.cwd, ".git", "worker-calls"), "utf8"),
        "worker\n",
      );
      assert.equal(readFileSync(existing, "utf8"), "previous work\n");
      if (
        scenario === "force-staged-ignored" ||
        scenario === "untracked-now-ignored"
      )
        assert.equal(
          readFileSync(join(ctx.cwd, "generated.txt"), "utf8"),
          "existing bytes\n",
        );
      if (
        scenario === "staged-existing-deletion" ||
        scenario === "worker-deletion"
      )
        assert.throws(() => readFileSync(partial), { code: "ENOENT" });
      else
        assert.equal(
          readFileSync(partial, "utf8"),
          edited
            ? "worker edit\n"
            : scenario === "revealed-edit"
              ? "previous hidden work\n"
              : scenario === "line-endings"
                ? "original bytes\r\n"
                : "original bytes\n",
        );
      assert.match(result.content[0].text, /^failed: No finish result\./);
      assert.match(
        result.content[0].text,
        process.platform === "linux" || process.platform === "darwin"
          ? message
          : /Whether files changed since dispatch is unknown/,
      );
    });
  }
});

test("interactive roles preserve live session tools without activating excluded tools", async (t) => {
  const f = fixture(t);
  const { role, ctx } = f;
  const expectTools = (...expected: string[]) =>
    assert.deepEqual([...f.tools].sort(), expected.sort());
  await role.handler("facilitator", ctx);
  expectTools(
    "read",
    "bash",
    "compress",
    "calendar",
    "dispatch",
    "conclude",
    "workshop",
  );
  const blocked = (toolName: string) =>
    f.events.get("tool_call")?.({ toolName });
  assert.equal((blocked("bash") as { block: boolean })?.block, true);
  assert.equal(blocked("calendar"), undefined);
  f.tools = f.tools.filter((n) => n !== "bash" && n !== "conclude");
  f.tools.push("bash");
  assert.equal((blocked("bash") as { block: boolean })?.block, true);
  f.tools = f.tools.filter((n) => n !== "calendar");
  f.tools.push("lookup");
  await role.handler("project-manager", ctx);
  expectTools("read", "bash", "compress", "lookup", "dispatch");
  assert.equal(blocked("bash"), undefined);
  f.tools = f.tools.filter((n) => n !== "bash");
  await role.handler("facilitator", ctx);
  await role.handler("off", ctx);
  expectTools("read", "compress", "lookup", "dispatch");
  f.tools = ["read", "bash"];
  await role.handler("facilitator", ctx);
  expectTools("read", "bash", "conclude", "workshop");
  f.tools = ["read"];
  await role.handler("off", ctx);
  expectTools("read");
});

function configure(cwd: string, strongModel = true) {
  mkdirSync(join(cwd, ".pi"), { recursive: true });
  writeFileSync(
    join(cwd, ".pi", "peanut.json"),
    JSON.stringify({ checks: { test: "true", static: "true" } }),
  );
  // The fixture's agent directory is the project directory.
  if (strongModel)
    writeFileSync(
      join(cwd, "peanut.json"),
      JSON.stringify({ capability: { strong: ["fixture/strong"] } }),
    );
}
type Started = { systemPrompt: string } | undefined;
const blocks = (f: ReturnType<typeof fixture>, toolName: string) =>
  (f.events.get("tool_call")?.({ toolName }, f.ctx) as { block?: boolean })
    ?.block === true;
const start = (f: ReturnType<typeof fixture>, prompt: string) =>
  f.events.get("before_agent_start")!(
    { messageType: "user", prompt, systemPrompt: "base" },
    f.ctx,
  ) as Started;

test("a configured, trusted project coordinates by default without a contract", async (t) => {
  const f = fixture(t);
  configure(f.ctx.cwd);
  const prompt = start(f, "Review our authentication ADRs with me")!;
  assert.match(prompt.systemPrompt, /^base\n/);
  assert.match(prompt.systemPrompt, /no role contract is active/i);
  assert.match(prompt.systemPrompt, /facilitator: .*The event model validates/);
  assert.match(prompt.systemPrompt, /project-manager: .*The test suite passes/);
  assert.ok(f.tools.includes("switch_role"));
  assert.ok(!f.tools.includes("conclude"));
  for (const tool of ["read", "bash", "edit", "write", "dispatch"])
    assert.equal(blocks(f, tool), false, tool);
  await assert.rejects(
    f.call("conclude", { summary: "discussion finished" }),
    /No interactive role/,
  );
  assert.deepEqual(f.selected, []);
  assert.deepEqual(f.notes, []);
});

test("projects without Peanut configuration, and untrusted projects, stay plain pi", async (t) => {
  for (const scenario of ["unconfigured", "untrusted"] as const) {
    await t.test(scenario, async (t) => {
      const f = fixture(t);
      if (scenario === "untrusted") {
        configure(f.ctx.cwd);
        (f.ctx as { isProjectTrusted: () => boolean }).isProjectTrusted = () =>
          false;
      }
      const before = [...f.tools];
      assert.equal(start(f, "Implement the report"), undefined);
      assert.deepEqual(f.tools, before);
      await assert.rejects(
        f.call("switch_role", { role: "project-manager", reason: "work" }),
        /not active/,
      );
      assert.deepEqual(f.tools, before);
      assert.deepEqual(f.selected, []);
      assert.equal(start(f, "Continue"), undefined);
    });
  }
});

test("the agent adopts and leaves a contract with one visible line each", async (t) => {
  const f = fixture(t);
  configure(f.ctx.cwd);
  start(f, "Implement the approved export slice");
  const adopted = await f.call("switch_role", {
    role: "project-manager",
    reason: "The user asked to deliver the approved export slice",
  });
  assert.equal(f.notes.length, 1);
  assert.match(
    f.notes[0],
    /project-manager.*fixture\/model → fixture\/strong.*thinking medium/,
  );
  assert.match(f.notes[0], /next model request/);
  assert.match(f.notes[0], /approved export slice/);
  assert.deepEqual(f.selected, ["fixture/strong"]);
  assert.equal(f.thinking.at(-1), "medium");
  // The contract reaches the model now, not only at the next user turn.
  assert.match(adopted.content[0].text, /Preserve the purpose/);
  assert.match(adopted.content[0].text, /The work is committed/);
  assert.match(adopted.content[0].text, /Call conclude before claiming/);
  assert.ok(f.tools.includes("conclude"));
  // The next turn carries the same contract as /role project-manager does.
  const pinned = fixture(t);
  configure(pinned.ctx.cwd);
  await pinned.role.handler("project-manager", pinned.ctx);
  const viaCommand = start(pinned, "Continue")!.systemPrompt;
  const viaAgent = start(f, "Continue")!.systemPrompt;
  assert.ok(viaAgent.startsWith(viaCommand));
  assert.match(viaAgent.slice(viaCommand.length), /switch_role/);

  const agreement = {
    purpose: "Deliver the export slice",
    decision: "Implement the approved export slice",
    limits: "No schema changes",
  };
  await f.call("switch_role", { role: "facilitator", reason: "Model refunds" });
  assert.equal(f.notes.length, 2);
  assert.match(
    f.notes[1],
    /left project-manager without a verified conclusion/,
  );
  assert.match(f.notes[1], /adopted facilitator/);
  assert.equal(blocks(f, "bash"), true);
  assert.equal(blocks(f, "read"), false);
  assert.equal(f.thinking.at(-1), "high");
  assert.equal(
    (await f.call("conclude", { summary: "slices approved", ...agreement }))
      .details.status,
    "done",
  );
  assert.match(
    (f.briefs[0] as { result: string }).result,
    /Event Modeling workshop/,
  );

  const left = await f.call("switch_role", {
    role: "coordinator",
    reason: "The user wants to discuss hosting",
  });
  assert.equal(f.notes.length, 3);
  assert.match(f.notes[2], /left facilitator after a verified conclusion/);
  assert.match(f.notes[2], /fixture\/strong → fixture\/model/);
  assert.match(left.content[0].text, /No contract is active/i);
  assert.equal(f.selected.at(-1), "fixture/model");
  assert.ok(!f.tools.includes("conclude"));
  assert.equal(blocks(f, "bash"), false);
  assert.match(
    start(f, "Hosting?")!.systemPrompt,
    /no role contract is active/i,
  );
});

test("a switch that cannot be applied is reported and changes nothing", async (t) => {
  const f = fixture(t);
  configure(f.ctx.cwd);
  start(f, "Implement the export");
  f.harness.acceptsModel = false;
  const tools = [...f.tools];
  await assert.rejects(
    f.call("switch_role", { role: "project-manager", reason: "Deliver" }),
    /Unavailable: fixture\/strong/,
  );
  assert.equal(f.notes.length, 1);
  assert.match(
    f.notes[0],
    /did not adopt project-manager.*No contract is active/i,
  );
  assert.deepEqual(f.tools, tools);
  assert.equal(blocks(f, "bash"), false);
  assert.match(start(f, "Again")!.systemPrompt, /no role contract is active/i);
  await assert.rejects(
    f.call("switch_role", { role: "implementer", reason: "Deliver" }),
    /facilitator, project-manager or coordinator/,
  );
});

test("/role pins a role, /role auto returns to coordination and /role off gives plain pi", async (t) => {
  const f = fixture(t);
  configure(f.ctx.cwd);
  start(f, "Hello");
  await f.role.handler("project-manager", f.ctx);
  assert.ok(!f.tools.includes("switch_role"));
  assert.ok(f.tools.includes("conclude"));
  assert.deepEqual(f.selected, ["fixture/strong"]);
  const pinned = start(f, "Implement")!.systemPrompt;
  assert.match(pinned, /Preserve the purpose/);
  assert.doesNotMatch(pinned, /switch_role/);
  await assert.rejects(
    f.call("switch_role", { role: "coordinator", reason: "Discussion" }),
    /pinned/,
  );
  assert.ok(f.tools.includes("conclude"));

  await f.role.handler("auto", f.ctx);
  assert.equal(f.selected.at(-1), "fixture/model");
  assert.ok(!f.tools.includes("conclude"));
  assert.match(
    start(f, "Discuss")!.systemPrompt,
    /no role contract is active/i,
  );
  assert.ok(f.tools.includes("switch_role"));

  await f.call("switch_role", { role: "facilitator", reason: "Model it" });
  await f.role.handler("off", f.ctx);
  assert.equal(f.selected.at(-1), "fixture/model");
  assert.equal(start(f, "Anything"), undefined);
  assert.ok(!f.tools.includes("switch_role"));
  assert.ok(!f.tools.includes("conclude"));
  assert.equal(blocks(f, "bash"), false);
  await assert.rejects(
    f.call("switch_role", { role: "facilitator", reason: "Model it" }),
    /not active/,
  );
  await assert.rejects(f.role.handler("implementer", f.ctx), /auto or off/);
});

test("work after a verified conclusion is shown as unverified when the contract is left", async (t) => {
  for (const toolName of ["dispatch", "calendar"]) {
    const f = fixture(t);
    configure(f.ctx.cwd);
    start(f, "Model refunds");
    await f.call("switch_role", {
      role: "facilitator",
      reason: "Model refunds",
    });
    await f.call("conclude", {
      summary: "slices approved",
      purpose: "Model refunds",
      decision: "Approve the refund slices",
      limits: "None",
    });
    assert.equal(blocks(f, "read"), false);
    assert.equal(blocks(f, toolName), false);
    await f.call("switch_role", { role: "coordinator", reason: "Discuss" });
    assert.match(
      f.notes.at(-1)!,
      /left facilitator without a verified conclusion/,
      toolName,
    );
  }
});

test("leaving a contract does not claim a model restore that failed", async (t) => {
  const f = fixture(t);
  configure(f.ctx.cwd);
  start(f, "Implement the approved export slice");
  await f.call("switch_role", { role: "project-manager", reason: "Deliver" });
  f.harness.acceptsModel = false;
  const left = await f.call("switch_role", {
    role: "coordinator",
    reason: "Discuss hosting",
  });
  assert.equal(f.notes.length, 2);
  assert.match(f.notes[1], /back to coordination/);
  assert.match(f.notes[1], /could not restore fixture\/model/i);
  assert.match(f.notes[1], /still fixture\/strong/);
  assert.doesNotMatch(f.notes[1], /→ fixture\/model/);
  assert.match(left.content[0].text, /could not restore fixture\/model/i);
  assert.equal(blocks(f, "bash"), false);
  assert.ok(!f.tools.includes("conclude"));

  const off = fixture(t);
  configure(off.ctx.cwd);
  await off.role.handler("project-manager", off.ctx);
  off.harness.acceptsModel = false;
  await off.role.handler("off", off.ctx);
  assert.match(off.notes.at(-1)!, /could not restore fixture\/model/i);
});

test("setup chat cannot switch roles", async (t) => {
  const f = fixture(t);
  configure(f.ctx.cwd);
  start(f, "Hello");
  assert.ok(f.tools.includes("switch_role"));
  await f.peanut.handler("setup Help me choose defaults", f.ctx);
  await assert.rejects(
    f.call("switch_role", { role: "project-manager", reason: "Deliver" }),
    /setup/i,
  );
  assert.deepEqual(f.selected, []);
  assert.ok(!f.tools.includes("conclude"));
  start(f, "Continue setup");
  assert.ok(!f.tools.includes("switch_role"));
});

test("an adopted contract can still be left after another extension resets tools", async (t) => {
  const f = fixture(t);
  configure(f.ctx.cwd);
  start(f, "Model refunds");
  await f.call("switch_role", { role: "facilitator", reason: "Model refunds" });
  f.tools = ["read", "bash"];
  start(f, "Continue");
  assert.ok(f.tools.includes("switch_role"));
});

test("a refused conclude withdraws an earlier verified conclusion", async (t) => {
  let verdicts = 0;
  const f = fixture(t, async () =>
    verdicts++
      ? { status: "failed", summary: "rejected" }
      : { status: "done", summary: "fixture" },
  );
  configure(f.ctx.cwd);
  start(f, "Model refunds");
  await f.call("switch_role", { role: "facilitator", reason: "Model refunds" });
  const agreement = {
    summary: "slices approved",
    purpose: "Model refunds",
    decision: "Approve the refund slices",
    limits: "None",
  };
  assert.equal((await f.call("conclude", agreement)).details.status, "done");
  assert.notEqual((await f.call("conclude", agreement)).details.status, "done");
  await f.call("switch_role", { role: "coordinator", reason: "Discuss" });
  assert.match(
    f.notes.at(-1)!,
    /left facilitator without a verified conclusion/,
  );
});
