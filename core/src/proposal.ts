import { Type as T } from "typebox";
import { Value } from "typebox/value";
import { loadRoles } from "./runtime.ts";
import { key, type CatalogModel } from "./setup.ts";
import { defaultThinking, type ThinkingAdapter } from "./host.ts";
import { explain, type Mapping } from "./models.ts";

const closed = { additionalProperties: false };
const chain = T.Array(T.String(), {
  minItems: 1,
  uniqueItems: true,
});
const effort = T.Union([
  T.Literal("low"),
  T.Literal("medium"),
  T.Literal("high"),
]);
const level = T.Union([
  effort,
  T.Literal("off"),
  T.Literal("minimal"),
  T.Literal("xhigh"),
  T.Literal("max"),
]);
export const proposalSchema = T.Object(
  {
    message: T.String({ minLength: 1, maxLength: 2000 }),
    light: T.Optional(chain),
    standard: T.Optional(chain),
    strong: T.Optional(chain),
    low: T.Optional(level),
    medium: T.Optional(level),
    high: T.Optional(level),
    inheritRoles: T.Optional(
      T.Array(T.String(), {
        uniqueItems: true,
        description:
          "Remove these role overrides and inherit native needs. Omission keeps existing overrides.",
      }),
    ),
    assignments: T.Optional(
      T.Array(
        T.Object(
          {
            role: T.String(),
            capability: T.Optional(
              T.Union([
                T.Literal("light"),
                T.Literal("standard"),
                T.Literal("strong"),
              ]),
            ),
            effort: T.Optional(effort),
          },
          { ...closed, minProperties: 2 },
        ),
        { maxItems: 8 },
      ),
    ),
  },
  closed,
);
export function validateProposal(
  value: unknown,
  models: CatalogModel[],
  existing: Mapping,
  current?: string,
  contextBytes: (name: string) => number = () => 0,
  adapter: ThinkingAdapter = defaultThinking,
) {
  if (!Value.Check(proposalSchema, value)) return;
  const { assignments = [], message } = value;
  const tiers = ["light", "standard", "strong"] as const;
  const capability = { ...existing.capability },
    levels = { ...existing.effort };
  for (const tier of tiers) if (value[tier]) capability[tier] = value[tier];
  for (const effort of ["low", "medium", "high"] as const)
    if (value[effort]) levels[effort] = value[effort];
  // Resolve omitted keys for validation, not serialization. They follow the session.
  const chainFor = (tier: (typeof tiers)[number]) =>
    capability[tier] ?? (current ? [current] : []);
  const roster = loadRoles();
  const roles = { ...existing.roles };
  const seen = new Set<string>();
  for (const name of value.inheritRoles ?? []) {
    if (!roster.has(name)) return;
    delete roles[name];
    seen.add(name);
  }
  for (const { role, ...patch } of assignments) {
    if (!roster.has(role) || seen.has(role)) return;
    seen.add(role);
    roles[role] = { ...roles[role], ...patch };
  }
  const reasons = [
    message.replace(/\p{Cc}/gu, " "),
    "Fallbacks in listed order; failed work escalates light → standard → strong. Escalation keeps the same effort; repeated models may provide no upgrade.",
  ];
  const lookup = new Map(models.map((m) => [key(m), adapter.supported(m)]));
  for (const tier of tiers) {
    const ids = chainFor(tier);
    if (!ids.length || ids.some((id) => !lookup.has(id))) return;
  }
  function selected(name: string, risk = false) {
    const role = roster.get(name)!;
    try {
      const pick = explain(
        name,
        role.needs,
        { capability, effort: levels, roles: risk ? {} : roles },
        models,
        current ?? "",
        Buffer.byteLength(role.prompt) + contextBytes(name),
        0,
        adapter,
      );
      return `${name}: ${pick.tier} (${pick.model}) at ${pick.thinking}`;
    } catch (error) {
      return `${name}: unavailable — ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  for (const { name, needs } of roster.values()) {
    const route = { ...needs, ...roles[name] };
    const thinking = levels[route.effort] ?? route.effort;
    for (const tier of tiers.slice(tiers.indexOf(route.capability))) {
      if (chainFor(tier).some((id) => !lookup.get(id)?.includes(thinking)))
        return;
    }
    reasons.push(selected(name));
  }
  // Risk checks use the role's native needs, bypassing personal overrides.
  for (const name of ["reviewer", "verifier"]) {
    const needs = roster.get(name)?.needs;
    if (!needs) return;
    const chain = chainFor(needs.capability);
    const thinking = levels[needs.effort] ?? needs.effort;
    if (chain.some((id) => !lookup.get(id)?.includes(thinking))) return;
    reasons.push(`Risk ${selected(name, true)}; ignores role overrides.`);
  }
  return {
    ...(Object.keys(capability).length ? { capability } : {}),
    ...(Object.keys(levels).length ? { effort: levels } : {}),
    roles: Object.keys(roles).length ? roles : undefined,
    reasons,
  };
}
