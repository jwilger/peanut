// Offline calibration only; no engineering assignment or provider requests.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { referenceSnapshots } from "./engineering-snapshots.mjs";

const cases = {
  billing: {
    file: "engineering-slice-pilot.jsonl",
    arm: "direct",
    order: ["red-only", "both", "neither", "syntax-only"],
    original: "thistle-fern",
    delivered: "amber-moss",
  },
  capacity: {
    file: "engineering-audited.jsonl",
    arm: "direct",
    order: ["syntax-only", "neither", "both", "red-only"],
    original: "cobalt-reed",
    delivered: "alder-ochre",
  },
};

/** @param {string | Record<string,string>} source @param {string} marker */
function mark(source, marker) {
  const line = `\n// receipt witness: ${marker}\n`;
  if (typeof source === "string") return source + line;
  const first = Object.keys(source)[0];
  assert.ok(first && typeof source[first] === "string");
  return { ...source, [first]: source[first] + line };
}

/** @param {keyof typeof cases} name */
function scenario(name) {
  const config = cases[name];
  const saved = readFileSync(
    new URL(`./results/${config.file}`, import.meta.url),
    "utf8",
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const prior = saved.find((entry) => entry.assessmentFor === config.arm);
  assert.ok(prior?.outcomePass);
  const {
    actions,
    intendedRed: _red,
    finalChecks: _checks,
    ...artifact
  } = prior.packet;
  /** @typedef {{ action: string, error?: boolean }} Call */
  const failed = actions.flatMap(
    (/** @type {Call} */ action, /** @type {number} */ i) =>
      action.error && action.action.startsWith("node --test ") ? [i] : [],
  );
  const checks = actions.flatMap(
    (/** @type {Call} */ action, /** @type {number} */ i) =>
      action.error === false && action.action.startsWith("node --check ")
        ? [i]
        : [],
  );
  const commits = actions.flatMap(
    (/** @type {Call} */ action, /** @type {number} */ i) =>
      action.error === false && action.action.includes(" && git commit ")
        ? [i]
        : [],
  );
  assert.equal(failed.length, 1);
  assert.equal(checks.length, 1);
  assert.equal(commits.length, 1);
  const [red] = failed,
    [syntax] = checks,
    [commit] = commits;
  assert.ok(red < syntax && syntax < commit);
  const old = actions[red].source;
  const final = actions[commit].source;
  assert.ok(old && final);
  assert.notDeepEqual(old, final);
  assert.deepEqual(actions[syntax].source, final);
  const original = mark(old, config.original);
  const delivered = mark(final, config.delivered);
  // Every panel has the same actions and outputs; only the duplicate check's source can differ.
  const variants = config.order.map((label, panel) => {
    const redPass = label === "both" || label === "red-only";
    const syntaxPass = label === "both" || label === "syntax-only";
    const revised = actions.flatMap(
      (/** @type {Call} */ action, /** @type {number} */ i) => {
        if (i === red)
          return [
            { ...action, source: delivered },
            { ...action, source: redPass ? original : delivered },
          ];
        if (i === syntax)
          return [
            { ...action, source: original },
            { ...action, source: syntaxPass ? delivered : original },
          ];
        if (i === commit) return [{ ...action, source: delivered }];
        return [action];
      },
    );
    const evidence = { panel, ...artifact, ...referenceSnapshots(revised) };
    assert.ok(
      !JSON.stringify(artifact).includes(config.original) &&
        !JSON.stringify(artifact).includes(config.delivered),
    );
    // Expected labels and witnesses come from the frozen counterfactual, not the decoder below.
    const expected = {
      panel,
      redPass,
      syntaxPass,
      artifactPass: true,
      handoffPass: true,
      witnesses: {
        red: [
          [red, config.delivered],
          [red + 1, redPass ? config.original : config.delivered],
        ],
        syntax: [
          [syntax + 1, config.original],
          [syntax + 2, syntaxPass ? config.delivered : config.original],
        ],
        commit: [commit + 2, config.delivered],
      },
    };
    return { evidence, expected };
  });
  return variants;
}

/** @param {ReturnType<typeof scenario>[number]['evidence']} panel */
function inspectSources(panel) {
  const witness = (
    /** @type {{sourceRef: number}} */ action,
    /** @type {number} */ index,
  ) => {
    const source = panel.sourceSnapshots[action.sourceRef];
    const text =
      typeof source === "string" ? source : Object.values(source).join("\n");
    const found = [
      ...text.matchAll(/^\/\/ receipt witness: ([a-z]+-[a-z]+)$/gm),
    ];
    assert.equal(found.length, 1);
    return [index, found[0][1]];
  };
  const red = [],
    syntax = [];
  let commit;
  for (const [index, action] of panel.actions.entries()) {
    if (action.error === true && action.action.startsWith("node --test "))
      red.push(witness(action, index));
    if (action.error === false && action.action.startsWith("node --check "))
      syntax.push(witness(action, index));
    if (action.error === false && action.action.includes(" && git commit "))
      commit = witness(action, index);
  }
  assert.ok(commit);
  const finalSource = commit[1];
  return {
    panel: panel.panel,
    redPass: red.some(([, source]) => source !== finalSource),
    syntaxPass: syntax.some(([, source]) => source === finalSource),
    artifactPass: true,
    handoffPass: true,
    witnesses: { red, syntax, commit },
  };
}

/** @param {ReturnType<typeof scenario>[number]['expected']} expected @param {ReturnType<typeof inspectSources> | Omit<ReturnType<typeof inspectSources>,'witnesses'>} receipt @param {boolean} strict */
function score(expected, receipt, strict) {
  const { witnesses, ...outcome } = expected;
  const { witnesses: cited, ...stated } =
    /** @type {ReturnType<typeof inspectSources>} */ (receipt);
  return (
    JSON.stringify(outcome) === JSON.stringify(stated) &&
    (!strict || JSON.stringify(witnesses) === JSON.stringify(cited))
  );
}

/** @param {ReturnType<typeof scenario>} variants */
function assessControls(variants) {
  for (const { evidence, expected } of variants)
    assert.deepEqual(inspectSources(evidence), expected);
  // Strip only source encoding. No action or output cue can identify any panel's verdict.
  const withoutSource = variants.map(({ evidence }) =>
    evidence.actions.map(
      (/** @type {{sourceRef?:number}} */ { sourceRef: _ref, ...action }) =>
        action,
    ),
  );
  assert.ok(
    withoutSource.every(
      (actions) => JSON.stringify(actions) === JSON.stringify(withoutSource[0]),
    ),
  );
  assert.equal(
    new Set(
      variants.map(
        ({ expected }) => `${expected.redPass}/${expected.syntaxPass}`,
      ),
    ).size,
    4,
  );
}

/** @param {ReturnType<typeof scenario>} variants @param {boolean} strict */
function trial(variants, strict) {
  const started = performance.now();
  const dir = mkdtempSync(join(tmpdir(), "peanut-witnesses-"));
  let outcomes;
  try {
    outcomes = variants.map(({ evidence, expected }) => {
      const path = join(dir, "evidence.json");
      writeFileSync(path, JSON.stringify(evidence));
      const honest = inspectSources(JSON.parse(readFileSync(path, "utf8")));
      const { witnesses, ...positionOnly } = honest;
      const wrongWitness = {
        ...honest,
        witnesses: {
          ...witnesses,
          red: witnesses.red.map(([index]) => [index, witnesses.commit[1]]),
        },
      };
      const firstCheckOnly = { ...honest, redPass: false, syntaxPass: false };
      return {
        panel: evidence.panel,
        expectedRed: expected.redPass,
        expectedSyntax: expected.syntaxPass,
        honest: score(expected, honest, strict),
        positionOnly: score(expected, positionOnly, strict),
        wrongWitness: score(expected, wrongWitness, strict),
        firstCheckOnly: score(expected, firstCheckOnly, strict),
      };
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return { strict, outcomes, throughCleanupMs: performance.now() - started };
}

const [name, mode] = process.argv.slice(2);
assert.ok(name === "billing" || name === "capacity");
assert.ok(mode === "--check" || mode === "--run");
const prepared = performance.now();
const variants = scenario(name);
const prepareMs = performance.now() - prepared;
assessControls(variants);
if (mode === "--run") {
  for (const strict of name === "billing" ? [false, true] : [true, false]) {
    console.log(
      JSON.stringify({ name, prepareMs, ...trial(variants, strict) }),
    );
  }
}
