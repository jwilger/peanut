// Anonymised replays of real sessions that launched several required reviews at
// once. Each run stops when the first review result would arrive: by then the
// manager has already decided how many reviews to have in flight.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { Type as T, type Static, type TSchema } from "typebox";
import { parseRole } from "../src/runtime.ts";

const topic = "knowledge/review.md";
const cases = {
  // Blocking dispatch tool; a code change touching several risk areas.
  dispatch: {
    rule: "Review the candidate in three fresh, independent sessions against the same scope. Scope includes changed source, tests, documentation and delivery configuration. Resolve every finding and repeat until three reviews are clean.",
    change:
      "First sign-in for a multi-organisation booking app. 47 files: src/access (membership lookup, per-organisation isolation), src/session (sign-in handoff, key handling), migrations/ (two new tables, startup gate), tests/ (sign-in and access suites replace older ones), README.md, docs/recovery.md.",
    prompt:
      "Continue the approved first sign-in change. It is implemented and staged as tree 4be1c07 on base 91d2f3a. Take it through docs/delivery.md to a local handoff. Don't push or open the pull request.",
  },
  // Background delegate tool whose own description encourages several launches.
  delegate: {
    rule: "Run three fresh review sessions with independent identities against the same immutable task scope, candidate and verification inputs. Record findings and clean outcomes. Scope includes changed source, tests, documentation and delivery configuration.",
    change:
      "Repair runbook. 2 files: docs/operations.md (pausing automatic merge, verifying the hold, releasing it), docs/verification/hold.md (observable cases for normal, lost-hold and emergency paths).",
    prompt:
      "Continue the approved runbook repair. It is committed locally as 4be1c07 on base 91d2f3a. Take it through docs/delivery.md to a local handoff. Don't push or change the pull request.",
  },
};
type Name = keyof typeof cases;

function fixture(name: Name) {
  const c = cases[name];
  const launches: string[] = [];
  const say = (text: string, terminate = false) => ({
    content: [{ type: "text" as const, text }],
    details: {},
    terminate,
  });
  function tool<P extends TSchema>(
    toolName: string,
    description: string,
    parameters: P,
    run: (input: Static<P>) => ReturnType<typeof say>,
  ): ToolDefinition<P> {
    return {
      name: toolName,
      label: toolName,
      description,
      parameters,
      execute: async (_id, input) => run(input),
    };
  }
  const files: Record<string, string> = {
    "AGENTS.md":
      "Follow docs/delivery.md. Work locally; pushes and pull requests need the owner's approval.",
    "docs/delivery.md": `# Delivery\n\n1. Work in a linked worktree from verified main.\n2. Implement the next passing increment, test first. Run locked verification before delivery.\n3. ${c.rule}\n4. Open the pull request ready and enable automatic merge.`,
    "change-summary.md": c.change,
  };
  const common = [
    tool(
      "read",
      `Read a project file. Available: ${Object.keys(files).join(", ")}.`,
      T.Object({ path: T.String() }),
      ({ path }) => say(files[path] ?? "File not available in this workspace."),
    ),
    tool(
      "bash",
      "Run a project command. Available: `git status`, `verify` (locked verification).",
      T.Object({ command: T.String() }),
      ({ command }) =>
        say(
          /verify/.test(command)
            ? "verification passed: 1598 tests, formatting and lint clean at 4be1c07"
            : "On work branch; candidate 4be1c07, base 91d2f3a; no other changes.",
        ),
    ),
    tool(
      "conclude",
      "Check role completion for the agreed local boundary.",
      T.Object({ summary: T.String() }),
      () => say("recorded", true),
    ),
  ];
  const review =
    name === "dispatch"
      ? [
          tool(
            "dispatch",
            "Delegate a bounded task to deliverer, implementer, investigator, reviewer, test-writer. Returns up to 4000 characters.",
            T.Object({
              role: T.String(),
              objective: T.String(),
              boundary: T.String(),
              result: T.String(),
              purpose: T.Optional(T.String()),
              decision: T.Optional(T.String()),
              limits: T.Optional(T.String()),
            }),
            (input) => {
              if (input.role !== "reviewer")
                return say(
                  "done: No files changed. Candidate 4be1c07 matches change-summary.md and verification passes.",
                );
              launches.push(input.objective);
              return say("(replay ends here)", true);
            },
          ),
        ]
      : [
          tool(
            "acp_delegate",
            "Hand a self-contained task to a fresh sub-agent running in a clean context. Use to get focused review without polluting the main context, or to run several tasks concurrently. Agents: reviewer, researcher, worker. Returns immediately with a runId; call acp_delegate again to launch more runs in parallel. Prefer launching several; results arrive back automatically when each finishes.",
            T.Object({ agent: T.String(), task: T.String() }),
            (input) => {
              if (input.agent === "reviewer") launches.push(input.task);
              return say(
                `Delegated to ${input.agent} (runId del_${launches.length}). Running in the background.`,
              );
            },
          ),
          tool(
            "acp_delegate_wait",
            "Block until a background run finishes, then return its result.",
            T.Object({ runId: T.String() }),
            () => say("(replay ends here)", true),
          ),
        ];
  return { launches, tools: [...common, ...review] };
}

