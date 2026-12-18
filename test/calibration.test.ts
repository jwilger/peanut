import assert from "node:assert/strict";
import test from "node:test";
import { report, type Measurement } from "../src/models.ts";

type Run = Measurement & { warmup?: "cold" | "warm" };

const run = (overrides: Partial<Run> = {}): Run => ({
  role: "maker",
  model: "example/steady",
  thinking: "medium",
  attempts: 1,
  escalations: 0,
  checks: ["test"],
  verdict: "passed",
  verified: true,
  tokens: 300,
  cost: 0.03,
  ms: 3000,
  ...overrides,
});

const runs = (row: Run, count = 3) =>
  Array.from({ length: count }, () => ({ ...row }));
const gathersEvidence =
  /\b(?:gather|collect|need|run|record)\b[^\n]*\b(?:evidence|runs?|samples?|data|measurements?)\b/i;
const trialOf = (model: string) => {
  return new RegExp(
    `\\b(?:try|trial(?: of)?|recommend(?: testing)?)\\s+\\x60?example/${model}\\b`,
    "i",
  );
};

test("report uses observed, verified outcomes to advise calibration without applying changes", () => {
  const history = [
    run({ warmup: "cold", tokens: 120, cost: 0.02, ms: 1000 }),
    // Two verified runs keep the totals distinct from per-verified averages.
    run({ tokens: 150, cost: 0.03, ms: 2000 }),
    run({
      warmup: "warm",
      tokens: 230,
      cost: 0.05,
      ms: 6000,
      attempts: 3,
      escalations: 2,
      verdict: "failed",
      verified: false,
    }),
    run({ role: "reviewer", tokens: 900, ms: 100 }),
    run({ thinking: "high", tokens: 800, ms: 200 }),
  ];
  const summary = report(history);
  const makerLine = (text: string) =>
    text
      .split("\n")
      .find((line) => /maker.*example\/steady.*medium/i.test(line)) ?? "";
  const maker = makerLine(summary);
  const warmupReports = (["cold", "warm", undefined] as const).map((warmup) =>
    makerLine(report([run({ warmup, ms: 1000 })])),
  );
  const cheaper = run({
    model: "example/lean",
    cost: 0.01,
    ms: 1000,
    tokens: 100,
  });
  const steady = runs(run());
  const comparable = [...steady, ...runs(cheaper)];
  // Advice is derived from history, not written back to it.
  comparable.forEach(Object.freeze);
  Object.freeze(comparable);
  const advice = report(comparable);
  const lowQuality = report([
    ...steady,
    ...runs(cheaper, 2),
    { ...cheaper, verified: false, verdict: "failed" },
  ]);
  const sparse = report([...steady, ...runs(cheaper, 2)]);
  const noPeer = report([
    ...steady,
    ...runs({ ...cheaper, role: "reviewer" }),
    ...runs({ ...cheaper, thinking: "high" }),
  ]);

  const checks: [string, boolean][] = [
    [
      "groups by role, model, and effort",
      /reviewer.*example\/steady.*medium/i.test(summary) &&
        /maker.*example\/steady.*high/i.test(summary),
    ],
    [
      "maker totals show two verifications in three runs",
      /\b2\s*(?:\/|of)\s*3\b/.test(maker),
    ],
    [
      "maker totals count two retries",
      /\bretr(?:y|ies)\s*[:=]?\s*2\b|\b2\s+retries\b/i.test(maker),
    ],
    [
      "maker totals count two escalations",
      /\bescalations\s*[:=]?\s*2\b|\b2\s+escalations\b/i.test(maker),
    ],
    ["failed runs contribute to the 500-token total", /\b500\b/.test(maker)],
    [
      "failed runs contribute to the nine-second total",
      /\b9(?:\.0+)?\s*(?:s\b|sec)|\b9,?000\s*ms\b/i.test(maker),
    ],
    [
      "failed runs contribute to the $0.10 cost total",
      /\$0\.10+\b/.test(maker),
    ],
    [
      "estimated cost comes with billing and subscription quota caveats",
      /estimat/i.test(summary) &&
        /bill/i.test(summary) &&
        /subscription/i.test(summary) &&
        /quota|limit/i.test(summary),
    ],
    [
      "at identical latencies, supplied cold and warm labels differ from unknown",
      new Set(warmupReports).size === 3 &&
        /\bcold\b/i.test(warmupReports[0]) &&
        /\bwarm\b/i.test(warmupReports[1]) &&
        /\bunknown\b/i.test(warmupReports[2]),
    ],
    [
      "two runs for a peer still call for more evidence, not a trial",
      gathersEvidence.test(sparse) && !trialOf("lean").test(sparse),
    ],
    [
      "other roles and efforts are not peers",
      gathersEvidence.test(noPeer) && !trialOf("lean").test(noPeer),
    ],
    [
      "three equally verified runs per peer support a named trial of the cheaper, faster, lower-token model",
      trialOf("lean").test(advice) && !trialOf("steady").test(advice),
    ],
    [
      "lower cost, time and tokens do not excuse worse verification",
      !trialOf("lean").test(lowQuality),
    ],
  ];
  assert.deepEqual(
    checks.filter(([, pass]) => !pass).map(([label]) => label),
    [],
    `Calibration report:\n${summary}\n\nComparable peers:\n${advice}`,
  );
});

test("report does not recommend a faster peer at equal cost per verified run", () => {
  const advice = report([
    ...runs(run({ cost: 0.1 }), 3),
    ...runs(
      run({ model: "example/lean", cost: 0.1, ms: 1000, tokens: 100 }),
      4,
    ),
  ]);
  assert.doesNotMatch(advice, trialOf("lean"), advice);
});
