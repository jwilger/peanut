import assert from "node:assert/strict";
import test from "node:test";
import { report, type Measurement } from "../src/models.ts";

type Run = Measurement & {
  warmup?: "cold" | "warm";
  usageIncomplete?: true;
  subscriptionCalls?: number;
  subscriptionTokens?: number;
};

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

const rowFor = (text: string, model: string, role = "maker") =>
  text
    .split("\n")
    .find(
      (line) =>
        line.includes(role) &&
        line.includes(`example/${model}`) &&
        /\bmedium\b/i.test(line),
    ) ?? "";

const partial = /\bpartial\b/i;
const unknown = /\b(?:unknown|unavailable|not (?:known|recorded|measured))\b/i;
const clauses = (row: string) => row.split(/;|,\s+|\.\s+/);
const unknownMetric = (row: string, metric: RegExp) =>
  clauses(row).some((part) => metric.test(part) && unknown.test(part));
const partialMetric = (row: string, reading: RegExp) =>
  clauses(row).some((part) => reading.test(part) && partial.test(part));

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

test("report distinguishes measured subscription coverage from unknown usage and limits", () => {
  const lean = run({
    model: "example/lean",
    tokens: 100,
    cost: 0.01,
    ms: 1000,
  });
  const steady = runs(run());
  const complete = report([...steady, ...runs(lean)]);
  assert.match(
    complete,
    trialOf("lean"),
    "the control must qualify for a trial",
  );

  const incomplete = report([
    ...steady,
    ...runs(lean, 2),
    { ...lean, usageIncomplete: true } satisfies Run,
  ]);
  const measured = report([
    run({
      model: "example/recorded",
      subscriptionCalls: 2,
      subscriptionTokens: 70,
    }),
    run({
      model: "example/recorded",
      subscriptionCalls: 3,
      subscriptionTokens: 90,
    }),
    run({ model: "example/legacy" }),
    run({
      model: "example/mixed",
      subscriptionCalls: 2,
      subscriptionTokens: 50,
    }),
    run({ model: "example/mixed", subscriptionCalls: 2 }),
    run({ model: "example/mixed" }),
  ]);
  const partialRow = rowFor(incomplete, "lean");
  const tokenSubtotal = /\b300\s+(?:\w+\s+){0,2}tokens?\b/i;
  const costSubtotal = /\$0\.03\b/;
  const partialUsage = clauses(partialRow).some(
    (part) =>
      /\busage(?:\s+totals?)?\b/i.test(part) &&
      partial.test(part) &&
      !/\b(?:tokens?|cost|rates?|subscription)\b/i.test(part),
  );
  const coveredRow = rowFor(measured, "recorded");
  const legacyRow = rowFor(measured, "legacy");
  const mixedRow = rowFor(measured, "mixed");
  const unknownRuns = (row: string, metric: RegExp, count: number) => {
    const runs = new RegExp(`\\b${count}\\s+runs?\\b`, "i");
    return row
      .split(/;|,\s+|\.\s+/)
      .some(
        (part) => metric.test(part) && unknown.test(part) && runs.test(part),
      );
  };
  const checks: [string, boolean, string][] = [
    [
      "one incomplete row suppresses the otherwise supported trial",
      !trialOf("lean").test(incomplete) && !trialOf("steady").test(incomplete),
      incomplete,
    ],
    [
      "incomplete usage labels the 300 observed tokens and $0.03 observed cost as partial, not complete totals",
      tokenSubtotal.test(partialRow) &&
        costSubtotal.test(partialRow) &&
        (partialUsage ||
          (partialMetric(partialRow, tokenSubtotal) &&
            partialMetric(partialRow, costSubtotal))),
      partialRow,
    ],
    [
      "covered model reports 5 measured subscription calls and 160 measured subscription tokens",
      /\b(?:subscription|coverage|covered)\b/i.test(coveredRow) &&
        /\b5\s+(?:\w+\s+){0,2}calls?\b|\bcalls?\s*[:=]\s*5\b/i.test(
          coveredRow,
        ) &&
        /\b160\s+(?:\w+\s+){0,2}tokens?\b|\btokens?\s*[:=]\s*160\b/i.test(
          coveredRow,
        ),
      coveredRow,
    ],
    [
      "plan limits are explicitly unknown, even with measured coverage",
      measured
        .split("\n")
        .some((line) => unknownMetric(line, /\b(?:quota|limits?)\b/i)),
      measured,
    ],
    [
      "mixed subscription history labels 4 observed calls and 50 observed tokens as partial",
      partial.test(mixedRow) &&
        /\b4\s+(?:\w+\s+){0,3}calls?\b|\bcalls?\s*[:=]\s*4\b/i.test(mixedRow) &&
        /\b50\s+(?:\w+\s+){0,3}tokens?\b|\btokens?\s*[:=]\s*50\b/i.test(
          mixedRow,
        ),
      mixedRow,
    ],
    [
      "mixed subscription history counts 1 run with unknown coverage",
      unknownRuns(mixedRow, /\bcoverage\b/i, 1),
      mixedRow,
    ],
    [
      "mixed subscription history counts 2 runs without subscription token readings",
      unknownRuns(mixedRow, /\btokens?\b/i, 2),
      mixedRow,
    ],
    [
      "historical rows without coverage metadata show unknown subscription coverage",
      unknownMetric(legacyRow, /\b(?:subscription|coverage|covered)\b/i),
      legacyRow,
    ],
  ];
  assert.deepEqual(
    checks
      .filter(([, pass]) => !pass)
      .map(([label, , observed]) => `${label}; observed ${observed}`),
    [],
  );
});

