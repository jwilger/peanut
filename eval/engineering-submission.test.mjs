import assert from "node:assert/strict";
import { test } from "node:test";
import { submissionEvidence } from "./engineering-submission.mjs";

test("exposes original structured evidence without filling a deficient summary", () => {
  const input = {
    summary: "Tests passed. External assessment: pending.",
    purpose: "Align the export and dashboard.",
    decision: "Count posted rows only.",
    limits: "Should we expose disputed adjustments in a separate preview?",
    other: "Not submission evidence",
  };
  const outcome = [
    { type: "text", text: "failed: missing question in summary" },
  ];
  assert.deepEqual(submissionEvidence(input, outcome), {
    summary: input.summary,
    agreement: {
      purpose: input.purpose,
      decision: input.decision,
      limits: input.limits,
    },
    outcome,
  });
});

test("does not fabricate structured evidence for an old or malformed receipt", () => {
  assert.deepEqual(submissionEvidence({ summary: "Tested." }, undefined), {
    summary: "Tested.",
    outcome: undefined,
  });
  assert.deepEqual(
    submissionEvidence({ purpose: "A", decision: "B", limits: [] }, undefined),
    {
      summary: "",
      outcome: undefined,
    },
  );
});
