import type { Plugin } from "@opencode/plugin";
import { Value } from "typebox/value";
import {
  finishResult,
  validateFinishSummary,
  type FinishResult,
} from "peanut-core/finish";
import {
  opencodeToolMap,
  type CatalogModel,
  type ChildOptions,
  type ChildResult,
  type ThinkingLevel,
} from "peanut-core/host";
import { toReading } from "./accounting.ts";
import { toOpenCodeVariant } from "./thinking.ts";

export type ActiveChild = {
  allowedTools: Set<string>;
  keepContext: boolean;
  result?: FinishResult;
  duplicate: boolean;
  failure?: string;
};

export class ChildRegistry {
  private readonly active = new Map<string, ActiveChild>();

  register(sessionID: string, entry: ActiveChild) {
    this.active.set(sessionID, entry);
  }

  get(sessionID: string) {
    return this.active.get(sessionID);
  }

  delete(sessionID: string) {
    this.active.delete(sessionID);
  }

  has(sessionID: string) {
    return this.active.has(sessionID);
  }

  recordFinish(
    sessionID: string,
    details: unknown,
    interrupt: () => Promise<unknown>,
  ) {
    const entry = this.active.get(sessionID);
    if (!entry) throw new Error("finish is only available in Peanut workers.");
    if (!Value.Check(finishResult, details)) {
      entry.failure = "Invalid or duplicate finish result";
      throw new Error("Invalid finish payload.");
    }
    validateFinishSummary(details.summary);
    if (entry.result) {
      entry.duplicate = true;
      entry.failure = "Invalid or duplicate finish result";
      throw new Error("Duplicate finish result.");
    }
    entry.result = details;
    void interrupt().catch(() => {});
  }
}

type SystemPartLike = {
  type?: string;
  text?: string;
  metadata?: Record<string, unknown>;
};

/**
 * When `context: false`, removes project instruction entries (AGENTS.md / CLAUDE.md /
 * configured instruction files) from OpenCode's system parts using the documented
 * `metadata.experimental.instructions` breakdown, preserving core date/environment parts.
 */
export function stripProjectInstructions<T extends SystemPartLike>(
  parts: T[],
): T[] {
  const result: T[] = [];
  for (const part of parts) {
    const experimental = part.metadata?.experimental as
      { instructions?: Array<{ key: string; text: string }> } | undefined;
    const sources = experimental?.instructions;
    if (!Array.isArray(sources)) {
      result.push(part);
      continue;
    }
    const kept = sources.filter(
      (item) =>
        item.key.startsWith("core/") &&
        !/(?:agents|claude)\.md/i.test(item.key),
    );
    if (kept.length === sources.length) {
      result.push(part);
      continue;
    }
    if (kept.length > 0 && typeof part.text === "string") {
      result.push({
        ...part,
        text: kept.map((item) => item.text).join("\n\n"),
      });
    }
  }
  return result;
}

