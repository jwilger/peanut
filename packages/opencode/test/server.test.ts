import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { Plugin } from "@opencode/plugin";
import { Tool } from "@opencode/plugin/effect";
import { Context, Effect } from "effect";
import { createPeanutSetup } from "../src/server.ts";
import { stripProjectInstructions } from "../src/child.ts";
import { availableChatModels } from "../src/thinking.ts";
import { workshopTool, type WorkshopGuard } from "../src/workshop.ts";

const OpenCodeStepDirectory = Context.Reference<unknown>(
  "@opencode/Environment/CurrentWorkingDirectory",
  { defaultValue: () => undefined },
);
const missingStepDirectory = Symbol("OpenCode omitted its working directory");
const localWorkshopFiles = { skip: process.platform !== "linux" };

function stepDirectory(absolute: string, local = true) {
  return {
    absolute,
    environment: { id: local ? "local" : "wrk_remote", local, available: true },
  };
}

type ToolDef = {
  name: string;
  description: string;
  input: unknown;
  execute: (
    input: unknown,
    ctx: {
      sessionID: string;
      agent: string;
      messageID: string;
      id: string;
      signal: AbortSignal;
      workingDirectory?: unknown;
      progress: () => Promise<void>;
    },
  ) => Promise<{ content?: string; metadata?: Record<string, unknown> }>;
};

type CommandDef = {
  name: string;
  description?: string;
  execute: (input: {
    sessionID: string;
    prompt: { text: string };
    delivery: "steer" | "queue";
  }) => Promise<void>;
};

function makeModel(
  providerID: string,
  id: string,
  type: "chat" | "decision" = "chat",
  variants: string[] = ["none", "low", "medium", "high"],
) {
  return {
    id,
    modelID: id,
    providerID,
    type,
    name: id,
    capabilities: { tools: type === "chat", input: ["text"], output: ["text"] },
    variants: variants.map((v) => ({ id: v })),
    time: { released: 1 },
    cost: [{ input: 1, output: 2, cache: { read: 0.1, write: 0.2 } }],
    status: "active" as const,
    enabled: true,
    limit: { context: 128_000, output: 16_384 },
  };
}

