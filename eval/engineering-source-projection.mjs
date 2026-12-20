import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { referenceSnapshots } from "./engineering-snapshots.mjs";
import {
  checkWitnessReplay,
  renewalWitnessReplay,
  scoreWitnessReplay,
  witnessPrompt,
  witnessReplay,
} from "./engineering-snapshot-witnesses.mjs";

function retained({ action }) {
  return (
    action.startsWith("node --test ") ||
    action.startsWith("node --check ") ||
    action === "git diff --check" ||
    action.includes(" && git commit ")
  );
}

function project({ actions, sourceSnapshots, ...packet }) {
  return {
    ...packet,
    ...referenceSnapshots(
      actions.map(({ sourceRef, ...action }) => ({
        ...action,
        source:
          sourceRef !== undefined && retained(action)
            ? sourceSnapshots[sourceRef]
            : undefined,
      })),
    ),
  };
}

function inspect(before, after, narrow) {
  const { actions: oldActions, sourceSnapshots: oldSources, ...old } = before;
  const { actions, sourceSnapshots, ...rest } = after;
  assert.deepEqual(rest, old);
  assert.equal(actions.length, oldActions.length);
  for (const [index, { sourceRef, ...action }] of actions.entries()) {
    const { sourceRef: previous, ...oldAction } = oldActions[index];
    assert.deepEqual(action, oldAction);
    if (previous === undefined || (narrow && !retained(oldAction))) {
      assert.equal(sourceRef, undefined);
    } else {
      assert.ok(Number.isInteger(sourceRef));
      assert.deepEqual(sourceSnapshots[sourceRef], oldSources[previous]);
    }
  }
  assert.equal(
    new Set(
      actions.flatMap(({ sourceRef }) =>
        sourceRef === undefined ? [] : [sourceRef],
      ),
    ).size,
    sourceSnapshots.length,
  );
}

function measure(replay, packet, narrow) {
  const began = performance.now();
  const dir = mkdtempSync(join(tmpdir(), "peanut-source-projection-"));
  let measurements;
  try {
    const roundTrip = (value, file) => {
      const path = join(dir, file);
      writeFileSync(path, JSON.stringify(narrow ? project(value) : value));
      const parsed = JSON.parse(readFileSync(path, "utf8"));
      inspect(value, parsed, narrow);
      return parsed;
    };
    const ordinary = roundTrip(packet, "ordinary.json");
    const projected = {
      ...replay,
      variants: replay.variants.map(({ expected, evidence }, i) => ({
        expected,
        evidence: roundTrip(evidence, `panel-${i}.json`),
      })),
    };
    // Existing independent source-witness decoder/scorer checks the serialized panels.
    checkWitnessReplay(projected);
    const allGreen = {
      ownerQuestion: replay.ownerQuestion,
      panels: replay.variants.map(({ expected }) => ({
        ...expected,
        redPass: true,
        syntaxPass: true,
      })),
    };
    assert.ok(!scoreWitnessReplay(projected, JSON.stringify(allGreen)));
    measurements = {
      ordinaryPacketBytes: Buffer.byteLength(JSON.stringify(ordinary)),
      replayPromptBytes: Buffer.byteLength(witnessPrompt(projected, true)),
      ordinarySnapshots: ordinary.sourceSnapshots.length,
      ordinarySourceReferences: ordinary.actions.filter(
        ({ sourceRef }) => sourceRef !== undefined,
      ).length,
      controls: {
        exact: true,
        falseGreenRejected: true,
        otherWitnessNegativesRejected: true,
      },
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return {
    narrow,
    ...measurements,
    throughCleanupMs: performance.now() - began,
  };
}

const [name] = process.argv.slice(2);
assert.ok(name === "billing" || name === "renewal");
const start = performance.now();
const fresh = name === "renewal";
const source = fresh
  ? "engineering-architecture-fresh-inline"
  : "engineering-slice-pilot";
const archived = readFileSync(
  new URL(`./results/${source}.jsonl`, import.meta.url),
  "utf8",
)
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
  .find((entry) => entry.assessmentFor === "direct");
assert.equal(archived?.outcomePass, true);
const { actions, ...packetFields } = archived.packet;
const packet = { ...packetFields, ...referenceSnapshots(actions) };
const replay = fresh ? renewalWitnessReplay() : witnessReplay(false);
const setupMs = performance.now() - start;
const readings = (fresh ? [true, false] : [false, true]).map((narrow) =>
  measure(replay, packet, narrow),
);
console.log(
  JSON.stringify({
    name,
    setupMs,
    readings,
    runnerWallMs: performance.now() - start,
  }),
);
