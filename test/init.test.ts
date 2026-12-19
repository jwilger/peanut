import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";
import { reviewUI } from "./review-ui.ts";

const discovered = {
  checks: { test: "npm test", static: "npm run check" },
  paths: { tests: ["test/**"] },
};

function project(
  t: TestContext,
  {
    existing,
    hasTestScript = true,
    manual = false,
  }: { existing?: string; hasTestScript?: boolean; manual?: boolean } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "peanut-init-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "project");
  const agent = join(root, "agent");
  const path = join(cwd, ".pi", "peanut.json");
  const ran = join(cwd, "script-ran");
  mkdirSync(join(cwd, "test"), { recursive: true });
  mkdirSync(agent);
  writeFileSync(join(cwd, "test", "example.test.js"), "");
  writeFileSync(
    join(cwd, "tripwire.cjs"),
    `require('node:fs').writeFileSync(${JSON.stringify(ran)}, 'ran');`,
  );
  writeFileSync(
    join(cwd, "package.json"),
    JSON.stringify({
      scripts: {
        ...(hasTestScript ? { test: "node tripwire.cjs" } : {}),
        check: "node tripwire.cjs",
      },
    }),
  );
  if (manual) {
    rmSync(join(cwd, "test"), { recursive: true });
    rmSync(join(cwd, "package.json"));
  }
  if (existing !== undefined) {
    mkdirSync(join(cwd, ".pi"));
    writeFileSync(path, existing);
  }
  const read = () =>
    existsSync(path) ? readFileSync(path, "utf8") : undefined;
  type Command = Parameters<ExtensionAPI["registerCommand"]>[1];
  const commands = new Map<string, Command>();
  let execCalls = 0;
  register(
    {
      registerCommand: (name: string, command: Command) =>
        commands.set(name, command),
      registerTool: () => {},
      on: () => {},
      exec: async () => {
        execCalls++;
        throw new Error("init must not execute commands");
      },
    } as unknown as ExtensionAPI,
    agent,
  );
  const command = commands.get("peanut");
  assert.ok(command, "extension registers /peanut");

  const run = async ({
    trusted = true,
    approve = true,
    answer,
  }: {
    trusted?: boolean;
    approve?: boolean;
    answer?: string | string[];
  } = {}) => {
    const before = read();
    const prompts: string[] = [];
    const notices: string[] = [];
    const previews: string[] = [];
    const atConfirm: (string | undefined)[] = [];
    const model = { provider: "fixture", id: "offline", contextWindow: 32_000 };
    const ctx = {
      cwd,
      hasUI: true,
      isProjectTrusted: () => trusted,
      model,
      modelRegistry: { getAvailable: () => [model] },
      ui: {
        input: async () => {
          prompts.push("input");
          return Array.isArray(answer) ? answer.shift() : answer;
        },
        custom: reviewUI(async (title: string, message: string) => {
          prompts.push("confirm");
          previews.push(`${title}\n${message}`);
          atConfirm.push(read());
          return approve;
        }),
        notify: (message: string) => notices.push(message),
      },
    } as unknown as ExtensionCommandContext;
    await assert.doesNotReject(
      () => command.handler("manual project", ctx),
      "init errors should be reported via ui.notify, not thrown",
    );
    const after = read();
    assert.equal(execCalls, 0, "init must not call pi.exec");
    assert.equal(
      existsSync(ran),
      false,
      "init must not run either package script",
    );
    return { path, before, after, prompts, notices, previews, atConfirm };
  };
  return Object.assign(run, { path });
}

function assertSaved(
  result: Awaited<ReturnType<ReturnType<typeof project>>>,
  expected: unknown,
  prompts = ["confirm"],
) {
  assert.deepEqual(
    result.prompts,
    prompts,
    `expected init prompts; ui.notify: ${result.notices.join("\n").slice(0, 200)}`,
  );
  assert.deepEqual(
    result.atConfirm,
    [result.before],
    "confirmation must precede any change",
  );
  assert.ok(result.after, "approval writes project settings");
  assert.deepEqual(JSON.parse(result.after), expected);
  assert.ok(
    result.previews[0]?.includes(result.path),
    "confirmation names the target path",
  );
  assert.ok(
    result.previews[0]?.includes(result.after.trimEnd()),
    "confirmation shows the exact JSON saved",
  );
}

