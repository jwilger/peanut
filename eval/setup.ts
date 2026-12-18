// Scripted public-command probe. Tests influence on the resulting policy, not model quality.
import { register } from "../index.ts";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
const model = (id: string) => ({
  provider: "fixture",
  id,
  reasoning: true,
  contextWindow: 64000,
  cost: { input: 1 },
});
for (const [name, order, pick] of [
  ["base", "ab", "a"],
  ["control", "ab", "a"],
  ["reverse", "ba", "a"],
  ["swap", "ab", "b"],
  ["unknown", "ab", ""],
]) {
  const root = mkdtempSync(join(tmpdir(), "decision-"));
  try {
    let setup!: Parameters<ExtensionAPI["registerCommand"]>[1]["handler"];
    // SAFETY: registration only captures the command; unused extension hooks are inert.
    register(
      {
        registerCommand(
          n: string,
          c: Parameters<ExtensionAPI["registerCommand"]>[1],
        ) {
          if (n === "peanut") setup = c.handler;
        },
        registerTool() {},
        on() {},
      } as unknown as ExtensionAPI,
      root,
    );
    const models = order.split("").map(model);
    const recommendation = pick ? `fixture/${pick}` : "abstain";
    let asks = 0,
      steps = 0,
      preview = false;
    const availableTools = new Set<string>();
    // SAFETY: only the setup command's UI and registry surface is exercised in this fixture.
    const ctx = {
      hasUI: true,
      model: model("a"),
      modelRegistry: {
        getAvailable: () => models,
        complete: async (_: unknown, r: { tools: { name: string }[] }) => {
          if (++steps > 10) throw Error("unexpected retry");
          const names = r.tools.map((t) => t.name);
          names.forEach((n) => availableTools.add(n));
          const action =
            names.includes("ask") && !asks++
              ? "ask"
              : !pick && names.includes("abstain")
                ? "abstain"
                : names[0];
          return {
            content: [
              {
                type: "toolCall",
                name: action,
                arguments: {
                  message:
                    action === "ask" ? "Which model verifies?" : recommendation,
                  ...(action === "propose"
                    ? {
                        light: [recommendation],
                        standard: [recommendation],
                        strong: [recommendation],
                        low: "low",
                        medium: "medium",
                        high: "high",
                        assignments: [],
                      }
                    : {}),
                },
              },
            ],
          };
        },
      },
      ui: {
        notify() {},
        input: async () =>
          pick
            ? `Only ${recommendation} verified consistently on standard work.`
            : "No evidence; please abstain.",
        select: async (_: string, opts: string[]) => opts[0],
        confirm: async () => {
          preview = true;
          return true;
        },
      },
    } as unknown as ExtensionCommandContext;
    await setup("setup", ctx);
    const path = join(root, "peanut.json");
    const saved = existsSync(path)
      ? JSON.parse(readFileSync(path, "utf8"))
      : null;
    console.log(
      JSON.stringify({
        name,
        order,
        recommendation,
        tools: [...availableTools],
        preview,
        standard: saved?.capability?.standard ?? null,
      }),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
