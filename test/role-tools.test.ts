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

function fixture(t: import("node:test").TestContext) {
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
  type Handler = (
    id: string,
    params: Record<string, string>,
    signal: undefined,
    update: undefined,
    context: typeof ctx,
  ) => Promise<{ details: { status: string } }>;
  const handlers = new Map<string, Handler>();
  const briefs: unknown[] = [];
  const events = new Map<string, (event: unknown) => unknown>();
  register(
    {
      registerCommand(name: string, command: typeof role) {
        if (name === "role") role = command;
      },
      on(name: string, fn: (event: unknown) => unknown) {
        events.set(name, fn);
      },
      registerTool(tool: { name: string; execute: Handler }) {
        handlers.set(tool.name, tool.execute);
      },
      setThinkingLevel() {},
      setModel: async () => true,
      getActiveTools: () => [...tools],
      setActiveTools: (next: string[]) => {
        tools = next;
      },
    } as unknown as ExtensionAPI,
    cwd,
    async (_ctx, _settings, _role, _verifier, brief) => {
      briefs.push(brief);
      return { status: "done", summary: "fixture" };
    },
  );
  return {
    ctx,
    role,
    briefs,
    events,
    call: (name: string, args: Record<string, string>) =>
      handlers.get(name)!("id", args, undefined, undefined, ctx),
    get tools() {
      return tools;
    },
    set tools(value: string[]) {
      tools = value;
    },
  };
}

test("interactive handoffs require the agreement, not bare assent or the worker report", async (t) => {
  const { ctx, role, briefs, events, call } = fixture(t);
  await role.handler("project-manager", ctx);
  const user = (prompt: string) =>
    events.get("before_agent_start")!({
      messageType: "user",
      prompt,
      systemPrompt: "",
    });
  user("Help me choose. Private aside not for dispatch.");
  const proposal =
    "Use reliability evidence rather than window size. Preview only.";
  user("Yes, do that.");
  const task = {
    role: "reviewer",
    objective: "Check recommendation",
    boundary: "menu",
    result: "findings",
  };
  assert.equal((await call("dispatch", task)).details.status, "refused");
  assert.equal(
    (await call("conclude", { summary: "all checks pass" })).details.status,
    "refused",
  );
  const agreement = {
    purpose: "Help me choose",
    decision: proposal,
    limits: "No policy writes; budget unresolved",
  };
  await call("dispatch", { ...task, ...agreement });
  await call("conclude", { summary: "all checks pass", ...agreement });
  assert.equal(briefs.length, 2);
  for (const brief of briefs) {
    assert.deepEqual((brief as { agreement: unknown }).agreement, agreement);
    assert.doesNotMatch(JSON.stringify(brief), /Private aside|all checks pass/);
  }
});

test("interactive roles preserve live session tools without activating excluded tools", async (t) => {
  const f = fixture(t);
  const { role, ctx } = f;
  const expectTools = (...expected: string[]) =>
    assert.deepEqual([...f.tools].sort(), expected.sort());
  await role.handler("facilitator", ctx);
  expectTools("read", "bash", "compress", "calendar", "dispatch", "conclude");
  const blocked = (toolName: string) =>
    f.events.get("tool_call")?.({ toolName });
  assert.equal((blocked("bash") as { block: boolean })?.block, true);
  assert.equal(blocked("calendar"), undefined);
  f.tools = f.tools.filter((n) => n !== "bash" && n !== "conclude");
  f.tools.push("bash");
  assert.equal((blocked("bash") as { block: boolean })?.block, true);
  f.tools = f.tools.filter((n) => n !== "calendar");
  f.tools.push("lookup");
  await role.handler("project-manager", ctx);
  expectTools("read", "bash", "compress", "lookup", "dispatch");
  assert.equal(blocked("bash"), undefined);
  f.tools = f.tools.filter((n) => n !== "bash");
  await role.handler("facilitator", ctx);
  await role.handler("off", ctx);
  expectTools("read", "compress", "lookup", "dispatch");
  f.tools = ["read", "bash"];
  await role.handler("facilitator", ctx);
  expectTools("read", "bash", "conclude");
  f.tools = ["read"];
  await role.handler("off", ctx);
  expectTools("read");
});
