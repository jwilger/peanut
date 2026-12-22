import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  createAssistantMessageEventStream,
  type AssistantMessage,
} from "@earendil-works/pi-ai";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type ExtensionAPI,
  type ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";
import { run } from "../src/session.ts";

const agreement = {
  purpose: "Fix export",
  decision: "Deliver the reviewed correction",
  limits: "Only this assignment and authorized targets",
};
const done = { ...agreement, summary: "Verified correction" };
const local = { id: "export", ...agreement, scope: "local" };
const merge = { ...local, scope: "merge", target: "main" };

function repo(t: TestContext, remote = true) {
  const dir = mkdtempSync(join(tmpdir(), "peanut-flow-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, "project");
  mkdirSync(cwd);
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
      { cwd, encoding: "utf8" },
    ).trim();
  git("init", "-qb", "main");
  mkdirSync(join(cwd, ".pi"));
  writeFileSync(
    join(dir, "observe.cjs"),
    `
    const fs = require('node:fs');
    if (fs.existsSync('../pause')) {
      fs.renameSync('../pause','../observing');
      while (fs.existsSync('../observing')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);
    }
    process.stdout.write(JSON.stringify(require('./facts.json')));
  `,
  );
  const config = (test = "true") =>
    writeFileSync(
      join(cwd, ".pi", "peanut.json"),
      JSON.stringify({
        checks: {
          test,
          static: "true",
        },
        deliveryObserver: remote ? "node ../observe.cjs" : undefined,
      }),
    );
  config();
  const commit = (value: string, message = "Same message") => {
    writeFileSync(join(cwd, "file"), value);
    git("add", ".");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  const base = commit("initial");
  const facts = (
    items: object[],
    policy = "current branches required",
    complete = true,
  ) =>
    writeFileSync(
      join(dir, "facts.json"),
      JSON.stringify({ complete, policy, items }),
    );
  facts([]);
  const pr = (source: string) => ({
    id: "export",
    owner: "assignment",
    opened: 1,
    base,
    source,
    target: "main",
    state: "open",
    status: "approved, mergeable",
    checked: source,
  });
  const prompts: string[] = [];
  const hooks: {
    onReview: () => void;
    verdict?: string;
    confirm?: (message: string, choices: string[]) => string | undefined;
  } = { onReview: () => {} };
  function session(root = cwd, isProjectTrusted = () => true, mode = "tui") {
    const model = {
      provider: "fixture",
      id: "model",
      contextWindow: 64000,
      maxTokens: 8192,
      reasoning: true,
    };
    const ctx = {
      cwd: root,
      mode,
      model,
      isProjectTrusted,
      isIdle: () => true,
      hasUI: true,
      modelRegistry: { getAvailable: () => [model] },
      ui: {
        setStatus() {},
        notify(message: string) {
          notices.push(message);
        },
        select: async (message: string, choices: string[]) =>
          hooks.confirm?.(message, choices),
      },
    } as unknown as ExtensionCommandContext;
    type Handler = (event: unknown, ctx: ExtensionCommandContext) => unknown;
    type Tool = (
      id: string,
      input: object,
      signal: undefined,
      update: undefined,
      ctx: ExtensionCommandContext,
    ) => Promise<{
      details: { status: string; summary: string };
      content: { text: string }[];
    }>;
    const notices: string[] = [];
    const events = new Map<string, Handler>(),
      commands = new Map<string, Handler>(),
      tools = new Map<string, Tool>();
    register(
      {
        on: (name: string, h: Handler) => events.set(name, h),
        registerTool: ({ name, execute }: { name: string; execute: Tool }) =>
          tools.set(name, execute),
        registerCommand: (name: string, { handler }: { handler: Handler }) =>
          commands.set(name, handler),
        getActiveTools: () => [],
        setActiveTools() {},
        setModel: async () => true,
        setThinkingLevel() {},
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
            hooks.onReview();
            return {
              status: "done",
              summary: prompt.includes("Judge only these conditions")
                ? (hooks.verdict ??
                  "1 PASS fixture:1 verified\n2 PASS fixture:1 reviewed" +
                    (prompt.includes("Every blocker cites")
                      ? "\n3 PASS fixture:1 scope"
                      : ""))
                : "reviewed",
              tokens: 1,
              cost: 1,
            };
          },
          measure,
        ),
    );
    const call = (name: string, input: object = {}) =>
      tools.get(name)!("id", input, undefined, undefined, ctx);
    const resume = async () => {
      const event = {
        messages: [
          {
            role: "user",
            content: "Continue independent safe work",
            timestamp: 1,
          },
        ],
      };
      return JSON.stringify(
        (await events.get("context")?.(event, ctx)) ?? event,
      );
    };
    const enter = () =>
      call("switch_role", { role: "project-manager", reason: "Deliver" });
    const edit = () =>
      events.get("tool_call")!({ toolName: "edit", input: {} }, ctx);
    const command = async (name: string, args = "") => {
      await commands.get(name)?.(args, ctx);
      return notices.at(-1) ?? "No command response";
    };
    return { call, command, enter, edit, resume };
  }
  return {
    dir,
    cwd,
    base,
    config,
    git,
    commit,
    facts,
    pr,
    session,
    prompts,
    hooks,
  };
}

const review = {
  ...agreement,
  role: "reviewer",
  objective: "Inspect export correction",
  boundary: "file",
  result: "Findings and gaps",
};

function localObserver(r: ReturnType<typeof repo>, command: string) {
  writeFileSync(
    join(r.dir, "peanut-delivery-observers.json"),
    JSON.stringify({ [realpathSync(r.cwd)]: command }),
  );
}

const release = { ...merge, scope: "release", publication: "export@1.0.0" };

for (const observer of ["local", "tracked", "both"]) {
  test(`release delivery from the primary checkout (observer: ${observer})`, async (t) => {
    const r = repo(t, observer !== "local"),
      a = r.session();
    if (observer !== "tracked") {
      localObserver(r, "node ../local.cjs");
      writeFileSync(
        join(r.dir, "local.cjs"),
        "process.stdout.write(JSON.stringify(require('./facts.json')))",
      );
    }
    if (observer === "both")
      writeFileSync(join(r.dir, "observe.cjs"), "process.exit(1)");
    r.git("switch", "-qc", "source");
    r.commit("first");
    const source = r.commit("fixed");
    const pr = r.pr(source);
    r.facts([pr], "fixture remote release policy");
    await a.enter();
    assert.match(await a.resume(), /fixture remote release policy/);
    const selected = await a.call("delivery", release);
    assert.equal(selected.details.status, "done", selected.details.summary);
    const reviewed = await a.call("dispatch", { ...review, patch: "head" });
    assert.equal(reviewed.details.status, "done", reviewed.details.summary);
    r.git("switch", "-q", "main");
    r.git("merge", "-q", "--squash", "source");
    const result = r.commit(
      "fixed",
      "chore: release 1.0.0\n\nShip the corrected export.",
    );
    assert.notEqual(result, source);
    r.facts([
      {
        ...pr,
        state: "merged",
        before: r.base,
        result,
        checked: result,
        publication: release.publication,
        accepted: result,
      },
    ]);
    const b = r.session();
    await b.enter();
    const reconciled = await b.call("delivery", { id: release.id });
    assert.equal(reconciled.details.status, "done", reconciled.details.summary);
    assert.ok(reconciled.details.summary.includes(result));
    if (observer === "local") {
      writeFileSync(join(r.cwd, "file"), "dirty tracked content");
      const dirty = await b.call("conclude", done);
      assert.equal(dirty.details.status, "blocked");
      assert.match(dirty.details.summary, /Tracked changes differ from HEAD/);
      r.git("restore", "file");
    }
    assert.equal(r.git("status", "--porcelain"), "");
    assert.equal(r.git("rev-parse", "HEAD"), result);
    const finish = await b.call("conclude", done);
    assert.equal(finish.details.status, "done", finish.details.summary);
    r.facts([]);
    assert.doesNotMatch(await b.resume(), /Fix export/);
  });
}

async function shipped(
  t: TestContext,
  message = "chore(main): release 1.0.0\n\nCo-authored-by: release-bot <bot@example.invalid>",
  mode = "tui",
  modeled = false,
) {
  const r = repo(t),
    a = r.session(r.cwd, () => true, mode);
  const model = join(r.dir, "model.teml.yaml");
  if (modeled) {
    writeFileSync(model, "slices:\n  - Export: { meta: { Approved: true } }\n");
    symlinkSync(model, join(r.cwd, "model.teml.yaml"));
    const config = join(r.cwd, ".pi/peanut.json");
    writeFileSync(
      config,
      JSON.stringify({
        ...JSON.parse(readFileSync(config, "utf8")),
        model: "model.teml.yaml",
        slices: ["Export"],
      }),
    );
    r.git("add", ".pi/peanut.json", "model.teml.yaml");
    r.git("commit", "-qm", "Configure model");
  }
  const base = r.git("rev-parse", "HEAD");
  r.git("switch", "-qc", "source");
  const source = r.commit("fixed");
  const pr = { ...r.pr(source), base };
  r.facts([pr]);
  await a.enter();
  assert.equal((await a.call("delivery", release)).details.status, "done");
  assert.equal(
    (await a.call("dispatch", { ...review, patch: "head" })).details.status,
    "done",
  );
  r.git("switch", "-q", "main");
  r.git("merge", "-q", "--squash", "source");
  r.git("commit", "-qm", message);
  const result = r.git("rev-parse", "HEAD");
  const published = {
    ...pr,
    state: "merged",
    before: base,
    result,
    checked: result,
    publication: release.publication,
    accepted: result,
  };
  r.facts([published]);
  assert.equal(
    (await a.call("delivery", { id: pr.id })).details.status,
    "done",
  );
  return { r, a, model, published };
}

const requestException = { ...done, requestReleaseException: true };
const exceptionCommand = "peanut-release-exception";

test("only the owner can close an exactly verified release with the commit-message finding retained", async (t) => {
  const { r, a, published } = await shipped(t);
  const normal = await a.call("conclude", done);
  assert.notEqual(
    normal.details.status,
    "done",
    "ordinary conclusion must not silently waive commit message policy",
  );
  const prepared = await a.call("conclude", requestException);
  assert.match(prepared.details.summary, /\/peanut-release-exception/);
  assert.notEqual(prepared.details.status, "done");
  assert.match(await a.resume(), /Fix export/);
  r.hooks.confirm = (prompt, choices) => {
    assert.ok(prompt.includes(published.result));
    assert.match(prompt, /Co-authored-by/);
    assert.match(prompt, /rationale/);
    return choices[1];
  };
  assert.match(
    await a.command(exceptionCommand, release.id),
    /closed.*noncompliant/i,
  );
  assert.deepEqual(
    JSON.parse(readFileSync(join(r.cwd, ".git/peanut-delivery.json"), "utf8")),
    [],
  );
  const b = r.session();
  await b.enter();
  for (const [field, value] of [
    ["publication", "export@2.0.0"],
    ["accepted", undefined],
    ["checked", undefined],
    ["before", undefined],
    ["base", "f".repeat(40)],
  ] as const) {
    const status = `Conflicting ${field} evidence`;
    r.facts([{ ...published, [field]: value, status }]);
    const conflict = await b.call("delivery", { ...local, id: "unrelated" });
    assert.notEqual(conflict.details.status, "done", status);
    assert.match(
      (await b.call("delivery")).details.summary,
      new RegExp(status),
    );
  }
  r.facts([published]);
  // Even if rediscovered by the observer, this release is not actionable again.
  const next = await b.call("delivery", { ...local, id: "unrelated" });
  assert.equal(next.details.status, "done", next.details.summary);
  assert.match(next.details.summary, /closed.*noncompliant/i);
  assert.match(next.details.summary, /Co-authored-by/);
  assert.ok(next.details.summary.includes(published.result));
  assert.notEqual(
    (await b.call("delivery", { id: release.id })).details.status,
    "done",
  );
});

for (const blocker of [
  "review",
  "publication",
  "CI",
  "dirty",
  "revision",
  "decline",
  "changed proof",
  "changed selection",
]) {
  test(`release exception cannot retire the obligation after ${blocker}`, async (t) => {
    const { r, a, published } = await shipped(t);
    if (blocker === "review")
      r.hooks.verdict = "1 FAIL file:1 unrelated blocker\n2 PASS file:1 scope";
    if (blocker === "publication")
      r.facts([{ ...published, accepted: undefined }]);
    if (blocker === "CI") r.facts([{ ...published, checked: undefined }]);
    if (blocker === "dirty") writeFileSync(join(r.cwd, "file"), "dirty");
    if (blocker === "revision") r.git("switch", "-q", "source");
    const prepared = await a.call("conclude", requestException);
    assert.notEqual(prepared.details.status, "done");
    const approvals = ["decline", "changed proof", "changed selection"];
    if (approvals.includes(blocker))
      assert.match(prepared.details.summary, /\/peanut-release-exception/);
    else
      assert.doesNotMatch(
        prepared.details.summary,
        /\/peanut-release-exception/,
      );
    if (blocker === "changed selection") {
      const b = r.session();
      await b.enter();
      await b.call("delivery", { id: release.id, note: "New selection" });
    }
    r.hooks.confirm = (_, choices) => {
      if (!approvals.includes(blocker))
        assert.fail("approval offered without proof");
      if (blocker === "changed proof")
        r.facts([{ ...published, accepted: undefined }]);
      return choices[blocker === "decline" ? 0 : 1];
    };
    assert.doesNotMatch(
      await a.command(exceptionCommand, release.id),
      /closed.*noncompliant/i,
    );
    assert.match(await a.resume(), /Fix export/);
  });
}

test("RPC cannot approve a release exception even if it implements the UI", async (t) => {
  const { r, a } = await shipped(t, undefined, "rpc");
  assert.match(
    (await a.call("conclude", requestException)).details.summary,
    /\/peanut-release-exception/,
  );
  r.hooks.confirm = (_, choices) => {
    assert.fail(`RPC approval offered: ${choices}`);
  };
  assert.match(
    await a.command(exceptionCommand, release.id),
    /No matching verified release exception/,
  );
  assert.match(await a.resume(), /Fix export/);
});

test("withdrawal of approval outside the checkout invalidates the exception", async (t) => {
  const { r, a, model } = await shipped(t, undefined, "tui", true);
  const prepared = await a.call("conclude", requestException);
  assert.match(prepared.details.summary, /\/peanut-release-exception/);
  r.hooks.confirm = (_, choices) => {
    writeFileSync(
      model,
      "slices:\n  - Export: { meta: { Approved: false } }\n",
    );
    return choices[1];
  };
  assert.match(
    await a.command(exceptionCommand, release.id),
    /approved model changed/,
  );
  assert.match(await a.resume(), /Fix export/);
});

test("an ordinary compliant release does not need or accept an exception", async (t) => {
  const { a } = await shipped(
    t,
    "chore: release 1.0.0\n\nShip the corrected export.",
  );
  const prepared = await a.call("conclude", requestException);
  assert.match(prepared.details.summary, /No eligible commit-message finding/);
  assert.notEqual(prepared.details.status, "done");
  assert.equal((await a.call("conclude", done)).details.status, "done");
});

test("a local observer entry for a different checkout does not override the tracked observer", async (t) => {
  const r = repo(t),
    a = r.session();
  writeFileSync(
    join(r.dir, "peanut-delivery-observers.json"),
    JSON.stringify({ [join(r.dir, "other")]: "touch ../ran; exit 1" }),
  );
  r.facts([r.pr(r.commit("fixed"))]);
  await a.enter();
  const selected = await a.call("delivery", merge);
  assert.equal(selected.details.status, "done", selected.details.summary);
  assert.equal(existsSync(join(r.dir, "ran")), false);
});

test("invalid relative observer keys block observation rather than running the tracked command", async (t) => {
  const r = repo(t),
    a = r.session();
  r.config();
  writeFileSync(
    join(r.dir, "observe.cjs"),
    "require('node:fs').writeFileSync('../ran', ''); process.stdout.write(JSON.stringify(require('./facts.json')))",
  );
  writeFileSync(
    join(r.dir, "peanut-delivery-observers.json"),
    JSON.stringify({ "./project": "touch ../ran" }),
  );
  await a.enter();
  const result = await a.call("delivery");
  assert.equal(result.details.status, "blocked", result.details.summary);
  assert.match(
    result.details.summary,
    /peanut-delivery-observers\.json.*absolute/i,
  );
  assert.equal(existsSync(join(r.dir, "ran")), false);
});

test("a trusted symlinked session uses the observer for its physical checkout", async (t) => {
  const r = repo(t, false);
  const alias = join(r.dir, "alias");
  symlinkSync(r.cwd, alias, "dir");
  const a = r.session(alias);
  localObserver(r, "node ../observe.cjs");
  r.facts([r.pr(r.commit("fixed"))]);
  await a.enter();
  const selected = await a.call("delivery", merge);
  assert.equal(selected.details.status, "done", selected.details.summary);
});

for (const change of ["trust", "registration"]) {
  for (const action of ["review", "conclude"]) {
    test(`${action} cannot invoke the old observer after ${change} changes`, async (t) => {
      const r = repo(t, false);
      let trusted = true;
      const a = r.session(r.cwd, () => trusted);
      const source = r.commit("fixed");
      r.facts([r.pr(source)]);
      localObserver(
        r,
        "test ! -e ../revoked || touch ../ran-after-revocation; node ../observe.cjs",
      );
      await a.enter();
      const selected = await a.call("delivery", { ...merge, scope: "pr" });
      assert.equal(selected.details.status, "done", selected.details.summary);
      r.hooks.onReview = () => {
        writeFileSync(join(r.dir, "revoked"), "");
        if (change === "trust") trusted = false;
        else
          rmSync(join(r.dir, "peanut-delivery-observers.json"), {
            force: true,
          });
      };
      const result =
        action === "review"
          ? await a.call("dispatch", { ...review, patch: "head" })
          : await a.call("conclude", done);
      assert.equal(existsSync(join(r.dir, "ran-after-revocation")), false);
      assert.equal(result.details.status, "blocked", result.details.summary);
      assert.match(
        result.details.summary,
        change === "trust"
          ? /Trust the project/
          : /observer configuration changed/i,
      );
    });
  }
}

test("an untrusted project cannot invoke its local observer, even with a prior selection", async (t) => {
  const r = repo(t, false);
  let trusted = true;
  const a = r.session(r.cwd, () => trusted);
  await a.enter();
  const selected = await a.call("delivery", local);
  assert.equal(selected.details.status, "done", selected.details.summary);
  r.git("rm", "-q", ".pi/peanut.json");
  r.commit("changed");
  localObserver(r, "touch ../ran; node ../observe.cjs");
  trusted = false;
  assert.doesNotMatch(await a.resume(), /current branches required/);
  assert.equal((await a.call("delivery")).details.status, "refused");
  assert.notEqual(
    (
      await a.call("dispatch", {
        ...agreement,
        role: "deliverer",
        objective: "deliver",
        boundary: "export",
        result: "commit",
      })
    ).details.status,
    "done",
  );
  assert.notEqual((await a.call("conclude", done)).details.status, "done");
  assert.equal(existsSync(join(r.dir, "ran")), false);
});

test("staged patch is immutable across review and bound to the committed tree in a linked checkout", async (t) => {
  const r = repo(t, false),
    a = r.session();
  await a.enter();
  await a.call("delivery", local);
  const linked = join(r.dir, "linked");
  r.git("worktree", "add", "-q", "--detach", linked, r.base);
  const b = r.session(linked);
  await b.enter();
  await b.call("delivery", { id: local.id });
  const file = join(linked, "file");
  writeFileSync(file, "a".repeat(13000) + "STAGED_END");
  r.git("-C", linked, "add", "file");
  const tree = r.git("-C", linked, "write-tree");
  writeFileSync(file, "WORKTREE_ONLY");
  const outcome = await b.call("dispatch", { ...review, patch: "staged" });
  assert.equal(outcome.details.status, "done", outcome.details.summary);
  for (const prompt of r.prompts) {
    assert.ok(
      prompt.includes("STAGED_END") &&
        prompt.includes(tree) &&
        prompt.includes(r.base),
    );
    assert.ok(!prompt.includes("WORKTREE_ONLY"));
  }
  assert.ok(outcome.content[0].text.includes(tree));
  r.git("-C", linked, "commit", "-qm", "fix");
  r.git("-C", linked, "restore", "file");
  const c = r.session(linked);
  await c.enter();
  await c.call("delivery", { id: local.id });
  const finish = await c.call("conclude", done);
  assert.equal(finish.details.status, "done", finish.details.summary);
  assert.ok(r.prompts.at(-1)?.includes(tree));
});

test("files-only review does not replace pinned HEAD evidence when the source changes", async (t) => {
  const r = repo(t, false),
    a = r.session();
  await a.enter();
  await a.call("delivery", local);
  const source = r.commit("first");
  const request = { ...review, patch: "head" };
  const result = await a.call("dispatch", request);
  assert.equal(result.details.status, "done", result.details.summary);
  assert.ok(result.content[0].text.includes(source));
  r.commit("second");
  assert.match(
    (await a.call("dispatch", review)).content[0].text,
    /files only/i,
  );
  assert.notEqual(
    (await a.call("delivery", { id: local.id, checkpoint: true })).details
      .status,
    "done",
  );
  await a.call("delivery", { id: local.id });
  const stale = await a.call("conclude", done);
  assert.equal(stale.details.status, "blocked");
  assert.match(stale.details.summary, /patch/i);
  assert.equal((await a.call("dispatch", request)).details.status, "done");
  assert.equal((await a.call("conclude", done)).details.status, "done");
});

test("empty staged input never falls back to working files and an unreviewed commit cannot inherit a staged review", async (t) => {
  const r = repo(t, false),
    a = r.session();
  await a.enter();
  await a.call("delivery", local);
  writeFileSync(join(r.cwd, "file"), "unstaged");
  const request = { ...review, patch: "staged" };
  assert.equal((await a.call("dispatch", request)).details.status, "blocked");
  assert.equal(r.prompts.length, 0);
  r.git("add", "file");
  assert.equal((await a.call("dispatch", request)).details.status, "done");
  r.commit("different");
  assert.match(
    (await a.call("conclude", done)).details.summary,
    /differs from reviewed staged patch/,
  );
});

test("a changed index during review cannot be reported as current patch evidence", async (t) => {
  const r = repo(t, false),
    a = r.session();
  await a.enter();
  await a.call("delivery", local);
  writeFileSync(join(r.cwd, "file"), "staged");
  r.git("add", "file");
  r.hooks.onReview = () => {
    writeFileSync(join(r.cwd, "file"), "replaced");
    r.git("add", "file");
  };
  const result = await a.call("dispatch", { ...review, patch: "staged" });
  assert.equal(result.details.status, "blocked");
  assert.match(result.details.summary, /changed/i);
});

test("delivery previews the selected handoff ahead of backlog and diagnoses the wrong checkout", async (t) => {
  const r = repo(t),
    a = r.session();
  const source = r.commit("fixed"),
    result = r.commit("merged");
  r.git("switch", "-q", "--detach", r.base);
  const row = {
    ...r.pr(source),
    state: "merged",
    before: r.base,
    result,
    checked: result,
  };
  r.facts([
    ...Array.from({ length: 15 }, (_, n) => ({
      ...row,
      opened: 0,
      id: `other-${n}`,
    })),
    row,
  ]);
  await a.enter();
  const select = await a.call("delivery", merge);
  const failure = await a.call("conclude", done);
  assert.equal(failure.details.status, "blocked");
  for (const report of [select, failure]) {
    const text = report.content[0].text;
    for (const fact of [r.cwd, r.base, source, "main", result])
      assert.ok(text.includes(fact), fact);
    assert.match(text, /checked/i);
  }
  assert.match(failure.details.summary, /check out/i);
  assert.equal(r.prompts.length, 0);
});

test("no new local commit identifies checkout and baseline before running costly checks", async (t) => {
  const r = repo(t, false),
    a = r.session();
  r.config("touch ../ran");
  r.git("add", ".");
  const base = r.commit("base");
  await a.enter();
  await a.call("delivery", local);
  const result = await a.call("conclude", done);
  assert.notEqual(result.details.status, "done");
  assert.match(result.details.summary, /No new commit/);
  assert.ok(
    result.details.summary.includes(r.cwd) &&
      result.details.summary.includes(base),
  );
  assert.equal(existsSync(join(r.dir, "ran")), false);
});

test("an unborn checkout reports the missing first commit without running checks", async (t) => {
  const r = repo(t, false),
    a = r.session();
  r.git("switch", "-q", "--orphan", "empty");
  mkdirSync(join(r.cwd, ".pi"), { recursive: true });
  r.config("touch ../ran");
  await a.enter();
  await a.call("delivery", local);
  const result = await a.call("conclude", done);
  assert.match(result.details.summary, /No new commit.*unborn/);
  assert.equal(existsSync(join(r.dir, "ran")), false);
  r.commit("first");
  assert.equal((await a.call("conclude", done)).details.status, "done");
});

test("unrelated local history is diagnosed before running the project suite", async (t) => {
  const r = repo(t, false),
    a = r.session();
  r.config("touch ../ran");
  const base = r.commit("base");
  await a.enter();
  await a.call("delivery", local);
  r.git("switch", "-q", "--detach", r.base);
  r.config("touch ../ran");
  const head = r.commit("unrelated");
  const result = await a.call("conclude", done);
  assert.notEqual(result.details.status, "done");
  for (const fact of [r.cwd, base, head])
    assert.ok(result.details.summary.includes(fact), fact);
  assert.equal(existsSync(join(r.dir, "ran")), false);
});

test("an existing named project check is never inferred to be a read-only observer", async (t) => {
  const r = repo(t, false),
    a = r.session();
  writeFileSync(
    join(r.cwd, ".pi", "peanut.json"),
    JSON.stringify({ checks: { delivery: "touch ../ran" } }),
  );
  await a.enter();
  await a.resume();
  await a.call("delivery");
  assert.equal(existsSync(join(r.dir, "ran")), false);
});

test("a failed conclusion survives a role switch, fresh continuation and linked worktree; retry uses the original baseline", async (t) => {
  const r = repo(t, false),
    a = r.session();
  await a.enter();
  assert.ok(await a.edit(), "select the work before changing it");
  await a.call("delivery", local);
  assert.equal(await a.edit(), undefined);
  r.config("false");
  const changed = r.commit("fixed");
  assert.equal((await a.call("conclude", done)).details.status, "failed");
  await a.call("switch_role", { role: "coordinator", reason: "Discuss" });
  assert.match(await a.resume(), /export/);
  const other = join(r.dir, "other");
  r.git("worktree", "add", "-q", "--detach", other, changed);
  const b = r.session(other);
  assert.match(await b.resume(), /failed/i);
  assert.match(await b.resume(), /Only this assignment and authorized targets/);
  await b.enter();
  assert.notEqual(
    (await b.call("delivery", { ...local, id: "next" })).details.status,
    "done",
  );
  assert.notEqual(
    (
      await b.call("dispatch", {
        role: "implementer",
        objective: "another feature",
        boundary: "repo",
        result: "code",
        ...agreement,
      })
    ).details.status,
    "done",
  );
  assert.equal(r.prompts.length, 0);
  r.config();
  await a.enter();
  await a.call("delivery", { id: "export" });
  assert.notEqual(
    (await a.call("conclude", done)).details.status,
    "done",
    "dirty test config is not the delivered revision",
  );
  r.commit("fixed");
  const result = await a.call("conclude", done);
  assert.equal(result.details.status, "done", result.details.summary);
  assert.doesNotMatch(await b.resume(), /Fix export/);
});

test("a revision switch during independent verification cannot retire a local obligation", async (t) => {
  const r = repo(t, false),
    a = r.session();
  await a.enter();
  await a.call("delivery", local);
  r.commit("fixed");
  r.hooks.onReview = () => {
    r.commit("different");
  };
  assert.notEqual((await a.call("conclude", done)).details.status, "done");
  assert.match(await a.resume(), /Fix export/);
});

test("an incomplete refresh revokes stale edit access without retiring the obligation", async (t) => {
  const r = repo(t),
    a = r.session(),
    pr = r.pr(r.commit("fixed"));
  r.facts([pr]);
  await a.enter();
  await a.call("delivery", merge);
  assert.equal(await a.edit(), undefined);
  r.facts([], "unknown", false);
  assert.match(await a.resume(), /unavailable.*export/);
  assert.ok(await a.edit());
  r.facts([pr]);
  await a.call("delivery", { id: "export" });
  r.facts([]);
  await a.resume();
  assert.ok(await a.edit(), "disappeared PR needs reconciliation");
  assert.match(await a.resume(), /Only this assignment/);
});

test("lost ownership invalidates selection and stops a delegated writer", async (t) => {
  const r = repo(t),
    a = r.session(),
    pr = r.pr(r.commit("fixed"));
  r.facts([pr]);
  await a.enter();
  await a.call("delivery", merge);
  r.facts([{ ...pr, owner: "other" }]);
  const attempt = () =>
    a.call("dispatch", {
      ...agreement,
      role: "deliverer",
      objective: "deliver",
      boundary: "export",
      result: "commit",
    });
  await attempt();
  assert.equal(r.prompts.length, 0);
  assert.notEqual(
    (await a.call("delivery", { id: "export" })).details.status,
    "done",
  );
  assert.ok(await a.edit());
  await attempt();
  assert.equal(r.prompts.length, 0);
});

for (const change of ["other", "unavailable"])
  test(`manual refresh revokes selection when ownership is ${change}`, async (t) => {
    const r = repo(t),
      a = r.session(),
      pr = r.pr(r.commit("fixed"));
    r.facts([pr]);
    await a.enter();
    await a.call("delivery", merge);
    r.facts([{ ...pr, owner: "other" }], "policy", change !== "unavailable");
    await a.call("delivery");
    assert.ok(await a.edit());
  });

test("a PR first seen on continuation cannot disappear on restart", async (t) => {
  const r = repo(t),
    a = r.session();
  await a.enter();
  await a.call("delivery", merge);
  const source = r.commit("fixed");
  await a.call("delivery", { id: "export", checkpoint: true });
  r.facts([r.pr(source)]);
  assert.match(await a.resume(), /approved/);
  r.facts([]);
  const b = r.session();
  await b.enter();
  assert.notEqual(
    (await b.call("delivery", { id: "export" })).details.status,
    "done",
  );
});

for (const change of ["policy", "field order", "checkout", "selection"])
  test(`observer race: ${change} during verification or dispatch`, async (t) => {
    const r = repo(t),
      a = r.session(),
      source = r.commit("fixed"),
      pr = r.pr(source);
    r.facts([pr]);
    await a.enter();
    await a.call("delivery", { ...merge, scope: "pr" });
    const pause = () => writeFileSync(join(r.dir, "pause"), "");
    if (change === "selection") pause();
    r.hooks.onReview = () => {
      if (change === "checkout") pause();
      if (change === "field order")
        r.facts([Object.fromEntries(Object.entries(pr).reverse())]);
      if (change === "policy") r.facts([pr], "additional signoff required");
    };
    const result =
      change === "selection"
        ? a.call("dispatch", {
            ...agreement,
            role: "deliverer",
            objective: "deliver",
            boundary: "local",
            result: "commit",
          })
        : a.call("conclude", done);
    if (change === "selection" || change === "checkout") {
      const marker = join(r.dir, "observing");
      try {
        await t.waitFor(() => assert.ok(existsSync(marker)), {
          timeout: 10000,
        });
        if (change === "checkout") r.git("switch", "-q", "--detach", r.base);
        else {
          const other = join(r.dir, "other");
          r.git("worktree", "add", "-q", "--detach", other, source);
          const b = r.session(other);
          await b.enter();
          assert.equal(
            (await b.call("delivery", { id: "export" })).details.status,
            "done",
          );
        }
      } finally {
        rmSync(marker, { force: true });
      }
    }
    const outcome = await result;
    if (change === "selection") {
      assert.equal(outcome.details.status, "refused", outcome.details.summary);
      assert.equal(r.prompts.length, 0);
    }
    if (change === "field order")
      assert.equal(outcome.details.status, "done", outcome.details.summary);
    else {
      assert.notEqual(outcome.details.status, "done");
      assert.match(await a.resume(), /Fix export/);
    }
  });

for (const fresh of [false, true])
  test(`rebase preserves the actual staged review input (fresh review: ${fresh})`, async (t) => {
    const r = repo(t),
      a = r.session();
    r.git("switch", "-qc", "stack");
    r.commit("first");
    const old = r.commit("dependency");
    await a.enter();
    await a.call("delivery", merge);
    const parent = r.commit("intermediate");
    const stage = async () => {
      writeFileSync(join(r.cwd, "file"), "dependent");
      r.git("add", "file");
      const outcome = await a.call("dispatch", { ...review, patch: "staged" });
      assert.equal(outcome.details.status, "done", outcome.details.summary);
      return r.commit("dependent");
    };
    const source = await stage();
    r.facts([{ ...r.pr(source), base: old }]);
    await a.call("delivery", { id: local.id, checkpoint: true });
    r.git("switch", "-q", "main");
    const base = r.commit("dependency");
    const head = fresh ? await stage() : r.commit("dependent");
    r.facts([{ ...r.pr(head), base }]);
    const result = await a.call("delivery", {
      id: local.id,
      checkpoint: true,
      reconcileBase: base,
    });
    assert.equal(result.details.status, "done", result.details.summary);
    assert.ok(
      result.details.summary.includes(
        `staged patch tree ${r.git("rev-parse", "HEAD^{tree}")} at ${fresh ? base : parent}`,
      ),
    );
    r.facts([
      { ...r.pr(head), base, state: "merged", before: base, result: head },
    ]);
    assert.equal((await a.call("conclude", done)).details.status, "done");
  });

test("a stacked change can explicitly reconcile a reviewed rebase after its dependency squashes", async (t) => {
  const r = repo(t);
  r.git("switch", "-qc", "stack");
  r.commit("first");
  const original = r.commit("dependency");
  const source = r.commit("dependent");
  const a = r.session();
  r.facts([{ ...r.pr(source), base: original }]);
  await a.enter();
  await a.call("delivery", merge);
  r.git("switch", "-q", "main");
  const base = r.commit("dependency");
  r.git("switch", "-qc", "refreshed");
  const wrong = r.commit("unrelated");
  const reconcile = () =>
    a.call("delivery", { id: "export", checkpoint: true, reconcileBase: base });
  r.facts([{ ...r.pr(wrong), base }]);
  assert.notEqual((await reconcile()).details.status, "done");
  const reviewed = r.commit("dependent");
  r.facts([{ ...r.pr(reviewed), base }]);
  assert.equal((await reconcile()).details.status, "done");
  r.facts([
    {
      ...r.pr(reviewed),
      base,
      state: "merged",
      before: base,
      result: reviewed,
    },
  ]);
  const outcome = await a.call("conclude", done);
  assert.equal(outcome.details.status, "done", outcome.details.summary);
  assert.ok(
    r.prompts.some((p) => p.includes(original) && p.includes(reviewed)),
  );
});

test("the resumed manager sees seven approved PRs, recovers the oldest, and refreshes the rest after a squash", async (t) => {
  const r = repo(t);
  r.git("switch", "-qc", "source");
  r.commit("first");
  const source = r.commit("fixed");
  const first = r.pr(source);
  const queue = Array.from({ length: 6 }, (_, i) => ({
    ...first,
    id: `next-${i}`,
    opened: i + 2,
    status: `approved; depends on ${i ? `next-${i - 1}` : "export"}`,
  })).reverse();
  const other = { ...first, owner: "other", id: "human" };
  r.facts([...queue, other, first]);
  const a = r.session();
  await a.enter();
  const initial = await a.resume();
  assert.match(initial, /current branches required/);
  assert.match(initial, /export.*next-0.*next-5/);
  assert.match(initial, /recover/i);
  assert.notEqual(
    (await a.call("delivery", { ...merge, id: "eighth" })).details.status,
    "done",
  );
  assert.notEqual(
    (await a.call("delivery", { ...merge, id: "human" })).details.status,
    "done",
  );
  assert.equal((await a.call("delivery", merge)).details.status, "done");
  const reviewed = await a.call("dispatch", { ...review, patch: "head" });
  assert.equal(reviewed.details.status, "done", reviewed.details.summary);
  assert.notEqual(
    (await a.call("conclude", done)).details.status,
    "done",
    "approved isn't integrated",
  );
  r.git("switch", "-q", "main");
  r.git("merge", "-q", "--squash", "source");
  const result = r.commit("fixed");
  const merged = {
    ...first,
    state: "merged",
    before: r.base,
    result,
    checked: result,
  };
  const stale = queue.map((item) => ({
    ...item,
    status: "needs branch update",
  }));
  r.facts([merged, ...stale]);
  const b = r.session();
  await b.enter();
  assert.match(await b.resume(), /needs branch update/);
  await b.call("delivery", { id: "export" });
  const replacement = await b.call("dispatch", { ...review, patch: "head" });
  assert.notEqual(
    replacement.details.status,
    "done",
    "review of result must not replace source evidence",
  );
  const finish = await b.call("conclude", done);
  assert.equal(finish.details.status, "done", finish.details.summary);
  assert.ok(
    r.prompts.some(
      (p) => p.includes(source) && p.includes(result) && p.includes("+fixed"),
    ),
  );
  assert.match(await b.resume(), /next-0/);
});

test("a lookalike result, missing facts, wrong target and checks on the PR head cannot certify delivery", async (t) => {
  const r = repo(t);
  r.git("switch", "-qc", "source");
  const source = r.commit("fixed");
  const first = r.pr(source);
  r.facts([first]);
  const a = r.session();
  await a.enter();
  await a.call("delivery", merge);
  r.git("switch", "-q", "main");
  const result = r.commit("unrelated");
  const merged = {
    ...first,
    state: "merged",
    result,
    before: r.base,
    checked: result,
  };
  for (const item of [
    merged,
    { ...merged, target: "elsewhere" },
    { ...merged, checked: source },
  ]) {
    r.facts([item]);
    assert.notEqual((await a.call("conclude", done)).details.status, "done");
  }
  r.facts([], "unknown", false);
  assert.notEqual(
    (
      await a.call("delivery", {
        ...merge,
        id: "more",
        alongside: "approved queue",
      })
    ).details.status,
    "done",
  );
  assert.match(await a.resume(), /export/);
  assert.equal(r.prompts.length, 0);
});

test("parallel work needs a reason, not a FIFO lock; PR-only handoff needs checks on the pinned source", async (t) => {
  const r = repo(t);
  const a = r.session();
  await a.enter();
  await a.call("delivery", { ...merge, scope: "pr" });
  const source = r.commit("fixed");
  await a.call("delivery", { id: "export", checkpoint: true });
  const pr = r.pr(source);
  r.facts(
    [{ ...pr, checked: undefined, status: "CI pending" }],
    "managed merge queue",
  );
  assert.notEqual((await a.call("conclude", done)).details.status, "done");
  r.facts(
    [{ ...pr, checked: undefined, status: "awaiting human approval" }],
    "managed merge queue",
  );
  const b = r.session();
  await b.enter();
  assert.match(await b.resume(), /awaiting human approval/);
  assert.equal(
    (
      await b.call("delivery", {
        ...merge,
        id: "parallel",
        alongside:
          "Approval requested; owner authorized this pair in the managed queue",
      })
    ).details.status,
    "done",
  );
  r.facts([pr]);
  const result = await a.call("conclude", done);
  assert.equal(result.details.status, "done", result.details.summary);
  assert.match(await a.resume(), /parallel/);
});

test("real Pi: a compacted autonomous continuation sees refreshed facts and cannot silently start an eighth increment", async (t) => {
  const r = repo(t),
    source = r.commit("fixed");
  const queue = Array.from({ length: 7 }, (_, i) => ({
    ...r.pr(source),
    id: `change-${i}`,
    opened: i,
    status: "CI pending",
  }));
  r.facts(queue);
  const settingsManager = SettingsManager.inMemory(
    {},
    { projectTrusted: true },
  );
  const modelRuntime = await ModelRuntime.create({
    modelsPath: null,
    credentials: {
      read: async (name) =>
        name === "openai" ? { type: "api_key", key: "unused" } : undefined,
      list: async () => [{ providerId: "openai", type: "api_key" }],
      modify: async () => {
        throw Error("unexpected");
      },
      delete: async () => {
        throw Error("unexpected");
      },
    },
  });
  const model = modelRuntime
    .getAvailableSnapshot()
    .find((m) => m.provider === "openai" && m.contextWindow >= 64000);
  assert.ok(model);
  let continued = false;
  const resourceLoader = new DefaultResourceLoader({
    cwd: r.cwd,
    agentDir: r.dir,
    settingsManager,
    noExtensions: true,
    noSkills: true,
    noThemes: true,
    noPromptTemplates: true,
    noContextFiles: true,
    disabledBuiltinExtensions: ["mcp"],
    extensionFactories: [
      (pi) => {
        register(pi, r.dir);
        pi.on("agent_before_settle", () => {
          if (continued) return;
          continued = true;
          r.facts(
            queue.map((pr, i) =>
              i ? pr : { ...pr, status: "freshly approved" },
            ),
          );
          return {
            continue: true,
            entries: [
              {
                type: "compaction",
                summary: "Work in progress",
                firstKeptEntryId: null,
              },
              {
                type: "custom_message",
                customType: "checkpoint",
                display: false,
                content: "Continue independent safe work",
              },
            ],
          };
        });
      },
    ],
  });
  await resourceLoader.reload();
  const { session } = await createAgentSession({
    cwd: r.cwd,
    agentDir: r.dir,
    modelRuntime,
    model,
    settingsManager,
    resourceLoader,
    sessionManager: SessionManager.inMemory(r.cwd),
    tools: ["delivery", "conclude", "dispatch"],
  });
  t.after(() => session.dispose());
  const requests: string[] = [];
  session.agent.streamFunction = (m, context) => {
    requests.push(JSON.stringify(context.messages));
    const attempt = requests.length === 2;
    const message: AssistantMessage = {
      role: "assistant",
      api: m.api,
      provider: m.provider,
      model: m.id,
      timestamp: Date.now(),
      content: attempt
        ? [
            {
              type: "toolCall",
              id: "try-new",
              name: "delivery",
              arguments: { ...merge, id: "eighth" },
            },
          ]
        : [{ type: "text", text: "Pause" }],
      stopReason: attempt ? "toolUse" : "stop",
      usage: {
        input: 1,
        output: 1,
        totalTokens: 2,
        cacheRead: 0,
        cacheWrite: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    };
    const stream = createAssistantMessageEventStream();
    stream.push({ type: "start", partial: message });
    stream.push({
      type: "done",
      reason: attempt ? "toolUse" : "stop",
      message,
    });
    stream.end();
    return stream;
  };
  await session.bindExtensions({});
  await session.prompt("/role project-manager");
  await session.prompt("Resume delivery");
  await session.waitForIdle();
  assert.match(requests[0], /CI pending/);
  assert.match(requests[1], /freshly approved/);
  assert.match(requests[1], /change-6/);
  assert.match(requests[2], /Unfinished work/);
  assert.match(requests[1], /oldest actionable/i);
  assert.match(requests[1], /wait|escalate/i);
  assert.match(requests[1], /release.*freeze/i);
});

test("a release waits for acceptance of the requested publication, not an integration freeze", async (t) => {
  const r = repo(t);
  const source = r.commit(
    "fixed",
    "chore: release v1\n\nShip the corrected export.",
  );
  const record = {
    ...r.pr(source),
    state: "merged",
    before: r.base,
    result: source,
    status: "missing credentials",
  };
  r.facts([record]);
  const a = r.session();
  await a.enter();
  await a.call("delivery", { ...merge, scope: "release", publication: "v1" });
  assert.notEqual((await a.call("conclude", done)).details.status, "done");
  assert.match(await a.resume(), /missing credentials/);
  assert.notEqual(
    (await a.call("delivery", { ...local, id: "more" })).details.status,
    "done",
  );
  await a.call("delivery", { id: "export" });
  r.facts([{ ...record, publication: "v2", accepted: source }]);
  assert.notEqual((await a.call("conclude", done)).details.status, "done");
  r.facts([
    {
      ...record,
      publication: "v1",
      accepted: source,
      status: "published and accepted",
    },
  ]);
  const outcome = await a.call("conclude", done);
  assert.equal(outcome.details.status, "done", outcome.details.summary);
});
