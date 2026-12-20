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
import { ConfigurationError, readProject, readMapping } from "./src/config.ts";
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
        // Session history stays in pi; only a scoped agreement leaves the session.
      }
    | undefined;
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
  pi.on("tool_call", ({ toolName, input }, ctx) => {
    const blocked = chat.block(toolName, input, ctx);
    if (blocked) return blocked;
    if (
      active &&
      managed.has(toolName) &&
      !active.role.tools.includes(toolName)
    )
      return {
        block: true,
        reason: `${active.role.name} cannot use ${toolName}. Switch roles or use /role off between turns.`,
      };
  });
  let addedConclude = false;
  function applyTools(role?: Role) {
    const tools = new Set(pi.getActiveTools());
    if (role && !active && !tools.has("conclude")) {
      addedConclude = true;
      pi.setActiveTools([...tools, "conclude"]);
    } else if (!role && addedConclude) {
      addedConclude = false;
      if (tools.delete("conclude")) pi.setActiveTools([...tools]);
    }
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
  async function switchRole(name: string, ctx: ExtensionCommandContext) {
    if (name.trim() === "off") {
      if (original) {
        if (original.model) await pi.setModel(original.model);
        pi.setThinkingLevel(original.thinking ?? "off");
        applyTools();
      }
      original = undefined;
      active = undefined;
      ctx.ui.setStatus("peanut", undefined);
      return;
    }
    const role = roles.get(name.trim());
    if (!role || role.mode !== "interactive")
      throw new Error("Use facilitator, project-manager or off");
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
    if (pick.model !== s.current)
      ctx.ui.notify(
        "Model changed; consider a fresh session to limit cache misses",
        "info",
      );
    original ??= before;
    applyTools(role);
    active = { role, base };
    pi.setThinkingLevel(pick.thinking);
    ctx.ui.setStatus("peanut", role.name);
  }
  pi.registerCommand("role", {
    description: "facilitator | project-manager | off",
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
  pi.on("before_agent_start", (event) => {
    const guidance = chat.guidance();
    if (guidance) return { systemPrompt: event.systemPrompt + "\n" + guidance };
    if (!active) return;
    return {
      systemPrompt:
        event.systemPrompt +
        "\n" +
        active.role.prompt +
        `\nCore and dispatch tools allowed: ${active.role.tools.join(", ")}. Session extras do not authorize bypassing these limits. ` +
        "For dispatch and conclude, supply purpose, decision and limits from the human agreement, including what an assent referred to. Keep private asides out. Ask if uncertain. Refuse unmet preconditions with reasons. Call conclude before claiming completion; re-evaluate failed checks.",
    };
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
      objective: Type.String(),
      boundary: Type.String(),
      result: Type.String(),
      ...agreementFields,
    }),
    async execute(
      _,
      { role: name, objective, boundary, result, ...fields },
      signal,
      _update,
      ctx,
    ) {
      const scope = agreement(fields);
      if (!scope && (active || Object.keys(fields).length))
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
          return executeRole(
            ctx,
            config,
            role,
            roles.get("verifier")!,
            brief,
            signal,
            undefined,
            undefined,
            record,
          );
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
      "Check interactive role completion. Include evidence and gaps.",
    parameters: Type.Object({ summary: Type.String(), ...agreementFields }),
    async execute(_, { summary, ...fields }, signal, _update, ctx) {
      if (!active) throw new Error("No interactive role");
      const { role, base } = active;
      const scope = agreement(fields);
      if (!scope)
        return response(
          await accounting.track(ctx, "conclude", role.name, async () =>
            clarify(),
          ),
        );
      const brief = {
        agreement: scope,
        objective: scope.purpose,
        boundary: ctx.cwd,
        result: role.description,
      };
      return response(
        await accounting.track(ctx, "conclude", role.name, async (record) => {
          const config = toolSettings(ctx, agentDir);
          if (config instanceof ConfigurationError)
            return { status: "refused", summary: config.message };
          return executeRole(
            ctx,
            config,
            role,
            roles.get("verifier")!,
            brief,
            signal,
            { base, summary },
            undefined,
            record,
          );
        }),
        true,
      );
    },
  });
}
