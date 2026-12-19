import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { realpathSync } from "node:fs";
import { isAbsolute, dirname } from "node:path";
import { Type } from "typebox";

const command = "peanut-reload-apply";
const approve = "Yes, reload this verified selection";
// Native reload installs a fresh runner before its lifecycle hooks finish.
// The session manager survives that swap; the lock must survive it too.
const lockKey = Symbol.for("pi-peanut.native-reload");
const scope = globalThis as typeof globalThis & { [lockKey]?: WeakSet<object> };
const locks = (scope[lockKey] ??= new WeakSet());

export function registerReload(
  pi: ExtensionAPI,
  loadedEntry: string,
  busy: (ctx: ExtensionContext) => string | undefined,
) {
  const loaded = dirname(loadedEntry);
  let request: string | undefined;
  let queued: string | undefined;
  let approval: AbortController | undefined;
  let reloading = false;
  const session = (ctx: ExtensionContext) => ctx.sessionManager.getSessionId();
  const inProgress = (ctx: ExtensionContext) =>
    reloading || locks.has(ctx.sessionManager);
  const boundary = (ctx: ExtensionContext) =>
    (inProgress(ctx)
      ? "Reload in progress; try again after it settles."
      : undefined) ??
    busy(ctx) ??
    (ctx.hasPendingMessages()
      ? "Wait for queued messages to finish."
      : undefined) ??
    (!/^(1|yes|true)$/i.test(process.env.PI_OFFLINE ?? "")
      ? "Start pi with --offline before requesting agent-initiated reload."
      : undefined);
  const provenance = () => {
    const commands = pi.getCommands();
    const path = commands.find(
      (c) => c.source === "extension" && c.name === command,
    )?.sourceInfo.path;
    return path &&
      isAbsolute(path) &&
      commands.some(
        (c) =>
          c.name === "peanut" &&
          c.source === "extension" &&
          c.sourceInfo.path === path,
      )
      ? path
      : undefined;
  };
  const selected = (path: string) => {
    try {
      return realpathSync(path);
    } catch {
      return undefined;
    }
  };
  const unavailable =
    "No changed local Peanut snapshot at the existing extension path. Use an operator-managed local selection.";
  pi.registerTool({
    name: "peanut_reload",
    label: "Peanut reload",
    exposure: "model-only",
    description:
      "Check the loaded Peanut snapshot, or request owner approval to reload an already selected, verified local snapshot after this turn. Does not install or switch snapshots.",
    parameters: Type.Object({
      action: Type.Union([Type.Literal("status"), Type.Literal("request")]),
    }),
    async execute(_id, { action }, signal, _update, ctx) {
      const result = (text: string, isError = false) => ({
        content: [{ type: "text" as const, text }],
        details: {},
        isError,
        terminate: true,
      });
      if (action === "status")
        return result(`Loaded Peanut snapshot: ${loaded}`);
      const reason = boundary(ctx);
      if (reason) return result(reason, true);
      if (!ctx.hasUI || signal?.aborted || ctx.signal?.aborted)
        return result("Reload requires a live owner approval dialog.", true);
      const path = provenance();
      const target = path && selected(path);
      if (!target || target === loadedEntry) return result(unavailable, true);
      if (request || queued || approval || reloading)
        return result("A reload request is already pending.", true);
      request = session(ctx);
      return result(
        "Reload approval requested after settlement. This is not confirmation of a reload.",
      );
    },
  });
  pi.on("session_shutdown", () => {
    request = undefined;
    queued = undefined;
    approval?.abort();
  });
  // Capture the UI before native reload invalidates the outgoing context.
  let notifyDuringReload: ExtensionContext["ui"]["notify"] | undefined;
  function notifyBusy(ctx: ExtensionContext) {
    const message = "Reload in progress; resubmit after it settles.";
    if (notifyDuringReload) notifyDuringReload(message, "warning");
    else ctx.ui.notify(message, "warning");
  }
  pi.on("input", (_event, ctx) => {
    if (!inProgress(ctx)) return;
    notifyBusy(ctx);
    return { action: "handled" };
  });
  function beforeReplacement(_event: unknown, ctx: ExtensionContext) {
    if (inProgress(ctx)) return { cancel: true };
    request = undefined;
    queued = undefined;
    approval?.abort();
  }
  pi.on("session_before_switch", beforeReplacement);
  pi.on("session_before_fork", beforeReplacement);
  pi.on("agent_settled", (event, ctx) => {
    const id = request;
    request = undefined;
    if (!id || event.aborted || id !== session(ctx)) return;
    if (!provenance())
      return ctx.ui.notify("Reload cancelled: command unavailable.", "warning");
    queued = id;
    pi.sendUserMessage(`/${command}`, { expandPromptTemplates: true });
  });
  pi.registerCommand(command, {
    description:
      "Internal handoff for an agent's pending Peanut reload request",
    async handler(args, ctx) {
      const id = queued;
      const cancel = (reason: string) =>
        ctx.ui.notify(`Reload cancelled: ${reason}`, "warning");
      if (args || !id || id !== session(ctx))
        return cancel("no matching pending request.");
      queued = undefined;
      const controller = new AbortController();
      approval = controller;
      try {
        const blocked = () =>
          !ctx.isIdle() ? "Wait for pi to finish." : boundary(ctx);
        const reason = blocked();
        if (reason) return cancel(reason);
        const path = provenance();
        const target = path && selected(path);
        if (!path || !target || target === loadedEntry)
          return cancel(unavailable);
        const choice = await ctx.ui.select(
          `Reload pi with Peanut at ${JSON.stringify(dirname(target))}?\nApprove only after verifying this local snapshot. Native reload rereads pi settings and reloads other resources too.`,
          ["No, keep the current runtime", approve],
          {
            timeout: 60_000,
            blockedKind: "permission",
            signal: controller.signal,
          },
        );
        if (controller.signal.aborted) return;
        if (choice !== approve) return cancel("not approved.");
        if (
          id !== session(ctx) ||
          provenance() !== path ||
          selected(path) !== target
        )
          return cancel("selection changed; request again after verification.");
        const after = blocked();
        if (after) return cancel(after);
        const manager = ctx.sessionManager;
        const ui = ctx.ui;
        notifyDuringReload = (message, kind) => ui.notify(message, kind);
        locks.add(manager);
        reloading = true;
        try {
          ui.notify(
            "Reloading pi. Use peanut_reload status on the next turn to verify the active snapshot.",
            "info",
          );
          await ctx.reload();
        } finally {
          locks.delete(manager);
          notifyDuringReload = undefined;
          reloading = false;
        }
      } finally {
        approval = undefined;
      }
    },
  });
  return { inProgress, notifyBusy };
}
