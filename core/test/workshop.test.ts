import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parse } from "yaml";
import { runWorkshop } from "../src/workshop.ts";

function project(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), "workshop-test-"));
  t.after(() => rmSync(base, { force: true, recursive: true }));
  const cwd = join(base, "project");
  mkdirSync(cwd);
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  };
  return { base, cwd, put };
}

const root = `apiVersion: teml.org/v-beta-001
metadata: { name: Lantern repairs }
include: [parts/repairs.yaml]
`;
const part = `slices:
  - RecordRepair:
      events:
        - RepairRecorded: { ticket: s }
`;

test("workshop checks a split root, reports example gaps, and makes no readiness claims", async (t) => {
  const { cwd, put } = project(t);
  put("work/root.yaml", root);
  put("work/parts/repairs.yaml", part);
  const report = await runWorkshop(cwd, {
    action: "check",
    root: "work/root.yaml",
  });
  assert.equal(report.isError, false, report.text);
  assert.match(report.text, /\(compliant\): 0 errors, 0 warnings/);
  assert.match(report.text, /without scenarios: RecordRepair/);
  assert.match(report.text, /not.*information completeness.*approval/i);
  assert.equal(readFileSync(join(cwd, "work/root.yaml"), "utf8"), root);
  assert.equal(
    readFileSync(join(cwd, "work/parts/repairs.yaml"), "utf8"),
    part,
  );
  put(
    "work/parts/repairs.yaml",
    part.replace("ticket: s", "ticket: UnknownType"),
  );
  const invalid = await runWorkshop(cwd, {
    action: "check",
    root: "work/root.yaml",
  });
  assert.equal(invalid.isError, true);
  assert.match(invalid.text, /parts\/repairs\.yaml.*E4/);
});

test("a renderable sketch is distinguished from a compliant model", async (t) => {
  const { cwd, put } = project(t);
  put("draft.yaml", "slices:\n  - ReportLamp:\n      events: [LampReported]\n");
  const report = await runWorkshop(cwd, {
    action: "check",
    root: "draft.yaml",
  });
  assert.equal(report.isError, false, report.text);
  assert.match(report.text, /\(sketch\)/);
  assert.match(report.text, /not.*information completeness.*approval/i);
  put("broken.yaml", "slices: [\n");
  const broken = await runWorkshop(cwd, {
    action: "check",
    root: "broken.yaml",
  });
  assert.equal(broken.isError, true);
  assert.match(broken.text, /broken\.yaml.*error/i);
});