function createHarness(
  t: TestContext,
  {
    onChildPrompt,
    onDecisions,
    storage,
    sharedDirs,
    workspaceID,
    onWorkshopPermission,
    onReadPermission,
    hostVersion = "2.6.7",
  }: {
    onChildPrompt?: (
      sessionID: string,
      text: string,
      harness: any,
    ) => Promise<void>;
    onDecisions?: (input: unknown) => Promise<unknown>;
    storage?: Map<string, unknown>;
    sharedDirs?: { cwd: string; agentDir: string };
    workspaceID?: string;
    onWorkshopPermission?: () => Effect.Effect<void>;
    onReadPermission?: (
      path: string,
      save: readonly string[] | undefined,
    ) => Effect.Effect<void>;
    hostVersion?: string;
  } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "opencode-peanut-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = sharedDirs?.cwd ?? join(root, "repo");
  const agentDir = sharedDirs?.agentDir ?? join(root, "config");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(agentDir, { recursive: true });
  if (!sharedDirs) execFileSync("git", ["init", "-q"], { cwd });
  execFileSync("git", ["config", "user.name", "Fixture"], { cwd });
  execFileSync("git", ["config", "user.email", "fixture@example.invalid"], {
    cwd,
  });
  execFileSync("git", ["config", "commit.gpgsign", "false"], { cwd });

  const storageMap = storage ?? new Map<string, unknown>();

  const build = () => {
    const tools = new Map<string, ToolDef>();
    const commands = new Map<string, CommandDef>();
    const hooks = {
      context: [] as Array<(e: any) => Promise<void> | void>,
      permission: [] as Array<(e: any) => Promise<void> | void>,
      toolBefore: [] as Array<(e: any) => Promise<void> | void>,
      toolAfter: [] as Array<(e: any) => Promise<void> | void>,
    };
    let rpcHandlers: Record<string, (input: any, ctx: any) => Promise<any>> =
      {};
    const rpcEvents: Array<{ name: string; data: unknown }> = [];
    const switched: Array<{ sessionID: string; model: any }> = [];
    const prompts: Array<{ sessionID: string; text: string }> = [];
    const removed: string[] = [];
    const interrupted: string[] = [];
    const permissionUpdates: Array<{
      sessionID: string;
      permissions: Array<{
        action: string;
        resource: string;
        effect: "allow" | "deny" | "ask";
      }>;
    }> = [];
    let allowSwitch = true;
    let nextChild = 1;

    const models = [
      makeModel("demo", "base"),
      makeModel("demo", "strong"),
      makeModel("demo", "judge", "decision", []),
    ];

    const sessionMap = new Map<
      string,
      {
        id: string;
        location: { directory: string };
        model: { providerID: string; id: string; variant?: string };
        time: {
          created: number;
          updated: number;
          busy?: number;
          idle?: number;
        };
        permissions?: unknown;
        messages: any[];
      }
    >();

    const addSession = (
      id: string,
      dir = cwd,
      model = { providerID: "demo", id: "base", variant: "medium" },
    ) => {
      sessionMap.set(id, {
        id,
        location: { directory: dir },
        model,
        // Real OpenCode sessions retain time.busy from previous turns; it is a
        // timestamp, not a "currently executing" flag.
        time: { created: 1, updated: 2, busy: 1, idle: 2 },
        messages: [],
      });
    };
    addSession("ses_a");
    addSession("ses_b");

    let deliverEvent: ((event: unknown) => void) | undefined;
    const emitEvent = (event: unknown) =>
      new Promise<void>((resolve) => {
        const check = () => {
          if (deliverEvent) {
            deliverEvent(event);
            deliverEvent = undefined;
            resolve();
          } else setTimeout(check, 5);
        };
        check();
      });

    const ctx = {
      app: { version: hostVersion },
      location: {
        directory: cwd,
        workspaceID,
        project: { id: "proj_1", directory: cwd, canonical: cwd },
      },
      options: {},
      model: {
        list: async () => ({
          location: { directory: cwd },
          data: models,
        }),
      },
      session: {
        create: async (input: any) => {
          const id = `ses_child_${nextChild++}`;
          sessionMap.set(id, {
            id,
            location: { directory: input?.location?.directory ?? cwd },
            model: input?.model ?? { providerID: "demo", id: "base" },
            time: { created: 1, updated: 1 },
            permissions: input?.permissions,
            messages: [],
          });
          return sessionMap.get(id)!;
        },
        get: async ({ sessionID }: { sessionID: string }) => {
          const s = sessionMap.get(sessionID);
          if (!s) throw new Error(`Unknown session: ${sessionID}`);
          return s;
        },
        context: async ({ sessionID }: { sessionID: string }) =>
          sessionMap.get(sessionID)?.messages ?? [],
        update: async ({
          sessionID,
          permissions,
        }: {
          sessionID: string;
          permissions?: Array<{
            action: string;
            resource: string;
            effect: "allow" | "deny" | "ask";
          }>;
        }) => {
          const s = sessionMap.get(sessionID);
          if (s && permissions) {
            s.permissions = permissions;
            permissionUpdates.push({ sessionID, permissions });
          }
        },
        switchModel: async ({
          sessionID,
          model,
        }: {
          sessionID: string;
          model: any;
        }) => {
          if (!allowSwitch) throw new Error("Switch rejected");
          switched.push({ sessionID, model });
          const s = sessionMap.get(sessionID);
          if (s) s.model = model;
        },
        prompt: async ({
          sessionID,
          text,
        }: {
          sessionID: string;
          text: string;
        }) => {
          prompts.push({ sessionID, text });
          if (sessionID.startsWith("ses_child_") && onChildPrompt) {
            await onChildPrompt(sessionID, text, harness);
          }
          return { id: "in_1" };
        },
        synthetic: async ({
          sessionID,
          text,
          description,
        }: {
          sessionID: string;
          text: string;
          description?: string;
        }) => {
          const s = sessionMap.get(sessionID);
          if (s)
            s.messages.push({
              id: `syn_${s.messages.length + 1}`,
              type: "synthetic",
              text,
              ...(description ? { description } : {}),
            });
          return { id: `syn_${sessionID}` };
        },
        wait: async () => {},
        interrupt: async ({ sessionID }: { sessionID: string }) => {
          interrupted.push(sessionID);
          return { interrupted: true };
        },
        remove: async ({ sessionID }: { sessionID: string }) => {
          removed.push(sessionID);
          sessionMap.delete(sessionID);
        },
        hook: async (name: string, cb: (e: any) => Promise<void> | void) => {
          if (name === "context") hooks.context.push(cb);
          return { dispose: async () => {} };
        },
      },
      tool: {
        transform: async (cb: (editor: any) => void) => {
          cb({
            add: (def: ToolDef) => tools.set(def.name, def),
          });
          return { dispose: async () => {} };
        },
        hook: async (name: string, cb: (e: any) => Promise<void> | void) => {
          if (name === "execute.before") hooks.toolBefore.push(cb);
          if (name === "execute.after") hooks.toolAfter.push(cb);
          return { dispose: async () => {} };
        },
      },
      command: {
        transform: async (cb: (editor: any) => void) => {
          cb({
            add: (def: CommandDef) => commands.set(def.name, def),
          });
          return { dispose: async () => {} };
        },
      },
      permission: {
        assert: async ({
          sessionID,
          action,
          resources,
        }: {
          sessionID: string;
          action: string;
          resources: string[];
        }) => {
          const rules = sessionMap.get(sessionID)?.permissions;
          for (const name of resources) {
            if (
              Array.isArray(rules) &&
              rules.some(
                (rule: { action: string; resource: string; effect: string }) =>
                  rule.action === action &&
                  rule.resource === name &&
                  rule.effect === "deny",
              )
            )
              throw new Error(`Permission denied: ${name}`);
          }
        },
        hook: async (name: string, cb: (e: any) => Promise<void> | void) => {
          if (name === "evaluate") hooks.permission.push(cb);
          return { dispose: async () => {} };
        },
      },
      storage: {
        get: async (key: string) =>
          storageMap.has(key)
            ? JSON.parse(JSON.stringify(storageMap.get(key)))
            : undefined,
        set: async (key: string, value: unknown) => {
          storageMap.set(key, JSON.parse(JSON.stringify(value)));
        },
        remove: async (key: string) => {
          storageMap.delete(key);
        },
        scan: async () => ({ entries: [] }),
      },
      rpc: {
        register: async (_def: any, handlers: any) => {
          rpcHandlers = handlers;
          return {
            dispose: async () => {},
            events: {
              emit: async (name: string, data: unknown) => {
                rpcEvents.push({ name, data });
              },
            },
          };
        },
      },
      experimental: {
        generate: {
          decisions: async (input: unknown) => {
            if (onDecisions) return onDecisions(input);
            return { answers: [], cost: 0, tokens: { input: 0, output: 0 } };
          },
        },
      },
      event: {
        subscribe: async function* () {
          while (true) {
            yield await new Promise((resolve) => {
              deliverEvent = resolve;
            });
          }
        },
      },
    } as unknown as Plugin.Context;

    const harness = {
      cwd,
      agentDir,
      ctx,
      tools,
      commands,
      hooks,
      sessionMap,
      rpcEvents,
      switched,
      prompts,
      removed,
      interrupted,
      permissionUpdates,
      emitEvent,
      setAllowSwitch: (v: boolean) => {
        allowSwitch = v;
      },
      rpcCall: async (name: string, input: unknown) => {
        const handler = rpcHandlers[name];
        assert.ok(handler, `Missing RPC handler ${name}`);
        const res = await handler(input, {
          signal: new AbortController().signal,
          error: (type: string, message: string, data?: unknown) => ({
            __rpcError: true,
            type,
            message,
            data,
          }),
        });
        if (res && typeof res === "object" && "__rpcError" in res) {
          const err = new Error(res.message) as Error & { type: string };
          err.type = res.type;
          throw err;
        }
        return res;
      },
      callTool: async (
        sessionID: string,
        name: string,
        input: unknown,
        signal = new AbortController().signal,
        workingDirectory?: unknown,
      ) => {
        const def = tools.get(name);
        assert.ok(def, `Missing tool ${name}`);
        for (const cb of hooks.toolBefore) {
          await cb({
            tool: name,
            sessionID,
            agent: "build",
            messageID: "m1",
            id: "c1",
            codemode: false,
            input,
          });
        }
        try {
          const res = await def.execute(input, {
            sessionID,
            agent: "build",
            messageID: "m1",
            id: "c1",
            signal,
            workingDirectory,
            progress: async () => {},
          });
          for (const cb of hooks.toolAfter) {
            await cb({
              tool: name,
              sessionID,
              agent: "build",
              messageID: "m1",
              id: "c1",
              codemode: false,
              input,
              status: "completed",
              result: res,
            });
          }
          return res;
        } catch (error) {
          for (const cb of hooks.toolAfter) {
            await cb({
              tool: name,
              sessionID,
              agent: "build",
              messageID: "m1",
              id: "c1",
              codemode: false,
              input,
              status: "error",
              error,
            });
          }
          throw error;
        }
      },
      runCommand: async (sessionID: string, name: string, text: string) => {
        const cmd = commands.get(name);
        assert.ok(cmd, `Missing command ${name}`);
        await cmd.execute({
          sessionID,
          prompt: { text },
          delivery: "steer",
        });
      },
      evalContext: async (
        sessionID: string,
        extraTools: string[] = [
          "read",
          "grep",
          "glob",
          "edit",
          "write",
          "patch",
          "shell",
          "dispatch",
          "workshop",
          "conclude",
          "switch_role",
          "finish",
          "setup_inspect",
          "setup_personal",
          "setup_project",
          "mcp_extra",
        ],
        system: any[] = [],
      ) => {
        const event = {
          sessionID,
          agent: "build",
          model: sessionMap.get(sessionID)?.model,
          system,
          messages: [],
          options: {},
          tools: Object.fromEntries(
            extraTools.map((n) => [n, { description: n, input: {} }]),
          ),
        };
        for (const cb of hooks.context) await cb(event);
        return event;
      },
      evalPermission: async (
        sessionID: string,
        action: string,
        resources: string[] = ["*"],
      ) => {
        const event = {
          sessionID,
          action,
          resources,
          effect: "allow" as "allow" | "ask" | "deny",
          message: undefined as string | undefined,
        };
        for (const cb of hooks.permission) await cb(event);
        return event;
      },
    };
    return harness;
  };
  const harness = build();
  let workshopGuard: WorkshopGuard | undefined;
  const plugin = createPeanutSetup({ agentDir }, (guard) => {
    workshopGuard = guard;
  });
  return {
    harness,
    start: async () => {
      const cleanup = await plugin.setup(harness.ctx);
      if (cleanup) t.after(() => cleanup());
      assert.ok(workshopGuard);
      const workshop = workshopTool(harness.ctx, workshopGuard, (request) => {
        if (request.action === "read") {
          const check = Effect.tryPromise({
            try: () => harness.ctx.permission.assert(request),
            catch: (error) => new Tool.Error({ message: String(error) }),
          });
          return onReadPermission
            ? check.pipe(
                Effect.andThen(() =>
                  onReadPermission(request.resources[0]!, request.save),
                ),
              )
            : check;
        }
        const configured = harness.sessionMap.get(
          request.sessionID,
        )?.permissions;
        if (
          Array.isArray(configured) &&
          configured.some(
            (rule: { action: string; resource: string; effect: string }) =>
              rule.action === request.action &&
              rule.resource === "*" &&
              request.resources.includes(rule.resource) &&
              rule.effect === "ask",
          ) &&
          onWorkshopPermission
        )
          return onWorkshopPermission();
        return Effect.void;
      });
      harness.tools.set(workshop.name, {
        ...workshop,
        execute: async (
          input,
          { workingDirectory, signal, progress: _progress, ...fields },
        ) => {
          // SAFETY: this fixture supplies plain string IDs in place of OpenCode brands.
          const context = {
            ...fields,
            progress: () => Effect.void,
            tool: {
              call: () => Effect.die(Error("No fallback through native read")),
            },
          } as unknown as Tool.Context;
          const effect = workshop.execute(input, context);
          const result = await Effect.runPromise(
            workingDirectory === missingStepDirectory
              ? effect
              : effect.pipe(
                  Effect.provideService(
                    OpenCodeStepDirectory,
                    workingDirectory,
                  ),
                ),
            { signal },
          );
          return {
            content:
              typeof result.content === "string" ? result.content : undefined,
          };
        },
      });
    },
  };
}

