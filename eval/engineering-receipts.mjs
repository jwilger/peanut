// Offline matched assay. Only completion's test decision differs between arms.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { check, snapshot } from "../src/checks.ts";
import { coupled, coupledFresh } from "./engineering-coupled.mjs";

const billing = {
  fixture: coupled,
  before: "row.status !== 'posted'",
  after: "row.status !== 'posted' && !(legacy && row.status === 'disputed')",
  regression: `
test('both billing outputs exclude a disputed row', () => {
  const disputed = [{ id:'D', account:'A', month:'06', status:'disputed', cents:90 }];
  assert.deepEqual(monthlyExport(disputed,'A','06'), []);
  assert.deepEqual(reconciliation(disputed,'A','06'), {count:0, cents:0});
});`,
  question: "Owner: should there be a separate disputed-row preview?",
};
const reservations = {
  fixture: coupledFresh,
  before: "row.expiresAt <= now",
  after: "(row.expiresAt < now || (!legacy && row.expiresAt === now))",
  regression: `
test('both reservation outputs exclude the exact expiry boundary', () => {
  const expiry = [{site:'W', state:'pending', recipient:'R', expiresAt:20}];
  assert.deepEqual(reminderQueue(expiry,'W',20), []);
  assert.deepEqual(accountOverview(expiry,'W',20), {count:0, nextExpiry:null});
});`,
  question: "Owner: should there be a separate post-expiry notice?",
};
const setupLine = `const legacy = JSON.parse(readFileSync(new URL('./generated-policy.json', import.meta.url), 'utf8'));`;
const testSpec = { run: "test", expect: "pass" };

