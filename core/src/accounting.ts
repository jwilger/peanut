import type { Outcome } from "./runtime.ts";

const splits = ["input", "cacheRead", "cacheWrite", "output"] as const;
type Split = (typeof splits)[number];
export type Reading = Partial<Record<Split, number>> & {
  totalTokens?: number;
  cost?: { total?: number; totalFromProvider?: boolean };
};
export type ObserveUsage = (reading?: Reading, responseRoute?: string) => void;
const number = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0;

class Meter {
  split = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  tokens = 0;
  unsplit = 0;
  missing = 0;
  unknownPrice = 0;
  cost = 0;
  estimated = false;
  count = 0;
  responseRoutes = new Set<string>();

  observe: ObserveUsage = (reading, responseRoute) => {
    this.count++;
    if (responseRoute) this.responseRoutes.add(responseRoute);
    const s = reading && splits.map((key) => reading[key]);
    const hasSplits = s?.every(number);
    const splitSum = hasSplits ? s.reduce((a, b) => a + b, 0) : 0;
    const reported = reading?.totalTokens;
    if (splitSum > 0) {
      this.tokens += splitSum;
      splits.forEach((key, i) => (this.split[key] += s![i]!));
    } else if (number(reported) && reported > 0) {
      this.tokens += reported;
      this.unsplit += reported;
    } else this.missing++;
    const cost = reading?.cost?.total;
    const billed = reading?.cost?.totalFromProvider === true;
    if (number(cost) && (cost > 0 || billed)) {
      this.cost += cost;
      this.estimated ||= !billed;
    } else this.unknownPrice++;
  };

  add(other: Meter) {
    for (const key of splits) this.split[key] += other.split[key];
    for (const key of [
      "tokens",
      "unsplit",
      "missing",
      "unknownPrice",
      "cost",
      "count",
    ] as const)
      this[key] += other[key];
    this.estimated ||= other.estimated;
  }

  text() {
    const { input, cacheRead, cacheWrite, output } = this.split;
    const observed = `${this.tokens} tokens (${input} input, ${cacheRead} cache read, ${cacheWrite} cache write, ${output} output${this.unsplit ? `, ${this.unsplit} unsplit` : ""})`;
    const price =
      this.count > this.unknownPrice
        ? `; $${this.cost.toFixed(6)} ${this.estimated ? "estimate/report subtotal" : "provider-reported subtotal"}`
        : "";
    return `${observed}${this.missing ? `; partial: ${this.missing} missing token reading(s)` : ""}${price}${this.unknownPrice ? `; price unknown for ${this.unknownPrice} reading(s)` : ""}`;
  }
}

export type AttemptUsage = {
  role: string;
  model: string;
  thinking?: string;
  status: string;
  usage: Meter;
};
type Observation =
  AttemptUsage | { verification: "accepted" | "rejected" | "unavailable" };
export type RecordAttempt = (observation: Observation) => void;
export { Meter };

export type SessionUsageEntry =
  | {
      id: string;
      kind: "assistant";
      route: string;
      usage?: Reading;
      failed: boolean;
    }
  | {
      id: string;
      kind: "overhead";
      usage?: Reading;
    }
  | {
      id: string;
      kind: "other";
      usage?: Reading;
    }
  | {
      id: string;
      kind: "ignore";
    };

export type AccountingContext = {
  sessionId: string | undefined;
  isIdle: boolean;
  hostLabel?: string;
  entries: () => SessionUsageEntry[];
};

type Call = {
  tool: "dispatch" | "conclude";
  role: string;
  status: string;
  observations: Observation[];
};
type Window = {
  session: string;
  marker?: string;
  count: number;
  start: number;
  calls: Call[];
  failedCompactions: number;
};