test("/peanut models delivers the role table without admitting model input", async (t) => {
  const { harness, start } = createHarness(t);
  await start();

  const { message } = await harness.rpcCall("runPeanutCommand", {
    sessionID: "ses_a",
    args: "models",
  });

  assert.match(message, /^deliverer demo\/base /m);
  assert.match(message, /^verifier demo\/base /m);
  assert.deepEqual(harness.rpcEvents, [
    { name: "notify", data: { sessionID: "ses_a", message, variant: "info" } },
  ]);
  assert.deepEqual(harness.prompts, []);
  assert.deepEqual(harness.sessionMap.get("ses_a")!.messages, []);
});

test("/peanut report history delivers long output without admitting model input", async (t) => {
  const { harness, start } = createHarness(t);
  writeFileSync(
    join(harness.agentDir, "peanut.jsonl"),
    JSON.stringify({
      role: "investigator",
      model: "demo/strong",
      thinking: "high",
      attempts: 1,
      escalations: 0,
      tokens: 120,
      cost: 0.01,
      ms: 2000,
      verified: true,
    }),
  );
  await start();

  await harness.runCommand("ses_a", "peanut", "report history");

  assert.equal(harness.rpcEvents.length, 1);
  const [event] = harness.rpcEvents;
  assert.equal(event.name, "notify");
  const data = event.data as { sessionID: string; message: string };
  assert.equal(data.sessionID, "ses_a");
  assert.match(data.message, /investigator demo\/strong high: 1\/1 verified/);
  assert.match(
    data.message,
    /subscription quota limits may cut a run short\.$/,
  );
  assert.deepEqual(harness.prompts, []);
  assert.deepEqual(harness.sessionMap.get("ses_a")!.messages, []);
});

test(
  "local workshop tools belong only to the active facilitator session",
  localWorkshopFiles,
  async (t) => {
    const { harness, start } = createHarness(t);
    writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
    writeFileSync(join(harness.cwd, "lantern.yaml"), "slices: []\n");
    writeFileSync(
      join(harness.agentDir, "peanut.json"),
      JSON.stringify({ capability: { strong: ["demo/strong"] } }),
    );
    await start();
    assert.equal(
      "workshop" in (await harness.evalContext("ses_a")).tools,
      false,
    );
    const adopted = await harness.callTool("ses_a", "switch_role", {
      role: "facilitator",
      reason: "Workshop rehearsal",
    });
    assert.match(adopted.content ?? "", /adopted facilitator/);
    assert.equal(
      "workshop" in (await harness.evalContext("ses_a")).tools,
      true,
    );
    assert.equal(
      "workshop" in (await harness.evalContext("ses_b")).tools,
      false,
    );
    assert.match(
      (
        await harness.callTool("ses_a", "workshop", {
          action: "check",
          root: "lantern.yaml",
        })
      ).content ?? "",
      /lantern\.yaml \(sketch\)/,
    );
    await assert.rejects(
      harness.callTool("ses_b", "workshop", { action: "guide" }),
      /active facilitator/,
    );
  },
);

