import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const workflow = (name: string) => parse(read(`.github/workflows/${name}.yml`));

test("Release Please tracks the root Node package and emits v<version> tags", () => {
  const config = JSON.parse(read("release-please-config.json"));
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.name, "pi-peanut");
  assert.notEqual(pkg.private, true);
  assert.deepEqual(config.packages, {
    ".": { "release-type": "node", "include-component-in-tag": false },
  });
  assert.deepEqual(JSON.parse(read(".release-please-manifest.json")), {
    ".": pkg.version,
  });
});

test("PRs and main use the same read-only flake check and pinned actions", () => {
  const ci = workflow("ci");
  const release = workflow("release");
  assert.ok("pull_request" in ci.on && "workflow_call" in ci.on);
  assert.deepEqual(ci.on.push.branches, ["main"]);
  assert.deepEqual(Object.keys(ci.jobs), ["check"]);
  assert.equal(ci.jobs.check.permissions, undefined);
  assert.deepEqual(ci.permissions, { contents: "read" });
  assert.ok(
    ci.jobs.check.steps.some(
      (s: { run?: string }) => s.run === "nix flake check",
    ),
  );
  assert.deepEqual(release.on.push.branches, ["main"]);
  assert.equal(release.jobs.check.uses, "./.github/workflows/ci.yml");
  type Step = { uses?: string; with?: Record<string, unknown> };
  const jobs: { steps?: Step[] }[] = Object.values({
    ...release.jobs,
    check: ci.jobs.check,
  });
  for (const job of jobs) {
    for (const step of job.steps ?? []) {
      if (!step.uses) continue;
      assert.match(step.uses, /^[\w-]+\/[\w-]+@[a-f0-9]{40}$/);
      if (step.uses.startsWith("actions/checkout@"))
        assert.equal(step.with?.["persist-credentials"], false);
    }
  }
});

test("only checked main pushes manage releases; only new releases or tag retries can publish", () => {
  const release = workflow("release");
  assert.ok("workflow_dispatch" in release.on);
  assert.deepEqual(release.permissions, { contents: "read" });
  const { please, publish } = release.jobs;
  assert.equal(please.needs, "check");
  assert.equal(please.if, "github.event_name == 'push'");
  assert.match(please.steps[0].uses, /^googleapis\/release-please-action@/);
  assert.equal(
    please.outputs.created,
    "${{ steps.release.outputs.release_created }}",
  );
  assert.deepEqual(publish.needs, ["check", "please"]);
  assert.deepEqual(publish.permissions, {
    contents: "read",
    "id-token": "write",
  });
  assert.match(publish.if, /needs.check.result == 'success'/);
  assert.match(publish.if, /needs.please.outputs.created == 'true'/);
  assert.match(publish.if, /needs.please.outputs.sha == github.sha/);
  assert.match(
    publish.if,
    /github.event_name == 'workflow_dispatch' && github.ref_type == 'tag'/,
  );
});

test("publish validates release identity, registry status and the single Nix tarball before npm", () => {
  const { publish } = workflow("release").jobs;
  const script = publish.steps.map((s: { run?: string }) => s.run).join("\n");
  const command = script.indexOf("npm publish");
  assert.ok(command > 0);
  const gates = script.slice(0, command);
  for (const gate of [
    "git rev-parse HEAD",
    "refs/tags/$TAG",
    "git merge-base --is-ancestor",
    "releases/latest",
    "registry.npmjs.org/pi-peanut/",
    "404)",
    "nix build .#package-check --no-link",
    "nix build .#package --no-link",
    "${#archives[@]}",
    "package/package.json",
    "pi-peanut",
    ".version == $version",
  ]) {
    assert.ok(gates.includes(gate), gate);
  }
  assert.ok(gates.includes("archive=${archives[0]}"));
  assert.match(
    script.slice(command).replace(/\\\n\s*/g, ""),
    /^npm publish "\$archive" --access public --provenance --ignore-scripts/,
  );
  assert.doesNotMatch(
    read(".github/workflows/release.yml"),
    /NPM_TOKEN|NODE_AUTH_TOKEN/,
  );
});
