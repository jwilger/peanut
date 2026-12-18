import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ThinkingLevelMap } from "@earendil-works/pi-ai";
import { clampThinking } from "./thinking.ts";
const tiers = ["light", "standard", "strong"] as const;
type Needs = {
  capability: (typeof tiers)[number];
  effort: "low" | "medium" | "high";
};
// Catalog entries carry the pi-ai thinking fields when known, so resolution
// can clamp a requested level to what the model actually supports.
export type CatalogEntry = {
  provider: string;
  id: string;
  contextWindow: number;
  reasoning?: boolean;
  thinkingLevelMap?: ThinkingLevelMap;
};
type Thinking = ReturnType<ExtensionAPI["getThinkingLevel"]>;
export type Mapping = {
  classifier?: string;
  subscriptions?: string[];
  roles?: Record<string, Partial<Needs>>;
  capability?: Partial<Record<Needs["capability"], string[]>>;
  effort?: Partial<Record<Needs["effort"], Thinking>>;
};
export type Selection = {
  model: string;
  thinking: Thinking;
  tier: (typeof tiers)[number];
  effort: Needs["effort"];
  // The effort the mapping resolved to, before model clamping: this is what
  // "requested" means when explaining the effective thinking adjustment.
  // Optional so test fixtures that build Selections directly still typecheck.
  requested?: Thinking;
  source: string;
  skipped: { candidate: string; reason: string }[];
};
export function explain(
  role: string,
  needs: Needs,
  mapping: Mapping,
  available: CatalogEntry[],
  current: string,
  bytes: number,
  escalation: number,
): Selection {
  const { capability, effort } = { ...needs, ...mapping.roles?.[role] };
  const start = tiers.indexOf(capability);
  if (start < 0) throw new Error("Invalid capability for " + role);
  const tier = tiers[Math.min(2, start + escalation)];
  const requested = mapping.effort?.[effort] ?? effort;
  if (
    !["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(
      requested,
    )
  )
    throw new Error("Invalid effort for " + role);
  const mapped = mapping.capability?.[tier];
  const candidates = mapped ?? [current];
  const skipped: { candidate: string; reason: string }[] = [];
  let model: string | undefined;
  let thinking = requested;
  for (const key of candidates) {
    const match = available.find((m) => `${m.provider}/${m.id}` === key);
    if (!match) {
      skipped.push({ candidate: key, reason: "not in the catalog" });
      continue;
    }
    if (match.contextWindow < Math.ceil(bytes / 3) + 2048) {
      skipped.push({ candidate: key, reason: "context window too small" });
      continue;
    }
    model = key;
    // The chosen model decides the effective level: an unsupported request
    // clamps to the nearest supported one, so launch and measurement agree.
    thinking = clampThinking(match, requested);
    break;
  }
  if (!model)
    throw new Error(
      `No available ${tier} model fits ${role}: ${skipped
        .map((x) => `${x.candidate}: ${x.reason}`)
        .join(", ")}`,
    );
  return {
    model,
    thinking,
    tier,
    effort,
    requested,
    source: mapped ? "capability mapping" : "session default, no mapping",
    skipped,
  };
}
export function resolve(
  role: string,
  needs: Needs,
  mapping: Mapping,
  available: CatalogEntry[],
  current: string,
  bytes: number,
  escalation: number,
) {
  const { model, thinking } = explain(
    role,
    needs,
    mapping,
    available,
    current,
    bytes,
    escalation,
  );
  return { model, thinking };
}
export type Measurement = {
  role: string;
  model: string;
  thinking: string;
  attempts: number;
  escalations: number;
  checks: string[];
  verdict: string;
  tokens: number;
  cost: number;
  ms: number;
  verified: boolean;
  warmup?: "cold" | "warm";
  // Optional measurement detail: usageIncomplete marks a run whose token and
  // cost readings are partial; subscriptionCalls/Tokens record observed
  // subscription usage when the provider reports it.
  usageIncomplete?: true;
  subscriptionCalls?: number;
  subscriptionTokens?: number;
};
const MIN_RUNS = 3;
const positiveReading = (n: number | undefined): n is number =>
  n !== undefined && Number.isFinite(n) && n > 0;