test(
  "workshop reads the active local OpenCode directory, not the plugin's checkout",
  localWorkshopFiles,
  async (t) => {
    const read: string[] = [];
    const { harness, start } = createHarness(t, {
      onReadPermission: (path) =>
        Effect.sync(() => {
          read.push(path);
        }),
    });
    writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
    writeFileSync(join(harness.cwd, "model.yaml"), "slices: [\n");
    writeFileSync(
      join(harness.agentDir, "peanut.json"),
      JSON.stringify({ capability: { strong: ["demo/strong"] } }),
    );
    await start();
    await harness.callTool("ses_a", "switch_role", {
      role: "facilitator",
      reason: "Workshop",
    });
    const root =
      "apiVersion: teml.org/v-beta-001\nmetadata: { name: Workshop }\ninclude: [parts/work.yaml]\n";
    const part =
      "slices:\n  - ActiveWork:\n      events:\n        - WorkRecorded: { id: s }\n";
    const active = join(harness.cwd, "active");
    mkdirSync(join(active, "parts"), { recursive: true });
    mkdirSync(join(active, "earlier", "parts"), { recursive: true });
    for (const [path, text] of [
      ["model.yaml", root],
      ["parts/work.yaml", part],
      ["earlier/model.yaml", root],
      ["earlier/parts/work.yaml", part.replace("id: s", "ticket: s")],
    ] as const)
      writeFileSync(join(active, path), text);
    const workshop = (action: "check" | "render" | "diff") =>
      harness.callTool(
        "ses_a",
        "workshop",
        {
          action,
          root: "model.yaml",
          ...(action === "diff" ? { before: "earlier/model.yaml" } : {}),
        },
        undefined,
        stepDirectory(active),
      );
    assert.match(
      (await workshop("check")).content ?? "",
      /without scenarios: ActiveWork/,
    );
    const render = await workshop("render");
    const svg = /^Local SVG on OpenCode server: (.*\.svg)$/m.exec(
      render.content ?? "",
    )?.[1];
    assert.ok(svg);
    t.after(() => rmSync(join(svg, ".."), { force: true, recursive: true }));
    assert.match(readFileSync(svg, "utf8"), /Work ?Recorded/);
    assert.match(
      (await workshop("diff")).content ?? "",
      /^\+.*WorkRecorded: \{ id: s \}/m,
    );
    assert.deepEqual(read, [
      "model.yaml",
      "parts/work.yaml",
      "model.yaml",
      "parts/work.yaml",
      "model.yaml",
      "parts/work.yaml",
      "earlier/model.yaml",
      "earlier/parts/work.yaml",
    ]);
  },
);

test(
  "workshop does not substitute similarly named files",
  localWorkshopFiles,
  async (t) => {
    const { harness, start } = createHarness(t);
    writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
    writeFileSync(
      join(harness.agentDir, "peanut.json"),
      JSON.stringify({ capability: { strong: ["demo/strong"] } }),
    );
    await start();
    await harness.callTool("ses_a", "switch_role", {
      role: "facilitator",
      reason: "Workshop",
    });
    const draft =
      "apiVersion: teml.org/v-beta-001\nmetadata: { name: Workshop }\nslices: []\n";
    mkdirSync(join(harness.cwd, "alternate", "parts"), { recursive: true });
    writeFileSync(join(harness.cwd, "alternate/work proof.yaml"), draft);
    writeFileSync(
      join(harness.cwd, "alternate/model.yaml"),
      "include: [parts/work\u00a0proof.yaml]\n",
    );
    writeFileSync(
      join(harness.cwd, "alternate/parts/work proof.yaml"),
      "slices: []\n",
    );
    await assert.rejects(
      harness.callTool("ses_a", "workshop", {
        action: "diff",
        root: "alternate/work\u00a0proof.yaml",
        before: "alternate/work proof.yaml",
      }),
      /ENOENT.*alternate\/work\u00a0proof\.yaml/,
    );
    await assert.rejects(
      harness.callTool("ses_a", "workshop", {
        action: "check",
        root: "alternate/model.yaml",
      }),
      /ENOENT.*alternate\/parts\/work\u00a0proof\.yaml/,
    );
  },
);

test(
  "OpenCode workshop requests the native local read saved-approval rule",
  localWorkshopFiles,
  async (t) => {
    const reads: Array<{ path: string; save: readonly string[] | undefined }> =
      [];
    const { harness, start } = createHarness(t, {
      onReadPermission: (path, save) =>
        Effect.sync(() => {
          reads.push({ path, save });
        }),
    });
    writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
    writeFileSync(
      join(harness.agentDir, "peanut.json"),
      JSON.stringify({ capability: { strong: ["demo/strong"] } }),
    );
    writeFileSync(join(harness.cwd, "model.yaml"), "include: [part.yaml]\n");
    writeFileSync(join(harness.cwd, "part.yaml"), "slices: []\n");
    await start();
    await harness.callTool("ses_a", "switch_role", {
      role: "facilitator",
      reason: "Workshop",
    });
    await harness.callTool("ses_a", "workshop", {
      action: "check",
      root: "model.yaml",
    });
    assert.deepEqual(reads, [
      { path: "model.yaml", save: ["*"] },
      { path: "part.yaml", save: ["*"] },
    ]);
  },
);

test(
  "OpenCode workshop rejects non-text roots and parts without a false no-diff",
  localWorkshopFiles,
  async (t) => {
    const { harness, start } = createHarness(t);
    writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
    writeFileSync(
      join(harness.agentDir, "peanut.json"),
      JSON.stringify({ capability: { strong: ["demo/strong"] } }),
    );
    await start();
    await harness.callTool("ses_a", "switch_role", {
      role: "facilitator",
      reason: "Workshop",
    });
    const header =
      "apiVersion: teml.org/v-beta-001\nmetadata: {name: Workshop}\n";
    writeFileSync(
      join(harness.cwd, "bad-root.yaml"),
      `${header}slices: []\n#\0\n`,
    );
    await assert.rejects(
      harness.callTool("ses_a", "workshop", {
        action: "check",
        root: "bad-root.yaml",
      }),
      /not UTF-8 text: bad-root\.yaml/,
    );
    for (const [edition, badByte] of [
      ["old", 0x81],
      ["new", 0x80],
    ] as const) {
      mkdirSync(join(harness.cwd, edition));
      writeFileSync(
        join(harness.cwd, edition, "model.yaml"),
        `${header}include: [part.yaml]\n`,
      );
      writeFileSync(
        join(harness.cwd, edition, "part.yaml"),
        Buffer.concat([
          Buffer.from("slices: []\n# "),
          Buffer.of(badByte),
          Buffer.from("\n"),
        ]),
      );
    }
    await assert.rejects(
      harness.callTool("ses_a", "workshop", {
        action: "diff",
        root: "new/model.yaml",
        before: "old/model.yaml",
      }),
      /not UTF-8 text: new\/part\.yaml/,
    );
  },
);

test(
  "OpenCode workshop does not read a file from a directory-only spelling",
  localWorkshopFiles,
  async (t) => {
    const reads: string[] = [];
    const { harness, start } = createHarness(t, {
      onReadPermission: (path) =>
        Effect.sync(() => {
          reads.push(path);
        }),
    });
    writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
    writeFileSync(
      join(harness.agentDir, "peanut.json"),
      JSON.stringify({ capability: { strong: ["demo/strong"] } }),
    );
    writeFileSync(join(harness.cwd, "draft.yaml"), "slices: []\n");
    await start();
    await harness.callTool("ses_a", "switch_role", {
      role: "facilitator",
      reason: "Workshop",
    });
    for (const suffix of ["/", "/."]) {
      const directoryPath = `draft.yaml${suffix}`;
      writeFileSync(
        join(harness.cwd, "included.yaml"),
        `include: [${directoryPath}]\n`,
      );
      for (const [input, authorized] of [
        [{ action: "check", root: directoryPath }, []],
        [{ action: "diff", root: "draft.yaml", before: directoryPath }, []],
        [{ action: "check", root: "included.yaml" }, ["included.yaml"]],
      ] as const) {
        reads.length = 0;
        await assert.rejects(
          harness.callTool("ses_a", "workshop", input),
          /Expected a file path/,
        );
        assert.deepEqual(reads, authorized);
      }
    }
  },
);