test("report retains usable measurements without treating them as worker trial evidence", () => {
  const lean = run({
    model: "example/lean",
    tokens: 100,
    ms: 1000,
    cost: 0.01,
  });
  const workerHistory = [...runs(run()), ...runs(lean)];
  const verifierOnly = [
    ...runs(
      run({ role: "project-manager", model: "example/pm-steady", attempts: 0 }),
    ),
    ...runs({
      ...lean,
      role: "project-manager",
      model: "example/pm-lean",
      attempts: 0,
    }),
  ];
  const verifierReport = report(verifierOnly);
  const mixed = report([...workerHistory, ...verifierOnly]);
  const twoVerified = (row: Run) => [
    ...runs(row, 2),
    { ...row, verified: false, verdict: "failed" },
  ];
  const noCost = report([
    ...twoVerified(run()),
    ...twoVerified({ ...lean, cost: 0 }),
  ]);
  const missingToken = report([
    ...runs(lean, 2),
    { ...lean, tokens: 0, cost: 0.04, ms: 4000 },
  ]);
  const noCostRow = rowFor(noCost, "lean");
  const missingTokenRow = rowFor(missingToken, "lean");
  const noCostRates = noCostRow
    .split(";")
    .filter((clause) => /\bper[- ]verified\b/i.test(clause))
    .join("; ");
  const pmTrial = (text: string) =>
    trialOf("pm-steady").test(text) || trialOf("pm-lean").test(text);
  const checks: [string, boolean, string][] = [
    [
      "six verifier-only project-manager runs remain visible but produce no trial",
      Boolean(rowFor(verifierReport, "pm-steady", "project-manager")) &&
        Boolean(rowFor(verifierReport, "pm-lean", "project-manager")) &&
        !pmTrial(verifierReport),
      verifierReport,
    ],
    [
      "mixing the verifier-only runs into worker history preserves only the worker trial",
      trialOf("lean").test(mixed) &&
        !trialOf("steady").test(mixed) &&
        !pmTrial(mixed),
      mixed,
    ],
    [
      "missing cost is unknown and cannot support a trial in either direction",
      unknownMetric(noCostRow, /\bcost\b/i) &&
        !trialOf("lean").test(noCost) &&
        !trialOf("steady").test(noCost),
      noCost,
    ],
    [
      "missing cost preserves 300 measured tokens and 3 seconds elapsed",
      /\b300\s+(?:measured\s+)?tokens?\b/i.test(noCostRow) &&
        /\b3(?:\.0+)?\s*(?:s\b|sec)/i.test(noCostRow),
      noCostRow,
    ],
    [
      "missing cost preserves 1.5 seconds and 150 tokens per verified result",
      /\b1\.50*\s*(?:s\b|sec)/i.test(noCostRates) &&
        /\b150\s+(?:measured\s+)?tokens?\b/i.test(noCostRates),
      noCostRow,
    ],
    [
      "a missing token reading leaves a partial subtotal of 200 tokens",
      partialMetric(missingTokenRow, /\b200\s+(?:\w+\s+){0,2}tokens?\b/i),
      missingTokenRow,
    ],
    [
      "a missing token reading preserves the full $0.06 cost and 6 seconds elapsed",
      /\$0\.06\b/.test(missingTokenRow) &&
        !unknownMetric(missingTokenRow, /\bcost\b/i) &&
        /\b6(?:\.0+)?\s*(?:s\b|sec)/i.test(missingTokenRow),
      missingTokenRow,
    ],
  ];
  assert.deepEqual(
    checks
      .filter(([, pass]) => !pass)
      .map(([label, , observed]) => `${label}; observed ${observed}`),
    [],
  );
});
