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
  preview,
  readExisting,
  recommend,
  saveChange,
  type Answers,
} from "./src/setup.ts";

const QUALITY = "Quality — prefer larger context as headroom";
const ECONOMY = "Economy — prefer lower listed price";

async function personalSetup(
  ctx: ExtensionCommandContext,
  agentDir: string,
  promptBytes: number,
) {
  const path = join(agentDir, "peanut.json");
  const cancel = "Peanut setup cancelled; nothing written.";
  const baseline = readExisting(path);
  if (baseline instanceof ConfigurationError)
    return ctx.ui.notify(baseline.message, "error");
  const local = await ctx.ui.input(
    "Local model: which provider/id does your hardware run? (blank for none)",
  );
  if (local === undefined) return ctx.ui.notify(cancel, "info");
  const subscription = await ctx.ui.input(
    "Subscription: which models do you subscribe to, as provider/id, comma separated? Exact provider/id entries count as coverage; a bare provider is a preference only, not coverage. (blank keeps current, clear removes)",
  );
  if (subscription === undefined) return ctx.ui.notify(cancel, "info");
  const raw = subscription.trim();
  const entries = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  // Exact provider/id entries are coverage; a bare provider is a preference only.
  const covered = entries.filter((e) => e.includes("/"));
  const providers = entries.filter((e) => !e.includes("/"));
  let base = baseline;
  let subscriptions: string[] | undefined = covered.length
    ? covered
    : undefined;
  if (raw.toLowerCase() === "clear") {
    const { subscriptions: _removed, ...rest } = baseline.object;
    base = { text: baseline.text, object: rest };
  } else if (!covered.length && !providers.length) {
    // Blank rerun: keep the previous exact coverage rather than lose it.
    subscriptions = Array.isArray(baseline.object.subscriptions)
      ? (baseline.object.subscriptions as string[])
      : undefined;
  }
  const priority = await ctx.ui.select("Prefer quality or economy?", [
    QUALITY,
    ECONOMY,
  ]);
  if (priority === undefined) return ctx.ui.notify(cancel, "info");
  const answers: Answers = {
    local: local.trim() || undefined,
    subscriptions,
    providers: providers.length ? providers : undefined,
    priority: priority === ECONOMY ? "economy" : "quality",
  };
  const current = ctx.model
    ? `${ctx.model.provider}/${ctx.model.id}`
    : undefined;
  const policy = recommend(
    ctx.modelRegistry.getAvailable(),
    answers,
    current,
    minContextFor(promptBytes),
  );
  if (!policy)
    return ctx.ui.notify(
      "No usable reasoning models with enough context; nothing written.",
      "error",
    );
  const change = prepareChange(path, base, {
    capability: policy.capability,
    ...(subscriptions ? { subscriptions } : {}),
  });
  if (change instanceof ConfigurationError)
    return ctx.ui.notify(change.message, "error");
  if (
    !(await ctx.ui.confirm(
      "Write personal model policy?",
      preview(policy, change),
    ))
  )
    return ctx.ui.notify(cancel, "info");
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
function response(result: Outcome) {
  return {
    content: [
      {
        type: "text" as const,
        text: `${result.status}: ${result.summary.slice(0, 4000)}`,
      },
    ],
    details: result,
    isError: result.status !== "done",
  };
}
export default function peanut(pi: ExtensionAPI) {
  return register(pi, getAgentDir());
}
export function register(pi: ExtensionAPI, agentDir: string) {
  const roles = loadRoles();
  let active:
    | {
        role: Role;
        base: Awaited<ReturnType<typeof snapshot>>;
        prompts: string[];
      }
    | undefined;
  let original:
    | {
        tools: string[];
        model: ExtensionContext["model"];
        thinking: ExtensionContext["thinkingLevel"];
      }
    | undefined;
  pi.registerCommand("peanut", {
    description:
      "setup (personal policy) | init (project setup) | models | report",
    handler: async (args, ctx) => {
      if (args.trim() === "setup") {
        if (ctx.hasUI)
          await personalSetup(
            ctx,
            agentDir,
            Math.max(
              0,
              ...[...roles.values()].map((r) => Buffer.byteLength(r.prompt)),
            ),
          );
        else
          console.error(
            "Peanut setup requires an interactive session; nothing written.",
          );
        return;
      }
      if (args.trim() === "init") {
        if (ctx.hasUI) await projectInit(ctx);
        else
          console.error(
            "Peanut init requires an interactive session; nothing written.",
          );
        return;
      }
      const s = settings(ctx, agentDir);
      const text =
        args.trim() === "report"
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
            ? "Peanut: /peanut setup | init | models | report. setup proposes a personal model policy in the agent directory; init proposes project checks and test paths in .pi/peanut.json; models explains role model selection; report summarises measurements."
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
  pi.registerCommand("role", {
    description: "facilitator | project-manager | off",
    handler: async (name, ctx) => {
      if (!ctx.isIdle()) throw new Error("Switch roles between turns");
      if (name.trim() === "off") {
        if (original) {
          if (original.model) await pi.setModel(original.model);
          pi.setThinkingLevel(original.thinking ?? "off");
          pi.setActiveTools(original.tools);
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
        tools: pi.getActiveTools(),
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
      active = { role, base, prompts: [] };
      pi.setThinkingLevel(pick.thinking);
      pi.setActiveTools([...role.tools, "conclude"]);
      ctx.ui.setStatus("peanut", role.name);
    },
  });
  pi.on("before_agent_start", (event) => {
    if (!active) return;
    if (event.messageType === "user") active.prompts.push(event.prompt);
    return {
      systemPrompt:
        event.systemPrompt +
        "\n" +
        active.role.prompt +
        "\nRefuse unmet preconditions with reasons. Call conclude before claiming completion; re-evaluate failed checks.",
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
    }),
    async execute(_, { role: name, ...brief }, signal, _update, ctx) {
      const role = roles.get(name);
      if (!role || !names.includes(name))
        throw new Error(`Expected ${names.join(", ")}`);
      const config = toolSettings(ctx, agentDir);
      if (config instanceof ConfigurationError)
        return response({ status: "refused", summary: config.message });
      return response(
        await run(ctx, config, role, roles.get("verifier")!, brief, signal),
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
    parameters: Type.Object({ summary: Type.String() }),
    async execute(_, { summary }, signal, _update, ctx) {
      if (!active) throw new Error("No interactive role");
      const { role, base, prompts } = active;
      const brief = {
        objective: prompts.join("\n").slice(-8000),
        boundary: ctx.cwd,
        result: role.description,
      };
      const config = toolSettings(ctx, agentDir);
      if (config instanceof ConfigurationError)
        return response({ status: "refused", summary: config.message });
      return response(
        await run(ctx, config, role, roles.get("verifier")!, brief, signal, {
          base,
          summary,
        }),
      );
    },
  });
}