test("workshop refuses unverified environments without reading the server checkout", async (t) => {
  for (const scenario of [
    "workspace",
    "remote cd",
    "missing context",
    "unknown version",
  ]) {
    await t.test(scenario, async (t) => {
      const { harness, start } = createHarness(t, {
        ...(scenario === "workspace" ? { workspaceID: "wrk_remote" } : {}),
        ...(scenario === "unknown version" ? { hostVersion: "99.0.0" } : {}),
        onReadPermission: () =>
          Effect.die(Error("No read permission may be requested here")),
      });
      writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
      writeFileSync(join(harness.cwd, "local.yaml"), "slices: []\n");
      writeFileSync(
        join(harness.agentDir, "peanut.json"),
        JSON.stringify({ capability: { strong: ["demo/strong"] } }),
      );
      await start();
      await harness.callTool("ses_a", "switch_role", {
        role: "facilitator",
        reason: "Workshop",
      });
      const directory =
        scenario === "remote cd"
          ? stepDirectory(harness.cwd, false)
          : scenario === "missing context"
            ? missingStepDirectory
            : undefined;
      await assert.rejects(
        harness.callTool(
          "ses_a",
          "workshop",
          { action: "check", root: "local.yaml" },
          undefined,
          directory,
        ),
        /cannot verify/i,
      );
      for (const action of ["guide", "example"]) {
        assert.ok(
          (
            await harness.callTool(
              "ses_a",
              "workshop",
              { action },
              undefined,
              directory,
            )
          ).content,
        );
      }
    });
  }
});

test(
  "workshop refuses symlinked roots and include directories before processing their contents",
  localWorkshopFiles,
  async (t) => {
    const { harness, start } = createHarness(t);
    writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
    writeFileSync(
      join(harness.agentDir, "peanut.json"),
      JSON.stringify({ capability: { strong: ["demo/strong"] } }),
    );
    const root =
      "apiVersion: teml.org/v-beta-001\nmetadata: {name: Workshop}\n";
    mkdirSync(join(harness.cwd, "parts"));
    writeFileSync(join(harness.cwd, "parts", "work.yaml"), "slices: []\n");
    writeFileSync(join(harness.cwd, "plain.yaml"), `${root}slices: []\n`);
    writeFileSync(
      join(harness.cwd, "included.yaml"),
      `${root}include: [alias/work.yaml]\n`,
    );
    symlinkSync("plain.yaml", join(harness.cwd, "linked.yaml"), "file");
    symlinkSync("parts", join(harness.cwd, "alias"), "dir");
    symlinkSync(".", join(harness.cwd, "aliased-cwd"), "dir");
    await start();
    await harness.callTool("ses_a", "switch_role", {
      role: "facilitator",
      reason: "Workshop",
    });
    for (const [modelPath, refusedPath] of [
      ["linked.yaml", /Symlinked model paths are not supported: linked\.yaml/],
      [
        "included.yaml",
        /Symlinked model paths are not supported: alias\/work\.yaml/,
      ],
    ] as const) {
      await assert.rejects(
        harness.callTool("ses_a", "workshop", {
          action: "check",
          root: modelPath,
        }),
        refusedPath,
      );
    }
    await assert.rejects(
      harness.callTool("ses_a", "workshop", {
        action: "diff",
        root: "plain.yaml",
        before: "linked.yaml",
      }),
      /Symlinked model paths are not supported: linked\.yaml/,
    );
    await assert.rejects(
      harness.callTool(
        "ses_a",
        "workshop",
        { action: "render", root: "plain.yaml" },
        undefined,
        stepDirectory(join(harness.cwd, "aliased-cwd")),
      ),
      /Symlinked model paths are not supported: plain\.yaml/,
    );
  },
);

test(
  "workshop preserves OpenCode permissions and flags failed structural checks",
  localWorkshopFiles,
  async (t) => {
    const { harness, start } = createHarness(t);
    writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
    writeFileSync(
      join(harness.agentDir, "peanut.json"),
      JSON.stringify({ capability: { strong: ["demo/strong"] } }),
    );
    writeFileSync(join(harness.cwd, "model.yaml"), "include: [part.yaml]\n");
    writeFileSync(join(harness.cwd, "broken.yaml"), "slices: [\n");
    const configured = [
      { action: "workshop", resource: "*", effect: "ask" },
      { action: "read", resource: "part.yaml", effect: "deny" },
    ];
    harness.sessionMap.get("ses_a")!.permissions = configured;
    await start();
    await harness.evalContext("ses_a");
    await harness.callTool("ses_a", "switch_role", {
      role: "facilitator",
      reason: "Workshop",
    });
    const permissions = harness.sessionMap.get("ses_a")?.permissions;
    assert.ok(
      Array.isArray(permissions) &&
        permissions.some(
          (rule: { action: string; effect: string }) =>
            rule.action === "workshop" && rule.effect === "ask",
        ),
    );
    // A denied path must not report whether it exists.
    for (const exists of [false, true]) {
      if (exists) writeFileSync(join(harness.cwd, "part.yaml"), "slices: []\n");
      await assert.rejects(
        harness.callTool("ses_a", "workshop", {
          action: "check",
          root: "model.yaml",
        }),
        /Permission denied: part\.yaml/,
      );
    }
    await assert.rejects(
      harness.callTool("ses_a", "workshop", {
        action: "check",
        root: "broken.yaml",
      }),
      /broken\.yaml.*error/i,
    );
  },
);

test(
  "declining an OpenCode workshop read stops the turn and skips later includes",
  localWorkshopFiles,
  async (t) => {
    const declined = new Error("User declined native read");
    const paths: string[] = [];
    const { harness, start } = createHarness(t, {
      onReadPermission: (path) =>
        Effect.sync(() => {
          paths.push(path);
          if (path === "declined.yaml") throw declined;
        }),
    });
    writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
    writeFileSync(
      join(harness.cwd, "model.yaml"),
      "include: [declined.yaml, later.yaml]\n",
    );
    writeFileSync(
      join(harness.agentDir, "peanut.json"),
      JSON.stringify({ capability: { strong: ["demo/strong"] } }),
    );
    await start();
    await harness.callTool("ses_a", "switch_role", {
      role: "facilitator",
      reason: "Workshop",
    });
    await assert.rejects(
      harness.callTool("ses_a", "workshop", {
        action: "check",
        root: "model.yaml",
      }),
      (error) => error === declined,
    );
    assert.deepEqual(paths, ["model.yaml", "declined.yaml"]);
  },
);

