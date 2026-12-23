import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";
import { run } from "../src/session.ts";

const review = {
  role: "reviewer",
  purpose: "Correct export",
  decision: "Review the local patch",
  limits: "Inspect the whole pinned diff; no publication",
  objective: "Find correctness issues",
  boundary: "Pinned Git objects",
  result: "Findings and gaps",
};

const exact = { ...review, wholePatch: true };

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "peanut-patch-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgSign=false",
        ...args,
      ],
      { cwd: dir, encoding: "utf8" },
    ).trim();
  git("init", "-qb", "main");
  const write = (value: string | Buffer, cwd = dir) =>
    writeFileSync(join(cwd, "file"), value);
  const commit = (value: string) => {
    write(`${value}\n`);
    git("add", "file");
    git("commit", "-qm", value);
    return git("rev-parse", "HEAD");
  };
  const base = commit("initial");
  const model = {
    provider: "fixture",
    id: "model",
    contextWindow: 64000,
    maxTokens: 8192,
    reasoning: true,
  };
  const prompts: string[] = [];
  const hooks = { onReview() {}, reject: false };
  function session(cwd = dir, isProjectTrusted = () => true) {
    const ctx = {
      cwd,
      model,
      modelRegistry: { getAvailable: () => [model] },
      isProjectTrusted,
    } as unknown as ExtensionContext;
    type Execute = (
      id: string,
      params: object,
      signal: AbortSignal | undefined,
      update: undefined,
      context: ExtensionContext,
    ) => Promise<{
      content: { text: string }[];
      details: { status: string; summary: string };
    }>;
    const tools = new Map<string, Execute>();
    register(
      {
        on() {},
        registerTool({ name, execute }: { name: string; execute: Execute }) {
          tools.set(name, execute);
        },
        registerCommand() {},
      } as unknown as ExtensionAPI,
      dir,
      (ctx, s, role, verifier, brief, signal, interactive, _spawn, measure) =>
        run(
          ctx,
          s,
          role,
          verifier,
          brief,
          signal,
          interactive,
          async ({ prompt }) => {
            prompts.push(prompt);
            const verifying = prompt.includes("Judge only these conditions");
            if (!verifying) hooks.onReview();
            const verdicts = [...prompt.matchAll(/^(\d+)\. /gm)].map(
              ([, n]) =>
                `${n} ${hooks.reject && n === "1" ? "FAIL" : "PASS"} fixture:1 reviewed`,
            );
            return {
              status: "done",
              summary: verifying ? verdicts.join("\n") : "reviewed",
              tokens: 1,
              cost: 1,
            };
          },
          measure,
        ),
    );
    return (input: object = review, signal?: AbortSignal) =>
      tools.get("dispatch")!("id", input, signal, undefined, ctx);
  }
  return { dir, git, commit, write, base, session, prompts, hooks };
}

test("exact staged review pins the linked worktree index without delivery state", async (t) => {
  const r = fixture(t);
  const linked = join(r.dir, "linked");
  r.git("worktree", "add", "-q", "--detach", linked, r.base);
  r.write(`${"a".repeat(13000)}STAGED_END\n`, linked);
  r.git("-C", linked, "add", "file");
  const tree = r.git("-C", linked, "write-tree");
  r.write("WORKTREE_ONLY\n", linked);
  const result = await r.session(linked)({ ...exact, patch: "staged" });
  assert.equal(result.details.status, "done", result.details.summary);
  assert.match(result.content[0].text, new RegExp(`${tree}.*not approval`));
  assert.equal(r.prompts.length, 2);
  for (const prompt of r.prompts) {
    assert.ok(
      prompt.includes("STAGED_END") &&
        prompt.includes(tree) &&
        prompt.includes(r.base),
    );
    assert.doesNotMatch(prompt, /WORKTREE_ONLY/);
  }
});

test("standalone patch review and its verifier assess the public path and adopted project rules", async (t) => {
  const r = fixture(t);
  r.write("changed\n");
  r.git("add", "file");
  const result = await r.session()({ ...exact, patch: "staged" });
  assert.equal(result.details.status, "done", result.details.summary);
  assert.equal(r.prompts.length, 2);
  assert.match(r.prompts[0], /AGENTS\.md[\s\S]*ARCHITECTURE\.md/);
  assert.match(r.prompts[0], /trace the public path/i);
  assert.match(
    r.prompts[1],
    /^\d+\. The review assesses .*public path.*adopted project/m,
  );
});

