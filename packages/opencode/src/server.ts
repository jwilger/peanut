import { Plugin } from "@opencode/plugin";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { assignmentAccounting } from "peanut-core/accounting";
import { snapshot } from "peanut-core/checks";
import {
  checkMapping,
  checkProject,
  ConfigurationError,
  resolveProjectConfig,
} from "peanut-core/config";
import {
  agreementFields,
  buildContractPrompt,
  buildCoordinationPrompt,
  clarifyOutcome,
  createKeyedLock,
  formatModelsTable,
  formatOutcome,
  hasProjectConfig,
  leavingPrompt,
  loadSettings,
  parseAgreement,
  requiresPrompt,
} from "peanut-core/coordinator";
import { finishResult } from "peanut-core/finish";
import {
  runWorkshop,
  workshopDescription,
  workshopParameters,
} from "peanut-core/workshop";
import {
  opencodeToolMap,
  type CatalogModel,
  type SpawnChild,
} from "peanut-core/host";
import { report } from "peanut-core/models";
import {
  capturePatch,
  ensurePatchUnchanged,
  type Patch,
} from "peanut-core/patch-review";
import {
  discoverProject,
  requireProjectDirectory,
} from "peanut-core/project-discover";
import { loadRoles, type Outcome, type Role } from "peanut-core/runtime";
import { runRole, type Settings } from "peanut-core/session";
import {
  eligible,
  key,
  minContextFor,
  prepareChange,
  readExisting,
  recommend,
  recommendationNotes,
  saveChange,
  type Answers,
  type Change,
} from "peanut-core/setup";
import {
  createSetupEngine,
  setupInspectSchema,
  setupPersonalSchema,
  setupProjectSchema,
  type SetupContext,
  type SetupScope,
} from "peanut-core/setup-chat";
import { opencodeAccountingContext } from "./accounting.ts";
import {
  ChildRegistry,
  spawnOpenCodeChild,
  stripProjectInstructions,
} from "./child.ts";
import { PeanutRpc } from "./rpc.ts";
import {
  availableChatModels,
  fromOpenCodeVariant,
  opencodeThinking,
  toOpenCodeVariant,
  type OpenCodeModel,
} from "./thinking.ts";
import { opencodeClassifierPort } from "./triage.ts";

export type OpenCodePeanutOptions = {
  agentDir?: string;
  spawnChild?: SpawnChild;
};

type SessionState = {
  mode: "auto" | "pinned" | "off";
  active?: {
    role: Role;
    base: Awaited<ReturnType<typeof snapshot>>;
    concluded: boolean;
  };
  original?: {
    providerID: string;
    id: string;
    variant?: string;
  };
};

function defaultOpenCodeConfigDir() {
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  return join(xdg || join(homedir(), ".config"), "opencode");
}

function modelLabel(
  ref: { providerID: string; id: string } | undefined,
): string {
  return ref ? `${ref.providerID}/${ref.id}` : "unknown model";
}

function splitModelKey(modelKey: string) {
  const slash = modelKey.indexOf("/");
  if (slash < 1 || slash === modelKey.length - 1)
    throw new Error(`Invalid model reference: ${modelKey}`);
  return {
    providerID: modelKey.slice(0, slash),
    id: modelKey.slice(slash + 1),
  };
}