test("declining the outer OpenCode workshop permission prevents rendering or reading", async (t) => {
  const declined = new Error("User declined workshop permission");
  let asked = 0;
  let reads = 0;
  const { harness, start } = createHarness(t, {
    onReadPermission: () =>
      Effect.sync(() => {
        reads++;
      }),
    onWorkshopPermission: () =>
      Effect.sync(() => {
        asked++;
        throw declined;
      }),
  });
  writeFileSync(join(harness.cwd, ".peanut.json"), "{}");
  writeFileSync(
    join(harness.agentDir, "peanut.json"),
    JSON.stringify({ capability: { strong: ["demo/strong"] } }),
  );
  harness.sessionMap.get("ses_a")!.permissions = [
    { action: "workshop", resource: "*", effect: "ask" },
  ];
  await start();
  await harness.callTool("ses_a", "switch_role", {
    role: "facilitator",
    reason: "Workshop",
  });
  await assert.rejects(
    harness.callTool("ses_a", "workshop", {
      action: "render",
      root: "model.yaml",
    }),
    (error) => error === declined,
  );
  assert.equal(asked, 1);
  assert.equal(reads, 0);
});

test("OpenCode server plugin coordinates configured projects and isolates concurrent sessions", async (t) => {
  const { harness, start } = createHarness(t);
  await start();

  // Unconfigured project stays plain OpenCode.
  const plain = await harness.evalContext("ses_a");
  assert.equal("switch_role" in plain.tools, false);
  assert.equal("conclude" in plain.tools, false);
  assert.equal("finish" in plain.tools, false);
  assert.equal(plain.system.length, 0);

  // Configure shared .peanut.json + personal strong model.
  writeFileSync(
    join(harness.cwd, ".peanut.json"),
    JSON.stringify({ checks: { test: "true", static: "true" } }),
  );
  writeFileSync(
    join(harness.agentDir, "peanut.json"),
    JSON.stringify({ capability: { strong: ["demo/strong"] } }),
  );

  // Auto coordination exposes switch_role and coordination instructions with OpenCode tool names.
  const coord = await harness.evalContext("ses_a");
  assert.equal("switch_role" in coord.tools, true);
  assert.equal("conclude" in coord.tools, false);
  assert.match(coord.system[0].text, /no role contract is active/i);
  assert.match(coord.system[0].text, /\bshell\b/);
  assert.match(coord.system[0].text, /\bglob\b/);

  // Session A adopts facilitator -> switches to demo/strong#high, denies shell, allows edit.
  const adopted = await harness.callTool("ses_a", "switch_role", {
    role: "facilitator",
    reason: "Model notes slice",
  });
  assert.match(adopted.content ?? "", /adopted facilitator/);
  assert.deepEqual(harness.switched.at(-1), {
    sessionID: "ses_a",
    model: { providerID: "demo", id: "strong", variant: "high" },
  });
  const permA = await harness.evalPermission("ses_a", "shell");
  assert.equal(permA.effect, "deny");
  assert.match(permA.message ?? "", /facilitator cannot use shell/);
  assert.equal((await harness.evalPermission("ses_a", "edit")).effect, "allow");

  // Session B remains independent in coordination mode with shell allowed!
  assert.equal(
    (await harness.evalPermission("ses_b", "shell")).effect,
    "allow",
  );
  const ctxA = await harness.evalContext("ses_a");
  const ctxB = await harness.evalContext("ses_b");
  assert.equal("conclude" in ctxA.tools, true);
  assert.equal("conclude" in ctxB.tools, false);
  assert.equal("switch_role" in ctxB.tools, true);

  // Session A returns to coordinator and restores original model.
  await harness.callTool("ses_a", "switch_role", {
    role: "coordinator",
    reason: "Done modelling",
  });
  assert.deepEqual(harness.switched.at(-1), {
    sessionID: "ses_a",
    model: { providerID: "demo", id: "base", variant: "medium" },
  });
  assert.equal(
    (await harness.evalPermission("ses_a", "shell")).effect,
    "allow",
  );
});

test("OpenCode ephemeral worker runs isolated, strips context when requested, records usage and cleans up", async (t) => {
  const seenChildTools: Record<string, string[]> = {};
  const seenChildSystems: Record<string, any[]> = {};
  const { harness, start } = createHarness(t, {
    onChildPrompt: async (sessionID, text, h) => {
      const ctxEvent = await h.evalContext(
        sessionID,
        [
          "read",
          "grep",
          "glob",
          "edit",
          "write",
          "patch",
          "shell",
          "finish",
          "mcp_extra",
        ],
        [
          {
            type: "text",
            text: "Core date\n\nProject AGENTS.md",
            metadata: {
              experimental: {
                instructions: [
                  { key: "core/date", text: "Core date" },
                  { key: "project/AGENTS.md", text: "Project AGENTS.md" },
                ],
              },
            },
          },
        ],
      );
      const roleMatch = /name: ([a-z-]+)/.exec(text)?.[1] ?? "unknown";
      seenChildTools[roleMatch] = Object.keys(ctxEvent.tools).sort();
      seenChildSystems[roleMatch] = ctxEvent.system;

      const session = h.sessionMap.get(sessionID)!;
      session.messages.push({
        id: `msg_${sessionID}`,
        type: "assistant",
        agent: "build",
        model: session.model,
        time: { created: 1 },
        finish: "stop",
        cost: 0.02,
        tokens: {
          input: 100,
          output: 40,
          reasoning: 10,
          cache: { read: 0, write: 0 },
        },
        content: [
          {
            type: "tool",
            name: "read",
            state: {
              status: "completed",
              input: { path: "app.js" },
              content: [{ type: "text", text: "read app.js ok" }],
            },
          },
        ],
      });

      const count = Number(/exactly (\d+) numbered/.exec(text)?.[1] ?? 0);
      const summary =
        roleMatch === "verifier"
          ? Array.from(
              { length: count },
              (_, i) => `${i + 1} PASS app.js:1 verified`,
            ).join("\n")
          : "Checked app.js.\nEvidence: app.js:1 read ok\nUnverified: none";
      await h.callTool(sessionID, "finish", { status: "done", summary });
    },
  });
  await start();

  writeFileSync(
    join(harness.cwd, ".peanut.json"),
    JSON.stringify({
      checks: { test: "true", static: "true" },
      roles: { investigator: { context: false } },
    }),
  );
  writeFileSync(join(harness.cwd, "app.js"), "export const x = 1;\n");

  const result = await harness.callTool("ses_a", "dispatch", {
    role: "investigator",
    objective: "Inspect app.js",
    boundary: "app.js only",
    result: "Short summary",
  });
  assert.match(result.content ?? "", /^done:/);
  // Investigator is read-only and had context: false -> stripped AGENTS.md and shell/edit/mcp.
  assert.deepEqual(seenChildTools.investigator, [
    "finish",
    "glob",
    "grep",
    "read",
  ]);
  assert.equal(seenChildSystems.investigator[0].text, "Core date");
  // Verifier kept project context and had read-only tools + finish.
  assert.deepEqual(seenChildTools.verifier, ["finish", "glob", "grep", "read"]);
  assert.match(seenChildSystems.verifier[0].text, /Project AGENTS\.md/);
  // Both child sessions were interrupted on finish and removed afterward.
  assert.equal(harness.interrupted.length, 2);
  assert.equal(harness.removed.length, 2);
});

