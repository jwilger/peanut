import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { check, snapshot, type Check, type Project } from "../src/checks.ts";

function repo(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "peanut-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.org",
        "-c",
        "commit.gpgSign=false",
        ...args,
      ],
      { cwd },
    );
  git("init", "-q");
  const write = (name: string, text: string) =>
    writeFileSync(join(cwd, name), text);
  const commit = () => {
    git("add", ".");
    git("commit", "-qm", "fixture");
  };
  async function start(config: Project = {}) {
    const baseline = await snapshot(cwd);
    return (spec: Check) => check(cwd, baseline, config, spec);
  }
  return { cwd, git, write, commit, start };
}

test("commands run live in the project and report output and missing entries", async (t) => {
  const { write, start } = repo(t);
  const run = await start({
    checks: { test: "echo running >&2; test -f ready" },
  });
  const red = await run({ run: "test", expect: "fail" });
  assert.equal(red.ok, true);
  assert.match(red.evidence, /running/);
  assert.equal((await run({ run: "test", expect: "pass" })).ok, false);
  write("ready", "");
  assert.equal((await run({ run: "test", expect: "pass" })).ok, true);
  assert.equal((await run({ run: "test", expect: "fail" })).ok, false);
  for (const spec of [
    { run: "missing", expect: "fail" },
    { unchanged: "missing" },
    { only: "missing" },
  ] as const) {
    const result = await run(spec);
    assert.equal(result.ok, false);
    assert.match(result.evidence, /missing/);
  }
});

test("path rules compare dirty, staged and untracked contents to dispatch start", async (t) => {
  const { cwd, git, write, commit, start } = repo(t);
  write("a.test.ts", "original");
  commit();
  write("a.test.ts", "staged");
  git("add", ".");
  write("a.test.ts", "dirty");
  write("extra file", "before");
  const run = await start({ paths: { tests: ["**/*.test.ts"] } });
  assert.equal((await run({ unchanged: "tests" })).ok, true);
  assert.equal((await run({ only: "tests" })).ok, true);
  assert.equal((await run({ git: "clean" })).ok, false);
  write("a.test.ts", "changed");
  assert.equal((await run({ unchanged: "tests" })).ok, false);
  assert.equal((await run({ only: "tests" })).ok, true);
  write("extra file", "after");
  const outside = await run({ only: "tests" });
  assert.equal(outside.ok, false);
  assert.match(outside.evidence, /extra file/);
  rmSync(join(cwd, "extra file"));
  assert.equal((await run({ only: "tests" })).ok, false);
  commit();
  assert.equal((await run({ unchanged: "tests" })).ok, false);
});

test("path checks detect index-only edits, additions and tracked deletions", async (t) => {
  const { cwd, git, write, commit, start } = repo(t);
  write("a.test.ts", "original");
  commit();
  const run = await start({ paths: { tests: ["**/*.test.ts"] } });
  const unchanged = () => run({ unchanged: "tests" });
  write("a.test.ts", "staged");
  git("add", ".");
  write("a.test.ts", "original");
  assert.equal((await unchanged()).ok, false);
  git("reset", "-q");
  assert.equal((await unchanged()).ok, true);
  write("b.test.ts", "new");
  assert.equal((await unchanged()).ok, false);
  rmSync(join(cwd, "b.test.ts"));
  rmSync(join(cwd, "a.test.ts"));
  assert.equal((await unchanged()).ok, false);
});

test("clean is absolute; commit requires a new commit, including on unborn branches", async (t) => {
  const { start, write, commit } = repo(t);
  const run = await start();
  assert.equal((await run({ git: "commit" })).ok, false);
  write("new", "one");
  assert.equal((await run({ git: "clean" })).ok, false);
  commit();
  assert.equal((await run({ git: "commit" })).ok, true);
  assert.equal((await run({ git: "clean" })).ok, true);
  const next = await start();
  assert.equal((await next({ git: "commit" })).ok, false);
  write("new", "two");
  commit();
  assert.equal((await next({ git: "commit" })).ok, true);
});

test("a verified integration can replace ancestry only for the exact reviewed change", async (t) => {
  const { cwd, git, write, commit } = repo(t);
  const head = () => git("rev-parse", "HEAD").toString().trim();
  write("original", "base");
  commit();
  const base = head();
  git("switch", "-qc", "topic");
  write("new", "one");
  commit();
  write("new", "two");
  commit();
  const reviewed = await snapshot(cwd);
  const source = head();
  git("switch", "-qc", "integration", base);
  write("other", "concurrent");
  commit();
  const before = head();
  write("new", "wrong");
  commit();
  const verify = () =>
    check(
      cwd,
      reviewed,
      {},
      { git: "commit" },
      { source, before, result: head() },
    );
  assert.equal((await verify()).ok, false);
  git("switch", "-qc", "squash", before);
  git("merge", "-q", "--squash", "topic");
  commit();
  assert.equal((await check(cwd, reviewed, {}, { git: "commit" })).ok, false);
  assert.equal((await verify()).ok, true);
});

test("official TEML command matches the recorded SHA-256", () => {
  const bytes = readFileSync(new URL("../vendor/teml.mjs", import.meta.url));
  const note = readFileSync(
    new URL("../vendor/README.md", import.meta.url),
    "utf8",
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    note.match(/\b[a-f0-9]{64}\b/)?.[0],
  );
});

test("TEML validates the live model and requires boolean approval on every selected slice", async (t) => {
  const { start, write } = repo(t);
  const model = "order model.teml.yaml";
  const run = await start({ model, slices: ["Place", "Cancel"] });
  const approved = { teml: "approved" } as const;
  const validate = { teml: "check" } as const;
  assert.equal((await run(validate)).ok, false);
  write(model, "slices: [");
  assert.equal((await run(validate)).ok, false);
  assert.equal((await run(approved)).ok, false);
  const place = "slices:\n  - Place:\n      meta: { Approved: true }\n";
  write(model, place);
  assert.equal((await run(approved)).ok, false);
  for (const value of ["false", '"true"', "true"]) {
    write(model, place + `  - Cancel:\n      meta: { Approved: ${value} }\n`);
    assert.equal((await run(approved)).ok, value === "true");
  }
  assert.equal((await run(validate)).ok, true);
  write(
    model,
    place +
      "  - Cancel: { meta: { Approved: true } }\n  - Cancel: { meta: { Approved: false } }\n",
  );
  assert.equal((await run(approved)).ok, false);
  assert.equal((await (await start({ model }))(approved)).ok, false);
  assert.equal((await (await start())(validate)).ok, false);
});
