import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { stripVTControlCharacters } from "node:util";
import { visibleWidth } from "@earendil-works/pi-tui";
import { register } from "../index.ts";
import { reviewTheme } from "./review-ui.ts";

const a = "demo/a",
  b = "demo/b";
const policy = {
  message: "B is more reliable on these checks.",
  light: [a],
  standard: [b, a],
  strong: [b],
  low: "low",
  medium: "medium",
  high: "high",
  assignments: [],
};
const project = {
  test: "cargo test",
  static: "cargo check",
  tests: ["tests/**", "src/**"],
};
function fixture(
  t: import("node:test").TestContext,
  size = { rows: 12, columns: 52 },
) {
  const root = mkdtempSync(join(tmpdir(), "drafts-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "agent");
  mkdirSync(dir);
  const cwd = join(root, "repo");
  mkdirSync(cwd);
  writeFileSync(join(cwd, "Cargo.toml"), "[workspace]");
  const personal = join(dir, "peanut.json"),
    repo = join(cwd, ".pi/peanut.json");
  writeFileSync(
    personal,
    JSON.stringify({
      classifier: "demo/judge",
      subscriptions: [b],
      roles: { implementer: { capability: "light" } },
    }),
  );
  const models = ["a", "b"].map((id) => ({
    provider: "demo",
    id,
    reasoning: true,
    contextWindow: 10000,
    baseUrl: "private-address",
  }));
  let tools: string[] = [],
    trusted = true,
    keys: string[] = [],
    during = () => {};
  const frames: string[] = [];
  const notices: string[] = [];
  const sent: string[] = [];
  const ctx = {
    cwd,
    hasUI: true,
    mode: "tui",
    isIdle: () => true,
    isProjectTrusted: () => trusted,
    model: models[0],
    modelRegistry: { getAvailable: () => models },
    ui: {
      select: async () => undefined,
      setStatus() {},
      notify: (x: string) => notices.push(x),
      custom: async (make: Function) => {
        let result: unknown;
        const terminal = { ...size };
        const ui = make(
          { terminal, requestRender() {} },
          reviewTheme,
          {},
          (r: unknown) => {
            result = r;
          },
        );
        const draw = () => frames.push(ui.render(terminal.columns).join("\n"));
        draw();
        for (const key of keys) {
          if (key === "shrink") terminal.rows = 4;
          else ui.handleInput(key);
          draw();
        }
        during();
        return result;
      },
    },
  } as unknown as ExtensionCommandContext;
  let handler!: Parameters<ExtensionAPI["registerCommand"]>[1]["handler"];
  const actions = new Map<string, Function>();
  register(
    {
      registerCommand(name: string, c: { handler: typeof handler }) {
        if (name === "peanut") handler = c.handler;
      },
      registerTool(tool: { name: string; execute: Function }) {
        actions.set(tool.name, tool.execute);
      },
      on() {},
      sendUserMessage: (x: string) => sent.push(x),
      getActiveTools: () => tools,
      setActiveTools: (x: string[]) => (tools = x),
    } as unknown as ExtensionAPI,
    dir,
  );
  return {
    personal,
    repo,
    cwd,
    models,
    frames,
    notices,
    sent,
    dir,
    switchModel: () => {
      Object.assign(ctx, { model: models[1] });
    },
    trust: (v: boolean) => (trusted = v),
    command: (x: string) => handler(x, ctx),
    review: (scope: string, seq: string[], hook = () => {}) => {
      keys = seq;
      during = hook;
      return handler(`review ${scope}`, ctx);
    },
    call: async (name: string, args: unknown) => {
      assert.ok(
        tools.includes(name),
        `${name} should be available during setup`,
      );
      return (await actions.get(name)!("id", args, undefined, undefined, ctx))
        .content[0].text as string;
    },
  };
}
const end = "\x1b[F",
  home = "\x1b[H",
  page = "\x1b[6~",
  enter = "\r";
test("project edits preserve omitted checks, pending paths and unrelated settings through approval", async (t) => {
  const f = fixture(t);
  mkdirSync(join(f.cwd, ".pi"));
  const original = {
    checks: { test: "old", lint: "lint" },
    paths: { tests: ["spec/**"], docs: ["docs/**"] },
    context: false,
  };
  writeFileSync(f.repo, JSON.stringify(original));
  await f.command("init change just the test command");
  assert.match(
    await f.call("setup_project", { test: "cargo test" }),
    /review project/,
  );
  await f.review("project", ["r", "y"]);
  const saved = {
    ...original,
    checks: { ...original.checks, test: "cargo test" },
  };
  assert.deepEqual(JSON.parse(readFileSync(f.repo, "utf8")), saved);
  await f.call("setup_project", { tests: ["new/**"] });
  await f.review("project", ["\x1b"]);
  await f.call("setup_project", { test: "cargo test --lib" });
  assert.deepEqual(JSON.parse(readFileSync(f.repo, "utf8")), saved);
  await f.review("project", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.repo, "utf8")), {
    ...saved,
    checks: { ...saved.checks, test: "cargo test --lib" },
    paths: { ...saved.paths, tests: ["new/**"] },
  });
});
test("withdraw a draft-only static check without losing either scope", async (t) => {
  const f = fixture(t);
  await f.command("setup");
  await f.call("setup_personal", policy);
  await f.call("setup_project", project);
  await f.review("project", ["\x1b"]);
  assert.match(
    await f.call("setup_project", { restore: ["static"] }),
    /review project/,
  );
  await f.review("project", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.repo, "utf8")), {
    checks: { test: project.test },
    paths: { tests: project.tests },
  });
  await f.review("personal", ["r", "y"]);
  assert.deepEqual(
    JSON.parse(readFileSync(f.personal, "utf8")).capability.standard,
    policy.standard,
  );
});
test("project undo restores saved values, removes draft-only groups and refuses conflicting patches", async (t) => {
  const f = fixture(t);
  mkdirSync(join(f.cwd, ".pi"));
  const original = { checks: { lint: "lint", test: "old" }, context: false };
  writeFileSync(f.repo, JSON.stringify(original));
  await f.command("init");
  await f.call("setup_project", project);
  assert.match(
    await f.call("setup_project", { test: "other", restore: ["test"] }),
    /No change/,
  );
  await f.review("project", ["r", "y"]);
  assert.equal(readFileSync(f.repo, "utf8"), JSON.stringify(original));
  assert.match(
    await f.call("setup_project", { restore: ["test", "tests"] }),
    /review project/,
  );
  await f.review("project", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.repo, "utf8")), {
    ...original,
    checks: { ...original.checks, static: project.static },
  });
});
test("partial project revisions reject empty, invalid and stale changes without writing", async (t) => {
  const f = fixture(t);
  await f.command("init");
  for (const args of [
    {},
    { test: " " },
    { static: "" },
    { tests: [] },
    { tests: ["../other"] },
  ]) {
    assert.match(await f.call("setup_project", args), /No change/);
    await f.review("project", ["r", "y"]);
    assert.ok(!existsSync(f.repo));
  }
  await f.call("setup_project", project);
  mkdirSync(join(f.cwd, ".pi"));
  writeFileSync(f.repo, "{}");
  assert.match(
    await f.call("setup_project", { ...project, test: "new" }),
    /changed/i,
  );
  await f.review("project", ["r", "y"]);
  assert.equal(readFileSync(f.repo, "utf8"), "{}");
});
test("discover effective roles and repository evidence without provider secrets, refuse untrusted projects", async (t) => {
  const f = fixture(t);
  await f.command("setup");
  const info = await f.call("setup_inspect", { scope: "personal" });
  assert.match(info, /implementer/);
  assert.match(info, /demo\/a/);
  assert.doesNotMatch(info, /private-address/);
  assert.match(
    await f.call("setup_inspect", { scope: "project" }),
    /Cargo.toml/,
  );
  f.trust(false);
  assert.doesNotMatch(
    await f.call("setup_inspect", { scope: "project" }),
    /Cargo.toml/,
  );
  assert.match(await f.call("setup_project", project), /trust/i);
});
test("short reviews cover the chat with a highlighted title and bottom controls", async (t) => {
  const size = { rows: 72, columns: 150 };
  const f = fixture(t, size);
  await f.command("init");
  await f.call("setup_project", project);
  await f.review("project", ["d", "r", "shrink", "y"]);
  for (const [i, label] of [
    "project file",
    "project diff",
    "Write reviewed project settings?",
  ].entries()) {
    const lines = f.frames[i].split("\n");
    assert.equal(lines.length, size.rows, label);
    const title = lines[0];
    assert.ok(title.includes(label), title);
    assert.equal(visibleWidth(title), size.columns);
    assert.notEqual(title, stripVTControlCharacters(title));
    assert.ok(
      lines.slice(size.rows / 2, -2).every((line) => !line.trim()),
      label,
    );
    const controls = lines.slice(-2).join("\n");
    assert.match(controls, i === 2 ? /Y: Yes/ : /R: review write/);
    assert.match(controls, /Esc/);
    assert.notEqual(controls, stripVTControlCharacters(controls));
  }
  const small = f.frames[3].split("\n");
  assert.equal(small.length, 4);
  assert.match(small[0], /Resize/);
  assert.equal(existsSync(f.repo), false);
});
test("independent chat drafts, unlimited revisions, scroll and diff, default no and return to discussion", async (t) => {
  const f = fixture(t);
  const before = readFileSync(f.personal, "utf8");
  await f.command("setup");
  for (let i = 0; i < 5; i++)
    assert.match(
      await f.call("setup_personal", {
        ...policy,
        standard: i === 4 ? [a, b] : [b, a],
      }),
      /review personal/,
    );
  await f.call("setup_project", project);
  assert.equal(existsSync(f.repo), false);
  await f.review("personal", [page, end, home, "d", "\x1b"]);
  assert.match(f.frames.join("\n"), /diff/i);
  assert.match(f.frames.join("\n"), /subscriptions/);
  for (const seq of [
    ["r", enter],
    ["r", "shrink", "y"],
    ["r", "\x1b"],
  ]) {
    await f.review("personal", seq);
    assert.equal(readFileSync(f.personal, "utf8"), before);
  }
  await f.review("personal", ["r", "y"]);
  const saved = JSON.parse(readFileSync(f.personal, "utf8"));
  assert.deepEqual(saved.capability.standard, [a, b]);
  assert.equal(saved.classifier, "demo/judge");
  assert.deepEqual(saved.subscriptions, [b]);
  assert.equal(saved.roles.implementer.capability, "light");
  assert.equal(existsSync(f.repo), false);
  await f.review("project", ["D", "R", "Y"]);
  assert.match(f.frames.join("\n"), /project diff/);
  assert.deepEqual(JSON.parse(readFileSync(f.repo, "utf8")), {
    checks: { test: project.test, static: project.static },
    paths: { tests: project.tests },
  });
});
test("coverage alone changes only subscriptions, without manufacturing setup defaults", async (t) => {
  const f = fixture(t);
  const original = JSON.parse(readFileSync(f.personal, "utf8"));
  await f.command("setup Change only subscription coverage");
  assert.match(
    await f.call("setup_personal", {
      message: "Only A is covered",
      preferences: { subscriptions: [a] },
    }),
    /review personal/,
  );
  await f.review("personal", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.personal, "utf8")), {
    ...original,
    subscriptions: [a],
  });
  await f.call("setup_personal", {
    message: "No subscriptions",
    preferences: { subscriptions: [] },
  });
  await f.review("personal", ["r", "y"]);
  delete original.subscriptions;
  assert.deepEqual(JSON.parse(readFileSync(f.personal, "utf8")), original);
});
test("withdraw coverage and setup preferences independently, including absent coverage", async (t) => {
  const f = fixture(t);
  const original = JSON.parse(readFileSync(f.personal, "utf8"));
  const setup = { local: [a], providers: [], priority: "economy" };
  await f.command("setup");
  await f.call("setup_personal", {
    message: "Both changes",
    preferences: { ...setup, subscriptions: [] },
  });
  assert.match(
    await f.call("setup_personal", {
      message: "Keep coverage change only",
      restore: ["preferences"],
    }),
    /review personal/,
  );
  await f.review("personal", ["r", "y"]);
  delete original.subscriptions;
  assert.deepEqual(JSON.parse(readFileSync(f.personal, "utf8")), original);
  await f.call("setup_personal", {
    message: "Both changes",
    preferences: { ...setup, subscriptions: [a] },
  });
  assert.match(
    await f.call("setup_personal", {
      message: "Keep setup only",
      restore: ["subscriptions"],
    }),
    /review personal/,
  );
  await f.review("personal", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.personal, "utf8")), {
    ...original,
    setup,
  });
});
test("preference-only patch retains other preferences and coverage, conflicting restore cannot write", async (t) => {
  const f = fixture(t);
  const original = {
    ...JSON.parse(readFileSync(f.personal, "utf8")),
    setup: { local: [a], providers: ["demo"], priority: "quality" },
  };
  writeFileSync(f.personal, JSON.stringify(original));
  await f.command("setup");
  assert.match(
    await f.call("setup_personal", {
      message: "Switch priority",
      preferences: { priority: "economy" },
    }),
    /review personal/,
  );
  assert.match(
    await f.call("setup_personal", {
      message: "Conflicting change",
      preferences: { subscriptions: [] },
      restore: ["subscriptions"],
    }),
    /No change/,
  );
  await f.review("personal", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.personal, "utf8")), original);
  assert.match(
    await f.call("setup_personal", {
      message: "Keep coverage",
      restore: ["subscriptions"],
    }),
    /review personal/,
  );
  await f.review("personal", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.personal, "utf8")), {
    ...original,
    setup: { ...original.setup, priority: "economy" },
  });
});
test("a follow-up changes ordering without losing unsaved preferences and role assignments", async (t) => {
  const f = fixture(t);
  await f.command("setup");
  await f.call("setup_personal", {
    ...policy,
    preferences: {
      local: [a],
      providers: [],
      subscriptions: [a],
      priority: "economy",
    },
    assignments: [{ role: "investigator", effort: "low", capability: "light" }],
  });
  await f.review("personal", ["\x1b"]);
  await f.call("setup_personal", { ...policy, standard: [a] });
  await f.review("personal", ["r", "y"]);
  const saved = JSON.parse(readFileSync(f.personal, "utf8"));
  assert.deepEqual(saved.subscriptions, [a]);
  assert.equal(saved.roles.investigator.effort, "low");
});
test("targeted role change preserves partial policy, off and long chains", async (t) => {
  const f = fixture(t);
  f.models.push(...["c", "d"].map((id) => ({ ...f.models[0], id })));
  const prior = {
    capability: { strong: [b, a, "demo/c", "demo/d"] },
    effort: { low: "off" },
    roles: { implementer: { capability: "strong" } },
    subscriptions: [b],
  };
  writeFileSync(f.personal, JSON.stringify(prior));
  await f.command("setup adjust only implementer effort");
  const response = await f.call("setup_personal", {
    message: "Use high effort for implementation",
    assignments: [{ role: "implementer", effort: "high" }],
  });
  assert.match(response, /review personal/);
  await f.review("personal", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.personal, "utf8")), {
    ...prior,
    roles: { implementer: { capability: "strong", effort: "high" } },
  });
});
for (const when of ["before", "during"])
  test(`model switch ${when} review invalidates implicit routes`, async (t) => {
    const f = fixture(t);
    const before = readFileSync(f.personal, "utf8");
    await f.command("setup");
    await f.command(`allow ${a}`);
    assert.match(
      await f.call("setup_personal", {
        message: "Adjust effort",
        assignments: [{ role: "implementer", effort: "high" }],
      }),
      /review personal/,
    );
    if (when === "before") f.switchModel();
    await f.review("personal", ["r", "y"], f.switchModel);
    assert.equal(readFileSync(f.personal, "utf8"), before);
    if (when === "before") assert.equal(f.frames.length, 0);
  });
