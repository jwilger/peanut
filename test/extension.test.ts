import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { loadRoles } from "../src/runtime.ts";
import peanut from "../index.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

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
  for (const role of roles.values())
    assert.ok(Buffer.byteLength(role.prompt) < 5000, role.name);
  for (const file of readdirSync("knowledge"))
    assert.ok(statSync(`knowledge/${file}`).size < 1500, file);
  for (const file of [
    "index.ts",
    ...["agents", "src"].flatMap((d) => readdirSync(d).map((f) => `${d}/${f}`)),
  ])
    assert.doesNotMatch(
      readFileSync(file, "utf8"),
      /openai|anthropic|gpt-\d|claude-|qwen|splash\/|typesafe\/|jev-latest/i,
    );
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
