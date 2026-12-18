import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Settings } from "../index.ts";
import { loadRoles } from "../src/runtime.ts";
import { run } from "../src/session.ts";
import { snapshot } from "../src/checks.ts";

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
    calls,
    checks,
    settings,
    metrics: () => JSON.parse(readFileSync(log, "utf8")),
  };
}
function done(summary: string) {
  return { status: "done" as const, summary, cost: 0.5, tokens: 12 };
}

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
    assert.doesNotMatch(
      o.prompt,
      /worker-only observation|# Commits and delivery/,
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