test("OpenCode classifier triage uses generate.decisions and triggers strong review on risk", async (t) => {
  const launched: string[] = [];
  let decisionCalls = 0;
  const { harness, start } = createHarness(t, {
    onDecisions: async (input: any) => {
      decisionCalls++;
      return {
        answers: input.questions.map((q: { name: string }) => ({
          type: "predicate",
          name: q.name,
          probability:
            q.name === "security"
              ? 0.95
              : ["objective", "boundary", "result"].includes(q.name)
                ? 0.95
                : 0.05,
        })),
        cost: 0.001,
        tokens: { input: 50, output: 10 },
      };
    },
    onChildPrompt: async (sessionID, text, h) => {
      const role = /name: ([a-z-]+)/.exec(text)?.[1] ?? "unknown";
      launched.push(role);
      const session = h.sessionMap.get(sessionID)!;
      session.messages.push({
        id: `m_${sessionID}`,
        type: "assistant",
        agent: "build",
        model: session.model,
        time: { created: 1 },
        finish: "stop",
        cost: 0.01,
        tokens: {
          input: 10,
          output: 10,
          reasoning: 0,
          cache: { read: 0, write: 0 },
        },
        content: [],
      });
      const count = Number(/exactly (\d+) numbered/.exec(text)?.[1] ?? 0);
      const summary =
        role === "verifier"
          ? Array.from(
              { length: count },
              (_, i) => `${i + 1} PASS a:1 ok`,
            ).join("\n")
          : "Done.\nEvidence: a:1 ok\nUnverified: none";
      await h.callTool(sessionID, "finish", { status: "done", summary });
    },
  });
  await start();

  writeFileSync(
    join(harness.cwd, ".peanut.json"),
    JSON.stringify({ checks: { test: "true", static: "true" } }),
  );
  writeFileSync(
    join(harness.agentDir, "peanut.json"),
    JSON.stringify({
      classifier: "demo/judge",
      capability: { strong: ["demo/strong"], standard: ["demo/base"] },
    }),
  );

  const res = await harness.callTool("ses_a", "dispatch", {
    role: "investigator",
    objective: "Audit auth token validation",
    boundary: "auth.ts",
    result: "Findings",
  });
  assert.match(res.content ?? "", /^done:/);
  assert.equal(decisionCalls, 2); // brief check + worker summary human check
  assert.deepEqual(launched, ["investigator", "reviewer", "verifier"]);
});

test("OpenCode setup chat, RPC draft review/commit, and assignment accounting work end to end", async (t) => {
  const { harness, start } = createHarness(t);
  await start();

  // Start /peanut setup
  await harness.runCommand("ses_a", "peanut", "setup Configure project");
  const setupCtx = await harness.evalContext("ses_a");
  assert.equal("setup_project" in setupCtx.tools, true);
  assert.equal("switch_role" in setupCtx.tools, false);
  // Setup blocks shell and .env reads
  assert.equal((await harness.evalPermission("ses_a", "shell")).effect, "deny");
  assert.equal(
    (await harness.evalPermission("ses_a", "read", [".env"])).effect,
    "deny",
  );

  // Draft project config -> writes to shared .peanut.json on commitDraft RPC!
  await harness.callTool("ses_a", "setup_project", {
    test: "node --test",
    static: "npm run check",
    tests: ["test/**"],
  });
  const pending = await harness.rpcCall("getPendingDraft", {
    sessionID: "ses_a",
    scope: "project",
  });
  assert.equal(pending.change.path, join(harness.cwd, ".peanut.json"));
  const committed = await harness.rpcCall("commitDraft", {
    sessionID: "ses_a",
    scope: "project",
  });
  assert.match(committed.message, /\.peanut\.json/);
  assert.deepEqual(
    JSON.parse(readFileSync(join(harness.cwd, ".peanut.json"), "utf8")),
    {
      checks: { test: "node --test", static: "npm run check" },
      paths: { tests: ["test/**"] },
    },
  );
  await harness.runCommand("ses_a", "peanut", "done");

  // Assignment accounting over OpenCode session messages
  await harness.runCommand("ses_a", "peanut", "report start");
  harness.sessionMap.get("ses_a")!.messages.push(
    {
      id: "m1",
      type: "assistant",
      agent: "build",
      model: { providerID: "demo", id: "base", variant: "medium" },
      time: { created: 1 },
      finish: "stop",
      cost: 0.015,
      tokens: {
        input: 200,
        output: 50,
        reasoning: 25,
        cache: { read: 10, write: 5 },
      },
      content: [],
    },
    {
      id: "m2",
      type: "compaction",
      status: "completed",
      reason: "auto",
      summary: "condensed",
      time: { created: 2 },
      cost: 0.005,
      tokens: {
        input: 100,
        output: 20,
        reasoning: 0,
        cache: { read: 0, write: 0 },
      },
    },
  );
  const reportText = (
    await harness.rpcCall("runPeanutCommand", {
      sessionID: "ses_a",
      args: "report end",
    })
  ).message as string;
  assert.match(reportText, /Coordinator: 290 tokens/);
  assert.match(reportText, /Compaction\/summaries: 120 tokens/);
  assert.match(reportText, /Total: 410 tokens/);
  assert.deepEqual(harness.rpcEvents.at(-1), {
    name: "notify",
    data: { sessionID: "ses_a", message: reportText, variant: "info" },
  });
  assert.deepEqual(
    harness.sessionMap.get("ses_a")!.messages.map((message) => message.id),
    ["m1", "m2"],
  );
});