test("exact HEAD review uses an explicit base for a multi-commit change and ignores a dirty index", async (t) => {
  const r = fixture(t);
  r.commit("intermediate");
  const head = r.commit("committed");
  r.write("LATER_INDEX\n");
  r.git("add", "file");
  const dispatch = r.session();
  assert.equal(
    (await dispatch({ ...exact, patch: "head" })).details.status,
    "refused",
  );
  assert.equal(r.prompts.length, 0);
  const outcome = await dispatch({
    ...exact,
    patch: "head",
    patchBase: r.base,
  });
  assert.equal(outcome.details.status, "done", outcome.details.summary);
  assert.ok(outcome.content[0].text.includes(head));
  assert.equal(r.prompts.length, 2);
  for (const prompt of r.prompts) {
    assert.ok(prompt.includes("-initial") && prompt.includes("+committed"));
    assert.doesNotMatch(prompt, /LATER_INDEX/);
  }
  assert.match((await dispatch()).content[0].text, /Files only/);
});

test("exact review refuses missing context, untrusted projects and inapplicable arguments", async (t) => {
  const r = fixture(t);
  const {
    purpose: _purpose,
    decision: _decision,
    limits: _limits,
    ...task
  } = review;
  const request = { ...exact, patch: "staged" };
  for (const [trusted, input] of [
    [true, { ...task, patch: "staged", wholePatch: true }],
    [true, { ...review, patch: "staged", limits: "Only review file X" }],
    [true, { ...request, role: "investigator" }],
    [false, request],
    [true, { ...request, patchBase: r.base }],
    [true, { ...review, patchBase: r.base }],
  ] as const) {
    assert.equal(
      (await r.session(r.dir, () => trusted)(input)).details.status,
      "refused",
    );
  }
  assert.equal(r.prompts.length, 0);
});

test("empty staged patch never falls back to working files", async (t) => {
  const r = fixture(t);
  r.write("WORKTREE_ONLY\n");
  const result = await r.session()({ ...exact, patch: "staged" });
  assert.equal(result.details.status, "blocked");
  assert.match(result.details.summary, /No staged change/);
  assert.equal(r.prompts.length, 0);
});

for (const changed of [
  "index",
  "HEAD",
  "trust",
  "abort",
  "verification",
] as const) {
  test(`exact review returns no current patch result after ${changed} changes`, async (t) => {
    const r = fixture(t);
    const controller = new AbortController();
    let trusted = true;
    r.write("PINNED\n");
    r.git("add", "file");
    r.hooks.onReview = () => {
      if (changed === "index") {
        r.write("REPLACED\n");
        r.git("add", "file");
      } else if (changed === "HEAD") r.commit("REPLACED");
      else if (changed === "trust") trusted = false;
      else if (changed === "abort") controller.abort();
      else r.hooks.reject = true;
    };
    const outcome = await r.session(r.dir, () => trusted)(
      { ...exact, patch: "staged" },
      controller.signal,
    );
    assert.notEqual(outcome.details.status, "done", outcome.details.summary);
    assert.doesNotMatch(outcome.content[0].text, /Review input:/);
    assert.ok(r.prompts.length > 0);
    for (const prompt of r.prompts) {
      if (prompt.includes("Judge only these conditions")) {
        const facts = JSON.parse(prompt.slice(prompt.lastIndexOf("\n") + 1));
        assert.match(facts.diff, /\+PINNED/);
        assert.doesNotMatch(facts.diff, /REPLACED/);
      } else assert.match(prompt, /\+PINNED/);
    }
  });
}

test("exact review preserves binary diffs and fails closed if the diff cannot be represented", async (t) => {
  const r = fixture(t);
  const dispatch = r.session();
  const staged = { ...exact, patch: "staged" };
  r.write(Buffer.from([0, 1, 2, 3]));
  r.git("add", "file");
  assert.equal((await dispatch(staged)).details.status, "done");
  assert.equal(r.prompts.length, 2);
  for (const prompt of r.prompts) assert.match(prompt, /GIT binary patch/);
  r.prompts.length = 0;
  for (const data of [Buffer.from([0xff, 0x0a]), "a".repeat(1024 * 1024)]) {
    r.write(data);
    r.git("add", "file");
    assert.equal((await dispatch(staged)).details.status, "blocked");
    assert.equal(r.prompts.length, 0);
  }
});
