// Read-only pi command. Never serialize a registry model, auth object, endpoint, or headers.
import assert from "node:assert/strict";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { clampThinking, supportedThinkingLevels } from "../../src/thinking.ts";

export default function inventory(pi: ExtensionAPI) {
  pi.registerCommand("peanut-inventory", {
    description: "Inventory pi effort cells without inference",
    handler: async (_, ctx) => {
      const registry = ctx.modelRegistry;
      const levels = [
        "off",
        "minimal",
        "low",
        "medium",
        "high",
        "xhigh",
        "max",
      ] as const;
      const seen = new Set<string>();
      const rows = registry
        .getAvailable()
        .map((m) => {
          const route = `${m.provider}/${m.id}`;
          assert(!seen.has(route), "Duplicate provider/model");
          seen.add(route);
          const effective = supportedThinkingLevels(m);
          const resolved = levels.map((level) => clampThinking(m, level));
          assert(
            effective.length &&
              effective.every((level) => clampThinking(m, level) === level),
          );
          assert(resolved.every((level) => effective.includes(level)));
          const mapping = effective.map(
            (level) => m.thinkingLevelMap?.[level] ?? null,
          );
          assert(mapping.every((v) => v === null || typeof v === "string"));
          return {
            route,
            oauth: registry.isUsingOAuth(m),
            context: m.contextWindow,
            effective,
            resolved,
            mapping,
          };
        })
        .sort((a, b) => (a.route < b.route ? -1 : a.route > b.route ? 1 : 0));
      assert(rows.length);
      process.stdout.write(JSON.stringify({ levels, rows }) + "\n");
    },
  });
}