function summarize(
  window: Window,
  entries: SessionUsageEntry[],
  hostLabel = "pi",
) {
  const coordinator = new Meter(),
    overhead = new Meter(),
    other = new Meter(),
    nested = new Meter();
  const coordinatorRoutes = new Map<string, Meter>();
  let failedTurns = 0;
  for (const entry of entries) {
    if (entry.kind === "overhead") overhead.observe(entry.usage);
    else if (entry.kind === "other") other.observe(entry.usage);
    else if (entry.kind === "assistant") {
      const meter = coordinatorRoutes.get(entry.route) ?? new Meter();
      meter.observe(entry.usage);
      coordinatorRoutes.set(entry.route, meter);
      if (entry.failed) failedTurns++;
    }
  }
  for (let i = 0; i < window.failedCompactions; i++) overhead.observe();
  for (const meter of coordinatorRoutes.values()) coordinator.add(meter);
  const lines = [
    `Assignment (${Math.round(performance.now() - window.start)} ms elapsed, including pauses)`,
    `Coordinator: ${coordinator.text()} (${failedTurns} failed/incomplete assistant turn(s))`,
    ...Array.from(
      coordinatorRoutes,
      ([route, meter]) =>
        `  Coordinator route ${route}: ${meter.count} turn(s), ${meter.text()}`,
    ),
    `Compaction/summaries: ${overhead.text()}`,
    `Other native usage: ${other.text()}`,
  ];
  const byRole = new Map<string, Meter>();
  for (const call of window.calls) {
    lines.push(`${call.tool} ${call.role}: ${call.status}`);
    for (const a of call.observations) {
      if ("verification" in a) {
        lines.push(`  Verification: ${a.verification}`);
        continue;
      }
      const group = byRole.get(a.role) ?? new Meter();
      group.add(a.usage);
      byRole.set(a.role, group);
      nested.add(a.usage);
      const routes = [...a.usage.responseRoutes];
      const observed = routes.some((route) => route !== a.model)
        ? ` (requested route; responses from ${routes.join(", ")})`
        : "";
      lines.push(
        `  ${a.role} ${a.model}${a.thinking ? ` ${a.thinking}` : ""} ${a.status}: ${a.usage.text()}${observed}`,
      );
    }
  }
  for (const [role, usage] of byRole)
    lines.push(`Nested ${role}: ${usage.text()}`);
  const final = window.calls.filter((call) => call.tool === "conclude").at(-1);
  lines.push(
    final
      ? `Recorded conclusion: ${final.status}`
      : "No conclude outcome recorded.",
  );
  const total = new Meter();
  for (const part of [coordinator, overhead, other, nested]) total.add(part);
  lines.push(
    `Total: ${total.text()}`,
    `Recorded usage only, not actual charges. Peanut child usage is additional to native ${hostLabel} records, not historical log totals.`,
  );
  return lines.join("\n");
}

export function assignmentAccounting() {
  const windows = new Map<string, Window>();
  const closed = new Map<string, string>();

  return {
    recording(sessionId: string | undefined) {
      return sessionId !== undefined && windows.has(sessionId);
    },
    clear(sessionId?: string) {
      if (sessionId === undefined) {
        windows.clear();
        closed.clear();
      } else {
        windows.delete(sessionId);
        closed.delete(sessionId);
      }
    },
    compactFailed(sessionId: string | undefined) {
      const window = sessionId ? windows.get(sessionId) : undefined;
      if (window) window.failedCompactions++;
    },
    command(args: string, ctx: AccountingContext) {
      if (args !== "report start" && args !== "report end" && args !== "report")
        return;
      const id = ctx.sessionId;
      const host = ctx.hostLabel ?? "pi";
      if (args === "report") {
        if (id && windows.has(id))
          return "Assignment recording; use /peanut report end after settling, or report history for historical calibration.";
        return id ? closed.get(id) : undefined;
      }
      if (!id || !ctx.isIdle)
        return `Assignment markers require an idle ${host} session.`;
      if (args === "report start" && windows.has(id))
        return "Assignment already recording; end it first.";
      if (args === "report end" && !windows.has(id))
        return "No assignment recording in this session.";
      const entries = ctx.entries();
      if (args === "report start") {
        windows.set(id, {
          session: id,
          count: entries.length,
          marker: entries.at(-1)?.id,
          start: performance.now(),
          calls: [],
          failedCompactions: 0,
        });
        closed.delete(id);
        return "Assignment recording started. Keep unrelated work outside these markers.";
      }
      const current = windows.get(id)!;
      windows.delete(id);
      if (
        entries.length < current.count ||
        entries[current.count - 1]?.id !== current.marker
      )
        return "Assignment history changed; no reliable attribution.";
      const text = summarize(current, entries.slice(current.count), host);
      closed.set(id, text);
      return text;
    },
    async track(
      sessionId: string | undefined,
      tool: Call["tool"],
      role: string,
      work: (record?: RecordAttempt) => Promise<Outcome>,
    ) {
      const window = sessionId ? windows.get(sessionId) : undefined;
      if (!window) return work();
      const call: Call = {
        tool,
        role,
        status: "errored (no outcome)",
        observations: [],
      };
      window.calls.push(call);
      const result = await work((receipt) => call.observations.push(receipt));
      call.status = result.status;
      return result;
    },
  };
}
