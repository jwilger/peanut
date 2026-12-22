import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(
  new URL("../scripts/merge-release.mjs", import.meta.url),
);
const head = "a".repeat(40);
const base = "b".repeat(40);
const sha = "c".repeat(40);
const title = "chore(main): release 1.2.3";
const rationale =
  "Ship the fixed delegation workflow to npm.\n\nNo runtime changes.";
const pr = {
  title,
  state: "OPEN",
  isDraft: false,
  isCrossRepository: false,
  author: { is_bot: true, login: "app/github-actions" },
  headRefName: "release-please--branches--main--components--pi-peanut",
  baseRefName: "main",
  headRefOid: head,
  baseRefOid: base,
  mergeStateStatus: "CLEAN",
  statusCheckRollup: [
    {
      workflowName: "CI",
      name: "check",
      status: "COMPLETED",
      conclusion: "SUCCESS",
    },
  ],
};

type Scenario = {
  body?: string;
  candidate?: Omit<typeof pr, "statusCheckRollup"> & {
    statusCheckRollup: Readonly<typeof pr.statusCheckRollup>;
  };
  message?: string;
  parent?: string;
  failPut?: boolean;
  failReadback?: boolean;
};

function fixture(t: TestContext, scenario: Scenario = {}) {
  const dir = mkdtempSync(join(tmpdir(), "peanut-release-merge-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls = join(dir, "calls");
  const input = join(dir, "rationale.txt");
  writeFileSync(input, scenario.body ?? rationale);
  writeFileSync(calls, "");
  writeFileSync(
    join(dir, "gh"),
    '#!/bin/sh\nexec "$TEST_NODE" "$TEST_GH" "$@"\n',
    { mode: 0o700 },
  );
  const stub = join(dir, "gh.cjs");
  writeFileSync(
    stub,
    `
    const fs = require('node:fs');
    const args = process.argv.slice(2);
    const put = args.includes('PUT');
    const payload = put ? JSON.parse(fs.readFileSync(0, 'utf8')) : null;
    fs.appendFileSync(process.env.TEST_CALLS, JSON.stringify({ args, payload }) + '\\n');
    if (args[0] === 'pr' && args[1] === 'view') console.log(process.env.TEST_PR);
    else if (put && !process.env.TEST_FAIL_PUT) console.log(JSON.stringify({ merged: true, sha: '${sha}' }));
    else if (!process.env.TEST_FAIL_READBACK && args.includes('repos/jwilger/peanut/commits/${sha}')) console.log(process.env.TEST_COMMIT);
    else process.exitCode = 2;
  `,
  );
  return {
    run: (approval?: string) =>
      spawnSync(
        process.execPath,
        [
          script,
          ...(approval ? ["--apply", approval] : []),
          "42",
          head,
          base,
          input,
        ],
        {
          encoding: "utf8",
          env: {
            PATH: `${dir}${delimiter}${process.env.PATH ?? ""}`,
            TEST_NODE: process.execPath,
            TEST_GH: stub,
            TEST_CALLS: calls,
            TEST_PR: JSON.stringify(scenario.candidate ?? pr),
            TEST_FAIL_PUT: scenario.failPut ? "1" : "",
            TEST_FAIL_READBACK: scenario.failReadback ? "1" : "",
            TEST_COMMIT: JSON.stringify({
              parents: [{ sha: scenario.parent ?? base }],
              commit: {
                message: scenario.message ?? `${title}\n\n${rationale}`,
              },
            }),
          },
        },
      ),
    calls: () =>
      readFileSync(calls, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
  };
}

function approvalFor(f: ReturnType<typeof fixture>) {
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const approval = /^Preview ID: ([a-f0-9]{64})$/m.exec(result.stdout)?.[1];
  assert.ok(approval, result.stdout);
  return approval;
}

const unapproved = "0".repeat(64);

test("release merge preview displays the explicit message without merging", (t) => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(`${title}\n\n${rationale}`));
  assert.ok(result.stdout.includes("--apply"));
  assert.equal(f.calls().length, 1);
  assert.equal(f.calls()[0].payload, null);
});

test("release merge sends the exact reviewed head and rationale and verifies the resulting message", (t) => {
  const f = fixture(t);
  const result = f.run(approvalFor(f));
  assert.equal(result.status, 0, result.stderr);
  const [, , merge, readback] = f.calls();
  assert.ok(merge.args.includes("repos/jwilger/peanut/pulls/42/merge"));
  assert.deepEqual(merge.payload, {
    sha: head,
    merge_method: "squash",
    commit_title: title,
    commit_message: rationale,
  });
  assert.ok(readback.args.includes(`repos/jwilger/peanut/commits/${sha}`));
  assert.ok(result.stdout.includes(sha));
});

for (const [name, body, expected] of [
  ["blank rationale", " \n", /rationale is required/i],
  [
    "bot co-author trailer",
    `${rationale}\n\n  Co-authored-by: Bot <bot@example.com>`,
    /co-authored-by/i,
  ],
] as const) {
  test(`release merge rejects ${name} before contacting GitHub`, (t) => {
    const f = fixture(t, { body });
    const result = f.run(unapproved);
    assert.equal(result.status, 1);
    assert.match(result.stderr, expected);
    assert.equal(f.calls().length, 0);
  });
}

for (const [name, candidate, expected] of [
  ["changed head", { ...pr, headRefOid: sha }, /head has changed/i],
  ["changed base", { ...pr, baseRefOid: sha }, /base has changed/i],
  [
    "ordinary PR",
    { ...pr, headRefName: "feature/work" },
    /not an open Peanut release PR/i,
  ],
  ["missing CI", { ...pr, statusCheckRollup: [] }, /passing CI/i],
  [
    "mixed CI",
    {
      ...pr,
      statusCheckRollup: [
        ...pr.statusCheckRollup,
        { ...pr.statusCheckRollup[0], status: "IN_PROGRESS", conclusion: "" },
      ],
    },
    /passing CI/i,
  ],
] as const) {
  test(`release merge stops before merging with ${name}`, (t) => {
    const f = fixture(t, { candidate });
    const result = f.run(unapproved);
    assert.equal(result.status, 1);
    assert.match(result.stderr, expected);
    assert.equal(f.calls().length, 1);
    assert.equal(f.calls()[0].payload, null);
  });
}

for (const [name, scenario] of [
  [
    "release title",
    { candidate: { ...pr, title: "chore(main): release 1.2.4" } },
  ],
  ["rationale", { body: "A different, nonempty rationale." }],
] as const) {
  test(`release merge rejects a changed ${name} after preview`, (t) => {
    const approval = approvalFor(fixture(t));
    const f = fixture(t, scenario);
    const result = f.run(approval);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /preview again/i);
    assert.equal(f.calls().filter((call) => call.payload).length, 0);
  });
}

for (const [name, scenario, expected] of [
  [
    "an uncertain merge",
    { failPut: true },
    /check PR #42 on GitHub before retrying/i,
  ],
  [
    "an unreadable commit",
    { failReadback: true },
    new RegExp(`Merged ${sha}, but could not verify`, "i"),
  ],
  [
    "a changed GitHub message",
    { message: `${title}\n\nCo-authored-by: Bot <bot@example.com>` },
    new RegExp(`Merged ${sha}, but .*message differs`, "i"),
  ],
  [
    "a changed merge parent",
    { parent: head },
    new RegExp(`Merged ${sha}, but .*parent differs`, "i"),
  ],
] as const) {
  test(`release merge reports ${name} without attempting another merge`, (t) => {
    const f = fixture(t, scenario);
    const result = f.run(approvalFor(f));
    assert.equal(result.status, 1);
    assert.match(result.stderr, expected);
    assert.doesNotMatch(result.stdout, /with the verified release message/i);
    assert.equal(f.calls().filter((call) => call.payload).length, 1);
  });
}