export function createPeanutPlugin(options: OpenCodePeanutOptions = {}) {
  return Plugin.define({
    id: "peanut",
    async setup(ctx) {
      const agentDir = options.agentDir ?? defaultOpenCodeConfigDir();
      const roles = loadRoles();
      const interactive = [...roles.values()].filter(
        (r) => r.mode === "interactive",
      );
      const dispatchedNames = [...roles.values()]
        .filter((r) => r.mode === "dispatched" && r.verify === "independent")
        .map((r) => r.name);
      const coordination = buildCoordinationPrompt(
        interactive,
        opencodeToolMap,
      );
      const minimum = minContextFor(
        Math.max(
          0,
          ...[...roles.values()].map((r) => Buffer.byteLength(r.prompt)),
        ),
      );

      const sessions = new Map<string, SessionState>();
      const sessionDirs = new Map<string, string>();

      const accounting = assignmentAccounting();
      const children = new ChildRegistry();
      const serialize = createKeyedLock();
      // OpenCode's Session.Info.time.busy is a timestamp of the last busy time, not
      // a status flag. Track running executions from lifecycle events instead.
      const runningSessions = new Set<string>();
      const permissionCache = new Map<string, string>();
      const MANAGED_ACTIONS = new Set([
        "finish",
        "switch_role",
        "conclude",
        "setup_inspect",
        "setup_personal",
        "setup_project",
      ]);

      /**
       * OpenCode V2 builds a session's model tool snapshot from session.permissions
       * (denying a tool's permission action removes it from the tool list). Context
       * hooks cannot add tools back, so tool visibility is driven here.
       */
      async function syncSessionPermissions(sessionID: string) {
        const cwd = await sessionCwd(sessionID);
        const inSetup = setup.has(sessionID);
        const auto = !inSetup && isCoordinating(sessionID, cwd);
        const hasRole = !inSetup && Boolean(getState(sessionID).active);
        const key = JSON.stringify([inSetup, auto, hasRole]);
        if (permissionCache.get(sessionID) === key) return;
        try {
          const info = await ctx.session.get({ sessionID });
          const kept = (info.permissions ?? []).filter(
            (rule) =>
              rule &&
              typeof (rule as { action?: unknown }).action === "string" &&
              !MANAGED_ACTIONS.has((rule as { action: string }).action),
          );
          const denied = new Set<string>(["finish"]);
          if (inSetup) {
            denied.add("switch_role");
            denied.add("conclude");
          } else {
            denied.add("setup_inspect");
            denied.add("setup_personal");
            denied.add("setup_project");
            if (!auto) denied.add("switch_role");
            if (!hasRole) denied.add("conclude");
          }
          const permissions = [
            ...kept,
            ...[...denied].map((action) => ({
              action,
              resource: "*",
              effect: "deny" as const,
            })),
          ];
          await ctx.session.update({ sessionID, permissions });
          permissionCache.set(sessionID, key);
        } catch {
          // Never fail a turn on permission sync; execution hooks still enforce.
        }
      }

      const getState = (sessionID: string): SessionState => {
        let state = sessions.get(sessionID);
        if (!state) {
          state = { mode: "auto" };
          sessions.set(sessionID, state);
        }
        return state;
      };

      const isTrusted = () => true;

      async function sessionCwd(sessionID: string): Promise<string> {
        const cached = sessionDirs.get(sessionID);
        if (cached) return cached;
        try {
          const info = await ctx.session.get({ sessionID });
          const dir = info.location?.directory ?? ctx.location.directory;
          sessionDirs.set(sessionID, dir);
          return dir;
        } catch {
          return ctx.location.directory;
        }
      }

      async function loadModelsAndSession(sessionID: string) {
        const [modelResponse, info] = await Promise.all([
          ctx.model.list({ types: ["chat", "decision"] }),
          ctx.session.get({ sessionID }),
        ]);
        const allModels = modelResponse.data;
        const cwd = info.location?.directory ?? ctx.location.directory;
        sessionDirs.set(sessionID, cwd);
        const available = availableChatModels(allModels);
        const currentRef = info.model;
        const currentModel = currentRef
          ? available.find(
              (m) =>
                m.provider === currentRef.providerID && m.id === currentRef.id,
            )
          : undefined;
        return { allModels, info, cwd, available, currentRef, currentModel };
      }

      function settingsFor(
        cwd: string,
        available: CatalogModel[],
        currentRef: { providerID: string; id: string } | undefined,
      ): Settings {
        return loadSettings({
          cwd,
          agentDir,
          isProjectTrusted: isTrusted,
          available: () => available,
          current: currentRef
            ? `${currentRef.providerID}/${currentRef.id}`
            : "",
          thinking: opencodeThinking,
        });
      }

      const setup = createSetupEngine({
        agentDir,
        minimum,
        thinking: opencodeThinking,
        resolveRole: (setupCtx, role) =>
          loadSettings({
            cwd: setupCtx.cwd,
            agentDir,
            isProjectTrusted: setupCtx.isProjectTrusted,
            available: () => setupCtx.availableModels(),
            current: setupCtx.currentModel()
              ? key(setupCtx.currentModel()!)
              : "",
            thinking: opencodeThinking,
          }).choose(role),
        contextSize: (setupCtx) => {
          const { size } = loadSettings({
            cwd: setupCtx.cwd,
            agentDir,
            isProjectTrusted: setupCtx.isProjectTrusted,
            available: () => setupCtx.availableModels(),
            current: setupCtx.currentModel()
              ? key(setupCtx.currentModel()!)
              : "",
            thinking: opencodeThinking,
          });
          return (name) => size(roles.get(name)!);
        },
      });

      const setupStorageKey = (sessionID: string) =>
        `peanut.setup.session:${sessionID}`;

      // OpenCode runs separate plugin instances per location context and may reload
      // them on demand. Persist setup sessions/drafts via ctx.storage so RPC review
      // and hooks on another instance or after reload see the exact same drafts.
      async function persistSetup(sessionID: string) {
        const state = setup.snapshot(sessionID);
        try {
          if (state)
            await ctx.storage.set(
              setupStorageKey(sessionID),
              JSON.parse(JSON.stringify(state)) as Parameters<
                typeof ctx.storage.set
              >[1],
            );
          else await ctx.storage.remove(setupStorageKey(sessionID));
        } catch {
          // Never fail a turn because storage persistence is unavailable.
        }
      }

      async function hydrateSetup(sessionID: string) {
        try {
          const state = (await ctx.storage.get(setupStorageKey(sessionID))) as
            import("peanut-core/setup-chat").SetupSessionState | undefined;
          setup.restore(
            sessionID,
            state && typeof state.cwd === "string" ? state : undefined,
          );
        } catch {
          // Fall back to local in-memory state.
        }
      }

      const makeSetupContext = (
        sessionID: string,
        cwd: string,
        available: CatalogModel[],
        currentModel: CatalogModel | undefined,
      ): SetupContext => ({
        sessionId: sessionID,
        cwd,
        isProjectTrusted: isTrusted,
        currentModel: () => currentModel,
        availableModels: () => available,
      });

      const isCoordinating = (sessionID: string, cwd: string) =>
        getState(sessionID).mode === "auto" && hasProjectConfig(cwd);

      let emitStateChanged: (
        sessionID: string,
      ) => Promise<void> = async () => {};
      let emitNotify: (
        sessionID: string,
        message: string,
        variant?: "info" | "warning" | "error" | "success",
      ) => Promise<void> = async () => {};

      async function leaveRole(sessionID: string) {
        const state = getState(sessionID);
        let warning: string | undefined;
        if (state.original) {
          try {
            await ctx.session.switchModel({
              sessionID,
              model: state.original,
            });
          } catch {
            const current = await ctx.session
              .get({ sessionID })
              .then((s) => s.model)
              .catch(() => undefined);
            warning = `Could not restore ${modelLabel(state.original)}; the model is still ${modelLabel(current)}.`;
          }
        }
        state.original = undefined;
        state.active = undefined;
        await syncSessionPermissions(sessionID);
        await emitStateChanged(sessionID);
        return warning;
      }

      async function enterRole(sessionID: string, role: Role) {
        const { cwd, available, currentRef } =
          await loadModelsAndSession(sessionID);
        const s = settingsFor(cwd, available, currentRef);
        const pick = s.choose(role);
        const base = await snapshot(cwd);
        const { providerID, id } = splitModelKey(pick.model);
        const catalogEntry = available.find(
          (m) => m.provider === providerID && m.id === id,
        );
        if (!catalogEntry) throw new Error(`Unavailable: ${pick.model}`);
        const variant = toOpenCodeVariant(catalogEntry, pick.thinking);
        await ctx.session.switchModel({
          sessionID,
          model: { providerID, id, ...(variant ? { variant } : {}) },
        });
        const state = getState(sessionID);
        if (!state.original && currentRef) {
          state.original = {
            providerID: currentRef.providerID,
            id: currentRef.id,
            ...(currentRef.variant ? { variant: currentRef.variant } : {}),
          };
        }
        state.active = { role, base, concluded: false };
        await syncSessionPermissions(sessionID);
        await emitStateChanged(sessionID);
        return { from: s.current, to: pick.model, thinking: pick.thinking };
      }

      async function handleRoleCommand(sessionID: string, rawArgs: string) {
        return serialize(`session:${sessionID}`, async () => {
          const info = await ctx.session.get({ sessionID });
          if (runningSessions.has(sessionID))
            throw new Error("Switch roles between turns");
          const cwd = info.location?.directory ?? ctx.location.directory;
          sessionDirs.set(sessionID, cwd);
          const choice = rawArgs.trim();
          const state = getState(sessionID);
          if (choice === "off" || choice === "auto") {
            const warning = await leaveRole(sessionID);
            if (warning) await emitNotify(sessionID, warning, "warning");
            state.mode = choice;
            await syncSessionPermissions(sessionID);
            await emitStateChanged(sessionID);
            if (choice === "auto" && !hasProjectConfig(cwd)) {
              const msg =
                "Automatic coordination needs Peanut configuration (/peanut init).";
              await emitNotify(sessionID, msg, "info");
              return msg;
            }
            const msg =
              choice === "off"
                ? "Peanut role mode off."
                : "Peanut automatic coordination active.";
            await emitNotify(sessionID, msg, "info");
            return msg;
          }
          const role = roles.get(choice);
          if (!role || role.mode !== "interactive")
            throw new Error("Use facilitator, project-manager, auto or off");
          const { from, to } = await enterRole(sessionID, role);
          state.mode = "pinned";
          await emitStateChanged(sessionID);
          const msg =
            from !== to
              ? `Peanut: pinned ${role.name}. Model changed (${from} → ${to}); consider a fresh session to limit cache misses.`
              : `Peanut: pinned ${role.name}.`;
          await emitNotify(sessionID, msg, "info");
          return msg;
        });
      }

      async function handlePeanutCommand(
        sessionID: string,
        rawArgs: string,
        delivery: "steer" | "queue" = "steer",
      ): Promise<string> {
        const trimmed = rawArgs.trim();
        const [action, arg, ...rest] = trimmed.split(/\s+/);

        // Exiting setup always succeeds, even mid-turn or after a reload.
        if (action === "done") {
          const ended = setup.end(sessionID);
          await persistSetup(sessionID);
          permissionCache.delete(sessionID);
          await syncSessionPermissions(sessionID);
          await emitStateChanged(sessionID);
          const msg = ended
            ? "Setup ended; unsaved drafts discarded."
            : "Setup is not active.";
          await emitNotify(sessionID, msg, "info");
          return msg;
        }

        if (["setup", "init", "allow", "evidence", "review"].includes(action)) {
          const { cwd, available, currentModel } =
            await loadModelsAndSession(sessionID);
          if (runningSessions.has(sessionID)) {
            const msg = "Use setup between turns in an interactive session.";
            await emitNotify(sessionID, msg, "warning");
            return msg;
          }
          await hydrateSetup(sessionID);
          if (action === "setup" || action === "init") {
            if (!currentModel) {
              const msg =
                "Select a session model or use /peanut manual personal or /peanut manual project.";
              await emitNotify(sessionID, msg, "info");
              return msg;
            }
            if (!setup.has(sessionID)) setup.start(sessionID, cwd);
            await persistSetup(sessionID);
            await syncSessionPermissions(sessionID);
            await emitStateChanged(sessionID);
            const promptText = `${action === "init" ? "Project setup" : "Peanut setup"}: ${trimmed.slice(action.length).trim() || "Help me check what is needed."}`;
            await ctx.session.prompt({
              sessionID,
              text: promptText,
              delivery,
            });
            return promptText;
          }
          if (action === "review") {
            const msg =
              "Interactive draft review requires the OpenCode TUI plugin (/peanut review personal|project).";
            await emitNotify(sessionID, msg, "warning");
            return msg;
          }
          const session = setup.get(sessionID);
          if (!session || session.cwd !== cwd) {
            const msg = "Start /peanut setup first.";
            await emitNotify(sessionID, msg, "info");
            return msg;
          }
          if (action === "allow") {
            const ids = arg ? [arg, ...rest] : [];
            const msg = setup.setAllowed(
              makeSetupContext(sessionID, cwd, available, currentModel),
              ids,
            );
            await persistSetup(sessionID);
            await emitNotify(sessionID, msg, "info");
            return msg;
          }
          if (action === "evidence") {
            const text = setup.readEvidence();
            await ctx.session.prompt({ sessionID, text, delivery });
            return "Shared aggregate Peanut measurements.";
          }
        }

        if (
          trimmed === "report start" ||
          trimmed === "report end" ||
          trimmed === "report"
        ) {
          const acctCtx = await opencodeAccountingContext(
            ctx,
            sessionID,
            !runningSessions.has(sessionID),
          );
          const assignment = accounting.command(trimmed, acctCtx);
          if (assignment !== undefined) {
            await emitNotify(sessionID, assignment, "info");
            return assignment;
          }
        }

        if (trimmed.startsWith("manual")) {
          const msg =
            "Manual setup requires the OpenCode TUI plugin (/peanut manual personal|project|sort).";
          await emitNotify(sessionID, msg, "warning");
          return msg;
        }

        const { cwd, available, currentRef } =
          await loadModelsAndSession(sessionID);
        const s = settingsFor(cwd, available, currentRef);
        const text = ["report", "report history"].includes(trimmed)
          ? report(
              existsSync(s.log)
                ? readFileSync(s.log, "utf8")
                    .trim()
                    .split("\n")
                    .filter(Boolean)
                    .map((line) => JSON.parse(line))
                : [],
            )
          : trimmed === ""
            ? "Peanut: /peanut setup [request] for personal or project setup in chat; init starts with project settings. review personal|project opens a draft; done exits setup. manual personal|project|sort works without AI. models explains role selection; report start/end bounds assignment usage; report history summarises historical measurements."
            : formatModelsTable(roles, s);
        await emitNotify(sessionID, text, "info");
        return text;
      }

      const executeWorker = (
        _allModels: readonly OpenCodeModel[],
        available: readonly CatalogModel[],
      ): SpawnChild =>
        options.spawnChild ??
        ((childOptions) =>
          spawnOpenCodeChild(ctx, children, available, childOptions));

      const registrations: Array<{ dispose(): Promise<void> }> = [];

      registrations.push(
        await ctx.tool.transform((editor) => {
          editor.add({
            name: "finish",
            description: "Submit the final task result and stop.",
            input: finishResult as unknown as Record<string, unknown>,
            options: { codemode: false },
            execute: async (input, toolCtx) => {
              children.recordFinish(toolCtx.sessionID, input, () =>
                ctx.session.interrupt({
                  sessionID: toolCtx.sessionID,
                  resume: false,
                }),
              );
              return { content: "Result submitted." };
            },
          });

          editor.add({
            name: "switch_role",
            description: `Adopt a role contract for this session (${interactive.map((r) => r.name).join(", ")}) or return to coordination (coordinator). The user sees every switch.`,
            input: Type.Object({
              role: Type.String(),
              reason: Type.String({
                description: "One short clause shown to the user",
              }),
            }) as unknown as Record<string, unknown>,
            options: { codemode: false },
            execute: async (raw, toolCtx) => {
              const { role: name, reason } = raw as {
                role: string;
                reason: string;
              };
              const { sessionID } = toolCtx;
              return serialize(`session:${sessionID}`, async () => {
                const state = getState(sessionID);
                const cwd = await sessionCwd(sessionID);
                if (state.mode === "pinned")
                  throw new Error(
                    "The user pinned this role with /role. Ask the user to change it.",
                  );
                await hydrateSetup(sessionID);
                if (setup.has(sessionID))
                  throw new Error(
                    "Finish setup (/peanut done) before switching roles.",
                  );
                if (!isCoordinating(sessionID, cwd))
                  throw new Error(
                    "Automatic role switching is not active here. Ask the user.",
                  );
                const target =
                  name === "coordinator" ? undefined : roles.get(name);
                if (name !== "coordinator" && target?.mode !== "interactive")
                  throw new Error(
                    "Use facilitator, project-manager or coordinator",
                  );
                const idle =
                  "No contract is active. Discuss, investigate and advise with your normal tools; conclude is unavailable.";
                if (state.active?.role === target)
                  return {
                    content: target
                      ? `${target.name} is already active.`
                      : idle,
                  };
                const why = reason.replace(/\s+/g, " ").trim().slice(0, 160);
                const left = state.active
                  ? `left ${state.active.role.name} ${state.active.concluded ? "after" : "without"} a verified conclusion; `
                  : "";
                const models = (from: string, to: string, thinking: string) =>
                  `Model ${from === to ? `${to} unchanged` : `${from} → ${to}`}, thinking ${thinking}, from the next model request.`;
                if (!target) {
                  const info = await ctx.session.get({ sessionID });
                  const from = modelLabel(info.model);
                  const thinking = fromOpenCodeVariant(state.original?.variant);
                  const warning = await leaveRole(sessionID);
                  const after = await ctx.session
                    .get({ sessionID })
                    .then((s) => s.model)
                    .catch(() => info.model);
                  const line = `Peanut: ${left}back to coordination (${why}). ${warning ?? models(from, modelLabel(after), thinking)}`;
                  await emitNotify(
                    sessionID,
                    line,
                    warning ? "warning" : "info",
                  );
                  return { content: `${line}\n${idle}` };
                }
                let change;
                try {
                  change = await enterRole(sessionID, target);
                } catch (error) {
                  const msg = `Peanut: did not adopt ${target.name}: ${error instanceof Error ? error.message : error}. ${state.active ? `${state.active.role.name} remains active.` : "No contract is active."}`;
                  await emitNotify(sessionID, msg, "warning");
                  throw error;
                }
                const line = `Peanut: ${left}adopted ${target.name} (${why}). ${models(change.from, change.to, change.thinking)}`;
                await emitNotify(sessionID, line, "info");
                return {
                  content: `${line}\n\n${buildContractPrompt(target, opencodeToolMap)}\n${requiresPrompt(target)}\n${leavingPrompt}`,
                };
              });
            },
          });

          editor.add({
            name: "workshop",
            description: workshopDescription,
            input: { ...workshopParameters },
            options: { codemode: false },
            async execute(input, { sessionID, signal, agent, messageID, id }) {
              await hydrateSetup(sessionID);
              if (
                children.has(sessionID) ||
                setup.has(sessionID) ||
                !isTrusted() ||
                !getState(sessionID).active?.role.tools.includes("workshop")
              )
                throw new Error(
                  "Workshop tools require an active facilitator in a trusted project, outside setup.",
                );
              if (!Value.Check(workshopParameters, input))
                throw new Error("Invalid workshop arguments.");
              // The tool registry belongs to this plugin location. The public
              // session RPC omits workspaceID even for workspace sessions.
              const { directory, workspaceID } = ctx.location;
              if (
                workspaceID &&
                input.action !== "guide" &&
                input.action !== "example"
              )
                throw new Error(
                  "Reading workshop models requires a local OpenCode session, not a workspace-backed location.",
                );
              const result = await runWorkshop(directory, input, {
                signal,
                authorizeRead: (path) =>
                  ctx.permission.assert({
                    sessionID,
                    agent,
                    action: "read",
                    resources: [path],
                    save: [],
                    source: { type: "tool", messageID, id },
                  }),
              });
              if (result.isError) throw new Error(result.text);
              return { content: result.text };
            },
          });

          editor.add({
            name: "dispatch",
            description: `Delegate a bounded task to ${dispatchedNames.join(", ")}. Returns up to 4000 characters.`,
            input: Type.Object({
              role: Type.String(),
              patch: Type.Optional(
                Type.Union([Type.Literal("staged"), Type.Literal("head")], {
                  description:
                    "Reviewer only: review the entire HEAD-to-index (staged) or patchBase-to-HEAD (head) diff. Omit for files only.",
                }),
              ),
              patchBase: Type.Optional(
                Type.String({
                  description:
                    "Base commit or ref, required only for patch: head",
                }),
              ),
              wholePatch: Type.Optional(
                Type.Literal(true, {
                  description:
                    "Required for exact review: the human agreement covers sending the whole diff to the review models. Omit for files-only review.",
                }),
              ),
              objective: Type.String(),
              boundary: Type.String(),
              result: Type.String(),
              ...agreementFields,
            }) as unknown as Record<string, unknown>,
            options: { codemode: false },
            execute: async (raw, toolCtx) => {
              const {
                role: name,
                patch,
                patchBase,
                wholePatch,
                objective,
                boundary,
                result,
                ...fields
              } = raw as {
                role: string;
                patch?: "staged" | "head";
                patchBase?: string;
                wholePatch?: true;
                objective: string;
                boundary: string;
                result: string;
                purpose?: string;
                decision?: string;
                limits?: string;
              };
              const { sessionID, signal } = toolCtx;
              const cwd = await sessionCwd(sessionID);
              const outcome: Outcome = await serialize(`cwd:${cwd}`, () =>
                serialize(`session:${sessionID}`, async () => {
                  const state = getState(sessionID);
                  const scope = parseAgreement(fields);
                  if (
                    !scope &&
                    (state.active || patch || Object.keys(fields).length)
                  )
                    return accounting.track(
                      sessionID,
                      "dispatch",
                      name,
                      async () => clarifyOutcome(),
                    );
                  const brief = {
                    objective,
                    boundary,
                    result,
                    agreement: scope,
                  };
                  const role = roles.get(name);
                  if (!role || !dispatchedNames.includes(name))
                    throw new Error(`Expected ${dispatchedNames.join(", ")}`);
                  return accounting.track(
                    sessionID,
                    "dispatch",
                    name,
                    async (record) => {
                      const { allModels, available, currentRef } =
                        await loadModelsAndSession(sessionID);
                      let config: Settings;
                      try {
                        config = settingsFor(cwd, available, currentRef);
                      } catch (error) {
                        if (error instanceof ConfigurationError)
                          return { status: "refused", summary: error.message };
                        throw error;
                      }
                      if (
                        patch ? wholePatch !== true : wholePatch !== undefined
                      )
                        return {
                          status: "refused",
                          summary:
                            "Exact review requires wholePatch: true and agreement covering the whole diff; otherwise use files-only review",
                        };
                      if (
                        patch === "head"
                          ? !patchBase?.trim()
                          : patchBase !== undefined
                      )
                        return {
                          status: "refused",
                          summary: "Supply patchBase only with patch: head",
                        };
                      const runIt = (identity?: Patch) =>
                        runRole(
                          {
                            cwd,
                            isProjectTrusted: isTrusted,
                            signal,
                            classifier: opencodeClassifierPort(ctx, allModels),
                          },
                          config,
                          role,
                          roles.get("verifier")!,
                          identity ? { ...brief, patch: identity } : brief,
                          executeWorker(allModels, available),
                          signal,
                          undefined,
                          record,
                        );
                      if (!patch) {
                        const res = await runIt();
                        return name === "reviewer" && res.status === "done"
                          ? {
                              ...res,
                              summary: `Files only (no pinned patch). ${res.summary}`,
                            }
                          : res;
                      }
                      if (name !== "reviewer")
                        return {
                          status: "refused",
                          summary: "Exact patch review needs the reviewer role",
                        };
                      try {
                        const identity = await capturePatch(
                          cwd,
                          patch,
                          patchBase,
                          signal,
                        );
                        const res = await runIt(identity);
                        if (res.status !== "done") return res;
                        await ensurePatchUnchanged(cwd, identity, signal);
                        return {
                          ...res,
                          summary: `Review input: ${patch} patch from ${identity.from} to tree ${identity.tree} (HEAD ${identity.head}; not approval). ${res.summary}`,
                        };
                      } catch (error) {
                        return { status: "blocked", summary: String(error) };
                      }
                    },
                  );
                }),
              );
              const formatted = formatOutcome(outcome, false);
              return { content: formatted.text, metadata: formatted.details };
            },
          });

          editor.add({
            name: "conclude",
            description:
              "Check interactive role completion. For local work include the commit and checks. For an authorized PR, merge or release, set scope and cite the authoritative records, exact revisions, checks and gaps.",
            input: Type.Object({
              summary: Type.String(),
              records: Type.Optional(
                Type.String({
                  description:
                    "External scope only: cite and excerpt the actual forge/CI/registry records inspected for the outcome, target, full revisions and required checks. Do not substitute the completion report.",
                }),
              ),
              scope: Type.Optional(
                Type.Union(
                  [
                    Type.Literal("local"),
                    Type.Literal("pr"),
                    Type.Literal("merge"),
                    Type.Literal("release"),
                  ],
                  {
                    description:
                      "Agreed delivery boundary, project-manager only; default local",
                  },
                ),
              ),
              ...agreementFields,
            }) as unknown as Record<string, unknown>,
            options: { codemode: false },
            execute: async (raw, toolCtx) => {
              const {
                summary,
                records,
                scope = "local",
                ...fields
              } = raw as {
                summary: string;
                records?: string;
                scope?: "local" | "pr" | "merge" | "release";
                purpose?: string;
                decision?: string;
                limits?: string;
              };
              const { sessionID, signal } = toolCtx;
              const outcome: Outcome = await serialize(
                `session:${sessionID}`,
                async () => {
                  const state = getState(sessionID);
                  if (!state.active) throw new Error("No interactive role");
                  const assignment = state.active;
                  const { role, base } = assignment;
                  assignment.concluded = false;
                  const agreed = parseAgreement(fields);
                  if (!agreed)
                    return accounting.track(
                      sessionID,
                      "conclude",
                      role.name,
                      async () => clarifyOutcome(),
                    );
                  const { allModels, cwd, available, currentRef } =
                    await loadModelsAndSession(sessionID);
                  const brief = {
                    agreement: agreed,
                    objective: agreed.purpose,
                    boundary: cwd,
                    result: role.description,
                  };
                  const result = await accounting.track(
                    sessionID,
                    "conclude",
                    role.name,
                    async (record) => {
                      let config: Settings;
                      try {
                        config = settingsFor(cwd, available, currentRef);
                      } catch (error) {
                        if (error instanceof ConfigurationError)
                          return { status: "refused", summary: error.message };
                        throw error;
                      }
                      if (scope !== "local" && role.name !== "project-manager")
                        return {
                          status: "refused",
                          summary:
                            "Only the project-manager can conclude external delivery",
                        };
                      if (scope !== "local" && !records?.trim())
                        return {
                          status: "refused",
                          summary:
                            "Supply source records for the external conclusion; a completion claim alone is not evidence",
                        };
                      return runRole(
                        {
                          cwd,
                          isProjectTrusted: isTrusted,
                          signal,
                          classifier: opencodeClassifierPort(ctx, allModels),
                        },
                        config,
                        role,
                        roles.get("verifier")!,
                        brief,
                        executeWorker(allModels, available),
                        signal,
                        {
                          base,
                          summary,
                          scope,
                          records: scope === "local" ? undefined : records,
                        },
                        record,
                      );
                    },
                  );
                  if (state.active === assignment)
                    assignment.concluded = result.status === "done";
                  return result;
                },
              );
              const formatted = formatOutcome(outcome, true);
              return { content: formatted.text, metadata: formatted.details };
            },
          });

          editor.add({
            name: "setup_inspect",
            description:
              "Inspect personal settings and roles, or project settings and directory entries. Browse nested project directories using a relative directory and page with nextOffset. Use read for relevant files. No measurement access.",
            input: setupInspectSchema as unknown as Record<string, unknown>,
            options: { codemode: false },
            execute: async (raw, toolCtx) => {
              const args = raw as {
                scope: SetupScope;
                directory?: string;
                offset?: number;
              };
              await hydrateSetup(toolCtx.sessionID);
              const { cwd, available, currentModel } =
                await loadModelsAndSession(toolCtx.sessionID);
              return {
                content: setup.runInspect(
                  makeSetupContext(
                    toolCtx.sessionID,
                    cwd,
                    available,
                    currentModel,
                  ),
                  args,
                ),
              };
            },
          });

          editor.add({
            name: "setup_personal",
            description:
              "Draft only requested changes. Omission keeps pending choices. Use restore to undo selected changes back to disk, including inherited settings. Use inheritRoles to remove role overrides, not pin defaults. For first setup supply all tier chains and thinking levels. Never writes.",
            input: setupPersonalSchema as unknown as Record<string, unknown>,
            options: { codemode: false },
            execute: async (raw, toolCtx) => {
              await hydrateSetup(toolCtx.sessionID);
              const { cwd, available, currentModel } =
                await loadModelsAndSession(toolCtx.sessionID);
              const out = setup.runPersonal(
                makeSetupContext(
                  toolCtx.sessionID,
                  cwd,
                  available,
                  currentModel,
                ),
                raw as Record<string, unknown>,
              );
              await persistSetup(toolCtx.sessionID);
              await emitStateChanged(toolCtx.sessionID);
              return { content: out };
            },
          });

          editor.add({
            name: "setup_project",
            description:
              "Draft only requested project changes. Omission keeps pending or existing settings. Use restore to withdraw a proposed command or test paths without losing other choices. Never executes or writes.",
            input: setupProjectSchema as unknown as Record<string, unknown>,
            options: { codemode: false },
            execute: async (raw, toolCtx) => {
              await hydrateSetup(toolCtx.sessionID);
              const { cwd, available, currentModel } =
                await loadModelsAndSession(toolCtx.sessionID);
              const out = setup.runProject(
                makeSetupContext(
                  toolCtx.sessionID,
                  cwd,
                  available,
                  currentModel,
                ),
                raw as {
                  restore?: Array<"test" | "static" | "tests">;
                  test?: string;
                  static?: string;
                  tests?: string[];
                },
              );
              await persistSetup(toolCtx.sessionID);
              await emitStateChanged(toolCtx.sessionID);
              return { content: out };
            },
          });
        }),
      );

      registrations.push(
        await ctx.command.transform((editor) => {
          editor.add({
            name: "role",
            description: "facilitator | project-manager | auto | off",
            execute: async ({ sessionID, prompt }) => {
              try {
                await handleRoleCommand(sessionID, prompt.text);
              } catch (error) {
                await emitNotify(
                  sessionID,
                  error instanceof Error ? error.message : String(error),
                  "error",
                );
              }
            },
          });
          editor.add({
            name: "peanut",
            description:
              "setup [request] | init [project request] | review | done | manual | models | report",
            execute: async ({ sessionID, prompt, delivery }) => {
              try {
                await handlePeanutCommand(sessionID, prompt.text, delivery);
              } catch (error) {
                await emitNotify(
                  sessionID,
                  error instanceof Error ? error.message : String(error),
                  "error",
                );
              }
            },
          });
        }),
      );

      const rpcReg = await ctx.rpc.register(PeanutRpc, {
        getState: async (input) => {
          const { sessionID } = input as { sessionID: string };
          await hydrateSetup(sessionID);
          const state = getState(sessionID);
          const setupState = setup.get(sessionID);
          return {
            ...(state.active ? { role: state.active.role.name } : {}),
            mode: state.mode,
            setupActive: Boolean(setupState),
            hasPersonalDraft: Boolean(setupState?.drafts.personal),
            hasProjectDraft: Boolean(setupState?.drafts.project),
          };
        },
        getPendingDraft: async (input, callCtx) => {
          const { sessionID, scope } = input as {
            sessionID: string;
            scope: SetupScope;
          };
          try {
            await hydrateSetup(sessionID);
            const { cwd, available, currentModel } =
              await loadModelsAndSession(sessionID);
            const draft = setup.prepareReview(
              makeSetupContext(sessionID, cwd, available, currentModel),
              scope,
            );
            if (!draft)
              return callCtx.error("no_draft", `No ${scope} draft.`, {});
            return {
              change: {
                path: draft.change.path,
                ...(draft.change.before !== undefined
                  ? { before: draft.change.before }
                  : {}),
                json: draft.change.json,
              },
              notes: draft.notes,
            };
          } catch (error) {
            return callCtx.error(
              "invalid",
              error instanceof Error ? error.message : String(error),
              {},
            );
          }
        },
        commitDraft: async (input, callCtx) => {
          const { sessionID, scope } = input as {
            sessionID: string;
            scope: SetupScope;
          };
          try {
            await hydrateSetup(sessionID);
            const { cwd, available, currentModel } =
              await loadModelsAndSession(sessionID);
            const draft = setup.prepareReview(
              makeSetupContext(sessionID, cwd, available, currentModel),
              scope,
            );
            if (!draft)
              return callCtx.error(
                "stale",
                "Draft changed or expired. Review again.",
                {},
              );
            const message = setup.commitReviewedDraft(
              makeSetupContext(sessionID, cwd, available, currentModel),
              scope,
              draft,
            );
            await persistSetup(sessionID);
            await emitStateChanged(sessionID);
            return { message };
          } catch (error) {
            const code =
              error instanceof ConfigurationError && error.code === "stale"
                ? "stale"
                : "invalid";
            return callCtx.error(
              code,
              error instanceof Error ? error.message : String(error),
              {},
            );
          }
        },
        getManualPersonalInputs: async (input, callCtx) => {
          const { sessionID } = input as { sessionID: string };
          await hydrateSetup(sessionID);
          if (setup.has(sessionID))
            return callCtx.error(
              "invalid",
              "Use /peanut done before manual setup.",
              {},
            );
          const path = join(agentDir, "peanut.json");
          const baseline = readExisting(path);
          if (baseline instanceof ConfigurationError)
            return callCtx.error("invalid", baseline.message, {});
          try {
            checkMapping(baseline.object, path);
          } catch (error) {
            return callCtx.error(
              "invalid",
              error instanceof Error ? error.message : String(error),
              {},
            );
          }
          const { available, currentModel } =
            await loadModelsAndSession(sessionID);
          const models = eligible(available, minimum, opencodeThinking);
          if (!models.length)
            return callCtx.error(
              "invalid",
              "No usable reasoning models with enough context; nothing written.",
              {},
            );
          return {
            path,
            ...(baseline.text !== undefined ? { before: baseline.text } : {}),
            existing: baseline.object,
            ...(currentModel ? { current: key(currentModel) } : {}),
            minimum,
            models,
          };
        },
        prepareManualPersonal: async (input, callCtx) => {
          const { sessionID, sort, answers, path, before, existing } =
            input as {
              sessionID: string;
              sort: boolean;
              answers: Answers;
              path: string;
              before?: string;
              existing: Record<string, unknown>;
            };
          const { available, currentModel } =
            await loadModelsAndSession(sessionID);
          const models = eligible(available, minimum, opencodeThinking);
          const policy = sort
            ? {
                capability: {
                  light: [...models]
                    .sort(
                      (a, b) =>
                        b.contextWindow - a.contextWindow ||
                        key(a).localeCompare(key(b)),
                    )
                    .map(key),
                  standard: [...models]
                    .sort(
                      (a, b) =>
                        b.contextWindow - a.contextWindow ||
                        key(a).localeCompare(key(b)),
                    )
                    .map(key),
                  strong: [...models]
                    .sort(
                      (a, b) =>
                        b.contextWindow - a.contextWindow ||
                        key(a).localeCompare(key(b)),
                    )
                    .map(key),
                },
                reasons: [
                  "Explicit descending context rule, model ID breaks ties. Not a quality ranking.",
                ],
              }
            : recommend(
                models,
                answers,
                currentModel ? key(currentModel) : undefined,
                minimum,
                opencodeThinking,
              );
          if (!policy)
            return callCtx.error(
              "invalid",
              "No usable reasoning models with enough context; nothing written.",
              {},
            );
          const { subscriptions, ...setupAnswers } = answers;
          const { subscriptions: _old, ...object } = existing;
          const change = prepareChange(
            path,
            { text: before, object },
            {
              capability: policy.capability,
              setup: setupAnswers,
              ...(subscriptions.length ? { subscriptions } : {}),
            },
          );
          if (change instanceof ConfigurationError)
            return callCtx.error("invalid", change.message, {});
          return {
            change: {
              path: change.path,
              ...(change.before !== undefined ? { before: change.before } : {}),
              json: change.json,
            },
            notes: recommendationNotes(policy),
          };
        },
        getManualProjectInputs: async (input, callCtx) => {
          const { sessionID } = input as { sessionID: string };
          await hydrateSetup(sessionID);
          if (setup.has(sessionID))
            return callCtx.error(
              "invalid",
              "Use /peanut done before manual setup.",
              {},
            );
          const cwd = await sessionCwd(sessionID);
          const target = resolveProjectConfig(cwd);
          try {
            if (target.legacy) requireProjectDirectory(target.dir);
            const baseline = readExisting(target.path);
            if (baseline instanceof ConfigurationError) throw baseline;
            checkProject(baseline.object, target.path);
            const discovery = discoverProject(cwd);
            return {
              path: target.path,
              legacy: target.legacy,
              ...(baseline.text !== undefined ? { before: baseline.text } : {}),
              existing: baseline.object,
              discovery: {
                ...(discovery.lockfile ? { lockfile: discovery.lockfile } : {}),
                manager: discovery.manager,
                testDirs: discovery.testDirs,
                hasTest: discovery.hasTest,
                hasCheck: discovery.hasCheck,
              },
            };
          } catch (error) {
            return callCtx.error(
              "invalid",
              error instanceof Error ? error.message : String(error),
              {},
            );
          }
        },
        prepareManualProject: async (input, callCtx) => {
          const { path, before, existing, checks, paths, preview } = input as {
            sessionID: string;
            path: string;
            before?: string;
            existing: Record<string, unknown>;
            checks: Record<string, string>;
            paths: Record<string, string[]>;
            preview: string;
          };
          const merged: Record<string, unknown> = { ...existing, checks };
          if (Object.keys(paths).length) merged.paths = paths;
          try {
            checkProject(merged, path);
          } catch (error) {
            return callCtx.error(
              "invalid",
              error instanceof Error ? error.message : String(error),
              {},
            );
          }
          return {
            change: {
              path,
              ...(before !== undefined ? { before } : {}),
              json: `${JSON.stringify(merged, null, 2)}\n`,
            },
            notes: preview,
          };
        },
        commitManualChange: async (input, callCtx) => {
          const { sessionID, scope, change, legacy } = input as {
            sessionID: string;
            scope: SetupScope;
            change: Change;
            legacy?: boolean;
          };
          try {
            const parsed: unknown = JSON.parse(change.json);
            if (scope === "personal") {
              const expected = join(agentDir, "peanut.json");
              if (change.path !== expected)
                throw new Error("Unexpected personal settings destination.");
              checkMapping(parsed, change.path);
              mkdirSync(dirname(change.path), { recursive: true });
            } else {
              const cwd = await sessionCwd(sessionID);
              const target = resolveProjectConfig(cwd);
              if (change.path !== target.path)
                throw new Error("Project settings destination changed.");
              checkProject(parsed, change.path);
              if (legacy || target.legacy) {
                requireProjectDirectory(dirname(change.path));
                mkdirSync(dirname(change.path), { recursive: true });
              }
            }
            const err = saveChange(change);
            if (err) {
              return callCtx.error(
                err.code === "stale" ? "stale" : "invalid",
                err.message,
                {},
              );
            }
            return {
              message: `Wrote ${scope} settings to ${change.path}.`,
            };
          } catch (error) {
            return callCtx.error(
              "invalid",
              error instanceof Error ? error.message : String(error),
              {},
            );
          }
        },
        runPeanutCommand: async (input, callCtx) => {
          const { sessionID, args } = input as {
            sessionID: string;
            args: string;
          };
          try {
            const message = await handlePeanutCommand(sessionID, args);
            return { message };
          } catch (error) {
            return callCtx.error(
              "invalid",
              error instanceof Error ? error.message : String(error),
              {},
            );
          }
        },
      });
      registrations.push(rpcReg);

      emitStateChanged = async (sessionID: string) => {
        const state = getState(sessionID);
        await rpcReg.events
          .emit("stateChanged", {
            sessionID,
            ...(state.active ? { role: state.active.role.name } : {}),
            mode: state.mode,
            setupActive: setup.has(sessionID),
          })
          .catch(() => {});
      };

      emitNotify = async (
        sessionID: string,
        message: string,
        variant: "info" | "warning" | "error" | "success" = "info",
      ) => {
        await rpcReg.events
          .emit("notify", { sessionID, message, variant })
          .catch(() => {});
      };

      registrations.push(
        await ctx.session.hook("context", async (event) => {
          const child = children.get(event.sessionID);
          if (child) {
            for (const toolName of Object.keys(event.tools)) {
              if (!child.allowedTools.has(toolName))
                delete event.tools[toolName];
            }
            if (!child.keepContext) {
              event.system = stripProjectInstructions(event.system);
            }
            return;
          }

          await hydrateSetup(event.sessionID);
          await syncSessionPermissions(event.sessionID);
          delete event.tools.finish;
          const guidance = setup.guidance(event.sessionID);
          if (guidance) {
            delete event.tools.switch_role;
            delete event.tools.conclude;
            delete event.tools.workshop;
            event.system.push({ type: "text", text: guidance });
            return;
          }
          delete event.tools.setup_inspect;
          delete event.tools.setup_personal;
          delete event.tools.setup_project;

          const cwd = await sessionCwd(event.sessionID);
          const auto = isCoordinating(event.sessionID, cwd);
          if (!auto) delete event.tools.switch_role;

          const state = getState(event.sessionID);
          if (!state.active?.role.tools.includes("workshop"))
            delete event.tools.workshop;
          if (!state.active) {
            delete event.tools.conclude;
            if (auto) event.system.push({ type: "text", text: coordination });
            return;
          }
          event.system.push({
            type: "text",
            text:
              buildContractPrompt(state.active.role, opencodeToolMap) +
              (state.mode === "auto" ? "\n" + leavingPrompt : ""),
          });
        }),
      );

      registrations.push(
        await ctx.permission.hook("evaluate", async (event) => {
          if (children.has(event.sessionID)) return;
          await hydrateSetup(event.sessionID);
          if (setup.has(event.sessionID)) {
            const cwd = await sessionCwd(event.sessionID);
            if (event.action === "read") {
              for (const resource of event.resources) {
                const blocked = setup.blockTool(
                  event.sessionID,
                  "read",
                  { path: resource },
                  { cwd, isProjectTrusted: isTrusted },
                );
                if (blocked) {
                  event.effect = "deny";
                  event.message = blocked.reason;
                  return;
                }
              }
              return;
            }
            const blocked = setup.blockTool(
              event.sessionID,
              event.action,
              {},
              { cwd, isProjectTrusted: isTrusted },
            );
            if (blocked) {
              event.effect = "deny";
              event.message = blocked.reason;
            }
            return;
          }

          const state = getState(event.sessionID);
          if (!state.active) return;
          if (!opencodeToolMap.isManaged(event.action)) return;
          if (
            !opencodeToolMap.isAllowed(event.action, state.active.role.tools)
          ) {
            event.effect = "deny";
            event.message =
              state.mode === "auto"
                ? `${state.active.role.name} cannot use ${event.action}. Dispatch the work or ask the user; use switch_role only if the request itself no longer fits this contract.`
                : `${state.active.role.name} cannot use ${event.action}. Switch roles or use /role off between turns.`;
          }
        }),
      );

      registrations.push(
        await ctx.tool.hook("execute.before", async (event) => {
          if (children.has(event.sessionID)) return;
          await hydrateSetup(event.sessionID);
          if (setup.has(event.sessionID)) {
            const cwd = await sessionCwd(event.sessionID);
            const blocked = setup.blockTool(
              event.sessionID,
              event.tool,
              (event.input && typeof event.input === "object"
                ? event.input
                : {}) as Record<string, unknown>,
              { cwd, isProjectTrusted: isTrusted },
            );
            if (blocked) throw new Error(blocked.reason);
            return;
          }
          const state = getState(event.sessionID);
          if (state.active && !opencodeToolMap.isReadOnly(event.tool)) {
            state.active.concluded = false;
          }
        }),
      );

      registrations.push(
        await ctx.tool.hook("execute.after", async (event) => {
          await hydrateSetup(event.sessionID);
          if (event.status === "error") {
            setup.onToolError(event.sessionID, event.tool);
            await persistSetup(event.sessionID);
          }
        }),
      );

      const abortEvents = new AbortController();
      void (async () => {
        try {
          for await (const event of ctx.event.subscribe({
            signal: abortEvents.signal,
          })) {
            const type = (event as { type?: string }).type;
            const data = (
              event as { data?: { sessionID?: string; id?: string } }
            ).data;
            const sid = data?.sessionID ?? data?.id;
            if (sid) {
              if (type === "session.execution.started")
                runningSessions.add(sid);
              if (
                type === "session.execution.succeeded" ||
                type === "session.execution.interrupted" ||
                type === "session.execution.failed"
              )
                runningSessions.delete(sid);
            }
            if (
              sid &&
              (type === "session.deleted" || type === "session.archived")
            ) {
              runningSessions.delete(sid);
              sessions.delete(sid);
              sessionDirs.delete(sid);
              setup.clear(sid);
              permissionCache.delete(sid);
              void ctx.storage.remove(setupStorageKey(sid)).catch(() => {});
              accounting.clear(sid);
            }
          }
        } catch {
          // Stream closed on plugin unload.
        }
      })();

      return async () => {
        abortEvents.abort();
        for (const reg of registrations) {
          await reg.dispose().catch(() => {});
        }
      };
    },
  });
}

export default createPeanutPlugin();