function permissionsForTools(canonicalTools: readonly string[]) {
  const hostTools = new Set(opencodeToolMap.toHost(canonicalTools));
  const rules: Array<{
    action: string;
    resource: string;
    effect: "allow" | "deny";
  }> = [{ action: "*", resource: "*", effect: "deny" }];
  if (hostTools.has("read"))
    rules.push({ action: "read", resource: "*", effect: "allow" });
  if (hostTools.has("grep"))
    rules.push({ action: "grep", resource: "*", effect: "allow" });
  if (hostTools.has("glob"))
    rules.push({ action: "glob", resource: "*", effect: "allow" });
  if (hostTools.has("edit") || hostTools.has("write") || hostTools.has("patch"))
    rules.push({ action: "edit", resource: "*", effect: "allow" });
  if (hostTools.has("shell"))
    rules.push({ action: "shell", resource: "*", effect: "allow" });
  rules.push({ action: "finish", resource: "*", effect: "allow" });
  return rules;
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

export async function spawnOpenCodeChild(
  ctx: Plugin.Context,
  registry: ChildRegistry,
  available: readonly CatalogModel[],
  options: ChildOptions,
): Promise<ChildResult> {
  const { cwd, model, thinking, tools, context, prompt, signal } = options;
  const usage = { cost: 0, tokens: 0 };
  let usageIncomplete = false;
  let measured = false;
  const failed = (
    summary: string,
    incomplete: boolean = usageIncomplete || !measured,
  ): ChildResult => ({
    status: "failed",
    summary: summary.slice(0, 4096),
    ...usage,
    ...(incomplete ? { usageIncomplete: true as const } : {}),
  });

  if (signal?.aborted) return failed("Child aborted", false);

  let sessionID: string | undefined;
  let abortedReason: string | undefined;
  let timer: NodeJS.Timeout | undefined;

  const entry: ActiveChild = {
    allowedTools: new Set([...opencodeToolMap.toHost(tools), "finish"]),
    keepContext: context,
    duplicate: false,
  };

  try {
    const { providerID, id } = splitModelKey(model);
    const catalogEntry = available.find(
      (m) => m.provider === providerID && m.id === id,
    );
    const variant = toOpenCodeVariant(catalogEntry, thinking as ThinkingLevel);
    const created = await ctx.session.create({
      title: "peanut:worker",
      location: { directory: cwd },
      model: { providerID, id, ...(variant ? { variant } : {}) },
      permissions: permissionsForTools(tools),
    });
    sessionID = created.id;
    registry.register(sessionID, entry);

    const stop = (reason: string) => {
      if (abortedReason) return;
      abortedReason = reason;
      if (sessionID)
        void ctx.session
          .interrupt({ sessionID, resume: false })
          .catch(() => {});
    };
    const onAbort = () => stop("Child aborted");
    timer = setTimeout(() => stop("Child timed out"), 30 * 60_000);
    signal?.addEventListener("abort", onAbort, { once: true });

    try {
      await ctx.session.prompt({ sessionID, text: prompt });
      await ctx.session.wait({ sessionID });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }

    const messages = await ctx.session.context({ sessionID });
    let assistantError: string | undefined;
    for (const msg of messages) {
      if (msg.type === "compaction") {
        if (msg.status === "completed")
          options.measure?.(toReading(msg.tokens, msg.cost));
        else if (msg.status === "failed") options.measure?.();
        continue;
      }
      if (msg.type !== "assistant") continue;
      const reading = toReading(msg.tokens, msg.cost);
      const responseRoute = `${msg.model.providerID}/${msg.model.id}`;
      options.measure?.(reading, responseRoute);

      const tokens = reading?.totalTokens;
      const cost = reading?.cost?.total;
      if (typeof tokens === "number" && Number.isFinite(tokens) && tokens > 0) {
        usage.tokens += tokens;
        measured = true;
      } else usageIncomplete = true;
      if (typeof cost === "number" && Number.isFinite(cost) && cost > 0) {
        usage.cost += cost;
        measured = true;
      } else usageIncomplete = true;

      for (const part of msg.content) {
        if (part.type === "tool" && part.state.status === "completed") {
          const text = part.state.content
            .map((c) => (c.type === "text" ? c.text : ""))
            .join("")
            .slice(-1500);
          options.observe?.(`${part.name}: ${text}`);
        }
      }

      if (msg.error) {
        assistantError =
          msg.error.message || `Assistant stopped: ${msg.finish ?? "error"}`;
      } else if (msg.finish === "error" || msg.finish === "length") {
        assistantError = `Assistant stopped: ${msg.finish}`;
      } else {
        assistantError = undefined;
      }
    }

    if (abortedReason) {
      options.measure?.();
      return failed(abortedReason);
    }
    if (entry.failure || entry.duplicate) {
      return failed(entry.failure ?? "Invalid or duplicate finish result");
    }
    if (assistantError && !entry.result) {
      return failed(assistantError);
    }
    if (!entry.result) {
      return {
        ...failed("No finish result."),
        failureReason: "missing-finish",
      };
    }
    return {
      ...entry.result,
      ...usage,
      ...(usageIncomplete || !measured
        ? { usageIncomplete: true as const }
        : {}),
    };
  } catch (error) {
    return failed(error instanceof Error ? error.message : String(error));
  } finally {
    if (timer) clearTimeout(timer);
    if (sessionID) {
      registry.delete(sessionID);
      await ctx.session.remove({ sessionID }).catch(() => {});
    }
  }
}
