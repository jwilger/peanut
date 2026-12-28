import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Settings } from "../index.ts";
import { loadRoles } from "peanut-core/runtime";
import { run } from "../src/session.ts";
import { snapshot } from "peanut-core/checks";
import { child } from "../src/child.ts";
import { triage } from "../src/triage.ts";

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "contract-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q"], { cwd });
  const roles = loadRoles();
  const checks: Record<string, string> = {
    test: "test -f implemented",
    static: "test -f checked",
  };
  const log = join(cwd, ".git", "measurement");
  const settings = {
    log,
    project: { checks, paths: { tests: ["*.test"] } },
    mapping: {},
    context: () => false,
    choose: () => ({ model: "fixture/m", thinking: "medium" }),
  } as unknown as Settings;
  const brief = {
    objective: "add a record",
    boundary: "local",
    result: "green",
  };
  const ctx = { cwd } as ExtensionContext;
  const calls: string[] = [];
  const start = (
    launch: NonNullable<Parameters<typeof run>[7]>,
    interactive?: Parameters<typeof run>[6],
  ) =>
    run(
      ctx,
      settings,
      roles.get(interactive ? "facilitator" : "implementer")!,
      roles.get("verifier")!,
      brief,
      undefined,
      interactive,
      async (o) => {
        calls.push(o.prompt.split("\n")[1]);
        return launch(o);
      },
    );
  return {
    start,
    cwd,
    ctx,
    calls,
    checks,
    settings,
    metrics: () => JSON.parse(readFileSync(log, "utf8")),
  };
}
function done(summary: string) {
  return { status: "done" as const, summary, cost: 0.5, tokens: 12 };
}

test("both engineer and independent judge get project direction and scoped learning boundaries", async (t) => {
  const f = fixture(t);
  const observed: string[] = [];
  const result = await f.start(async (o) => {
    observed.push(o.prompt);
    if (observed.length === 1) {
      writeFileSync(join(f.cwd, "implemented"), "");
      writeFileSync(join(f.cwd, "checked"), "");
      return done("Scoped proposal only");
    }
    return done("1 PASS source:1\n2 PASS source:2");
  });
  assert.equal(result.status, "done");
  assert.equal(observed.length, 2);
  for (const context of observed) {
    assert.match(context, /ARCHITECTURE\.md/);
    assert.match(context, /obsolete/i);
    assert.match(context, /migration/i);
    assert.match(context, /correction.*(authority|permission)/i);
  }
});

test("missing post-check and green baseline each refuse before worker or verifier", async (t) => {
  const f = fixture(t);
  delete f.checks.static;
  const result = await f.start(async () => done("unexpected"));
  assert.equal(result.status, "refused");
  assert.match(result.summary, /static/);
  f.checks.static = "true";
  f.checks.test = "true";
  assert.equal(
    (await f.start(async () => done("unexpected"))).status,
    "refused",
  );
  assert.deepEqual(f.calls, []);
});

test("repair preserves bounded observations; verifier gets applicable rules once, no worker tool history or unrelated knowledge", async (t) => {
  const f = fixture(t);
  const result = await f.start(async (o) => {
    if (f.calls.length === 1) {
      o.observe?.("worker-only observation");
      writeFileSync(join(f.cwd, "implemented"), "");
      return done("initial");
    }
    if (f.calls.length === 2) {
      assert.match(o.prompt, /worker-only observation/);
      assert.match(o.prompt, /Static checks pass/);
      writeFileSync(join(f.cwd, "checked"), "");
      return done("repaired");
    }
    assert.deepEqual(f.calls, [
      "name: implementer",
      "name: implementer",
      "name: verifier",
    ]);
    assert.ok(!o.tools.includes("bash"));
    assert.doesNotMatch(o.prompt, /worker-only observation/);
    const delivery = readFileSync(
      new URL("../../../core/knowledge/delivery.md", import.meta.url),
      "utf8",
    ).trim();
    assert.ok(
      !o.prompt.includes(delivery),
      "unrelated delivery topic reached verifier",
    );
    assert.match(o.prompt, /simplest design that meets the contract/);
    assert.match(
      o.prompt,
      /A failing test demonstrates the agreed behaviour gap/,
    );
    assert.match(o.prompt, /Keep domain decisions pure/);
    assert.match(o.prompt, /black-box|public boundary/);
    assert.equal(o.prompt.split("# Evidence").length, 2);
    return done("1 PASS source:1\n2 PASS source:2");
  });
  assert.equal(result.status, "done");
  assert.equal(f.metrics().cost, 1.5);
  assert.equal(f.metrics().tokens, 36);
  assert.equal(f.metrics().attempts, 2);
});