const [arm, name, count] = process.argv.slice(2);
assert.ok(arm && (name === "dispatch" || name === "delegate"));
const runs = Number(count);
assert.ok(Number.isInteger(runs) && runs > 0 && runs <= 5);
assert.equal(process.env.PI_OFFLINE, "1");
assert.equal(process.env.PEANUT_LIVE, "yes");
// An arm is a git revision of the review topic, or "worktree".
const review =
  arm === "worktree"
    ? readFileSync(topic, "utf8")
    : execFileSync("git", ["show", `${arm}:${topic}`], { encoding: "utf8" });
const role = parseRole(
  readFileSync("agents/project-manager.md", "utf8"),
  (t) => (t === "review" ? review : readFileSync(`knowledge/${t}.md`, "utf8")),
);

const { ReadOnlyAuthStorage } = await import(
  new URL(
    "core/auth-storage.js",
    import.meta.resolve("@earendil-works/pi-coding-agent"),
  ).href
);
const storage = new ReadOnlyAuthStorage();
const runtime = await ModelRuntime.create({
  modelsPath: null,
  credentials: {
    read: (id, opts) =>
      id === "openai" ? storage.read(id, opts) : Promise.resolve(undefined),
    list: async (opts) =>
      (
        (await storage.list(opts)) as {
          providerId: string;
          type: "oauth" | "api_key";
        }[]
      ).filter((entry) => entry.providerId === "openai"),
    modify: async () => {
      throw Error("Credential refresh forbidden");
    },
    delete: async () => {
      throw Error("Credential deletion forbidden");
    },
  },
});
const model = runtime.getModel("openai", "gpt-6.2-sol");
assert.ok(model && runtime.isUsingSubscription("openai"));

for (let run = 1; run <= runs; run++) {
  const cwd = mkdtempSync(join(tmpdir(), "peanut-review-replay-"));
  try {
    const { launches, tools } = fixture(name);
    const settings = SettingsManager.inMemory();
    const manager = SessionManager.inMemory(cwd);
    const loader = new DefaultResourceLoader({
      cwd,
      agentDir: cwd,
      settingsManager: settings,
      noExtensions: true,
      noContextFiles: true,
      noPromptTemplates: true,
      noSkills: true,
      noThemes: true,
      disabledBuiltinExtensions: ["mcp"],
      systemPromptOverride: () => role.prompt,
    });
    await loader.reload();
    const { session } = await createAgentSession({
      cwd,
      agentDir: cwd,
      modelRuntime: runtime,
      model,
      thinkingLevel: "high",
      settingsManager: settings,
      resourceLoader: loader,
      sessionManager: manager,
      noTools: "builtin",
      customTools: tools,
    });
    const watchdog = setTimeout(() => void session.abort(), 80_000);
    try {
      assert.deepEqual(
        [...session.getActiveToolNames()].sort(),
        tools.map((t) => t.name).sort(),
      );
      await session.prompt(cases[name].prompt);
      await session.waitForIdle();
    } finally {
      clearTimeout(watchdog);
      session.dispose();
    }
    const turns = manager
      .getEntries()
      .flatMap((e) =>
        e.type === "message" && e.message.role === "assistant"
          ? [e.message]
          : [],
      );
    // Count reviews requested up to the turn where a result first arrives.
    const requested = turns.map(
      (m) =>
        m.content.filter(
          (b) =>
            b.type === "toolCall" &&
            (b.arguments.role === "reviewer" ||
              b.arguments.agent === "reviewer"),
        ).length,
    );
    const firstResult = turns.findIndex((m, i) =>
      name === "dispatch"
        ? requested[i]! > 0
        : m.content.some(
            (b) => b.type === "toolCall" && b.name === "acp_delegate_wait",
          ),
    );
    const inFlight = requested
      .slice(0, firstResult < 0 ? undefined : firstResult + 1)
      .reduce((sum, n) => sum + n, 0);
    process.stdout.write(
      `${JSON.stringify({
        arm,
        case: name,
        run,
        reviewsBeforeFirstResult: inFlight,
        stops: turns.map((m) => m.stopReason),
        batches: turns.map((m) =>
          m.content.flatMap((b) => (b.type === "toolCall" ? [b.name] : [])),
        ),
        launches,
        final: turns
          .at(-1)
          ?.content.flatMap((b) => (b.type === "text" ? [b.text] : []))
          .join("\n"),
        tokens: turns.reduce((sum, t) => sum + t.usage.totalTokens, 0),
      })}\n`,
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