test("browse trusted nested paths and later pages but not external links or untrusted folders", async (t) => {
  const f = fixture(t);
  const workflows = join(f.cwd, ".github/workflows");
  mkdirSync(workflows, { recursive: true });
  writeFileSync(join(workflows, "rust.yml"), "fixture");
  const sibling = join(f.cwd, "..", "sibling");
  mkdirSync(sibling);
  writeFileSync(join(sibling, "outside-sentinel"), "");
  symlinkSync(sibling, join(f.cwd, "outside"));
  for (let i = 0; i < 160; i++) writeFileSync(join(f.cwd, `pkg${i}`), "");
  await f.command("init");
  const browse = (directory: string, offset = 0) =>
    f.call("setup_inspect", { scope: "project", directory, offset });
  assert.match(await browse(".github/workflows"), /rust.yml/);
  assert.match(await browse(".", 150), /pkg99/);
  for (const outside of ["outside", "../sibling", ".."]) {
    const result = await browse(outside);
    assert.match(result, /Choose a project directory/);
    assert.doesNotMatch(result, /outside-sentinel/);
  }
  f.trust(false);
  assert.doesNotMatch(await browse(".github/workflows"), /rust.yml/);
});
test("retract draft-only overrides without pinning inherited roles or discarding other revisions", async (t) => {
  const f = fixture(t);
  await f.command("setup");
  await f.call("setup_personal", {
    ...policy,
    assignments: [
      { role: "investigator", capability: "strong" },
      { role: "test-writer", effort: "high" },
    ],
  });
  await f.call("setup_personal", {
    message: "Return investigator to inherited needs",
    inheritRoles: ["investigator"],
    standard: [a, b],
  });
  await f.review("personal", ["r", "y"]);
  const saved = JSON.parse(readFileSync(f.personal, "utf8"));
  assert.deepEqual(saved.roles, {
    implementer: { capability: "light" },
    "test-writer": { effort: "high" },
  });
  assert.deepEqual(saved.capability.standard, [a, b]);
});
test("restore selected fields to disk values or inheritance while retaining other pending changes", async (t) => {
  const f = fixture(t);
  const original = {
    capability: { standard: [a] },
    effort: { low: "off" },
    roles: { implementer: { capability: "light" } },
    subscriptions: [b],
  };
  writeFileSync(f.personal, JSON.stringify(original));
  await f.command("setup");
  await f.call("setup_personal", {
    ...policy,
    preferences: {
      local: [a],
      providers: [],
      priority: "economy",
      subscriptions: [a],
    },
    assignments: [{ role: "implementer", effort: "high" }],
  });
  const revised = await f.call("setup_personal", {
    message:
      "Withdraw strong and global high and low overrides and restore coverage",
    restore: ["strong", "high", "low", "preferences", "subscriptions"],
  });
  assert.match(revised, /review personal/);
  await f.review("personal", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.personal, "utf8")), {
    ...original,
    capability: { light: [a], standard: [b, a] },
    effort: { low: "off", medium: "medium" },
    roles: { implementer: { capability: "light", effort: "high" } },
  });
});
test("undo the last pending tier and effort without leaving empty sections or pinning defaults", async (t) => {
  const f = fixture(t);
  const original = JSON.parse(readFileSync(f.personal, "utf8"));
  await f.command("setup");
  await f.call("setup_personal", {
    message: "Draft",
    strong: [b],
    medium: "high",
    assignments: [{ role: "investigator", effort: "low" }],
  });
  await f.call("setup_personal", {
    message: "Keep only the investigator change",
    restore: ["strong", "medium"],
  });
  await f.review("personal", ["r", "y"]);
  assert.deepEqual(JSON.parse(readFileSync(f.personal, "utf8")), {
    ...original,
    roles: { ...original.roles, investigator: { effort: "low" } },
  });
});
test("a rejected restore cannot be approved but a corrected revision keeps the last valid choices", async (t) => {
  const f = fixture(t);
  const before = readFileSync(f.personal, "utf8");
  await f.command("setup");
  await f.command(`allow ${b}`);
  assert.match(
    await f.call("setup_personal", {
      ...policy,
      light: [b],
      standard: [b],
      strong: [b],
      assignments: [{ role: "implementer", effort: "high" }],
      preferences: {
        priority: "economy",
        local: [],
        providers: [],
        subscriptions: [],
      },
    }),
    /review personal/,
  );
  assert.match(
    await f.call("setup_personal", {
      message: "Revert strong",
      restore: ["strong"],
    }),
    /invalid/i,
  );
  await f.review("personal", ["r", "y"]);
  assert.equal(readFileSync(f.personal, "utf8"), before);
  assert.match(
    await f.call("setup_personal", {
      message: "Keep strong, restore only global high",
      restore: ["high"],
    }),
    /review personal/,
  );
  await f.review("personal", ["r", "y"]);
  const saved = JSON.parse(readFileSync(f.personal, "utf8"));
  assert.deepEqual(saved.capability.strong, [b]);
  assert.equal(saved.roles.implementer.effort, "high");
  assert.equal(saved.setup.priority, "economy");
  assert.equal(saved.effort.high, undefined);
});
test("review shows actual context fallback for proposed ordinary and risk routes", async (t) => {
  const f = fixture(t);
  f.models[1].contextWindow = 64000;
  writeFileSync(join(f.cwd, "AGENTS.md"), "x".repeat(31000));
  await f.command("setup");
  const response = await f.call("setup_personal", {
    ...policy,
    light: [a, b],
    strong: [a, b],
  });
  await f.review("personal", [page, page, "\x1b"]);
  for (const display of [response, f.frames.join("\n")]) {
    assert.match(display, /implementer: light \(demo\/b\)/);
    assert.match(display, /Risk reviewer: strong \(demo\/b\)/);
  }
  const before = readFileSync(f.personal, "utf8");
  await f.review("personal", ["r", "y"], () =>
    writeFileSync(join(f.cwd, "AGENTS.md"), ""),
  );
  assert.equal(readFileSync(f.personal, "utf8"), before);
});
test("existing project context can disqualify the first model for an effective assignment", async (t) => {
  const f = fixture(t);
  f.models[1].contextWindow = 64000;
  writeFileSync(join(f.cwd, "AGENTS.md"), "x".repeat(31000));
  writeFileSync(
    f.personal,
    JSON.stringify({ capability: { standard: [a, b] } }),
  );
  await f.command("setup");
  const state = JSON.parse(
    await f.call("setup_inspect", { scope: "personal" }),
  );
  assert.equal(
    state.roles.find((r: { name: string }) => r.name === "implementer")
      .effective.model,
    b,
  );
});
test("only a user command releases aggregate measurements or narrows permitted routes", async (t) => {
  const f = fixture(t);
  writeFileSync(
    join(f.dir, "peanut.jsonl"),
    JSON.stringify({
      role: "implementer",
      model: a,
      attempts: 1,
      escalations: 0,
      thinking: "medium",
      ms: 900,
      verified: true,
      tokens: 100,
      cost: 0.01,
      checks: ["PRIVATE"],
    }),
  );
  await f.command("setup");
  assert.doesNotMatch(
    await f.call("setup_inspect", { scope: "personal" }),
    /PRIVATE|1\/1 verified/,
  );
  await f.command("evidence");
  assert.match(f.sent.at(-1)!, /1\/1 verified/);
  assert.doesNotMatch(f.sent.at(-1)!, /PRIVATE/);
  await f.command(`allow ${a}`);
  assert.match(
    await f.call("setup_personal", {
      ...policy,
      standard: [a, b],
      strong: [a],
    }),
    /invalid/i,
  );
});
test("wrapped commands preserve meaningful spaces and wide characters", async (t) => {
  const f = fixture(t);
  await f.command("init");
  const command = `printf ${"x".repeat(31)}    wide 界界  tail`;
  await f.call("setup_project", { ...project, test: command });
  await f.review("project", [page, "\x1b"]);
  assert.ok(
    f.frames.some((frame) => frame.replaceAll("\n", "").includes(command)),
    f.frames[0],
  );
});
test("stale file, revoked trust and invalid replacement never write", async (t) => {
  const f = fixture(t);
  await f.command("setup");
  await f.call("setup_project", project);
  await f.review("project", ["r", "y"], () => f.trust(false));
  assert.equal(existsSync(f.repo), false);
  await f.call("setup_personal", policy);
  await f.review("personal", ["r", "y"], () => writeFileSync(f.personal, "{}"));
  assert.equal(readFileSync(f.personal, "utf8"), "{}");
  for (const bad of [
    { light: ["demo/z"] },
    { standard: [a, a] },
    { medium: "max" },
    { assignments: [{ role: "ghost", capability: "light", effort: "medium" }] },
  ]) {
    await f.call("setup_personal", policy);
    assert.match(
      await f.call("setup_personal", { ...policy, ...bad }),
      /invalid/i,
    );
    await f.review("personal", ["r", "y"]);
    assert.equal(readFileSync(f.personal, "utf8"), "{}");
  }
});
