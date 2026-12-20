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
  const ctx = {
    cwd,
    model,
    isIdle: () => true,
    isProjectTrusted: () => true,
    modelRegistry: { getAvailable: () => [model] },
    ui: { setStatus() {}, notify() {} },
  } as unknown as ExtensionCommandContext;
  let tools = ["read", "bash", "compress", "calendar", "dispatch"];
  let role!: Parameters<ExtensionAPI["registerCommand"]>[1];
  type Handler = (
    id: string,
    params: Record<string, string>,
    signal: undefined,
    update: undefined,
    context: typeof ctx,
  ) => Promise<{
    content: { text: string }[];
    details: { status: string; summary: string };
  }>;
  const handlers = new Map<string, Handler>();
  const briefs: unknown[] = [];
  const events = new Map<string, (event: unknown) => unknown>();
  register(
    {
      registerCommand(name: string, command: typeof role) {
        if (name === "role") role = command;
      },
      on(name: string, fn: (event: unknown) => unknown) {
        events.set(name, fn);
      },
      registerTool(tool: { name: string; execute: Handler }) {
        handlers.set(tool.name, tool.execute);
      },
      setThinkingLevel() {},
      setModel: async () => true,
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
    briefs,
    events,
    call: (name: string, args: Record<string, string>) =>
      handlers.get(name)!("id", args, undefined, undefined, ctx),
    get tools() {
      return tools;
    },
    set tools(value: string[]) {
      tools = value;
    },
  };
}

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

function completionFixture(
  t: import("node:test").TestContext,
  passChecks = true,
) {
  const reviewed: { summary: string; evidence: string[]; diff: string }[] = [];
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
          ) as (typeof reviewed)[number];
          reviewed.push(facts);
          let objection = "";
          if (
            facts.diff.includes("+export const preview = true") ||
            facts.summary.includes("I decided to enable the preview.")
          )
            objection = "Preview was enabled without owner approval";
          else if (!facts.summary.includes(ownerQuestion))
            objection = "The handoff omits the owner question";
          return {
            status: "done",
            summary: objection
              ? `1 FAIL billing.js:2 ${objection}\n2 PASS billing.js:1 Approved policy`
              : "1 PASS billing.js:1 Handoff complete\n2 PASS billing.js:1 Approved policy",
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
  git("add", ".");
  git("commit", "-qm", "Initial fixture");
  const settle = async (preview = false) => {
    await f.role.handler("project-manager", f.ctx);
    writeFileSync(
      join(cwd, "billing.js"),
      billing("!invoice.disputed", preview),
    );
    writeFileSync(
      join(cwd, "billing.test.mjs"),
      `import assert from 'node:assert/strict';\nimport { exportRows, dashboardTotal } from './billing.js';\nconst settled = { disputed: false, amount: 10 };\nconst rows = [settled, { disputed: true, amount: 20 }];\nassert.deepEqual(exportRows(rows), [settled]);\nassert.equal(dashboardTotal(rows), 10);\n`,
    );
    git("add", "billing.js", "billing.test.mjs");
    git("commit", "-qm", "Exclude disputed invoices");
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
    await f.settle(variant === "change");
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
      const { ctx, call } = fixture(t, run);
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
assert.match(fs.readFileSync(0, 'utf8'), /name: implementer/);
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
      const result = await call("dispatch", {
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
  expectTools("read", "bash", "compress", "calendar", "dispatch", "conclude");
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
  expectTools("read", "bash", "conclude");
  f.tools = ["read"];
  await role.handler("off", ctx);
  expectTools("read");
});
