import { Type } from "typebox";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  ConfigurationError,
  readMapping,
  readProject,
  resolveProjectConfig,
} from "./config.ts";
import {
  defaultThinking,
  type CatalogModel,
  type ThinkingAdapter,
  type ToolMap,
} from "./host.ts";
import { explain } from "./models.ts";
import type { Agreement, Outcome, Role } from "./runtime.ts";
import type { Settings } from "./session.ts";

export const agreementFields = {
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

export function parseAgreement({
  purpose,
  decision,
  limits,
}: Partial<Agreement>): Agreement | undefined {
  if (purpose?.trim() && decision?.trim() && limits?.trim())
    return { purpose, decision, limits };
}

export function clarifyOutcome(): Outcome {
  return {
    status: "refused",
    summary:
      "Supply purpose, decision and limits. Ask the user if the agreement is unclear.",
  };
}

export function formatOutcome(result: Outcome, completeHandoff = false) {
  const summary =
    completeHandoff && result.status === "done"
      ? result.summary
      : result.summary.slice(0, 4000);
  return {
    text: `${result.status}: ${summary}`,
    details: result,
    isError: result.status !== "done",
  };
}

export function hasProjectConfig(cwd: string) {
  return resolveProjectConfig(cwd).exists;
}

export function loadSettings({
  cwd,
  agentDir,
  isProjectTrusted,
  available: getAvailable,
  current,
  thinking = defaultThinking,
}: {
  cwd: string;
  agentDir: string;
  isProjectTrusted: () => boolean;
  available: () => CatalogModel[];
  current: string;
  thinking?: ThinkingAdapter;
}): Settings {
  const target = resolveProjectConfig(cwd);
  if (target.exists && !isProjectTrusted())
    throw new ConfigurationError(
      "untrusted",
      target.path,
      "Trust the project before using Peanut checks",
    );
  const project = readProject(target.path);
  const mapping = readMapping(join(agentDir, "peanut.json"));
  const agents = join(cwd, "AGENTS.md");
  const context = (r: Role) =>
    project.roles?.[r.name]?.context ?? project.context ?? true;
  const size = (r: Role) =>
    context(r) && existsSync(agents) ? statSync(agents).size : 0;
  const available = getAvailable();
  const choose = (r: Role, level = 0, extra = 0, strong = false) =>
    explain(
      r.name,
      r.needs,
      strong ? { ...mapping, roles: {} } : mapping,
      available,
      current,
      Buffer.byteLength(r.prompt) + size(r) + extra,
      level,
      thinking,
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

export function formatModelsTable(roles: Map<string, Role>, s: Settings) {
  return [...roles.values()]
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
}

export const requiresPrompt = (role: Role) =>
  `Completion requires: ${role.post.map((p) => p.say).join(" ")}`;

export function buildContractPrompt(role: Role, tools: ToolMap) {
  return (
    role.prompt +
    `\nCore and dispatch tools allowed: ${tools.display(role.tools).join(", ")}. Session extras do not authorize bypassing these limits. ` +
    "For dispatch and conclude, supply purpose, decision and limits from the human agreement, including what an assent referred to. Keep private asides out. Ask if uncertain. Refuse unmet preconditions with reasons. Call conclude before claiming completion; re-evaluate failed checks."
  );
}

export function buildCoordinationPrompt(
  interactive: readonly Role[],
  tools: ToolMap,
) {
  return [
    "Peanut coordination. This project is configured for Peanut and no role contract is active. Discuss, investigate, review and advise with your normal tools; that work needs no contract, and conclude is unavailable until you adopt one. Use dispatch for bounded work that benefits from an independent worker or reviewer.",
    "Adopt a contract with switch_role, before changing files or dispatching the work, when the request is that role's work:",
    ...interactive.map(
      (r) =>
        `- ${r.name}: ${r.description} Tools: ${tools.display(r.tools).join(", ")}. ${requiresPrompt(r)}`,
    ),
    "Work that changes behaviour needs project-manager, including when you would dispatch it. A small edit the user has already approved that needs neither tests nor a commit may be made without a contract. If no contract's completion requirements fit the request, stay without one. Call switch_role coordinator when the request itself stops fitting the active contract; failing checks are not a reason to leave, report them. Switching changes the session model, so don't switch back and forth within a task. Adopting a contract is not user approval: slice approval and unresolved decisions remain the user's. The user can override with /role.",
  ].join("\n");
}

export const leavingPrompt =
  "Automatic coordination: when the request itself no longer fits this contract, call switch_role with another role or coordinator. Failing checks are not a reason to leave; report them. The user is told when a contract is left without a verified conclusion.";

export function createKeyedLock() {
  const tails = new Map<string, Promise<void>>();
  return async function serialize<T>(
    key: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const previous = tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => next);
    tails.set(key, tail);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (tails.get(key) === tail) tails.delete(key);
    }
  };
}
