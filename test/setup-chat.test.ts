import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  BeforeAgentStartEvent,
  BeforeAgentStartEventResult,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionHandler,
  ToolCallEvent,
  ToolCallEventResult,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";

type Hooks = {
  before_agent_start: ExtensionHandler<
    BeforeAgentStartEvent,
    BeforeAgentStartEventResult
  >;
  tool_call: ExtensionHandler<ToolCallEvent, ToolCallEventResult>;
};

function text(content: Parameters<ExtensionAPI["sendUserMessage"]>[0]) {
  return typeof content === "string"
    ? content
    : content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

const setupGuidance =
  /\b(?:set[ -]?up|configur\w*|settings|model polic(?:y|ies))\b/i;
const projectScope =
  /\b(?:project|workspace|repo(?:sitory)?|test (?:commands?|paths?|globs?)|static checks?)\b|\.pi[/\\]peanut\.json/i;

test("/peanut setup and init open guarded normal chat until /peanut done", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "peanut-setup-chat-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "sample");
  const agentDir = join(root, "agent");
  mkdirSync(cwd);
  mkdirSync(agentDir);
  writeFileSync(join(cwd, "fixture.txt"), "read-only");
  execFileSync("git", ["init", "-q", "--template=", cwd], {
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
    },
  });

  type Command = Parameters<ExtensionAPI["registerCommand"]>[1];
  const commands = new Map<string, Command>();
  const hooks: { [K in keyof Hooks]: Hooks[K][] } = {
    before_agent_start: [],
    tool_call: [],
  };
  const denied = {
    bash: { command: "echo fixture" },
    write: { path: "fixture.txt", content: "fixture" },
    edit: { path: "fixture.txt", edits: [{ oldText: "old", newText: "new" }] },
    dispatch: {
      role: "investigator",
      objective: "Inspect fixture",
      boundary: cwd,
      result: "Notes",
    },
  };
  const sessionTools = ["read", "fixture_lookup", ...Object.keys(denied)];
  let tools = [...sessionTools];
  const userTurns: string[] = [];
  const customMessages: { text: string; startsTurn: boolean }[] = [];
  const dialogs: string[] = [];
  const notices: string[] = [];
  const dialog = (kind: string) => async () => {
    dialogs.push(kind);
  };
  const basePrompt = "You are the fixture's ordinary assistant.";
  const model = {
    provider: "fixture",
    id: "session",
    name: "Fixture model",
    contextWindow: 128_000,
    maxTokens: 8192,
    reasoning: true,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
  const ctx = {
    cwd,
    mode: "tui",
    hasUI: true,
    isIdle: () => true,
    isProjectTrusted: () => true,
    model,
    modelRegistry: { getAvailable: () => [model] },
    getSystemPrompt: () => basePrompt,
    ui: {
      setStatus() {},
      notify: (message: string) => notices.push(message),
      input: dialog("input"),
      select: dialog("select"),
      confirm: async () => {
        dialogs.push("confirm");
        return false;
      },
      editor: dialog("editor"),
      custom: dialog("custom"),
    },
  } as unknown as ExtensionCommandContext;
  register(
    {
      registerCommand: (name: string, command: Command) =>
        commands.set(name, command),
      registerTool() {},
      on<K extends keyof Hooks>(name: K, handler: Hooks[K]) {
        const handlers = hooks[name];
        handlers?.push(handler);
        return () => {
          const index = handlers?.indexOf(handler) ?? -1;
          if (index >= 0) handlers.splice(index, 1);
        };
      },
      getActiveTools: () => [...tools],
      setActiveTools: (next: string[]) => {
        tools = [...next];
      },
      sendUserMessage: ((content) => {
        userTurns.push(text(content));
      }) satisfies ExtensionAPI["sendUserMessage"],
      sendMessage: ((message, options) => {
        customMessages.push({
          text: text(message.content),
          startsTurn: !!options?.triggerTurn,
        });
      }) satisfies ExtensionAPI["sendMessage"],
    } as unknown as ExtensionAPI,
    agentDir,
  );
  const command = commands.get("peanut");
  assert.ok(command, "register exposes the /peanut command");

  async function turnGuidance(prompt: string) {
    const options: BeforeAgentStartEvent["systemPromptOptions"] = {
      cwd,
      selectedTools: [...tools],
      hiddenTools: [],
      toolSnippets: {},
      toolGuidelines: {},
      promptGuidelines: [],
      appendSystemPrompt: "",
      sections: {},
      contextFiles: [],
      skills: [],
    };
    const messages: string[] = [];
    for (const handle of hooks.before_agent_start) {
      const result = await handle(
        {
          type: "before_agent_start",
          messageType: "user",
          prompt,
          systemPrompt: options.forceSystemPrompt ?? basePrompt,
          systemPromptOptions: options,
        },
        ctx,
      );
      if (result?.systemPrompt !== undefined)
        options.forceSystemPrompt = result.systemPrompt;
      if (result?.message) messages.push(text(result.message.content));
    }
    return [
      options.forceSystemPrompt ?? options.customPrompt ?? basePrompt,
      options.appendSystemPrompt,
      ...Object.values(options.sections),
      ...options.promptGuidelines,
      ...messages,
    ]
      .filter(Boolean)
      .join("\n");
  }

  async function blocked(toolName: string, input: Record<string, unknown>) {
    const event = {
      type: "tool_call",
      toolName,
      toolCallId: toolName,
      input,
    } as const;
    for (const handle of hooks.tool_call) {
      if ((await handle(event, ctx))?.block) return true;
    }
    return false;
  }

  const followUp = "What would you suggest next?";
  const ordinary = await turnGuidance(followUp);
  const missing: string[] = [];
  let setupOpening: string[] = [];
  for (const [alias, request] of [
    ["setup", "Help me choose sensible defaults"],
    ["init", "Help me check what is missing"],
  ]) {
    const label = `/peanut ${alias}`;
    userTurns.length =
      customMessages.length =
      dialogs.length =
      notices.length =
        0;
    await command.handler(`${alias} ${request}`, ctx);
    assert.deepEqual(dialogs, [], `${label} starts without dialogs`);
    assert.deepEqual(
      readdirSync(cwd).sort(),
      [".git", "fixture.txt"],
      `${label} creates no project files`,
    );
    assert.deepEqual(
      readdirSync(agentDir),
      [],
      `${label} creates no personal settings`,
    );
    const customTurns = customMessages.filter((message) => message.startsTurn);
    if (
      userTurns.length !== 1 ||
      !userTurns[0].includes(request) ||
      customTurns.length
    ) {
      missing.push(
        `${label}: expected one pi.sendUserMessage turn carrying ${JSON.stringify(request)} and no custom turn; ` +
          `got user=${JSON.stringify(userTurns)}, custom=${JSON.stringify(customTurns)}; ` +
          `first notice line: ${notices[0]?.split("\n")[0] ?? "none"}`,
      );
      continue;
    }

    const opening = [
      userTurns[0],
      ...customMessages.map((message) => message.text),
      await turnGuidance(userTurns[0]),
    ]
      .join("\n")
      .split("\n");
    if (alias === "setup") setupOpening = opening;
    else {
      // Scope mentioned in shared setup guidance isn't an init-specific focus.
      const initOnly = opening.filter((line) => !setupOpening.includes(line));
      assert.match(
        initOnly.join("\n"),
        projectScope,
        `${label} focuses on the project`,
      );
    }
    const guidance = await turnGuidance(followUp);
    assert.notEqual(
      guidance,
      ordinary,
      `${label} retains guidance on a plain follow-up`,
    );
    assert.match(
      guidance,
      setupGuidance,
      `${label} follow-up guidance concerns setup`,
    );
    for (const tool of sessionTools)
      assert.ok(
        tools.includes(tool),
        `${label} preserves ${tool} in the session`,
      );
    assert.equal(
      await blocked("read", { path: "fixture.txt" }),
      false,
      `${label} allows reads`,
    );
    assert.equal(
      await blocked("fixture_lookup", {}),
      false,
      `${label} allows unrelated tools`,
    );
    for (const [tool, input] of Object.entries(denied))
      assert.equal(
        await blocked(tool, input),
        true,
        `${label} blocks ${tool} during setup`,
      );

    await command.handler("done", ctx);
    assert.equal(
      await turnGuidance(followUp),
      ordinary,
      "/peanut done restores ordinary turn guidance",
    );
    assert.deepEqual(
      [...tools].sort(),
      [...sessionTools].sort(),
      "/peanut done restores session tools",
    );
    for (const [tool, input] of Object.entries(denied))
      assert.equal(
        await blocked(tool, input),
        false,
        `/peanut done lifts the setup block on ${tool}`,
      );
  }
  assert.equal(missing.length, 0, missing.join("\n"));
});
