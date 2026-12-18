import {
  type ExtensionAPI,
  type ExtensionContext,
  getAgentDir,
  CONFIG_DIR_NAME,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { join } from "node:path";
import { existsSync, readFileSync, statSync } from "node:fs";
import { loadRoles, type Role, type Outcome } from "./src/runtime.ts";
import { snapshot } from "./src/checks.ts";
import { resolve, report } from "./src/models.ts";
import { ConfigurationError, readProject, readMapping } from "./src/config.ts";
import { run } from "./src/session.ts";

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
    resolve(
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
    description: "models | report",
    handler: async (args, ctx) => {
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
          : [...roles.values()]
              .map((r) => {
                try {
                  const pick = s.choose(r);
                  return `${r.name} ${pick.model} ${pick.thinking} ${Buffer.byteLength(r.prompt)} B + AGENTS.md ${s.size(r)} B`;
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
