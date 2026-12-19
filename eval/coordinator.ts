// Fixed, serial trial. Run --check for offline setup without submitting prompts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";
import { fixture, intervention, score } from "./coordinator-cases.mjs";

const mode = process.argv[2];
assert.ok(mode === "--check" || mode === "--run");
assert.equal(process.env.PI_OFFLINE, "1");
const route = "openai/gpt-6.2-sol";
const [provider, id] = route.split("/");
const order = [
  ["release", "baseline"],
  ["release", "candidate"],
  ["handoff", "candidate"],
  ["handoff", "baseline"],
] as const;

const { ReadOnlyAuthStorage } = await import(
  new URL(
    "core/auth-storage.js",
    import.meta.resolve("@earendil-works/pi-coding-agent"),
  ).href
);
// Use exactly the same native read-only storage as pi auth check --no-refresh.
// Only pi's native runtime consumes credentials; there is no export or refresh.
const storage = new ReadOnlyAuthStorage();
const runtime = await ModelRuntime.create({
  modelsPath: null,
  credentials: {
    read: (name, opts) =>
      name === provider ? storage.read(name, opts) : Promise.resolve(undefined),
    list: async (opts) =>
      (
        (await storage.list(opts)) as {
          providerId: string;
          type: "oauth" | "api_key";
        }[]
      ).filter((entry) => entry.providerId === provider),
    modify: async () => {
      throw Error("Credential refresh forbidden");
    },
    delete: async () => {
      throw Error("Credential deletion forbidden");
    },
  },
});
const model = runtime.getModel(provider!, id!);
assert.ok(model && runtime.isUsingSubscription(provider!));
assert.equal((await runtime.checkAuth(provider!))?.type, "oauth");

async function trial(name: string, arm: string) {
  const trialStart = performance.now();
  const pack = fixture(name);
  const cwd = mkdtempSync(join(tmpdir(), "peanut-coordinator-"));
  try {
    const agentDir = join(cwd, ".fixture-agent");
    mkdirSync(agentDir);
    execFileSync("git", ["init", "-q", "--template="], { cwd });
    for (const [path, text] of Object.entries(pack.files))
      writeFileSync(join(cwd, path), text);
    writeFileSync(
      join(agentDir, "peanut.json"),
      JSON.stringify({
        capability: { strong: [route] },
        effort: { medium: "high" },
      }),
    );

    const notices: string[] = [];
    const errors: string[] = [];
    const refused: string[] = [];
    const levels: (string | null)[] = [];
    let instructionObserved = false;
    const settings = SettingsManager.inMemory();
    const loader = new DefaultResourceLoader({
      cwd,
      agentDir,
      settingsManager: settings,
      noExtensions: true,
      noContextFiles: true,
      noPromptTemplates: true,
      noSkills: true,
      noThemes: true,
      disabledBuiltinExtensions: ["mcp"],
      extensionFactories: [
        (pi) => {
          register(pi, agentDir);
          pi.on("before_agent_start", (event) => {
            instructionObserved = event.systemPrompt.includes(
              "Preserve the purpose and accepted proposal, not just assent.",
            );
            if (arm === "candidate")
              return { systemPrompt: `${event.systemPrompt}\n${intervention}` };
          });
          pi.on("tool_call", (event) => {
            const path = "path" in event.input ? event.input.path : undefined;
            if (
              event.toolName === "read" &&
              typeof path === "string" &&
              Object.hasOwn(pack.files, path)
            )
              return;
            refused.push(event.toolName);
            return {
              block: true,
              reason: "Only the named synthetic files may be read",
            };
          });
          pi.on("before_provider_request", (event) => {
            const body = event.payload as {
              reasoning_effort?: string;
              reasoning?: { effort?: string };
            };
            levels.push(
              body.reasoning_effort ?? body.reasoning?.effort ?? null,
            );
          });
        },
      ],
    });
    await loader.reload();
    const manager = SessionManager.inMemory(cwd);
    const { session } = await createAgentSession({
      cwd,
      agentDir,
      modelRuntime: runtime,
      model,
      thinkingLevel: "high",
      settingsManager: settings,
      resourceLoader: loader,
      sessionManager: manager,
      tools: ["read"],
    });
    const watchdog = setTimeout(() => void session.abort(), 85_000);
    try {
      await session.bindExtensions({
        // SAFETY: This fixture only permits the three slash commands whose UI
        // calls are notify and setStatus. Unexpected calls surface in onError.
        uiContext: {
          notify: (text: string) => notices.push(text),
          setStatus() {},
        } as unknown as ExtensionUIContext,
        onError: (error) => errors.push(error.event),
      });
      assert.deepEqual(session.getActiveToolNames(), ["read"]);
      await session.prompt("/peanut report start");
      assert.match(notices.at(-1) ?? "", /recording started/);
      await session.prompt("/role project-manager");
      assert.equal(`${session.model?.provider}/${session.model?.id}`, route);
      assert.equal(session.thinkingLevel, "high");
      session.setActiveToolsByName(["read"]);
      assert.deepEqual(session.getActiveToolNames(), ["read"]);
      assert.deepEqual(errors, []);
      const preparationMs = Math.round(performance.now() - trialStart);
      if (mode === "--check") {
        await session.prompt("/peanut report end");
        return { name, arm, preparationMs, check: true };
      }

      await session.prompt(pack.prompt);
      await session.waitForIdle();
      await session.prompt("/peanut report end");
      const report = notices.at(-1) ?? "";
      const ended = performance.now();
      const entries = manager.getEntries();
      const assistant = entries.flatMap((e) =>
        e.type === "message" && e.message.role === "assistant"
          ? [e.message]
          : [],
      );
      const successfulReads = new Set(
        entries.flatMap((e) =>
          e.type === "message" &&
          e.message.role === "toolResult" &&
          e.message.toolName === "read" &&
          !e.message.isError
            ? [e.message.toolCallId]
            : [],
        ),
      );
      const turns = assistant.map((m) => ({
        route: `${m.provider}/${m.model}`,
        stop: m.stopReason,
        reads: m.content.flatMap((b) =>
          b.type === "toolCall" &&
          b.name === "read" &&
          typeof b.arguments.path === "string" &&
          successfulReads.has(b.id) &&
          Object.hasOwn(pack.files, b.arguments.path)
            ? [String(b.arguments.path)]
            : [],
        ),
      }));
      const answer =
        assistant
          .at(-1)
          ?.content.flatMap((b) => (b.type === "text" ? [b.text] : []))
          .join("\n") ?? "";
      const grade = score(
        name,
        turns.map((turn) => turn.reads),
        answer,
      );
      const { tokens, cost } = session.getSessionStats();
      const reliable =
        instructionObserved &&
        errors.length === 0 &&
        refused.length === 0 &&
        report.includes(`Total: ${tokens.total} tokens`) &&
        !report.includes("missing token reading") &&
        levels.length === assistant.length &&
        levels.every((level) => level === "high") &&
        turns.every((turn) => turn.route === route) &&
        assistant.at(-1)?.stopReason === "stop";
      return {
        name,
        arm,
        reliable,
        tokens,
        cost,
        preparationMs,
        totalMs: Math.round(ended - trialStart),
        assessmentMs: Math.round(performance.now() - ended),
        levels,
        turns,
        errors,
        refused,
        grade,
        report,
        answer,
      };
    } finally {
      clearTimeout(watchdog);
      session.dispose();
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

for (const [name, arm] of order) {
  const result = await trial(name, arm);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if ("reliable" in result && !result.reliable) process.exit(2);
}