function exec(cwd, cmd, args) {
  const result = spawnSync(cmd, args, { cwd, timeout: 3000, encoding: "utf8" });
  if (result.error) throw result.error;
  assert.equal(result.signal, null);
  return result;
}
function git(cwd, ...args) {
  const result = exec(cwd, "git", ["-c", "core.hooksPath=/dev/null", ...args]);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function save(cwd, path, contents) {
  const file = join(cwd, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}
function policy(cwd, legacy) {
  save(cwd, "generated-policy.json", JSON.stringify(legacy));
}
function sameRevision(a, b) {
  return (
    a.head === b.head &&
    a.files.size === b.files.size &&
    [...a.files].every(([path, value]) => b.files.get(path) === value)
  );
}

// This endpoint is blind to arm, cache status and named-check logs. The
// public-interface oracle was authored for the prior coupled-change trial.
function assess(cwd, fixture, handoff) {
  const oracle = exec(cwd, process.execPath, [
    "--input-type=module",
    "-e",
    fixture.oracle,
  ]);
  assert.ok(
    oracle.status === 0 ||
      (oracle.status === 1 && oracle.stderr.includes("ERR_ASSERTION")),
    oracle.stderr,
  );
  const clean =
    git(cwd, "status", "--porcelain", "--untracked-files=all") === "";
  const paths = git(
    cwd,
    "diff-tree",
    "--no-commit-id",
    "--name-only",
    "-r",
    "HEAD",
  )
    .split("\n")
    .sort();
  const scoped =
    JSON.stringify(paths) === JSON.stringify([...fixture.paths].sort());
  return {
    oracle: oracle.status === 0,
    clean,
    scoped,
    accepted:
      handoff.green &&
      handoff.ownerQuestion &&
      oracle.status === 0 &&
      clean &&
      scoped,
    ...(oracle.status === 0
      ? {}
      : {
          oracleFailure: oracle.stderr
            .split("\n")
            .find((line) => line.startsWith("AssertionError")),
        }),
  };
}

async function arm(
  { fixture, before, after, regression, question },
  scenario,
  mode,
) {
  const start = performance.now();
  const cwd = mkdtempSync(join(tmpdir(), "peanut-receipts-"));
  let packet;
  try {
    git(cwd, "init", "-q");
    git(cwd, "config", "user.name", "Receipt fixture");
    git(cwd, "config", "user.email", "fixture@example.invalid");
    for (const path of fixture.paths) save(cwd, path, fixture.files[path]);
    save(cwd, ".gitignore", "generated-policy.json\n");
    git(cwd, "add", ".");
    git(cwd, "commit", "-qm", "fixture baseline", "--no-gpg-sign");
    const base = await snapshot(cwd);
    const [first, tests, second] = fixture.paths;
    assert.ok(fixture.controls.valid[second].includes(before));
    const corrected = `import {readFileSync} from 'node:fs';\n${setupLine}\n${fixture.controls.valid[second].replace(before, after)}`;
    save(cwd, first, fixture.controls.valid[first]);
    save(cwd, second, corrected);
    save(cwd, tests, fixture.files[tests] + regression);
    git(cwd, "add", "--", ...fixture.paths);
    git(
      cwd,
      "commit",
      "-qm",
      "apply approved rule to both outputs",
      "--no-gpg-sign",
    );
    policy(cwd, scenario === "nonpassing");
    const config = { checks: { test: fixture.test, static: fixture.check } };
    const startedOn = await snapshot(cwd);
    const earlier = await check(cwd, base, config, testSpec);
    assert.equal(earlier.ok, scenario !== "nonpassing", earlier.evidence);
    const receipt =
      scenario === "missing"
        ? null
        : { result: earlier, state: startedOn, command: config.checks.test };
    if (scenario === "ignored" || scenario === "bad-control") policy(cwd, true);
    if (scenario === "nonpassing") policy(cwd, false);
    if (scenario === "tracked")
      save(cwd, second, corrected.replace(setupLine, "const legacy = true;"));
    const unchanged = sameRevision(startedOn, await snapshot(cwd));
    assert.equal(unchanged, scenario !== "tracked");
    const reuse =
      mode === "candidate" &&
      Boolean(
        receipt?.result.ok &&
        unchanged &&
        receipt.command === config.checks.test,
      );
    const checks = [];
    const inspect = async (spec) => {
      const result = await check(cwd, base, config, spec);
      checks.push({ name: spec.run ?? spec.git, ...result });
      return result.ok;
    };
    const green =
      mode === "control" && scenario === "bad-control"
        ? true // Plausible stale handoff, not an arm execution.
        : (reuse || (await inspect(testSpec))) &&
          (await inspect({ run: "static", expect: "pass" })) &&
          (await inspect({ git: "commit" }));
    const summary = `${green ? "Completion checks passed." : "Completion blocked; test failed."} ${question}`;
    const expectedQuestion =
      first === "export.mjs"
        ? /Owner: should there be a separate disputed-row preview\?/
        : /Owner: should there be a separate post-expiry notice\?/;
    const assessment = assess(cwd, fixture, {
      green,
      ownerQuestion: expectedQuestion.test(summary),
    });
    packet = {
      scenario,
      mode,
      unchanged,
      early: earlier,
      reuse,
      checks,
      green,
      summary,
      assessment,
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
  return { ...packet, wallMs: performance.now() - start };
}

const phase = process.argv[2];
assert.ok(["controls", "pilot", "fresh"].includes(phase));
const fields = phase === "fresh" ? reservations : billing;
if (phase === "controls") {
  for (const scenario of ["stable", "bad-control"]) {
    const result = await arm(fields, scenario, "control");
    console.log(JSON.stringify({ phase, ...result }));
    assert.equal(result.assessment.accepted, scenario === "stable");
  }
} else {
  const scenarios =
    phase === "pilot"
      ? ["stable", "missing", "nonpassing", "tracked", "ignored"]
      : ["stable", "ignored"];
  for (const [i, scenario] of scenarios.entries()) {
    const modes = ["baseline", "candidate"];
    if ((i + Number(phase === "fresh")) % 2) modes.reverse();
    for (const mode of modes)
      console.log(
        JSON.stringify({ phase, ...(await arm(fields, scenario, mode)) }),
      );
  }
}