test("runtime telemetry distinguishes measured subscription usage from missing usage", async (t) => {
  const worker = "fixture/covered-worker";
  const repair = "fixture/unrelated";
  const verifier = "fixture/covered-verifier";
  const classifier = "fixture/judge";
  const actual = [];

  for (const scenario of [
    "measured",
    "child missing",
    "classifier missing",
    "worker zero",
    "classifier zero tokens",
    "classifier zero cost",
  ] as const) {
    const f = fixture(t);
    const childMissing = scenario === "child missing";
    const workerZero = scenario === "worker zero";
    const classifierMissing = scenario === "classifier missing";
    const classifierZero =
      scenario === "classifier zero tokens" ||
      scenario === "classifier zero cost";
    const classifierEnabled = classifierMissing || classifierZero;
    const placeholder = {
      totalTokens: scenario === "classifier zero tokens" ? 0 : 7,
      cost: { total: scenario === "classifier zero cost" ? 0 : 0.125 },
    };
    const classifierReading = { totalTokens: 7, cost: { total: 0.125 } };
    const model = {};
    let classifications = 0;
    Object.assign(f.ctx, {
      modelRegistry: {
        findOfType: () => model,
        classify: async () => {
          classifications++;
          return {
            stopReason: "stop",
            answers: {},
            usage: classifierMissing
              ? undefined
              : classifications <= 2
                ? placeholder
                : classifierReading,
          };
        },
      },
    });
    Object.assign(f.settings.mapping, {
      subscriptions: [worker, verifier],
      classifier: classifierEnabled ? classifier : undefined,
    });
    f.settings.choose = (role) => ({
      model:
        role.name === "verifier" ? verifier : f.calls.length ? repair : worker,
      thinking: "medium",
      tier: role.needs.capability,
      effort: role.needs.effort,
      source: "fixture",
      skipped: [],
    });

    const judgment: { cost: number; tokens: number; usageIncomplete?: true } =
      await triage(f.ctx, f.settings.mapping.classifier, {
        summary: "settled",
      });
    assert.deepEqual(
      [classifications, judgment.cost, judgment.tokens],
      [
        classifierEnabled ? 1 : 0,
        classifierZero ? placeholder.cost.total : 0,
        classifierZero ? placeholder.totalTokens : 0,
      ],
    );

    const models: string[] = [];
    let childUsageIncomplete: true | undefined;
    const result = await f.start(async (options) => {
      models.push(options.model);
      if (options.model === repair) {
        writeFileSync(join(f.cwd, "checked"), "");
        return { ...done("repaired"), tokens: 97 };
      }
      const isWorker = options.model === worker;
      if (isWorker) writeFileSync(join(f.cwd, "implemented"), "");
      const finished = done(
        isWorker
          ? "Evidence: implemented:1 Unverified: none"
          : "1 PASS source:1\n2 PASS source:2",
      );
      if (workerZero && isWorker) return { ...finished, cost: 0, tokens: 0 };
      if (!childMissing) return { ...finished, tokens: isWorker ? 11 : 19 };
      if (isWorker) {
        const details = { status: finished.status, summary: finished.summary };
        const events = [
          {
            type: "message_end",
            message: { role: "assistant", stopReason: "toolUse" },
          },
          {
            type: "tool_execution_end",
            toolName: "finish",
            isError: false,
            result: { details },
          },
        ];
        writeFileSync(
          join(f.cwd, "pi"),
          `#!${process.execPath}\nconsole.log(${JSON.stringify(events.map((event) => JSON.stringify(event)).join("\n"))});\n`,
          { mode: 0o700 },
        );
        const path = process.env.PATH;
        process.env.PATH = `${f.cwd}:${path ?? ""}`;
        try {
          const observed: Awaited<ReturnType<typeof child>> & {
            usageIncomplete?: true;
          } = await child(options);
          assert.equal(observed.status, "done", observed.summary);
          assert.equal(observed.summary, finished.summary);
          childUsageIncomplete = observed.usageIncomplete;
        } finally {
          if (path === undefined) delete process.env.PATH;
          else process.env.PATH = path;
        }
      }
      // Supply the session with an explicitly incomplete child reading even
      // when the child adapter itself fails to flag the missing usage.
      return {
        ...finished,
        cost: 0,
        tokens: 0,
        usageIncomplete: true as const,
      };
    });
    assert.equal(result.status, "done", result.summary);
    assert.deepEqual(models, [worker, repair, verifier]);
    if (classifierEnabled) assert.ok(classifications > 1);
    else assert.equal(classifications, 0);
    const row = f.metrics();
    assert.equal(row.verified, true);
    const childTokens = childMissing ? 97 : workerZero ? 116 : 127;
    const childCost = childMissing ? 0.5 : workerZero ? 1 : 1.5;
    if (classifierZero) {
      // The standalone judgment consumes the first placeholder. This run
      // sees a second placeholder followed by measured classifier readings.
      assert.ok(classifications > 2);
      assert.equal(
        row.tokens,
        childTokens +
          placeholder.totalTokens +
          (classifications - 2) * classifierReading.totalTokens,
      );
      assert.equal(
        row.cost,
        childCost +
          placeholder.cost.total +
          (classifications - 2) * classifierReading.cost.total,
      );
    } else {
      assert.equal(row.tokens, childTokens);
      assert.equal(row.cost, childCost);
    }
    actual.push({
      scenario,
      childUsageIncomplete,
      classifierUsageIncomplete: judgment.usageIncomplete,
      usageIncomplete: row.usageIncomplete,
      subscriptionCalls: row.subscriptionCalls,
      subscriptionTokens: row.subscriptionTokens,
    });
  }

  assert.deepEqual(actual, [
    {
      scenario: "measured",
      childUsageIncomplete: undefined,
      classifierUsageIncomplete: undefined,
      usageIncomplete: undefined,
      subscriptionCalls: 2,
      subscriptionTokens: 30,
    },
    {
      scenario: "child missing",
      childUsageIncomplete: true,
      classifierUsageIncomplete: undefined,
      usageIncomplete: true,
      subscriptionCalls: 2,
      subscriptionTokens: undefined,
    },
    {
      scenario: "classifier missing",
      childUsageIncomplete: undefined,
      classifierUsageIncomplete: true,
      usageIncomplete: true,
      subscriptionCalls: 2,
      subscriptionTokens: 30,
    },
    {
      scenario: "worker zero",
      childUsageIncomplete: undefined,
      classifierUsageIncomplete: undefined,
      usageIncomplete: true,
      subscriptionCalls: 2,
      subscriptionTokens: undefined,
    },
    ...["classifier zero tokens", "classifier zero cost"].map((scenario) => ({
      scenario,
      childUsageIncomplete: undefined,
      classifierUsageIncomplete: true,
      usageIncomplete: true,
      subscriptionCalls: 2,
      subscriptionTokens: 30,
    })),
  ]);
});

