import { Type as T } from "typebox";
import { Value } from "typebox/value";
import { loadRoles } from "./runtime.ts";
import { key, type CatalogModel } from "./setup.ts";
import { supportedThinkingLevels } from "./thinking.ts";
import type { Mapping } from "./models.ts";

const closed = { additionalProperties: false };
const chain = T.Array(T.String(), {
  minItems: 1,
  maxItems: 3,
  uniqueItems: true,
});
const effort = T.Union([
  T.Literal("low"),
  T.Literal("medium"),
  T.Literal("high"),
]);
const level = T.Union([
  effort,
  T.Literal("minimal"),
  T.Literal("xhigh"),
  T.Literal("max"),
]);
export const proposalSchema = T.Object(
  {
    message: T.String({ minLength: 1, maxLength: 2000 }),
    light: chain,
    standard: chain,
    strong: chain,
    low: level,
    medium: level,
    high: level,
    assignments: T.Array(
      T.Object(
        {
          role: T.String(),
          capability: T.Union([
            T.Literal("light"),
            T.Literal("standard"),
            T.Literal("strong"),
          ]),
          effort,
        },
        closed,
      ),
      { maxItems: 8 },
    ),
  },
  closed,
);
export function validateProposal(
  value: unknown,
  models: CatalogModel[],
  existing: Mapping,
) {
  if (!Value.Check(proposalSchema, value)) return;
  const { light, standard, strong, low, medium, high, assignments, message } =
    value;
  const capability = { light, standard, strong },
    levels = { low, medium, high };
  const roster = loadRoles();
  const roles = { ...existing.roles };
  const seen = new Set<string>();
  for (const { role, capability, effort } of assignments) {
    if (!roster.has(role) || seen.has(role)) return;
    seen.add(role);
    roles[role] = { capability, effort };
  }
  const reasons = [
    message.replace(/\p{Cc}/gu, " "),
    "Fallbacks in listed order; failed work escalates light → standard → strong. Escalation keeps the same effort; repeated models may provide no upgrade.",
  ];
  const lookup = new Map(
    models.map((m) => [key(m), supportedThinkingLevels(m)]),
  );
  for (const ids of Object.values(capability))
    if (ids.some((id) => !lookup.has(id))) return;
  for (const { name, needs } of roster.values()) {
    const route = { ...needs, ...roles[name] };
    const thinking = levels[route.effort];
    const tiers = ["light", "standard", "strong"] as const;
    for (const tier of tiers.slice(tiers.indexOf(route.capability))) {
      if (capability[tier].some((id) => !lookup.get(id)?.includes(thinking)))
        return;
    }
    reasons.push(
      `${name}: ${route.capability} (${capability[route.capability][0]}) at ${thinking}`,
    );
  }
  // Risk checks use the role's native needs, bypassing personal overrides.
  for (const name of ["reviewer", "verifier"]) {
    const needs = roster.get(name)?.needs;
    if (!needs) return;
    const chain = capability[needs.capability];
    const thinking = levels[needs.effort];
    if (chain.some((id) => !lookup.get(id)?.includes(thinking))) return;
    reasons.push(
      `Risk ${name}: ${needs.capability} (${chain[0]}) at ${thinking}; ignores role overrides.`,
    );
  }
  return {
    capability,
    effort: levels,
    ...(Object.keys(roles).length ? { roles } : {}),
    reasons,
  };
}
