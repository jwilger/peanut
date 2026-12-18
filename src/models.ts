import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
const tiers = ["light", "standard", "strong"] as const;
type Needs = {
  capability: (typeof tiers)[number];
  effort: "low" | "medium" | "high";
};
type Thinking = ReturnType<ExtensionAPI["getThinkingLevel"]>;
export type Mapping = {
  classifier?: string;
  roles?: Record<string, Partial<Needs>>;
  capability?: Partial<Record<Needs["capability"], string[]>>;
  effort?: Partial<Record<Needs["effort"], Thinking>>;
};
export function resolve(
  role: string,
  needs: Needs,
  mapping: Mapping,
  available: { provider: string; id: string; contextWindow: number }[],
  current: string,
  bytes: number,
  escalation: number,
) {
  const { capability, effort } = { ...needs, ...mapping.roles?.[role] };
  const start = tiers.indexOf(capability);
  if (start < 0) throw new Error("Invalid capability for " + role);
  const tier = tiers[Math.min(2, start + escalation)];
  const thinking = mapping.effort?.[effort] ?? effort;
  if (
    !["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(
      thinking,
    )
  )
    throw new Error("Invalid effort for " + role);
  const candidates = mapping.capability?.[tier] ?? [current];
  const model = candidates.find((key) =>
    available.some(
      (m) =>
        `${m.provider}/${m.id}` === key &&
        m.contextWindow >= Math.ceil(bytes / 3) + 2048,
    ),
  );
  if (!model) throw new Error(`No available ${tier} model fits ${role}`);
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
};
export function report(rows: Measurement[]) {
  const groups = new Map<string, Measurement[]>();
  for (const row of rows) {
    const key = `${row.role} ${row.model} ${row.thinking}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return (
    [...groups]
      .map(([key, group]) => {
        const passed = group.filter((r) => r.verified).length;
        const cost = group.reduce((a, r) => a + r.cost, 0),
          seconds = group.reduce((a, r) => a + r.ms, 0) / 1000;
        const rate = (predicate: (r: Measurement) => boolean) =>
          `${Math.round((100 * group.filter(predicate).length) / group.length)}%`;
        return `${key}: ${passed}/${group.length} verified; first pass ${rate((r) => r.verified && r.attempts === 1)}, escalated ${rate((r) => r.escalations > 0)}; $${(cost / (passed || 1)).toFixed(5)}, ${(seconds / (passed || 1)).toFixed(1)}s ${passed ? "per verified task" : "spent without success"}`;
      })
      .join("\n") || "No measurements yet."
  );
}
