import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as assay from "./assay.mjs";
const result = assay.score(
  "dev",
  "1 direct reason\n2 local reason\n3 accept reason\n4 accept reason",
);
assert.deepEqual(
  result.slice(0, 4).map((x) => x.pass),
  [true, true, false, true],
);
for (const split of ["dev", "fresh"]) {
  const expected = assay.cases[split];
  const good = expected
    .map(([, actions], i) => `${i + 1}. ${actions[0]} evidence`)
    .join("\n");
  assert.ok(assay.score(split, good).every((x) => x.pass));
  assert.ok(!assay.score(split, good.replace("direct", "local"))[0].pass);
  assert.ok(!assay.score(split, good + "\n1 local second")[0].pass);
  assert.ok(assay.score(split, "").every((x) => !x.pass));
  const cwd = mkdtempSync(join(tmpdir(), "assay-"));
  try {
    const { broken, fixed, weak, red, base } = assay.task(split);
    const put = (file, text) => writeFileSync(join(cwd, file), text);
    put("lib.mjs", broken);
    put("check.test.mjs", base + red);
    assert.ok(assay.grade(cwd, split, "test-writer").pass);
    put("check.test.mjs", base + 'test("bad",()=>assert.fail());');
    assert.ok(!assay.grade(cwd, split, "test-writer").pass);
    put("check.test.mjs", base + red);
    put("lib.mjs", weak);
    assert.ok(!assay.grade(cwd, split, "implementer").pass);
    put("lib.mjs", fixed);
    assert.ok(assay.grade(cwd, split, "implementer").pass);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
console.log(
  "Controls accepted: both good fixes and reds; rejected: unnecessary delegation, proxy approval, missing/duplicate verdicts, unconditional failure and incomplete fixes.",
);
