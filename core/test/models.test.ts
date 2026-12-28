import test from "node:test";
import assert from "node:assert/strict";
import { resolve, report, type Mapping } from "../src/models.ts";
const available = ["a", "b"].map((id) => ({
  provider: "example",
  id,
  contextWindow: id === "a" ? 8192 : 32000,
}));
const choose = (mapping: Mapping, bytes = 1000, level = 0) =>
  resolve(
    "maker",
    { capability: "standard", effort: "medium" },
    mapping,
    available,
    "example/b",
    bytes,
    level,
  );
test("mapping alone changes model and effort, missing and undersized models skipped", () => {
  const mapping: Mapping = {
    capability: {
      standard: ["absent", "example/a", "example/b"],
      strong: ["example/b"],
    },
    effort: { medium: "high" },
  };
  assert.deepEqual(choose({}), { model: "example/b", thinking: "medium" });
  assert.deepEqual(choose(mapping), { model: "example/a", thinking: "high" });
  assert.equal(choose(mapping, 40000).model, "example/b");
  assert.equal(choose(mapping, 500, 1).model, "example/b");
  assert.throws(() => choose(mapping, 200000));
});
test("explicitly non-reasoning models run with thinking off", () => {
  const selection = resolve(
    "maker",
    { capability: "standard", effort: "medium" },
    {},
    [{ ...available[1], reasoning: false }],
    "example/b",
    1000,
    0,
  );
  assert.equal(selection.thinking, "off");
});
test("total costs include failed tasks", () => {
  const row = {
    role: "maker",
    model: "example/a",
    thinking: "low",
    attempts: 1,
    escalations: 0,
    checks: [],
    verdict: "failed",
    verified: false,
    cost: 2,
    tokens: 100,
    ms: 1000,
  };
  assert.match(report([row, { ...row, verified: true, cost: 3 }]), /\$5\.00/);
});
