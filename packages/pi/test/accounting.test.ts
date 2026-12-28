import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  SessionManager,
  type ExtensionAPI,
  type ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";

function usage(input: number, cacheRead: number, output: number, price = 0.25) {
  return {
    input,
    cacheRead,
    output,
    cacheWrite: 0,
    totalTokens: input + cacheRead + output,
    cost: {
      input: price,
      cacheRead: 0,
      cacheWrite: 0,
      output: 0,
      total: price,
    },
  };
}

test("reports a closed assignment separately from lifetime and historical dispatch totals", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "peanut-accounting-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const events = new Map<
    string,
    (event: unknown, ctx: ExtensionCommandContext) => void
  >();
  const commands = new Map<
    string,
    Parameters<ExtensionAPI["registerCommand"]>[1]
  >();
  register(
    {
      registerCommand: (...args: Parameters<ExtensionAPI["registerCommand"]>) =>
        commands.set(...args),
      registerTool() {},
      on: (
        name: string,
        handler: (event: unknown, ctx: ExtensionCommandContext) => void,
      ) => events.set(name, handler),
    } as unknown as ExtensionAPI,
    cwd,
  );
  const messages: string[] = [];
  const manager = SessionManager.inMemory(cwd);
  const model = { provider: "fixture", id: "model", contextWindow: 32000 };
  let idle = true;
  const ctx = {
    cwd,
    sessionManager: manager,
    model,
    modelRegistry: { getAvailable: () => [model] },
    isIdle: () => idle,
    hasUI: true,
    ui: { notify: (s: string) => messages.push(s) },
  } as unknown as ExtensionCommandContext;
  const command = async (args: string) => {
    messages.length = 0;
    await commands.get("peanut")!.handler(args, ctx);
    return messages.join("\n");
  };
  const say = (
    tokens: ReturnType<typeof usage>,
    stopReason: "stop" | "error" = "stop",
    route: {
      model: string;
      thinkingLevel?: "high" | "medium";
      responseModel?: string;
    } = { model: "model" },
  ) =>
    manager.appendMessage({
      role: "assistant",
      content: [],
      api: "openai-completions",
      provider: "fixture",
      ...route,
      stopReason,
      usage: tokens,
      timestamp: 0,
    });
  const prior = say(usage(1000, 100, 1));
  const historical = {
    role: "implementer",
    model: "fixture/old",
    thinking: "high",
    attempts: 1,
    escalations: 0,
    checks: [],
    verdict: "done",
    cost: 1,
    tokens: 5000,
    ms: 85,
    verified: true,
  };
  writeFileSync(join(cwd, "peanut.jsonl"), JSON.stringify(historical) + "\n");
  assert.match(await command("report"), /fixture\/old/);
  assert.match(await command("report start"), /started/i);
  say(usage(4, 2, 1, 0), "error");
  const current = say(usage(10, 1, 2), "stop", {
    model: "primary",
    thinkingLevel: "high",
    responseModel: "served",
  });
  manager.appendUsage("another-tool", "fixture", "other", usage(3, 0, 3));
  manager.appendCompaction(
    "fixture",
    current,
    9000,
    undefined,
    false,
    usage(1, 0, 1),
  );
  events.get("session_compact_failed")?.({ aborted: false }, ctx);
  manager.branch(prior);
  idle = false;
  assert.match(await command("report end"), /idle/i);
  idle = true;
  const closed = await command("report end");
  assert.match(
    closed,
    /Coordinator: 20 tokens \(14 input, 3 cache read, 0 cache write, 3 output\)/,
  );
  assert.match(
    closed,
    /Compaction\/summaries: 2 tokens.*partial: 1 missing token reading/,
  );
  assert.match(closed, /Other native usage: 6 tokens/);
  assert.match(
    closed,
    /Coordinator route fixture\/model \(effort unknown\): 1 turn\(s\), 7 tokens/,
  );
  assert.match(
    closed,
    /Coordinator route fixture\/primary high → served: 1 turn\(s\), 13 tokens/,
  );
  assert.match(closed, /Total: 28 tokens/);
  assert.match(closed, /price unknown/i);
  assert.match(closed, /no conclude outcome/i);
  assert.doesNotMatch(closed, /fixture\/old|\b(?:1101|5000) tokens/);
  say(usage(9000, 0, 1));
  assert.equal(await command("report"), closed);
  assert.match(await command("report history"), /fixture\/old/);

  await command("report start");
  for (const thinkingLevel of ["high", "medium", "high"] as const)
    say(usage(4, 3, 1), "stop", { model: "primary", thinkingLevel });
  const mixed = await command("report end");
  assert.match(mixed, /fixture\/primary high: 2 turn\(s\), 16 tokens/);
  assert.match(mixed, /fixture\/primary medium: 1 turn\(s\), 8 tokens/);
  assert.match(mixed, /Total: 24 tokens .*\$0\.750000/);
  assert.doesNotMatch(mixed, /served|effort unknown/);
});
