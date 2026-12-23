import {
  type ExtensionAPI,
  type ExtensionCommandContext,
  type ExtensionContext,
  getAgentDir,
  CONFIG_DIR_NAME,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { join } from "node:path";
import { existsSync, readFileSync, statSync } from "node:fs";
import { loadRoles, type Role, type Outcome } from "./src/runtime.ts";
import { snapshot } from "./src/checks.ts";
import { explain, report } from "./src/models.ts";
import { ConfigurationError, readMapping, readProject } from "./src/config.ts";
import { run } from "./src/session.ts";
import { projectInit } from "./src/init.ts";
import {
  minContextFor,
  prepareChange,
  recommendationNotes,
  readExisting,
  saveChange,
  eligible,
} from "./src/setup.ts";
import { manual } from "./src/interview.ts";
import { setupChat } from "./src/setup-chat.ts";
import { review } from "./src/review.ts";
import { assignmentAccounting } from "./src/accounting.ts";
import { registerReload } from "./src/reload.ts";
import { registerGoalSidebar } from "./src/goal-sidebar.ts";
import {
  capturePatch,
  ensurePatchUnchanged,
  type Patch,
} from "./src/patch-review.ts";

async function personalSetup(
  ctx: ExtensionCommandContext,
  agentDir: string,
  minimum: number,
  sort: boolean,
) {
  const path = join(agentDir, "peanut.json");
  const cancel = "Peanut setup cancelled; nothing written.";
  const baseline = readExisting(path);
  if (baseline instanceof ConfigurationError)
    return ctx.ui.notify(baseline.message, "error");
  const models = eligible(ctx.modelRegistry.getAvailable(), minimum);
  if (!models.length)
    return ctx.ui.notify(
      "No usable reasoning models with enough context; nothing written.",
      "error",
    );
  const result = await manual(
    ctx,
    models,
    baseline.object,
    path,
    minimum,
    sort,
  );
  if (result instanceof ConfigurationError)
    return ctx.ui.notify(result.message, "error");
  if (!result) return ctx.ui.notify(cancel, "info");
  const { answers, policy } = result;
  const { subscriptions, ...setup } = answers;
  const { subscriptions: _old, ...object } = baseline.object;
  const change = prepareChange(
    path,
    { ...baseline, object },
    {
      capability: policy.capability,
      ...("effort" in policy ? { effort: policy.effort } : {}),
      ...("roles" in policy ? { roles: policy.roles } : {}),
      setup,
      ...(subscriptions.length ? { subscriptions } : {}),
    },
  );
  if (change instanceof ConfigurationError)
    return ctx.ui.notify(change.message, "error");
  if (!(await review(ctx, change, "personal", recommendationNotes(policy))))
    return ctx.ui.notify(cancel, "info");
  if (ctx.signal?.aborted) return ctx.ui.notify(cancel, "info");
  const error = saveChange(change);
  ctx.ui.notify(
    error ? error.message : `Wrote personal model policy to ${path}.`,
    error ? "error" : "info",
  );
}

function toolSettings(ctx: ExtensionContext, agentDir: string) {
  try {
    return settings(ctx, agentDir);
  } catch (error) {
    if (error instanceof ConfigurationError) return error;
    throw error;
  }
}
function settings(ctx: ExtensionContext, agentDir: string) {
  const path = join(ctx.cwd, CONFIG_DIR_NAME, "peanut.json");
  if (existsSync(path) && !ctx.isProjectTrusted())
    throw new ConfigurationError(
      "untrusted",
      path,
      "Trust the project before using Peanut checks",
    );
  const project = readProject(path);
  const mapping = readMapping(join(agentDir, "peanut.json"));
  const agents = join(ctx.cwd, "AGENTS.md");
  const context = (r: Role) =>
    project.roles?.[r.name]?.context ?? project.context ?? true;
  const size = (r: Role) =>
    context(r) && existsSync(agents) ? statSync(agents).size : 0;
  const available = ctx.modelRegistry.getAvailable();
  const current = `${ctx.model?.provider}/${ctx.model?.id}`;
  const choose = (r: Role, level = 0, extra = 0, strong = false) =>
    explain(
      r.name,
      r.needs,
      strong ? { ...mapping, roles: {} } : mapping,
      available,
      current,
      Buffer.byteLength(r.prompt) + size(r) + extra,
      level,
    );
  return {
    project,
    mapping,
    context,
    size,
    available,
    current,
    choose,
    log: join(agentDir, "peanut.jsonl"),
  };
}
export type Settings = ReturnType<typeof settings>;

function response(result: Outcome, completeHandoff = false) {
  const summary =
    completeHandoff && result.status === "done"
      ? result.summary
      : result.summary.slice(0, 4000);
  return {
    content: [
      {
        type: "text" as const,
        text: `${result.status}: ${summary}`,
      },
    ],
    details: result,
    isError: result.status !== "done",
  };
}
export default function peanut(pi: ExtensionAPI) {
  registerGoalSidebar(pi);
  return register(pi, getAgentDir());
}
const agreementFields = {
  purpose: Type.Optional(
    Type.String({ description: "Original human outcome, not your task" }),
  ),
  decision: Type.Optional(
    Type.String({
      description:
        "Substance of accepted proposal or direct request, not bare assent",
    }),
  ),
  limits: Type.Optional(
    Type.String({
      description: "Scope, evidence, exclusions and unresolved choices",
    }),
  ),
};
function agreement({
  purpose,
  decision,
  limits,
}: Partial<import("./src/runtime.ts").Agreement>) {
  if (purpose?.trim() && decision?.trim() && limits?.trim())
    return { purpose, decision, limits };
}
function clarify(): Outcome {
  return {
    status: "refused",
    summary:
      "Supply purpose, decision and limits. Ask the user if the agreement is unclear.",
  };
}
export function register(
  pi: ExtensionAPI,
  agentDir: string,
  executeRole = run,
) {
  const roles = loadRoles();
  const accounting = assignmentAccounting();
  pi.on("session_shutdown", () => accounting.clear());
  pi.on("session_compact_failed", (_, ctx) => accounting.compactFailed(ctx));
  const minimum = minContextFor(
    Math.max(0, ...[...roles.values()].map((r) => Buffer.byteLength(r.prompt))),
  );
  const chat = setupChat(
    pi,
    agentDir,
    minimum,
    (ctx, role) => settings(ctx, agentDir).choose(role),
    (ctx) => {
      if (!ctx.isProjectTrusted())
        return () => {
          throw new Error("Project context unavailable until trusted");
        };
      const { size } = settings(ctx, agentDir);
      return (name) => size(roles.get(name)!);
    },
  );
  let active:
    | {
        role: Role;
        base: Awaited<ReturnType<typeof snapshot>>;
        // True only while nothing has changed since a verified conclude.
        concluded: boolean;
      }
    | undefined;
  // auto: the agent adopts and leaves contracts in a configured project.
  // pinned: the user chose a role with /role. off: plain pi.
  let mode: "auto" | "pinned" | "off" = "auto";
  const coordinating = (ctx: ExtensionContext) =>
    mode === "auto" &&
    ctx.isProjectTrusted() &&
    existsSync(join(ctx.cwd, CONFIG_DIR_NAME, "peanut.json"));
  let original:
    | {
        model: ExtensionContext["model"];
        thinking: ExtensionContext["thinkingLevel"];
      }
    | undefined;
  let openManuals = 0;
  let roleChanges = 0;
  const reload = registerReload(pi, import.meta.filename, (ctx) => {
    if (openManuals) return "Finish manual setup before reloading.";
    if (roleChanges) return "Finish switching roles before reloading.";
    if (active) return "Use /role off before reloading.";
    if (chat.guidance()) return "Use /peanut done before reloading.";
    if (accounting.recording(ctx))
      return "Use /peanut report end before reloading.";
  });
  // Undo only Peanut's last delta, not changes by other session tools.
  const managed = new Set([
    "read",
    "grep",
    "find",
    "ls",
    "edit",
    "write",
    "bash",
    "dispatch",
  ]);
  const readOnly = new Set([
    "read",
    "grep",
    "find",
    "ls",
    "conclude",
    "switch_role",
  ]);
  pi.on("tool_call", ({ toolName, input }, ctx) => {
    const blocked = chat.block(toolName, input, ctx);
    if (blocked) return blocked;
    if (!active) return;
    // Anything that may change the work invalidates an earlier conclusion,
    // including dispatch and tools from other extensions.
    if (!readOnly.has(toolName)) active.concluded = false;
    if (!managed.has(toolName)) return;
    if (!active.role.tools.includes(toolName))
      return {
        block: true,
        reason:
          mode === "auto"
            ? `${active.role.name} cannot use ${toolName}. Dispatch the work or ask the user; use switch_role only if the request itself no longer fits this contract.`
            : `${active.role.name} cannot use ${toolName}. Switch roles or use /role off between turns.`,
      };
  });
  const added = new Set<string>();
  function setTool(name: string, on: boolean) {
    const tools = new Set(pi.getActiveTools());
    if (on && !tools.has(name)) {
      added.add(name);
      pi.setActiveTools([...tools, name]);
    } else if (!on && added.delete(name) && tools.delete(name))
      pi.setActiveTools([...tools]);
  }
  pi.registerCommand("peanut", {
    description:
      "setup [request] | init [project request] | review | done | manual | models | report",
    handler: async (args, ctx) => {
      if (reload.inProgress(ctx)) return reload.notifyBusy(ctx);
      if (await chat.command(args, ctx)) return;
      if (reload.inProgress(ctx)) return reload.notifyBusy(ctx);
      const assignment = accounting.command(args.trim(), ctx);
      if (assignment !== undefined) {
        if (ctx.hasUI) ctx.ui.notify(assignment, "info");
        else console.error(assignment);
        return;
      }
      if (args.trim().startsWith("manual")) {
        if (!ctx.hasUI)
          return console.error(
            "Manual setup requires an interactive terminal.",
          );
        if (chat.guidance())
          return ctx.ui.notify(
            "Use /peanut done before manual setup.",
            "warning",
          );
        openManuals++;
        try {
          if (args.trim() === "manual project") return await projectInit(ctx);
          if (["manual personal", "manual sort"].includes(args.trim()))
            return await personalSetup(
              ctx,
              agentDir,
              minimum,
              args.trim() === "manual sort",
            );
          return ctx.ui.notify(
            "Use /peanut manual personal, project or sort.",
            "info",
          );
        } finally {
          openManuals--;
        }
      }
      const s = settings(ctx, agentDir);
      const text = ["report", "report history"].includes(args.trim())
        ? report(
            existsSync(s.log)
              ? readFileSync(s.log, "utf8")
                  .trim()
                  .split("\n")
                  .filter(Boolean)
                  .map((line) => JSON.parse(line))
              : [],
          )
        : args.trim() === ""
          ? "Peanut: /peanut setup [request] for personal or project setup in chat; init starts with project settings. review personal|project opens a draft; done exits setup. manual personal|project|sort works without AI. models explains role selection; report start/end bounds assignment usage; report history summarises historical measurements."
          : [...roles.values()]
              .map((r) => {
                try {
                  const pick = s.choose(r);
                  const skips = pick.skipped.length
                    ? `; skipped ${pick.skipped
                        .map((x) => `${x.candidate}: ${x.reason}`)
                        .join(", ")}`
                    : "";
                  return `${r.name} ${pick.model} ${pick.tier}/${pick.effort} ${pick.requested ?? pick.effort}→${pick.thinking} (${pick.source}${skips}) ${Buffer.byteLength(r.prompt)} B + AGENTS.md ${s.size(r)} B`;
                } catch (error) {
                  return `${r.name}: ${error}`;
                }
              })
              .join("\n");
      if (ctx.hasUI) ctx.ui.notify(text, "info");
      else console.error(text);
    },
  });
  // Returns a warning when the prior model could not be restored; the role's
  // model and thinking level then stay rather than mixing the two.
  async function leave(ctx: ExtensionContext) {
    let warning: string | undefined;
    if (original) {
      if (original.model && !(await pi.setModel(original.model)))
        warning = `Could not restore ${label(original.model)}; the model is still ${label(ctx.model)}.`;
      else pi.setThinkingLevel(original.thinking ?? "off");
    }
    setTool("conclude", false);
    original = undefined;
    active = undefined;
    ctx.ui.setStatus("peanut", undefined);
    return warning;
  }
  // Changes nothing unless the role's model can be selected.
  async function enter(role: Role, ctx: ExtensionContext) {
    const s = settings(ctx, agentDir),
      pick = s.choose(role),
      base = await snapshot(ctx.cwd);
    const model = s.available.find(
      (m) => `${m.provider}/${m.id}` === pick.model,
    );
    const before = {
      model: ctx.model,
      thinking: ctx.thinkingLevel,
    };
    if (!model || !(await pi.setModel(model)))
      throw new Error(`Unavailable: ${pick.model}`);
    original ??= before;
    if (!active) setTool("conclude", true);
    active = { role, base, concluded: false };
    pi.setThinkingLevel(pick.thinking);
    ctx.ui.setStatus("peanut", role.name);
    return { from: s.current, to: pick.model, thinking: pick.thinking };
  }
  async function switchRole(name: string, ctx: ExtensionCommandContext) {
    const choice = name.trim();
    if (choice === "off" || choice === "auto") {
      const warning = await leave(ctx);
      if (warning) ctx.ui.notify(warning, "warning");
      mode = choice;
      setTool("switch_role", coordinating(ctx));
      if (choice === "auto" && !coordinating(ctx))
        ctx.ui.notify(
          "Automatic coordination needs a trusted project with Peanut configuration (/peanut init).",
          "info",
        );
      return;
    }
    const role = roles.get(choice);
    if (!role || role.mode !== "interactive")
      throw new Error("Use facilitator, project-manager, auto or off");
    const { from, to } = await enter(role, ctx);
    if (from !== to)
      ctx.ui.notify(
        "Model changed; consider a fresh session to limit cache misses",
        "info",
      );
    mode = "pinned";
    setTool("switch_role", false);
  }
  pi.registerCommand("role", {
    description: "facilitator | project-manager | auto | off",
    handler: async (name, ctx) => {
      if (reload.inProgress(ctx)) return reload.notifyBusy(ctx);
      if (!ctx.isIdle()) throw new Error("Switch roles between turns");
      roleChanges++;
      try {
        await switchRole(name, ctx);
      } finally {
        roleChanges--;
      }
    },
  });
  const contract = (role: Role) =>
    role.prompt +
    `\nCore and dispatch tools allowed: ${role.tools.join(", ")}. Session extras do not authorize bypassing these limits. ` +
    "For dispatch and conclude, supply purpose, decision and limits from the human agreement, including what an assent referred to. Keep private asides out. Ask if uncertain. Refuse unmet preconditions with reasons. Call conclude before claiming completion; re-evaluate failed checks.";
  const requires = (role: Role) =>
    `Completion requires: ${role.post.map((p) => p.say).join(" ")}`;
  const interactive = [...roles.values()].filter(
    (r) => r.mode === "interactive",
  );
  const coordination = [
    "Peanut coordination. This project is configured for Peanut and no role contract is active. Discuss, investigate, review and advise with your normal tools; that work needs no contract, and conclude is unavailable until you adopt one. Use dispatch for bounded work that benefits from an independent worker or reviewer.",
    "Adopt a contract with switch_role, before changing files or dispatching the work, when the request is that role's work:",
    ...interactive.map(
      (r) =>
        `- ${r.name}: ${r.description} Tools: ${r.tools.join(", ")}. ${requires(r)}`,
    ),
    "Work that changes behaviour needs project-manager, including when you would dispatch it. A small edit the user has already approved that needs neither tests nor a commit may be made without a contract. If no contract's completion requirements fit the request, stay without one. Call switch_role coordinator when the request itself stops fitting the active contract; failing checks are not a reason to leave, report them. Switching changes the session model, so don't switch back and forth within a task. Adopting a contract is not user approval: slice approval and unresolved decisions remain the user's. The user can override with /role.",
  ].join("\n");
  const leaving =
    "Automatic coordination: when the request itself no longer fits this contract, call switch_role with another role or coordinator. Failing checks are not a reason to leave; report them. The user is told when a contract is left without a verified conclusion.";
  pi.on("before_agent_start", (event, ctx) => {
    const guidance = chat.guidance();
    if (guidance) {
      setTool("switch_role", false);
      return { systemPrompt: event.systemPrompt + "\n" + guidance };
    }
    const auto = coordinating(ctx);
    setTool("switch_role", auto);
    if (active)
      return {
        systemPrompt:
          event.systemPrompt +
          "\n" +
          contract(active.role) +
          (mode === "auto" ? "\n" + leaving : ""),
      };
    if (auto) return { systemPrompt: event.systemPrompt + "\n" + coordination };
  });
  const label = (model: ExtensionContext["model"]) =>
    model ? `${model.provider}/${model.id}` : "unknown model";
  pi.registerTool({
    name: "switch_role",
    label: "Switch role",
    defaultActive: false,
    executionMode: "sequential",
    description: `Adopt a role contract for this session (${interactive.map((r) => r.name).join(", ")}) or return to coordination (coordinator). The user sees every switch.`,
    parameters: Type.Object({
      role: Type.String(),
      reason: Type.String({
        description: "One short clause shown to the user",
      }),
    }),
    async execute(_, { role: name, reason }, _signal, _update, ctx) {
      if (mode === "pinned")
        throw new Error(
          "The user pinned this role with /role. Ask the user to change it.",
        );
      if (chat.guidance())
        throw new Error("Finish setup (/peanut done) before switching roles.");
      if (!coordinating(ctx))
        throw new Error(
          "Automatic role switching is not active here. Ask the user.",
        );
      const target = name === "coordinator" ? undefined : roles.get(name);
      if (name !== "coordinator" && target?.mode !== "interactive")
        throw new Error("Use facilitator, project-manager or coordinator");
      const reply = (text: string) => ({
        content: [{ type: "text" as const, text }],
        details: {},
      });
      const idle =
        "No contract is active. Discuss, investigate and advise with your normal tools; conclude is unavailable.";
      if (active?.role === target)
        return reply(target ? `${target.name} is already active.` : idle);
      const say = (text: string, level: "info" | "warning" = "info") =>
        ctx.hasUI ? ctx.ui.notify(text, level) : console.error(text);
      const why = reason.replace(/\s+/g, " ").trim().slice(0, 160);
      const left = active
        ? `left ${active.role.name} ${active.concluded ? "after" : "without"} a verified conclusion; `
        : "";
      const models = (from: string, to: string, thinking: string) =>
        `Model ${from === to ? `${to} unchanged` : `${from} → ${to}`}, thinking ${thinking}, from the next model request.`;
      roleChanges++;
      try {
        if (!target) {
          const from = label(ctx.model),
            thinking = original?.thinking ?? "off";
          const warning = await leave(ctx);
          const line = `Peanut: ${left}back to coordination (${why}). ${warning ?? models(from, label(ctx.model), thinking)}`;
          say(line, warning ? "warning" : "info");
          return reply(`${line}\n${idle}`);
        }
        let change;
        try {
          change = await enter(target, ctx);
        } catch (error) {
          say(
            `Peanut: did not adopt ${target.name}: ${error instanceof Error ? error.message : error}. ${active ? `${active.role.name} remains active.` : "No contract is active."}`,
            "warning",
          );
          throw error;
        }
        const line = `Peanut: ${left}adopted ${target.name} (${why}). ${models(change.from, change.to, change.thinking)}`;
        say(line);
        return reply(
          `${line}\n\n${contract(target)}\n${requires(target)}\n${leaving}`,
        );
      } finally {
        roleChanges--;
      }
    },
  });
  const names = [...roles.values()]
    .filter((r) => r.mode === "dispatched" && r.verify === "independent")
    .map((r) => r.name);
  pi.registerTool({
    name: "dispatch",
    label: "Dispatch",
    executionMode: "sequential",
    description: `Delegate a bounded task to ${names.join(", ")}. Returns up to 4000 characters.`,
    parameters: Type.Object({
      role: Type.String(),
      patch: Type.Optional(
        Type.Union([Type.Literal("staged"), Type.Literal("head")], {
          description:
            "Reviewer only: review the entire HEAD-to-index (staged) or patchBase-to-HEAD (head) diff. Omit for files only.",
        }),
      ),
      patchBase: Type.Optional(
        Type.String({
          description: "Base commit or ref, required only for patch: head",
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
    }),
    async execute(
      _,
      {
        role: name,
        patch,
        patchBase,
        wholePatch,
        objective,
        boundary,
        result,
        ...fields
      },
      signal,
      _update,
      ctx,
    ) {
      const scope = agreement(fields);
      if (!scope && (active || patch || Object.keys(fields).length))
        return response(
          await accounting.track(ctx, "dispatch", name, async () => clarify()),
        );
      const brief = { objective, boundary, result, agreement: scope };
      const role = roles.get(name);
      if (!role || !names.includes(name))
        throw new Error(`Expected ${names.join(", ")}`);
      return response(
        await accounting.track(ctx, "dispatch", name, async (record) => {
          const config = toolSettings(ctx, agentDir);
          if (config instanceof ConfigurationError)
            return { status: "refused", summary: config.message };
          if (patch ? wholePatch !== true : wholePatch !== undefined)
            return {
              status: "refused",
              summary:
                "Exact review requires wholePatch: true and agreement covering the whole diff; otherwise use files-only review",
            };
          if (patch === "head" ? !patchBase?.trim() : patchBase !== undefined)
            return {
              status: "refused",
              summary: "Supply patchBase only with patch: head",
            };
          const execute = (identity?: Patch) =>
            executeRole(
              ctx,
              config,
              role,
              roles.get("verifier")!,
              identity ? { ...brief, patch: identity } : brief,
              signal,
              undefined,
              undefined,
              record,
            );
          if (!patch) {
            const outcome = await execute();
            return name === "reviewer" && outcome.status === "done"
              ? {
                  ...outcome,
                  summary: `Files only (no pinned patch). ${outcome.summary}`,
                }
              : outcome;
          }
          if (name !== "reviewer" || !ctx.isProjectTrusted())
            return {
              status: "refused",
              summary:
                "Exact patch review needs a trusted project and the reviewer role",
            };
          try {
            const identity = await capturePatch(
              ctx.cwd,
              patch,
              patchBase,
              signal,
            );
            const outcome = await execute(identity);
            if (outcome.status !== "done") return outcome;
            await ensurePatchUnchanged(ctx.cwd, identity, signal);
            if (!ctx.isProjectTrusted())
              throw new Error("Project trust changed during review");
            return {
              ...outcome,
              summary: `Review input: ${patch} patch from ${identity.from} to tree ${identity.tree} (HEAD ${identity.head}; not approval). ${outcome.summary}`,
            };
          } catch (error) {
            return { status: "blocked", summary: String(error) };
          }
        }),
      );
    },
  });
  pi.registerTool({
    name: "conclude",
    label: "Conclude",
    defaultActive: false,
    executionMode: "sequential",
    description:
      "Check interactive role completion. For local work include the commit and checks. For an authorized PR, merge or release, set scope and cite the authoritative records, exact revisions, checks and gaps.",
    parameters: Type.Object({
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
    }),
    async execute(
      _,
      { summary, records, scope = "local", ...fields },
      signal,
      _update,
      ctx,
    ) {
      if (!active) throw new Error("No interactive role");
      const assignment = active;
      const { role, base } = assignment;
      assignment.concluded = false;
      const agreed = agreement(fields);
      if (!agreed)
        return response(
          await accounting.track(ctx, "conclude", role.name, async () =>
            clarify(),
          ),
        );
      const brief = {
        agreement: agreed,
        objective: agreed.purpose,
        boundary: ctx.cwd,
        result: role.description,
      };
      const result = await accounting.track(
        ctx,
        "conclude",
        role.name,
        async (record) => {
          const config = toolSettings(ctx, agentDir);
          if (config instanceof ConfigurationError)
            return { status: "refused", summary: config.message };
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
          return executeRole(
            ctx,
            config,
            role,
            roles.get("verifier")!,
            brief,
            signal,
            {
              base,
              summary,
              scope,
              records: scope === "local" ? undefined : records,
            },
            undefined,
            record,
          );
        },
      );
      if (active === assignment)
        assignment.concluded = result.status === "done";
      return response(result, true);
    },
  });
}