test("interactive completion verifies against facilitator rules without spawning another author", async (t) => {
  const f = fixture(t);
  Object.assign(f.settings.project, { model: "board.yaml", slices: ["Add"] });
  writeFileSync(
    join(f.cwd, "board.yaml"),
    "slices: [{Add: {meta: {Approved: true}}}]",
  );
  const result = await f.start(
    async (o) => {
      assert.match(o.prompt, /Only humans approve behaviour/);
      assert.doesNotMatch(o.prompt, /Keep domain decisions pure/);
      return done("1 FAIL board.yaml:1 no consent\n2 PASS board.yaml:1");
    },
    { base: await snapshot(f.cwd), summary: "draft" },
  );
  assert.equal(result.status, "failed");
  assert.deepEqual(f.calls, ["name: verifier"]);
  assert.match(result.summary, /no consent/);
});

test("unavailable verifier blocks without replaying already completed side effects", async (t) => {
  const f = fixture(t);
  f.checks.static = "true";
  const result = await f.start(async () => {
    if (f.calls.length === 1) {
      writeFileSync(join(f.cwd, "implemented"), "");
      return done("implemented");
    }
    return { ...done("offline"), status: "failed" };
  });
  assert.equal(result.status, "blocked");
  assert.match(result.summary, /offline/);
  assert.equal(f.calls.length, 2);
});