test("workshop renders a private local SVG and compares changes within included parts", async (t) => {
  const { cwd, put } = project(t);
  for (const edition of ["old", "new"]) {
    put(`${edition}/root.yaml`, root);
    put(
      `${edition}/parts/repairs.yaml`,
      edition === "old" ? part : part.replace("ticket: s", "ticket: s, bay: s"),
    );
  }
  const render = await runWorkshop(cwd, {
    action: "render",
    root: "new/root.yaml",
  });
  assert.equal(render.isError, false, render.text);
  const path = /^Local SVG: (.*\.svg)$/m.exec(render.text)?.[1];
  assert.ok(path);
  t.after(() => rmSync(dirname(path), { recursive: true, force: true }));
  assert.match(
    readFileSync(path, "utf8"),
    /<svg[\s\S]*RepairRecorded|<svg[\s\S]*Repair Recorded/,
  );
  const diff = await runWorkshop(cwd, {
    action: "diff",
    before: "old/root.yaml",
    root: "new/root.yaml",
  });
  assert.equal(diff.isError, false, diff.text);
  assert.match(diff.text, /parts\/repairs\.yaml/);
  assert.match(diff.text, /^\+.*bay: s/m);
  for (const result of [render, diff])
    assert.doesNotMatch(result.text, /tools\.teml\.org|#m=/);
});

test("workshop refuses escaping paths, symlinked parts and unsupported actions", async (t) => {
  const { base, cwd, put } = project(t);
  put("../outside.yaml", "# private-outside-model\n");
  put("root.yaml", root);
  mkdirSync(join(cwd, "parts"));
  symlinkSync(join(base, "outside.yaml"), join(cwd, "parts/repairs.yaml"));
  for (const input of [
    { action: "check", root: "../outside.yaml" },
    { action: "render", root: join(base, "outside.yaml") },
    { action: "check", root: "root.yaml" },
    { action: "diff", root: "root.yaml", before: "../outside.yaml" },
    { action: "approve", root: "root.yaml" },
    { action: "render", root: "root.yaml", output: "../outside.yaml" },
  ]) {
    const result = await runWorkshop(cwd, input);
    assert.equal(result.isError, true, result.text);
    assert.doesNotMatch(result.text, /private-outside-model/);
  }
  put("escape.yaml", "include: [../outside.yaml]\n");
  const result = await runWorkshop(cwd, {
    action: "check",
    root: "escape.yaml",
  });
  assert.equal(result.isError, true);
  assert.doesNotMatch(result.text, /private-outside-model/);
  assert.equal(
    readFileSync(join(base, "outside.yaml"), "utf8"),
    "# private-outside-model\n",
  );
});

test("a model file moved outside the project during read authorization is refused", async (t) => {
  const { base, cwd, put } = project(t);
  put("parts/repairs.yaml", part);
  put("../private/repairs.yaml", "# outside sentinel\n");
  const result = await runWorkshop(
    cwd,
    { action: "check", root: "parts/repairs.yaml" },
    {
      authorizeRead: async (path) => {
        assert.equal(path, "parts/repairs.yaml");
        renameSync(join(cwd, "parts"), join(cwd, "original"));
        symlinkSync(join(base, "private"), join(cwd, "parts"), "dir");
      },
    },
  );
  assert.equal(result.isError, true, result.text);
  assert.doesNotMatch(result.text, /outside sentinel/);
});

test(
  "verified reads pin directory components before opening a model for data",
  { skip: process.platform !== "linux" },
  async (t) => {
    const { cwd, put } = project(t);
    put("parts/repairs.yaml", part);
    const target = join(cwd, "parts/repairs.yaml");
    const opened: string[] = [];
    const nativeOpen = fs.open;
    let moved = false;
    t.mock.method(
      fs,
      "open",
      async (...args: Parameters<typeof nativeOpen>) => {
        const [path] = args;
        assert.equal(typeof path, "string");
        if (typeof path !== "string") throw Error("expected a path");
        opened.push(path);
        if (
          !moved &&
          (path === target ||
            /^\/proc\/self\/fd\/\d+\/repairs\.yaml$/.test(path))
        ) {
          moved = true;
          renameSync(join(cwd, "parts"), join(cwd, "renamed"));
          symlinkSync("renamed", join(cwd, "parts"), "dir");
        }
        return nativeOpen(...args);
      },
    );
    const result = await runWorkshop(
      cwd,
      { action: "check", root: "parts/repairs.yaml" },
      { canonicalDirectory: true },
    );
    assert.equal(moved, true);
    assert.equal(result.isError, true, result.text);
    assert.match(result.text, /Model location changed while opening/);
    assert.equal(opened[0], "/");
    assert.ok(
      opened.slice(1).every((path) => /^\/proc\/self\/fd\/\d+\//.test(path)),
      opened.join("\n"),
    );
  },
);

test("diff reports an incomplete comparison when it cannot resolve a root's include list", async (t) => {
  const { cwd, put } = project(t);
  put("before.yaml", root);
  put("parts/repairs.yaml", part);
  for (const broken of [
    "include: [\n",
    "include: { name: parts/repairs.yaml }\n",
    "include: [true]\n",
  ]) {
    put("after.yaml", broken);
    const diff = await runWorkshop(cwd, {
      action: "diff",
      before: "before.yaml",
      root: "after.yaml",
    });
    assert.equal(diff.isError, true, diff.text);
    assert.match(diff.text, /comparison incomplete.*after\.yaml/i);
  }
});

test("a truncated diff of included parts reports failure with partial evidence", async (t) => {
  const { cwd, put } = project(t);
  put("before/root.yaml", root);
  put("after/root.yaml", root);
  put("before/parts/repairs.yaml", part);
  put("after/parts/repairs.yaml", `${part}# ${"changed ".repeat(1500)}\n`);
  const diff = await runWorkshop(cwd, {
    action: "diff",
    before: "before/root.yaml",
    root: "after/root.yaml",
  });
  assert.match(diff.text, /parts\/repairs\.yaml/);
  assert.match(diff.text, /Comparison truncated/);
  assert.equal(diff.isError, true);
});

test("original examples are available without a project model", async (t) => {
  const { cwd, put } = project(t);
  const guide = await runWorkshop(cwd, { action: "guide" });
  const example = await runWorkshop(cwd, { action: "example" });
  assert.equal(guide.isError, false);
  assert.match(guide.text, /product discovery/i);
  assert.equal(example.isError, false);
  assert.match(example.text, /```[\s\S]*\[[^\]]+\][\s\S]*```/);
  const yaml = /```yaml\n([\s\S]+?)\n```/.exec(example.text)?.[1];
  assert.ok(yaml);
  put("example.yaml", yaml);
  const checked = await runWorkshop(cwd, {
    action: "check",
    root: "example.yaml",
  });
  assert.equal(checked.isError, false, checked.text);
  assert.match(checked.text, /\(compliant\): 0 errors, 0 warnings/);
});

test("worked pickup example distinguishes a pending notice from a failed repair or an already sent notice", async (t) => {
  const { cwd } = project(t);
  const example = await runWorkshop(cwd, { action: "example" });
  const yaml = /```yaml\n([\s\S]+?)\n```/.exec(example.text)?.[1];
  assert.ok(yaml);
  type Fact = Record<string, Record<string, unknown>>;
  type Spec = { given: Fact[]; then: Fact[]; when?: Fact };
  type Slice = { specs: Spec[]; events?: Fact[]; command?: Fact };
  const { slices }: { slices: Record<string, Slice>[] } = parse(yaml);
  const slice = (name: string) => {
    const element = slices.find((entry) => Object.hasOwn(entry, name))?.[name];
    assert.ok(element, name);
    return element;
  };
  const bench = slice("RecordBenchReading");
  const pending = slice("FindPendingNotices");
  const notify = slice("SendPickupNotice");
  assert.ok(
    bench.events?.every((fact) => !Object.hasOwn(fact, "PickupNoticeRecorded")),
  );
  assert.equal(Object.hasOwn(pending, "command"), false);
  const given = (entry: Spec, event: string) =>
    entry.given.some((fact) => Object.hasOwn(fact, event));
  const issuing = notify.specs.find(
    (entry) =>
      given(entry, "LampCleared") &&
      !given(entry, "PickupNoticeRecorded") &&
      entry.then.length > 0,
  );
  assert.ok(issuing);
  const repair = issuing.given.find(
    (fact) => fact.RepairRecorded,
  )?.RepairRecorded;
  assert.ok(repair);
  assert.deepEqual(issuing.then, [
    { SendPickupNotice: { Tag: repair.Tag, Address: repair.Address } },
  ]);
  assert.ok(
    pending.specs.some(
      (entry) =>
        given(entry, "PickupNoticeRecorded") &&
        entry.then[0]?.PendingNotices?.Pending === false,
    ),
  );
  assert.ok(
    notify.specs.some(
      (entry) => given(entry, "LampFailed") && entry.then.length === 0,
    ),
  );
  assert.ok(
    notify.specs.some(
      (entry) =>
        given(entry, "PickupNoticeRecorded") && entry.then.length === 0,
    ),
  );
  for (const { specs } of [pending, notify]) {
    assert.ok(specs.every((entry) => !Object.hasOwn(entry, "when")));
  }
});