test("registered /peanut manual project writes only trusted, confirmed project settings", async (t) => {
  await t.test(
    "asks for missing static checks and test paths outside npm",
    async (t) => {
      const init = project(t, { manual: true });
      assert.equal((await init({ answer: ["make test"] })).after, undefined);
      assertSaved(
        await init({ answer: ["make test", "make lint", "spec/**"] }),
        {
          checks: { test: "make test", static: "make lint" },
          paths: { tests: ["spec/**"] },
        },
        ["input", "input", "input", "confirm"],
      );
    },
  );
  await t.test(
    "discovers npm checks and test paths, previews them, and reruns without changing settings",
    async (t) => {
      const init = project(t);
      const saved = await init();
      assertSaved(saved, discovered);
      assert.equal(
        (await init()).after,
        saved.after,
        "rerunning init leaves the saved file unchanged",
      );
    },
  );

  await t.test(
    "fills missing settings without replacing custom or unrelated settings",
    async (t) => {
      const custom = {
        checks: { test: "node tripwire.cjs", lint: "node tripwire.cjs lint" },
        paths: { tests: ["spec/**"], docs: ["docs/**"] },
        context: false,
      };
      assertSaved(await project(t, { existing: JSON.stringify(custom) })(), {
        ...custom,
        checks: { ...custom.checks, static: discovered.checks.static },
      });
    },
  );

  await t.test(
    "declining the proposal leaves the project config absent",
    async (t) => {
      const result = await project(t)({ approve: false });
      assert.deepEqual(
        result.prompts,
        ["confirm"],
        "declining must actually reach confirmation",
      );
      assert.equal(result.after, undefined);
    },
  );

  await t.test("an untrusted project is not prompted or written", async (t) => {
    for (const existing of [undefined, '{"context":false}\n']) {
      const result = await project(t, { existing })({ trusted: false });
      assert.deepEqual(result.prompts, []);
      assert.equal(result.after, existing);
    }
  });

  await t.test(
    "asks only for the missing test command and supports cancellation",
    async (t) => {
      const init = project(t, { hasTestScript: false });
      const cancelled = await init();
      assert.deepEqual(
        cancelled.prompts,
        ["input"],
        "undefined input must stop before confirmation",
      );
      assert.equal(cancelled.after, undefined);
      const testCommand = "node --test";
      assertSaved(
        await init({ answer: testCommand }),
        {
          ...discovered,
          checks: { ...discovered.checks, test: testCommand },
        },
        ["input", "confirm"],
      );
    },
  );

  await t.test(
    "notifies rather than replacing an invalid existing config",
    async (t) => {
      const existing = "{";
      const result = await project(t, { existing })();
      assert.ok(
        result.notices.some(Boolean),
        "init reports a config error via ui.notify",
      );
      assert.deepEqual(result.prompts, []);
      assert.equal(result.after, existing);
    },
  );

  await t.test(
    "refuses existing and dangling config symlinks before preview",
    async (t) => {
      const outcomes = [];
      for (const kind of ["existing", "dangling"]) {
        const init = project(t);
        const { path } = init;
        const target = `${path}.target`;
        const contents = kind === "existing" ? "{}\n" : undefined;
        mkdirSync(dirname(path));
        if (contents !== undefined) writeFileSync(target, contents);
        symlinkSync(target, path);

        const { previews, notices } = await init();
        outcomes.push({
          kind,
          previewed: previews.length > 0,
          notified: notices.some(Boolean),
          linkPreserved:
            lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ===
              true && readlinkSync(path) === target,
          targetPreserved:
            (existsSync(target) ? readFileSync(target, "utf8") : undefined) ===
            contents,
        });
      }
      assert.deepEqual(
        outcomes,
        ["existing", "dangling"].map((kind) => ({
          kind,
          previewed: false,
          notified: true,
          linkPreserved: true,
          targetPreserved: true,
        })),
      );
    },
  );
});
