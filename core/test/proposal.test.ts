import test from "node:test";
import assert from "node:assert/strict";
import { validateProposal } from "../src/proposal.ts";

const models = ["a", "b", "c"].map((id) => ({
  id,
  provider: "fixture",
  contextWindow: 64000,
  reasoning: true,
}));
const a = "fixture/a",
  b = "fixture/b",
  c = "fixture/c";
const policy = {
  message: "B verifies more reliably.",
  light: [a],
  standard: [b, a],
  strong: [b],
  low: "medium",
  medium: "high",
  high: "high",
  assignments: [
    { role: "investigator", capability: "standard", effort: "medium" },
  ],
};

test("proposal shows actual escalation and risk routes despite role overrides", () => {
  const value = validateProposal(policy, models, {
    roles: {
      implementer: { capability: "light" },
      reviewer: { capability: "light", effort: "low" },
    },
  });
  assert.ok(value);
  assert.equal(value.roles?.implementer.capability, "light");
  assert.equal(value.roles?.investigator.effort, "medium");
  const preview = value.reasons.join("\n");
  assert.match(preview, /escalation keeps the same effort/i);
  assert.match(preview, /risk reviewer: strong \(fixture\/b\) at high/i);
  assert.match(preview, /risk verifier: strong \(fixture\/b\) at high/i);
  assert.match(preview, /reviewer: light \(fixture\/a\) at medium/);
});
for (const [label, changes] of Object.entries({
  excluded: { standard: [a, c] },
  unknown: { light: ["fixture/z"] },
  unsupported: { medium: "max" },
  duplicate: { strong: [b, b] },
  invalidRole: {
    assignments: [{ role: "invented", capability: "strong", effort: "high" }],
  },
  duplicateRole: {
    assignments: [...policy.assignments, ...policy.assignments],
  },
  blank: { message: "" },
}))
  test("reject " + label, () =>
    assert.equal(
      validateProposal({ ...policy, ...changes }, models.slice(0, 2), {}),
      undefined,
    ),
  );
