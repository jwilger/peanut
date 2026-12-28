import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type {
  AccountingContext,
  SessionUsageEntry,
} from "peanut-core/accounting";

export function piAccountingContext(ctx: ExtensionContext): AccountingContext {
  return {
    sessionId: ctx.sessionManager?.getSessionId(),
    isIdle: ctx.isIdle?.() ?? false,
    hostLabel: "pi",
    entries(): SessionUsageEntry[] {
      return ctx.sessionManager.getEntries().map((entry) => {
        if (entry.type === "compaction" || entry.type === "branch_summary")
          return { id: entry.id, kind: "overhead", usage: entry.usage };
        if (entry.type === "usage")
          return { id: entry.id, kind: "other", usage: entry.usage };
        if (entry.type !== "message") return { id: entry.id, kind: "ignore" };
        if (entry.message.role === "assistant") {
          const { provider, model, thinkingLevel, responseModel, usage } =
            entry.message;
          const served =
            responseModel && responseModel !== model
              ? ` → ${responseModel}`
              : "";
          return {
            id: entry.id,
            kind: "assistant",
            route: `${provider}/${model} ${thinkingLevel ?? "(effort unknown)"}${served}`,
            usage,
            failed: ["error", "aborted", "length"].includes(
              entry.message.stopReason,
            ),
          };
        }
        if (entry.message.role === "toolResult" && entry.message.usage)
          return { id: entry.id, kind: "other", usage: entry.message.usage };
        return { id: entry.id, kind: "ignore" };
      });
    },
  };
}
