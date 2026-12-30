import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadRoles } from "peanut-core/runtime";
import peanut, { register } from "../index.ts";
import { reviewUI } from "./review-ui.ts";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";

test("full lifecycle fits starting context limits and has no pinned models", () => {
  const roles = loadRoles();
  assert.deepEqual([...roles.keys()].sort(), [
    "deliverer",
    "facilitator",
    "implementer",
    "investigator",
    "project-manager",
    "reviewer",
    "test-writer",
    "verifier",
  ]);
  for (const role of roles.values()) {
    const limit = role.name === "project-manager" ? 6500 : 5000;
    assert.ok(Buffer.byteLength(role.prompt) < limit, role.name);
  }
  for (const entry of readdirSync("core/knowledge", { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const bytes = statSync(`core/knowledge/${entry.name}`).size;
    assert.ok(bytes < 1500, entry.name);
  }
  for (const file of [
    "packages/pi/index.ts",
    ...[
      "core/agents",
      "core/src",
      "packages/pi/src",
      "packages/opencode/src",
    ].flatMap((d) => readdirSync(d).map((f) => `${d}/${f}`)),
  ])
    assert.doesNotMatch(
      readFileSync(file, "utf8"),
      /openai|anthropic|gpt-\d|claude-|qwen|splash\/|typesafe\/|jev-latest/i,
    );
});
test("the project manager receives delegation guidance and the test-writer starts at strong capability", () => {
  const roles = loadRoles();
  const manager = roles.get("project-manager");
  assert.ok(manager);
  const guidance = manager.topics.get("delegation");
  assert.ok(guidance);
  assert.ok(manager.prompt.includes(guidance));
  assert.equal(roles.get("test-writer")?.needs.capability, "strong");
});

test("pi exposes role and reporting commands and contract tools", () => {
  const names: string[] = [];
  peanut({
    registerCommand: (name: string) => names.push(name),
    registerTool: ({ name }: { name: string }) => names.push(name),
    on: () => {},
  } as unknown as ExtensionAPI);
  for (const name of ["peanut", "role", "dispatch", "conclude"])
    assert.ok(names.includes(name));
});

test("/peanut advertises its commands and explains role model selection", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "peanut-onboarding-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, "AGENTS.md"), "Test instructions\n");

  type RegisterCommand = ExtensionAPI["registerCommand"];
  const commands = new Map<string, Parameters<RegisterCommand>[1]>();
  register(
    {
      registerCommand: (...args: Parameters<RegisterCommand>) => {
        commands.set(...args);
      },
      registerTool: () => {},
      on: () => {},
    } as unknown as ExtensionAPI,
    cwd,
  );
  const notices: string[] = [];
  const models = ["session", "later", "next"].map((id) => ({
    provider: "fixture",
    id,
    contextWindow: 32_000,
  }));
  const ctx = {
    cwd,
    hasUI: true,
    isProjectTrusted: () => true,
    model: models[0],
    modelRegistry: { getAvailable: () => models },
    ui: { notify: (text: string) => notices.push(text) },
  } as unknown as ExtensionCommandContext;
  const command = commands.get("peanut");
  assert.ok(command);
  await command.handler("", ctx);
  const help = notices.splice(0).join("\n");

  writeFileSync(
    join(cwd, "peanut.json"),
    JSON.stringify({
      capability: {
        light: ["fixture/preferred", "fixture/next", "fixture/later"],
      },
      effort: { high: "minimal" },
      roles: { implementer: { capability: "light", effort: "high" } },
    }),
  );
  await command.handler("models", ctx);
  const table = notices.join("\n");
  const row = (role: string) =>
    table.split("\n").find((line) => line.includes(role)) ?? "";
  const session = row("test-writer");
  const fallback = row("implementer");

  // The existing model, thinking and size information still reaches the user.
  assert.match(session, /fixture\/session\b/);
  assert.match(fallback, /fixture\/next\b/);
  assert.match(fallback, /\bminimal\b/i);
  for (const line of [session, fallback]) {
    assert.match(line, /\b[1-9]\d*\s*B\b.*AGENTS\.md\D*18\s*B\b/i);
  }

  const missing = ["setup", "init", "models", "report"]
    .filter((name) => !new RegExp(`\\b${name}\\b`, "i").test(help))
    .map((name) => `bare /peanut advertises ${name}`);
  if (!/\bstrong\b/i.test(session) || !/\bmedium\b/i.test(session))
    missing.push(
      "unmapped test-writer shows the strong tier and medium effort",
    );
  if (
    !/\b(session default|default.{0,20}session|unmapped|no mapping)\b/i.test(
      session,
    )
  )
    missing.push("unmapped role explains the session default");
  if (!/\blight\b/i.test(fallback) || !/\bhigh\b/i.test(fallback))
    missing.push("mapped role shows the light tier and high effort");
  if (
    !/fixture\/preferred\b/i.test(fallback) ||
    !/\b(unavailable|not available|missing|not found|not in the catalog)\b/i.test(
      fallback,
    )
  )
    missing.push("mapped role explains why it skipped fixture/preferred");
  assert.deepEqual(
    missing,
    [],
    `Missing onboarding output.\nBare: ${help}\nModels: ${session}\n${fallback}`,
  );
});

test("/peanut explains thinking support and clamping for a sparse model", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "peanut-thinking-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));

  // pi-ai treats null levels as unsupported and requires explicit opt-in
  // for xhigh and max. This model can run only off or high.
  const model = {
    provider: "fixture",
    id: "sparse-reasoning",
    contextWindow: 128_000,
    reasoning: true,
    thinkingLevelMap: { minimal: null, low: null, medium: null },
    cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
  };
  const id = `${model.provider}/${model.id}`;
  type Registration = Parameters<ExtensionAPI["registerCommand"]>;
  const commands = new Map<string, Registration[1]>();
  register(
    {
      registerCommand: (...args: Registration) => commands.set(...args),
      registerTool: () => {},
      on: () => {},
    } as unknown as ExtensionAPI,
    cwd,
  );
  const command = commands.get("peanut");
  assert.ok(command, "extension registers /peanut");
  let preview = "";
  const notices: string[] = [];
  const ctx = {
    cwd,
    hasUI: true,
    isProjectTrusted: () => true,
    model,
    modelRegistry: { getAvailable: () => [model] },
    ui: {
      input: async () => "",
      select: async (_title: string, options: string[]) => options[0],
      custom: reviewUI(async (_title: string, message: string) => {
        preview = message;
        return false;
      }),
      notify: (text: string) => notices.push(text),
    },
  } as unknown as ExtensionCommandContext;
  await command.handler("manual personal", ctx);
  assert.ok(
    preview.includes(id),
    `Expected ${id} in setup preview: ${preview}`,
  );

  notices.length = 0;
  await command.handler("models", ctx);
  const table = notices.join("\n");
  const row =
    table.split("\n").find((line) => /\btest-writer\b/.test(line)) ?? "";
  assert.ok(row.includes(id), `Expected test-writer to select ${id}: ${table}`);

  const missing: string[] = [];
  if (!/\boff\b/i.test(preview) || !/\bhigh\b/i.test(preview))
    missing.push("setup preview lists off and high as supported levels");
  if (
    !/\bmedium\b\s*(?:→|->)\s*\bhigh\b|\bmedium\b.*\b(?:effective|resolved?|clamped?)\b.*\bhigh\b|\bhigh\b.*\brequested\s*[:=]?\s*medium\b/i.test(
      row,
    )
  )
    missing.push("models explains medium requested and high effective");
  assert.deepEqual(missing, [], `Setup preview:\n${preview}\nModels: ${row}`);
});
