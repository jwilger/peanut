import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";

test("interactive roles preserve live session tools without activating excluded tools", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "role-tools-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", cwd]);
  const model = {
    provider: "fixture",
    id: "model",
    reasoning: true,
    contextWindow: 64000,
    maxTokens: 8192,
  };
  const ctx = {
    cwd,
    model,
    isIdle: () => true,
    modelRegistry: { getAvailable: () => [model] },
    ui: { setStatus() {}, notify() {} },
  } as unknown as ExtensionCommandContext;
  let tools = ["read", "bash", "compress", "calendar", "dispatch"];
  let role!: Parameters<ExtensionAPI["registerCommand"]>[1];
  register(
    {
      registerCommand(name: string, command: typeof role) {
        if (name === "role") role = command;
      },
      on() {},
      registerTool() {},
      setThinkingLevel() {},
      setModel: async () => true,
      getActiveTools: () => [...tools],
      setActiveTools: (next: string[]) => {
        tools = next;
      },
    } as unknown as ExtensionAPI,
    cwd,
  );
  const expectTools = (...expected: string[]) =>
    assert.deepEqual([...tools].sort(), expected.sort());
  await role.handler("facilitator", ctx);
  expectTools("read", "compress", "calendar", "dispatch", "conclude");
  tools = tools.filter((n) => n !== "calendar");
  tools.push("lookup");
  await role.handler("project-manager", ctx);
  expectTools("read", "bash", "compress", "lookup", "dispatch", "conclude");
  tools = tools.filter((n) => n !== "bash");
  await role.handler("facilitator", ctx);
  await role.handler("off", ctx);
  expectTools("read", "compress", "lookup", "dispatch");
  tools = ["read", "bash"];
  await role.handler("facilitator", ctx);
  expectTools("read", "conclude");
  await role.handler("off", ctx);
  expectTools("read", "bash");
});