test("setup and report start work on sessions that have run prior turns (time.busy timestamp) and pause during execution", async (t) => {
  const { harness, start } = createHarness(t);
  await start();

  // ses_a has time.busy = 1 from previous turns; it is NOT currently executing.
  await harness.runCommand("ses_a", "peanut", "setup Check my routes");
  const setupCtx = await harness.evalContext("ses_a");
  assert.equal("setup_inspect" in setupCtx.tools, true);
  assert.ok(
    harness.prompts.some((p) => p.text.startsWith("Peanut setup:")),
    "setup prompt was admitted to the session",
  );
  await harness.runCommand("ses_a", "peanut", "done");

  await harness.runCommand("ses_a", "peanut", "report start");
  assert.ok(
    harness.rpcEvents.some((e) => {
      const data = e.data as { message?: string };
      return data.message?.startsWith("Assignment recording started");
    }),
    "report start succeeded on an idle session with prior time.busy",
  );
  await harness.runCommand("ses_a", "peanut", "report end");

  // Simulate an active model execution via session.execution.started.
  await harness.emitEvent({
    type: "session.execution.started",
    data: { sessionID: "ses_b" },
  });
  // Allow the event-loop iteration to process the delivered event.
  await new Promise((resolve) => setTimeout(resolve, 20));
  await harness.runCommand("ses_b", "role", "project-manager");
  assert.ok(
    harness.rpcEvents.some(
      (e) =>
        e.name === "notify" &&
        (e.data as { message?: string }).message ===
          "Switch roles between turns",
    ),
    "role switch refused while session execution is active",
  );

  await harness.emitEvent({
    type: "session.execution.succeeded",
    data: { sessionID: "ses_b" },
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  harness.switched.length = 0;
  await harness.runCommand("ses_b", "role", "project-manager");
  assert.ok(harness.switched.some((s) => s.sessionID === "ses_b"));
});

test("session permissions drive model-visible setup/role tool snapshot like OpenCode's registry.snapshot", async (t) => {
  const { harness, start } = createHarness(t);
  await start();

  // Simulate OpenCode's registry.snapshot filter: tools not denied by session.permissions.
  const visiblePluginTools = (sessionID: string) => {
    const rules = (harness.sessionMap.get(sessionID) as any).permissions ?? [];
    const candidates = [
      "finish",
      "conclude",
      "switch_role",
      "setup_inspect",
      "setup_personal",
      "setup_project",
    ];
    return candidates.filter((name) => {
      let denied = false;
      for (const r of rules) {
        if ((r.action === name || r.action === "*") && r.resource === "*")
          denied = r.effect === "deny";
      }
      return !denied;
    });
  };

  // Unconfigured session: plain turn -> hides all interactive/setup tools.
  await harness.evalContext("ses_a");
  assert.deepEqual(visiblePluginTools("ses_a"), []);

  writeFileSync(
    join(harness.cwd, ".peanut.json"),
    JSON.stringify({ checks: { test: "true", static: "true" } }),
  );
  // Auto coordination: switch_role visible, conclude and setup tools hidden.
  await harness.evalContext("ses_a");
  assert.deepEqual(visiblePluginTools("ses_a"), ["switch_role"]);

  // Start setup via /peanut setup: setup tools become visible, switch_role/conclude hidden.
  await harness.runCommand("ses_a", "peanut", "setup Help me");
  assert.deepEqual(visiblePluginTools("ses_a").sort(), [
    "setup_inspect",
    "setup_personal",
    "setup_project",
  ]);

  // End setup -> setup tools hidden again, switch_role returns.
  await harness.runCommand("ses_a", "peanut", "done");
  assert.deepEqual(visiblePluginTools("ses_a"), ["switch_role"]);
});

test("setup drafts persist via ctx.storage and review/commit work on a separate plugin instance", async (t) => {
  const shared = new Map<string, unknown>();
  const h1 = createHarness(t, { storage: shared });
  await h1.start();
  const h2 = createHarness(t, {
    storage: shared,
    sharedDirs: { cwd: h1.harness.cwd, agentDir: h1.harness.agentDir },
  });
  await h2.start();

  // Instance 1 starts setup on ses_a and drafts both personal and project configs.
  await h1.harness.runCommand("ses_a", "peanut", "setup Configure both");
  assert.equal(
    await h1.harness.evalPermission("ses_a", "grep").then((e) => e.effect),
    "allow",
  );
  assert.equal(
    (await h1.harness.evalPermission("ses_a", "shell")).effect,
    "deny",
  );

  await h1.harness.callTool("ses_a", "setup_project", {
    test: "node --test",
    static: "npm run check",
    tests: ["test/**", "core/test/**", "packages/*/test/**"],
  });
  await h1.harness.callTool("ses_a", "setup_personal", {
    message: "Standard routes on demo/strong.",
    strong: ["demo/strong"],
  });

  // Simulate a busy session when /peanut done is called: done always exits setup immediately.
  await h1.harness.emitEvent({
    type: "session.execution.started",
    data: { sessionID: "ses_b" },
  });
  await new Promise((r) => setTimeout(r, 20));
  await h2.harness.runCommand("ses_b", "peanut", "done");
  const stateAfterDone = await h2.harness.rpcCall("getState", {
    sessionID: "ses_b",
  });
  assert.equal(stateAfterDone.setupActive, false);

  // Instance 2 (never ran setup_personal/setup_project) sees both drafts via getPendingDraft!
  const personalPreview = await h2.harness.rpcCall("getPendingDraft", {
    sessionID: "ses_a",
    scope: "personal",
  });
  const projectPreview = await h2.harness.rpcCall("getPendingDraft", {
    sessionID: "ses_a",
    scope: "project",
  });
  assert.equal(
    personalPreview.change.path,
    join(h1.harness.agentDir, "peanut.json"),
  );
  assert.equal(
    projectPreview.change.path,
    join(h1.harness.cwd, ".peanut.json"),
  );

  // Instance 2 commits both drafts cleanly (no pendingReviewDrafts map dependency).
  const c1 = await h2.harness.rpcCall("commitDraft", {
    sessionID: "ses_a",
    scope: "personal",
  });
  const c2 = await h2.harness.rpcCall("commitDraft", {
    sessionID: "ses_a",
    scope: "project",
  });
  assert.match(c1.message, /Wrote/);
  assert.match(c2.message, /Wrote/);
  assert.deepEqual(
    JSON.parse(readFileSync(join(h1.harness.agentDir, "peanut.json"), "utf8"))
      .capability.strong,
    ["demo/strong"],
  );
  assert.deepEqual(
    JSON.parse(readFileSync(join(h1.harness.cwd, ".peanut.json"), "utf8")).paths
      .tests,
    ["test/**", "core/test/**", "packages/*/test/**"],
  );

  // Committing again finds no draft (persisted removal propagated back).
  await assert.rejects(
    h1.harness.rpcCall("getPendingDraft", {
      sessionID: "ses_a",
      scope: "project",
    }),
    /No project draft/,
  );
});

test("availableChatModels includes custom models with default (undefined/null) type", () => {
  const models = [
    { ...makeModel("splash", "qwen4-unbound"), type: undefined },
    { ...makeModel("opencode", "judge"), type: "decision" },
  ] as any;
  const available = availableChatModels(models);
  assert.deepEqual(
    available.map((m) => `${m.provider}/${m.id}`),
    ["splash/qwen4-unbound"],
  );
});

test("stripProjectInstructions removes project AGENTS.md while keeping core instructions", () => {
  const stripped = stripProjectInstructions([
    {
      type: "text",
      text: "Date\n\nEnv\n\nProject rules",
      metadata: {
        experimental: {
          instructions: [
            { key: "core/date", text: "Date" },
            { key: "core/environment", text: "Env" },
            { key: "project/AGENTS.md", text: "Project rules" },
          ],
        },
      },
    },
    { type: "text", text: "Plain system part" },
  ]);
  assert.equal(stripped.length, 2);
  assert.equal(stripped[0].text, "Date\n\nEnv");
  assert.equal(stripped[1].text, "Plain system part");
});
