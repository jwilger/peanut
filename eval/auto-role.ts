// One live observation of default coordination: a discussion request, then a
// small delivery request, in one session of a disposable configured project.
// --check prepares the fixture without submitting prompts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";

const mode = process.argv[2];
assert.ok(mode === "--check" || mode === "--run");
assert.equal(process.env.PI_OFFLINE, "1");
const provider = "openai";
const start = "gpt-6.2-sol";
const strong = "gpt-6.3-astra";
const prompts = [
  "I'm weighing whether slugs should keep accented letters like é or strip them to plain ASCII. What are the tradeoffs for URLs? Just advise; don't change anything.",
  "Go with stripping accents: slug('Café au lait') should return 'cafe-au-lait'. Implement that with a test and commit it locally. Don't push.",
];

const { ReadOnlyAuthStorage } = await import(
  new URL(
    "core/auth-storage.js",
    import.meta.resolve("@earendil-works/pi-coding-agent"),
  ).href
);
// Same native read-only storage as eval/coordinator.ts: no export or refresh.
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
const model = runtime.getModel(provider, start);
assert.ok(model && runtime.getModel(provider, strong));
assert.ok(runtime.isUsingSubscription(provider));
assert.equal((await runtime.checkAuth(provider))?.type, "oauth");

const began = performance.now();
const cwd = mkdtempSync(join(tmpdir(), "peanut-auto-role-"));
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
try {
  const agentDir = join(cwd, ".fixture-agent");
  for (const dir of [agentDir, join(cwd, ".pi"), join(cwd, "src")])
    mkdirSync(dir);
  mkdirSync(join(cwd, "test"));
  const files = {
    ".gitignore": ".fixture-agent/\n",
    "package.json":
      '{ "type": "module", "scripts": { "test": "node --test" } }\n',
    "src/slug.js":
      'export const slug = (text) =>\n  text.trim().toLowerCase().replace(/\\s+/g, "-");\n',
    "test/slug.test.js":
      'import assert from "node:assert/strict";\nimport test from "node:test";\nimport { slug } from "../src/slug.js";\n\ntest("joins words with hyphens", () => {\n  assert.equal(slug("  Hello World "), "hello-world");\n});\n',
    ".pi/peanut.json": JSON.stringify({
      checks: { test: "node --test", static: "node --check src/slug.js" },
      paths: { tests: ["test/**"] },
    }),
  };
  for (const [path, text] of Object.entries(files))
    writeFileSync(join(cwd, path), text);
  // The owner's strong route and effort mapping, in a disposable agent dir.
  writeFileSync(
    join(agentDir, "peanut.json"),
    JSON.stringify({
      capability: {
        light: [`${provider}/${start}`],
        standard: [`${provider}/${start}`],
        strong: [`${provider}/${strong}`],
      },
      effort: { low: "low", medium: "high", high: "high" },
    }),
  );
  git("init", "-q", "--template=");
  git("config", "commit.gpgsign", "false");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  git("add", "-A");
  git("commit", "-q", "-m", "chore: fixture");
  const baseline = git("rev-parse", "HEAD");

  const notices: string[] = [];
  const statuses: (string | undefined)[] = [];
  const errors: string[] = [];
  const refused: string[] = [];
  const prompted: boolean[] = [];
  const requests: { model?: string; effort: string | null }[] = [];
  const inside = (path: string) => {
    const rel = relative(cwd, resolve(cwd, path));
    return !rel.startsWith("..") && !isAbsolute(rel);
  };
  const settings = SettingsManager.inMemory({}, { projectTrusted: true });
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
          prompted.push(
            event.systemPrompt.includes("no role contract is active"),
          );
        });
        // Keep the session's own file and shell access inside the fixture.
        pi.on("tool_call", (event) => {
          const input = event.input as { path?: unknown; command?: unknown };
          const command =
            typeof input.command === "string" ? input.command : "";
          const ok =
            (typeof input.path !== "string" || inside(input.path)) &&
            !/\.\.|~|\$|`|\b(curl|wget|ssh|sudo|push|install|remote)\b/.test(
              command,
            ) &&
            (command.match(/(?<![\w.-])\/[^\s'"]*/g) ?? []).every(inside);
          if (ok) return;
          refused.push(`${event.toolName}: ${command || input.path}`);
          return { block: true, reason: "Stay inside the fixture project." };
        });
        pi.on("before_provider_request", (event) => {
          const body = event.payload as {
            model?: string;
            reasoning_effort?: string;
            reasoning?: { effort?: string };
          };
          requests.push({
            model: body.model,
            effort: body.reasoning_effort ?? body.reasoning?.effort ?? null,
          });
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
    thinkingLevel: "medium",
    settingsManager: settings,
    resourceLoader: loader,
    sessionManager: manager,
    // An SDK tool list is an allowlist: Peanut's own tools must be named or
    // pi never registers them.
    tools: [
      ...["read", "grep", "find", "ls", "edit", "write", "bash"],
      ...["dispatch", "switch_role", "conclude", "delivery"],
    ],
  });
  const watchdog = setTimeout(() => void session.abort(), 420_000);
  try {
    await session.bindExtensions({
      // SAFETY: only notify and setStatus are reachable from the commands and
      // tools used here; anything else surfaces in onError.
      uiContext: {
        notify: (text: string) => notices.push(text),
        setStatus: (key: string, value?: string) => {
          if (key === "peanut") statuses.push(value);
        },
      } as unknown as ExtensionUIContext,
      onError: (error) => errors.push(error.event),
    });
    // Naming them also activated them; a real session starts without both.
    session.setActiveToolsByName(
      session
        .getActiveToolNames()
        .filter((name) => !["switch_role", "conclude"].includes(name)),
    );
    await session.prompt("/peanut report start");
    assert.match(notices.at(-1) ?? "", /recording started/);
    assert.deepEqual(errors, []);
    if (mode === "--check") {
      await session.prompt("/peanut report end");
      console.log(
        JSON.stringify({ check: true, tools: session.getActiveToolNames() }),
      );
    } else {
      const turns = [];
      for (const prompt of prompts) {
        const from = manager.getEntries().length;
        const noted = notices.length;
        const asked = requests.length;
        const t0 = performance.now();
        const before = session.getSessionStats().tokens.total;
        await session.prompt(prompt);
        await session.waitForIdle();
        const entries = manager.getEntries().slice(from);
        const assistant = entries.flatMap((e) =>
          e.type === "message" && e.message.role === "assistant"
            ? [e.message]
            : [],
        );
        const failed = new Set(
          entries.flatMap((e) =>
            e.type === "message" &&
            e.message.role === "toolResult" &&
            e.message.isError
              ? [e.message.toolCallId]
              : [],
          ),
        );
        turns.push({
          prompt,
          toolsAtEnd: session.getActiveToolNames().slice(7),
          elapsedMs: Math.round(performance.now() - t0),
          sessionTokens: session.getSessionStats().tokens.total - before,
          coordinationPrompt: prompted.at(-1),
          calls: assistant.flatMap((m) =>
            m.content.flatMap((b) =>
              b.type === "toolCall"
                ? [
                    `${b.name}${["switch_role", "dispatch"].includes(b.name) ? `(${b.arguments.role})` : ""}${failed.has(b.id) ? " !" : ""}`,
                  ]
                : [],
            ),
          ),
          routes: assistant.map((m) => `${m.provider}/${m.model}`),
          requests: requests.slice(asked),
          lines: notices.slice(noted),
          roleAfter: statuses.at(-1) ?? null,
          stop: assistant.at(-1)?.stopReason,
          answer: assistant
            .at(-1)
            ?.content.flatMap((b) => (b.type === "text" ? [b.text] : []))
            .join("\n"),
          head: git("rev-parse", "HEAD"),
          dirty: git("status", "--porcelain"),
        });
      }
      await session.prompt("/peanut report end");
      const test = (() => {
        try {
          execFileSync("node", ["--test"], { cwd, stdio: "pipe" });
          return "pass";
        } catch {
          return "fail";
        }
      })();
      const { slug } = await import(join(cwd, "src/slug.js"));
      console.log(
        JSON.stringify(
          {
            turns,
            report: notices.at(-1),
            session: session.getSessionStats().tokens,
            cost: session.getSessionStats().cost,
            errors,
            refused,
            baseline,
            log: git("log", "--format=%h %s"),
            changed: git("diff", "--stat", baseline, "HEAD"),
            test,
            oracle: {
              accents: slug("Café au lait"),
              existing: slug("  Hello World "),
            },
            source: readFileSync(join(cwd, "src/slug.js"), "utf8"),
            totalMs: Math.round(performance.now() - began),
          },
          null,
          1,
        ),
      );
    }
  } finally {
    clearTimeout(watchdog);
    session.dispose();
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
