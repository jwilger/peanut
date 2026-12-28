import type { Plugin } from "@opencode/plugin";
import type {
  AccountingContext,
  Reading,
  SessionUsageEntry,
} from "peanut-core/accounting";

type SessionMessages = Awaited<
  ReturnType<Plugin.Context["session"]["context"]>
>;

export function toReading(
  tokens:
    | {
        input: number;
        output: number;
        reasoning: number;
        cache: { read: number; write: number };
      }
    | undefined,
  cost: number | undefined,
): Reading | undefined {
  if (!tokens && cost === undefined) return undefined;
  const output = tokens ? tokens.output + tokens.reasoning : undefined;
  const totalTokens = tokens
    ? tokens.input +
      tokens.cache.read +
      tokens.cache.write +
      tokens.output +
      tokens.reasoning
    : undefined;
  return {
    ...(tokens
      ? {
          input: tokens.input,
          cacheRead: tokens.cache.read,
          cacheWrite: tokens.cache.write,
          output,
          totalTokens,
        }
      : {}),
    ...(typeof cost === "number" ? { cost: { total: cost } } : {}),
  };
}

export function mapSessionMessages(
  messages: SessionMessages,
): SessionUsageEntry[] {
  return messages.map((msg) => {
    if (msg.type === "assistant") {
      const route = `${msg.model.providerID}/${msg.model.id} ${msg.model.variant ?? "(effort unknown)"}`;
      return {
        id: msg.id,
        kind: "assistant",
        route,
        usage: toReading(msg.tokens, msg.cost),
        failed:
          msg.finish === "error" ||
          msg.finish === "length" ||
          Boolean(msg.error),
      };
    }
    if (msg.type === "compaction") {
      if (msg.status === "completed")
        return {
          id: msg.id,
          kind: "overhead",
          usage: toReading(msg.tokens, msg.cost),
        };
      if (msg.status === "failed")
        return { id: msg.id, kind: "overhead", usage: undefined };
    }
    return { id: msg.id, kind: "ignore" };
  });
}

export async function opencodeAccountingContext(
  ctx: Plugin.Context,
  sessionID: string,
): Promise<AccountingContext> {
  const [info, messages] = await Promise.all([
    ctx.session.get({ sessionID }),
    ctx.session.context({ sessionID }),
  ]);
  const entries = mapSessionMessages(messages);
  return {
    sessionId: sessionID,
    isIdle: info.time.busy === undefined,
    hostLabel: "OpenCode",
    entries: () => entries,
  };
}