type Totals = {
  role: string;
  model: string;
  thinking: string;
  runs: number;
  verified: number;
  retries: number;
  escalations: number;
  tokens: number;
  cost: number;
  ms: number;
  // tokensComplete/costTrue: every run carries a positive reading, so the
  // subtotal is complete rather than a partial sum of known readings.
  tokensComplete: boolean;
  costComplete: boolean;
  usagePartial: boolean;
  // workers: at least one run attempted work; zero-attempt rows (interactive
  // conclusions, no worker) stay descriptive and never support a trial.
  workers: boolean;
  incomplete: boolean;
};
const totals = (key: string, group: Measurement[]): Totals => {
  const [role, model, thinking] = key.split(" ");
  return {
    role,
    model,
    thinking,
    runs: group.length,
    verified: group.filter((r) => r.verified).length,
    retries: group.reduce((a, r) => a + Math.max(r.attempts - 1, 0), 0),
    escalations: group.reduce((a, r) => a + r.escalations, 0),
    tokens: group.reduce(
      (a, r) => a + (positiveReading(r.tokens) ? r.tokens : 0),
      0,
    ),
    cost: group.reduce((a, r) => a + (positiveReading(r.cost) ? r.cost : 0), 0),
    ms: group.reduce((a, r) => a + r.ms, 0),
    tokensComplete: group.every((r) => positiveReading(r.tokens)),
    costComplete: group.every((r) => positiveReading(r.cost)),
    usagePartial: group.some((r) => r.usageIncomplete),
    workers: group.some((r) => r.attempts > 0),
    incomplete: group.some(
      (r) =>
        r.usageIncomplete ||
        !positiveReading(r.cost) ||
        !positiveReading(r.tokens),
    ),
  };
};
const perVerified = (t: Totals) =>
  t.verified === 0
    ? undefined
    : {
        cost: t.cost / t.verified,
        ms: t.ms / t.verified,
        tokens: t.tokens / t.verified,
      };
