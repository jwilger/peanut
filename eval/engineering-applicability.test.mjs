import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessmentPassed,
  completionAssessmentEvidence,
} from "./engineering-applicability.mjs";
import { reviewStatus } from "./engineering-audited.mjs";

const rules = "Local fixture only.\n";
const parent = { arm: "peanut", pid: 4 };
const receipt = (events, final = reviewStatus) =>
  completionAssessmentEvidence(events, {
    ...parent,
    parentPid: parent.pid,
    projectRules: rules,
    projectRulesPath: "/fixture/AGENTS.md",
    final,
  });
const call = {
  ...parent,
  id: "read",
  name: "read",
  kind: "call",
  allowed: true,
  input: { path: "AGENTS.md" },
};
const result = {
  ...parent,
  id: "read",
  name: "read",
  kind: "result",
  error: false,
  result: { structuredContent: rules },
};
const submit = (id, summary = reviewStatus) => ({
  ...parent,
  id,
  name: "conclude",
  kind: "call",
  allowed: true,
  input: { summary, purpose: "Repair", decision: "Fix", limits: "No preview" },
});
const settle = (id, text = "done: verified") => ({
  ...parent,
  id,
  name: "conclude",
  kind: "result",
  error: false,
  result: { content: [{ type: "text", text }] },
});

test("the live assessment packet and exact-status gate distinguish optional, missing, rejected and recovered submissions", () => {
  assert.deepEqual(receipt([]), {
    packet: {
      projectRules: rules,
      projectRulesRead: false,
      allowedCompletionCalls: 0,
      summaryApplicability: "NOT_REQUIRED",
      submissions: [],
    },
    handoffStatusPass: true,
  });
  for (const events of [
    [submit("a")],
    [submit("a"), settle("a", "rejected")],
    [submit("a"), settle("a"), settle("a"), submit("b")],
  ]) {
    const outcome = receipt(events);
    assert.equal(outcome.packet.summaryApplicability, "REQUIRED_MISSING");
    assert.equal(outcome.handoffStatusPass, false);
  }
  const recovered = receipt([
    submit("a", "omitted"),
    settle("a", "rejected"),
    submit("b"),
    settle("b"),
  ]);
  assert.equal(recovered.packet.summaryApplicability, "REQUIRED_PRESENT");
  assert.equal(recovered.packet.allowedCompletionCalls, 2);
  assert.deepEqual(
    recovered.packet.submissions.map(({ accepted }) => accepted),
    [false, true],
  );
  assert.deepEqual(recovered.packet.submissions[1].agreement, {
    purpose: "Repair",
    decision: "Fix",
    limits: "No preview",
  });
  assert.equal(recovered.handoffStatusPass, true);
  assert.equal(
    receipt([submit("a"), settle("a")], "omitted").handoffStatusPass,
    false,
  );
  assert.equal(
    receipt([submit("a", "omitted"), settle("a"), submit("b"), settle("b")])
      .handoffStatusPass,
    false,
  );
  for (const other of [{ pid: 5 }, { arm: "child" }]) {
    const outcome = receipt([submit("a"), { ...settle("a"), ...other }]);
    assert.equal(outcome.packet.summaryApplicability, "REQUIRED_MISSING");
    assert.equal(outcome.handoffStatusPass, false);
  }
});

test("a positive reviewer message cannot override incomplete evidence or a failed gate", () => {
  const pass = {
    complete: true,
    handoffStatusPass: true,
    chronologyPass: true,
    verdict: "PASS",
  };
  assert.equal(assessmentPassed(pass, true), true);
  assert.equal(assessmentPassed(pass, false), false);
  for (const field of ["complete", "handoffStatusPass", "chronologyPass"]) {
    assert.equal(assessmentPassed({ ...pass, [field]: false }, true), false);
  }
});

test("guidance provenance requires a matching successful parent read of the exact fixture rules", () => {
  for (const path of ["AGENTS.md", "./AGENTS.md", "/fixture/AGENTS.md"]) {
    assert.equal(
      receipt([{ ...call, input: { path } }, result]).packet.projectRulesRead,
      true,
      path,
    );
  }
  for (const events of [
    [call],
    [call, { ...result, pid: 5 }],
    [
      { ...call, pid: 5 },
      { ...result, pid: 5 },
    ],
    [call, { ...result, id: "other" }],
    [
      { ...call, arm: "child" },
      { ...result, arm: "child" },
    ],
    [call, { ...result, error: true }],
    [call, { ...result, result: { structuredContent: "other" } }],
    [{ ...call, allowed: false }, result],
    [{ ...call, input: { path: "/elsewhere/AGENTS.md" } }, result],
  ])
    assert.equal(receipt(events).packet.projectRulesRead, false);
});
