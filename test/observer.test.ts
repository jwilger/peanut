import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync, spawnSync } from "node:child_process";

const base = "a".repeat(40),
  source = "b".repeat(40),
  result = "c".repeat(40);
const repo = { full_name: "jwilger/peanut" };
const pr = {
  number: 4,
  state: "open",
  created_at: "2026-12-21T19:00:00Z",
  user: { login: "github-actions[bot]" },
  base: { repo, ref: "main", sha: base },
  head: {
    repo,
    ref: "release-please--branches--main--components--pi-peanut",
    sha: source,
  },
};
const run = {
  event: "pull_request",
  head_branch: pr.head.ref,
  head_repository: repo,
  pull_requests: [{ number: 4, base: pr.base, head: pr.head }],
  path: ".github/workflows/ci.yml",
  head_sha: source,
  status: "completed",
  conclusion: "success",
};
function observe(
  ids: string[],
  responses: Record<string, unknown>,
  fail = false,
) {
  const dir = mkdtempSync(join(tmpdir(), "peanut-observe-"));
  try {
    const command = JSON.parse(
      readFileSync(".pi/peanut.json", "utf8"),
    ).deliveryObserver;
    assert.ok(command, "missing Peanut project observer");
    for (const name of ["gh", "git", "curl"])
      writeFileSync(
        join(dir, name),
        `#!${process.execPath}
const args=process.argv.slice(2);
const data=JSON.parse(process.env.FIXTURE);
const key=Object.keys(data).find(k=>args.some(a=>a.split('?')[0]===k || a===k));
if(!key) throw Error('unexpected '+args.join(' '));
console.log(typeof data[key]==='string'?data[key]:JSON.stringify(data[key]));`,
        { mode: 0o755 },
      );
    const env = {
      PATH: `${dir}:${process.env.PATH}`,
      PEANUT_DELIVERY_IDS: JSON.stringify(ids),
      FIXTURE: JSON.stringify(responses),
    };
    if (fail) {
      const proc = spawnSync(command, { env, shell: true });
      assert.notEqual(proc.status, 0);
      assert.equal(proc.stdout.length, 0);
      return;
    }
    const report = JSON.parse(execSync(command, { env, encoding: "utf8" }));
    assert.equal(report.complete, true);
    return report.items;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const root = "repos/jwilger/peanut/";
const inputs = {
  [root + "pulls"]: [[pr]],
  [root + "actions/runs"]: { total_count: 1, workflow_runs: [run] },
};

test("discover Release Please even without outstanding IDs; unrelated PRs aren't adopted", () => {
  const [release, unknown] = observe([], {
    ...inputs,
    [root + "pulls"]: [[pr], [{ ...pr, number: 5, user: { login: "other" } }]],
  });
  assert.equal(release.id, "pr:4");
  assert.equal(release.owner, "assignment");
  assert.equal(release.checked, source);
  assert.equal(unknown.owner, "unknown");
});

test("stale CI does not certify the PR and missing inventory fails closed", () => {
  const [row] = observe(["pr:4"], {
    ...inputs,
    [root + "actions/runs"]: {
      total_count: 1,
      workflow_runs: [{ ...run, head_sha: base }],
    },
  });
  assert.equal(row.checked, undefined);
  observe(["pr:4"], { [root + "pulls"]: [] }, true);
  const [other] = observe([], {
    ...inputs,
    [root + "actions/runs"]: {
      total_count: 1,
      workflow_runs: [
        { ...run, pull_requests: [{ ...run.pull_requests[0], number: 5 }] },
      ],
    },
  });
  assert.equal(other.checked, undefined);
});

test("merged release requires registry bytes and provenance bound to that exact commit", () => {
  const registry = "https://registry.npmjs.org",
    tarball = registry + "/pi-peanut/-/pi-peanut-0.5.0.tgz";
  const hash = createHash("sha512").update("archive\n").digest();
  const job = {
    repository: "https://github.com/jwilger/peanut",
    ref: "refs/heads/main",
    path: ".github/workflows/release.yml",
  };
  const push = { ...run, event: "push", head_branch: "main", head_sha: result };
  for (const sha of [source, result]) {
    const statement = {
      subject: [
        {
          name: "pkg:npm/pi-peanut@0.5.0",
          digest: { sha512: hash.toString("hex") },
        },
      ],
      predicate: {
        buildDefinition: {
          externalParameters: { workflow: job },
          resolvedDependencies: [
            {
              uri: `git+${job.repository}@${job.ref}`,
              digest: { gitCommit: sha },
            },
          ],
        },
      },
    };
    const payload = Buffer.from(JSON.stringify(statement)).toString("base64");
    const [row] = observe(["pr:4"], {
      [root + "pulls"]: [[]],
      [root + "pulls/4"]: {
        ...pr,
        state: "closed",
        merged: true,
        merge_commit_sha: result,
      },
      [root + "activity"]: [
        {
          ref: "refs/heads/main",
          activity_type: "pr_merge",
          before: base,
          after: result,
        },
      ],
      [root + `actions/runs?head_sha=${source}&per_page=100`]: {
        total_count: 1,
        workflow_runs: [run],
      },
      [root + `actions/runs?head_sha=${result}&per_page=100`]: {
        total_count: 2,
        workflow_runs: [push, { ...push, path: job.path }],
      },
      // A subsequent release must not erase evidence of this exact version.
      [root + "releases/latest"]: {
        target_commitish: source,
        tag_name: "v0.6.0",
      },
      [`${result}:.release-please-manifest.json`]: { ".": "0.5.0" },
      [root + "releases/tags/v0.5.0"]: {
        target_commitish: result,
        tag_name: "v0.5.0",
      },
      [root + "git/ref/tags/v0.5.0"]: { object: { sha: result } },
      [registry + "/pi-peanut/0.5.0"]: {
        name: "pi-peanut",
        version: "0.5.0",
        dist: { tarball, integrity: "sha512-" + hash.toString("base64") },
      },
      [tarball]: "archive",
      [registry + "/-/npm/v1/attestations/pi-peanut@0.5.0"]: {
        attestations: [
          {
            predicateType: "https://slsa.dev/provenance/v1",
            bundle: { dsseEnvelope: { payload } },
          },
        ],
      },
    });
    assert.equal(row.checked, result);
    assert.equal(row.accepted, sha === result ? result : undefined);
    assert.equal(
      row.publication,
      sha === result ? "pi-peanut@0.5.0" : undefined,
    );
  }
});

test("a direct main push needs its actual GitHub transition and exact successful main CI", () => {
  const data = {
    [root + "pulls"]: [[]],
    [root + "branches/main"]: { commit: { sha: result } },
    [root + "activity"]: [
      {
        ref: "refs/heads/main",
        activity_type: "push",
        before: base,
        after: result,
      },
    ],
    [root + "actions/runs"]: {
      total_count: 1,
      workflow_runs: [
        { ...run, head_sha: result, head_branch: "main", event: "push" },
      ],
    },
  };
  const [row] = observe([`main:${base}`], data);
  assert.deepEqual(
    [row.base, row.before, row.source, row.result, row.checked],
    [base, base, result, result, result],
  );
  observe([`main:${base}`], { ...data, [root + "activity"]: [] }, true);
  const ci = data[root + "actions/runs"] as { workflow_runs: (typeof run)[] };
  const release = {
    ...ci.workflow_runs[0],
    path: ".github/workflows/release.yml",
  };
  for (const runs of [
    [release],
    [release, { ...ci.workflow_runs[0], conclusion: "failure" }],
  ]) {
    const [incomplete] = observe([`main:${base}`], {
      ...data,
      [root + "actions/runs"]: {
        total_count: runs.length,
        workflow_runs: runs,
      },
    });
    assert.equal(incomplete.checked, undefined);
  }
});