// Floating-point sums can make equal per-verified averages differ by a tiny
// epsilon; require a real margin before calling cost lower.
const COST_EPS = 1e-9;
const dominates = (a: Totals, b: Totals) => {
  const x = perVerified(a);
  const y = perVerified(b);
  return (
    x !== undefined &&
    y !== undefined &&
    a.verified / a.runs >= b.verified / b.runs &&
    a.retries / a.runs <= b.retries / b.runs &&
    a.escalations / a.runs <= b.escalations / b.runs &&
    x.cost + COST_EPS < y.cost &&
    x.ms < y.ms &&
    x.tokens < y.tokens
  );
};
export function report(rows: Measurement[]) {
  const groups = new Map<string, Measurement[]>();
  for (const row of rows) {
    const key = `${row.role} ${row.model} ${row.thinking}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  // Zero-attempt rows (interactive conclusions, no worker) form their own
  // descriptive groups so they never inflate worker run counts or trials.
  const parts: [string, Measurement[]][] = [];
  for (const [key, group] of groups)
    for (const part of [
      group.filter((r) => r.attempts > 0),
      group.filter((r) => r.attempts === 0),
    ])
      if (part.length) parts.push([key, part]);
  const all = parts.map(([key, group]) => totals(key, group));
  const lines = parts.map(([key, group]) => {
    const t = totals(key, group);
    const warmups = (["cold", "warm", undefined] as const)
      .filter((w) => group.some((r) => r.warmup === w))
      .map((w) => {
        const times = group.filter((r) => r.warmup === w).map((r) => r.ms);
        const mean = times.reduce((a, b) => a + b, 0) / times.length / 1000;
        return `${w ?? "unknown warmup"} x${times.length} mean ${mean.toFixed(1)}s`;
      })
      .join(", ");
    const verifiedRates = perVerified(t);
    const rates = verifiedRates
      ? `${(verifiedRates.ms / 1000).toFixed(1)}s${
          t.tokens > 0
            ? `, ${Math.round(verifiedRates.tokens)} tokens${t.tokensComplete && !t.usagePartial ? "" : " partial"} per verified`
            : " per verified; tokens per verified unknown"
        }${
          t.costComplete && !t.usagePartial
            ? `; $${verifiedRates.cost.toFixed(2)} per verified`
            : "; cost per verified unknown"
        }`
      : "no per-verified rates; no run verified";
    // Each metric stands on its own readings: known subtotals are labeled
    // partial when any reading is missing or flagged, never as complete.
    const tokenLabel = t.tokensComplete
      ? `${t.tokens} tokens${t.usagePartial ? " partial" : ""}`
      : t.tokens > 0
        ? `${t.tokens} tokens partial`
        : "tokens unknown";
    const costLabel = t.costComplete
      ? `$${t.cost.toFixed(2)}${t.usagePartial ? " partial" : ""}`
      : t.cost > 0
        ? `$${t.cost.toFixed(2)} partial`
        : "cost unknown";
    const usage = `${tokenLabel}; ${costLabel}`;
    const subscription = group.map(
      ({ subscriptionCalls, subscriptionTokens }) => ({
        calls:
          subscriptionCalls === 0 || positiveReading(subscriptionCalls)
            ? subscriptionCalls
            : undefined,
        // Zero tokens is measured only when there were explicitly no covered calls.
        tokens:
          positiveReading(subscriptionTokens) ||
          (subscriptionCalls === 0 && subscriptionTokens === 0)
            ? subscriptionTokens
            : undefined,
      }),
    );
    const observed = (unit: "calls" | "tokens") => {
      const readings = subscription.flatMap((r) => r[unit] ?? []);
      return readings.length
        ? `${readings.reduce((sum, n) => sum + n, 0)} measured subscription ${unit}`
        : `subscription ${unit} unknown`;
    };
    const unknownCoverage = subscription.filter(
      (r) => r.calls === undefined,
    ).length;
    const unknownTokens = subscription.filter(
      (r) => r.tokens === undefined,
    ).length;
    const coverage =
      unknownCoverage < group.length || unknownTokens < group.length
        ? `; observed subscription usage: ${observed("calls")}, ${observed("tokens")}${
            unknownCoverage > 0 || unknownTokens > 0
              ? `; partial subscription coverage: ${unknownCoverage} ${unknownCoverage === 1 ? "run" : "runs"} with unknown coverage, ${unknownTokens} ${unknownTokens === 1 ? "run" : "runs"} with unknown subscription token readings`
              : ""
          }; plan limits unknown`
        : "; subscription coverage unknown";
    return `${key}${t.workers ? "" : " (zero attempts)"}: ${t.verified}/${t.runs} verified; retries ${t.retries}; escalations ${t.escalations}; ${usage}; ${(t.ms / 1000).toFixed(1)}s; ${rates}${coverage}${warmups ? `; ${warmups}` : ""}`;
  });
  const advice: string[] = [];
  let compared = false;
  for (const [i, t] of all.entries()) {
    // Zero-attempt groups are descriptive only; they never advise a trial.
    if (!t.workers) continue;
    if (t.runs < MIN_RUNS) {
      advice.push(
        `${t.model} at ${t.role}/${t.thinking} has ${t.runs} runs; gather at least ${MIN_RUNS} runs per role, model and effort to compare.`,
      );
      continue;
    }
    // Incomplete usage readings cannot support a trial or a comparison.
    if (t.incomplete) continue;
    let hasPeer = false;
    for (const [j, p] of all.entries()) {
      if (
        p.model === t.model ||
        p.role !== t.role ||
        p.thinking !== t.thinking ||
        p.runs < MIN_RUNS ||
        p.incomplete ||
        !p.workers
      )
        continue;
      hasPeer = true;
      if (j <= i) continue;

      compared = true;
      const winner = dominates(t, p) ? t : dominates(p, t) ? p : undefined;
      if (winner) {
        const peer = winner === t ? p : t;
        advice.push(
          `Try \`${winner.model}\` for ${t.role} at ${t.thinking}: ${winner.runs} runs beat ${peer.model}'s ${peer.runs} runs on cost, time and tokens per verified with no worse verification, retries or escalations. This is a trial to test, not an applied change.`,
        );
      } else {
        const reason =
          t.verified === 0 || p.verified === 0
            ? "at least one model has no verified runs, so per-verified rates cannot be compared"
            : "neither model dominates";
        advice.push(
          `${t.model} vs ${p.model} for ${t.role} at ${t.thinking}: the evidence is ambiguous (${reason}); record more runs before deciding.`,
        );
      }
    }
    if (!hasPeer)
      advice.push(
        `${t.model} at ${t.role}/${t.thinking} has no comparable peer; gather at least ${MIN_RUNS} runs of another model at the same role and effort.`,
      );
  }
  if (!compared && all.some((t) => t.workers))
    advice.push(
      `No comparable peers yet; gather at least ${MIN_RUNS} runs per role, model and effort before comparing.`,
    );
  return (
    (lines.join("\n") || "No measurements yet.") +
    (rows.length
      ? `\n${advice.join("\n")}\nComparisons assume a similar task mix; sparse or mismatched histories limit what these trials can conclude. Costs are estimates from recorded token counts; actual billing depends on your plan, and subscription quota limits may cut a run short.`
      : "")
  );
}
