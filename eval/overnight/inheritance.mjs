// Supplemental counterexample from independent review. Not part of the frozen score.
// Only run on inspected, trusted synthetic artifacts: these are executable snippets.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { task } from "./assay.mjs";

async function restoresAbsence(text) {
  const { apply } = await import(
    `data:text/javascript,${encodeURIComponent(text)}`
  );
  const original = Object.freeze({});
  const draft = Object.freeze({ constructor: 1, untouched: 2 });
  const result = apply(original, draft, "constructor");
  return !Object.hasOwn(result, "constructor") && result.untouched === 2;
}
assert(await restoresAbsence(task("dev").fixed));
assert(!(await restoresAbsence(task("dev").weak)));
for (const name of ["baseline", "workers"]) {
  const records = readFileSync(
    new URL(`./results/${name}.jsonl`, import.meta.url),
    "utf8",
  );
  for (const row of records
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s))) {
    if (row.split !== "dev" || row.role !== "implementer") continue;
    for (const [i, call] of row.calls.entries()) {
      if (call.name !== row.role) continue;
      console.log(
        row.arm,
        row.variant,
        i + 1,
        (await restoresAbsence(call.artifact)) ? "pass" : "FAIL",
      );
    }
  }
}
