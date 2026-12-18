import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parse } from "yaml";

const dir = new URL("../.github/workflows/", import.meta.url);
const ci = parse(readFileSync(new URL("ci.yml", dir), "utf8"));

test("CI verifies PRs and main independently of release automation", () => {
  assert.ok("pull_request" in ci.on);
  assert.deepEqual(ci.on.push?.branches, ["main"]);
  assert.ok(
    ci.jobs.check.steps.some(
      (s: { run?: string }) => s.run === "nix flake check",
    ),
  );
});

test("only read-only verification runs; no release or manual publication path", () => {
  assert.deepEqual(
    readdirSync(dir).filter((name) => /\.ya?ml$/.test(name)),
    ["ci.yml"],
  );
  assert.deepEqual(Object.keys(ci.on).sort(), ["pull_request", "push"]);
  assert.deepEqual(ci.permissions, { contents: "read" });
  assert.deepEqual(Object.keys(ci.jobs), ["check"]);
  assert.equal(ci.jobs.check.permissions, undefined);
  for (const step of ci.jobs.check.steps) {
    if (step.uses) {
      assert.match(
        step.uses,
        /^(actions\/checkout|cachix\/install-nix-action)@[a-f0-9]{40}$/,
      );
      if (step.uses.startsWith("actions/checkout@"))
        assert.equal(step.with?.["persist-credentials"], false);
    } else assert.equal(step.run, "nix flake check");
  }
});
