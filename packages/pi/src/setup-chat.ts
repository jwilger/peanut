import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import type { Selection } from "peanut-core/models";
import type { Role } from "peanut-core/runtime";
import type { CatalogModel } from "peanut-core/setup";
import {
  createSetupEngine,
  setupInspectSchema,
  setupPersonalSchema,
  setupProjectSchema,
  setupToolNames,
  type SetupContext,
} from "peanut-core/setup-chat";
import { review } from "./review.ts";
import { piThinking } from "./thinking.ts";

const PI_SESSION = "pi";
const text = (value: string) => ({
  content: [{ type: "text" as const, text: value }],
  details: {},
});
const describe = (e: unknown) => (e instanceof Error ? e.message : String(e));

function toSetupContext(ctx: ExtensionContext): SetupContext {
  return {
    sessionId: PI_SESSION,
    cwd: ctx.cwd,
    isProjectTrusted: () => ctx.isProjectTrusted(),
    currentModel: () => ctx.model as CatalogModel | undefined,
    availableModels: () => ctx.modelRegistry.getAvailable() as CatalogModel[],
  };
}

export function setupChat(
  pi: ExtensionAPI,
  agentDir: string,
  minimum: number,
  resolveRole: (ctx: ExtensionContext, role: Role) => Selection,
  contextSize: (ctx: ExtensionContext) => (name: string) => number,
) {
  const ctxMap = new WeakMap<SetupContext, ExtensionContext>();
  const wrap = (ctx: ExtensionContext) => {
    const setupCtx = toSetupContext(ctx);
    ctxMap.set(setupCtx, ctx);
    return setupCtx;
  };
  const engine = createSetupEngine({
    agentDir,
    minimum,
    thinking: piThinking,
    resolveRole: (setupCtx, role) => resolveRole(ctxMap.get(setupCtx)!, role),
    contextSize: (setupCtx) => contextSize(ctxMap.get(setupCtx)!),
  });

  // pi rejects malformed tool arguments before either tool_call or execute.
  // Keep the previous choices for correction, never for immediate approval.
  pi.on("tool_execution_end", ({ toolName, isError }) => {
    if (!isError) return;
    engine.onToolError(PI_SESSION, toolName);
  });

  const common = { defaultActive: false, executionMode: "sequential" as const };
  pi.registerTool({
    ...common,
    name: "setup_inspect",
    label: "Inspect setup",
    description:
      "Inspect personal settings and roles, or trusted project settings and directory entries. Browse nested project directories using a relative directory and page with nextOffset. Use read for relevant files. No measurement access.",
    parameters: setupInspectSchema,
    async execute(_id, args, _signal, _update, ctx) {
      return text(engine.runInspect(wrap(ctx), args));
    },
  });
  pi.registerTool({
    ...common,
    name: "setup_personal",
    label: "Draft personal policy",
    description:
      "Draft only requested changes. Omission keeps pending choices. Use restore to undo selected changes back to disk, including inherited settings. Use inheritRoles to remove role overrides, not pin defaults. For first setup supply all tier chains and thinking levels. Never writes.",
    parameters: setupPersonalSchema,
    async execute(_id, args, _signal, _update, ctx) {
      return text(engine.runPersonal(wrap(ctx), args));
    },
  });
  pi.registerTool({
    ...common,
    name: "setup_project",
    label: "Draft project settings",
    description:
      "Draft only requested project changes. Omission keeps pending or existing settings. Use restore to withdraw a proposed command or test paths without losing other choices. Never executes or writes.",
    parameters: setupProjectSchema,
    async execute(_id, args, _signal, _update, ctx) {
      return text(engine.runProject(wrap(ctx), args));
    },
  });

  function block(
    toolName: string,
    input: Record<string, unknown>,
    ctx: ExtensionContext,
  ) {
    if (!engine.has(PI_SESSION)) return;
    return engine.blockTool(PI_SESSION, toolName, input, {
      cwd: ctx.cwd,
      isProjectTrusted: () => ctx.isProjectTrusted(),
    });
  }

  async function command(args: string, ctx: ExtensionCommandContext) {
    const [action, arg, ...rest] = args.trim().split(/\s+/);
    if (
      !["setup", "init", "done", "review", "evidence", "allow"].includes(action)
    )
      return false;
    if (!ctx.hasUI || !ctx.isIdle()) {
      ctx.ui.notify(
        "Use setup between turns in an interactive session.",
        "warning",
      );
      return true;
    }
    const notice = (s: string) => ctx.ui.notify(s, "info");
    try {
      if (action === "done") {
        const ended = engine.end(PI_SESSION);
        if (ended) {
          pi.setActiveTools(
            pi.getActiveTools().filter((n) => !ended.added.includes(n)),
          );
          ctx.ui.setStatus("peanut-setup", undefined);
          notice("Setup ended; unsaved drafts discarded.");
        }
        return true;
      }
      if (action === "setup" || action === "init") {
        if (!ctx.model) {
          notice(
            "Select a session model or use /peanut manual personal or /peanut manual project.",
          );
          return true;
        }
        if (!engine.has(PI_SESSION)) {
          const tools = pi.getActiveTools();
          const added = setupToolNames.filter((n) => !tools.includes(n));
          engine.start(PI_SESSION, ctx.cwd, added);
          pi.setActiveTools([...tools, ...added]);
        }
        ctx.ui.setStatus("peanut-setup", "Setup · /peanut done");
        pi.sendUserMessage(
          `${action === "init" ? "Project setup" : "Peanut setup"}: ${args.trim().slice(action.length).trim() || "Help me check what is needed."}`,
        );
        return true;
      }
      const session = engine.get(PI_SESSION);
      if (!session || session.cwd !== ctx.cwd) {
        notice("Start /peanut setup first.");
        return true;
      }
      if (action === "allow") {
        const ids = arg ? [arg, ...rest] : [];
        notice(engine.setAllowed(wrap(ctx), ids));
        return true;
      }
      if (action === "evidence") {
        pi.sendUserMessage(engine.readEvidence());
        return true;
      }
      if (arg !== "personal" && arg !== "project") {
        notice("Use /peanut review personal or /peanut review project.");
        return true;
      }
      const setupCtx = wrap(ctx);
      const draft = engine.prepareReview(setupCtx, arg);
      if (!draft) {
        notice(`No ${arg} draft.`);
        return true;
      }
      if (
        !(await review(ctx, draft.change, arg, draft.notes)) ||
        ctx.signal?.aborted
      ) {
        notice("Nothing written. Continue discussing or reopen review.");
        return true;
      }
      notice(engine.commitReviewedDraft(wrap(ctx), arg, draft));
    } catch (e) {
      ctx.ui.notify(describe(e), "error");
    }
    return true;
  }
  return {
    command,
    block,
    guidance: () => engine.guidance(PI_SESSION),
  };
}
