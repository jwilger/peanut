// C1: observe only allowlisted metadata. Never persist provider or tool bodies.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync, lstatSync } from "node:fs";
import { resolve } from "node:path";

export default function probe(pi: ExtensionAPI) {
  const events = process.env.C1_EVENTS;
  if (!events) throw new Error("C1 event sink required");
  const record = (row: Record<string, string | boolean | number | null>) =>
    appendFileSync(events, JSON.stringify(row) + "\n");
  pi.on("before_provider_request", ({ payload }) => {
    const body = payload as {
      tools?: { name?: string; function?: { name?: string } }[];
      reasoning_effort?: string;
      reasoning?: { effort?: string };
    };
    const effort = body.reasoning_effort ?? body.reasoning?.effort;
    record({
      offered:
        body.tools?.some((t) => (t.function?.name ?? t.name) === "finish") ??
        null,
      effort:
        effort &&
        [
          "none",
          "off",
          "minimal",
          "low",
          "medium",
          "high",
          "xhigh",
          "max",
        ].includes(effort)
          ? effort
          : null,
    });
  });
  pi.on("message_end", ({ message }) => {
    if (message.role !== "assistant") return;
    record({
      stop: ["toolUse", "stop", "error", "length", "aborted"].includes(
        message.stopReason,
      )
        ? message.stopReason
        : "other",
      requests: message.content.filter(
        (c) => c.type === "toolCall" && c.name === "finish",
      ).length,
    });
  });
  pi.on("tool_execution_end", (e) => {
    if (e.toolName === "finish")
      record({
        finish: e.isError ? "error" : "ok",
        ran: e.durationMs !== undefined,
      });
    else
      record({
        tool: ["read", "edit", "write", "bash"].includes(e.toolName)
          ? e.toolName
          : "other",
        error: e.isError,
      });
  });
  pi.on("agent_settled", (e) => {
    record({ settled: !e.aborted });
  });
  pi.on("tool_call", ({ toolName, input }, ctx) => {
    if (toolName === "finish") return;
    if (
      "path" in input &&
      typeof input.path === "string" &&
      ["read", "edit", "write"].includes(toolName)
    ) {
      const file = resolve(ctx.cwd, input.path);
      if (
        (file === resolve(ctx.cwd, "check.test.mjs") ||
          (toolName === "read" && file === resolve(ctx.cwd, "lib.mjs"))) &&
        lstatSync(file, { throwIfNoEntry: false })?.isFile()
      )
        return;
    }
    if (
      toolName === "bash" &&
      "command" in input &&
      typeof input.command === "string" &&
      ["node --test check.test.mjs", "node --check lib.mjs"].includes(
        input.command,
      )
    ) {
      const flags = input.command.slice(5);
      input.command = `bwrap --unshare-all --die-with-parent --new-session --ro-bind /nix/store /nix/store --proc /proc --dev /dev --ro-bind "$PWD" /fixture --chdir /fixture --clearenv ${process.execPath} --max-old-space-size=64 ${flags}`;
      return;
    }
    record({ blocked: true });
    return {
      block: true,
      reason: "Use the fixture files and exact task commands only.",
    };
  });
}
