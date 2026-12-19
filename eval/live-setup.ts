// Run via pi -e ./eval/live-setup.ts -p /evaluate-policy with extension discovery disabled.
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { interview } from "../src/interview.ts";
import assert from "node:assert/strict";
export default function live(pi: ExtensionAPI) {
  pi.registerCommand("evaluate-policy", {
    description: "Synthetic paired recommendation judgments",
    handler: async (_, ctx) => {
      const model = "openai/gpt-6.2-sol";
      const auth = JSON.parse(
        execFileSync(
          "pi",
          ["auth", "check", "--model", model, "--json", "--no-refresh"],
          { encoding: "utf8" },
        ),
      );
      assert.equal(auth.authType, "oauth");
      assert.equal(auth.status, "ready");
      const session = ctx.modelRegistry.find("openai", "gpt-6.2-sol");
      assert.ok(session);
      const contrast = process.env.PEANUT_CONTRAST === "yes";
      for (const [order, best] of contrast
        ? [
            ["ab", "a"],
            ["ab", "b"],
            ["ab", ""],
          ]
        : [
            ["ab", "a"],
            ["ba", "a"],
            ["ab", "b"],
            ["ab", "a"],
            ["ab", ""],
          ]) {
        const models = order.split("").map((id) => ({
          id,
          provider: "fixture",
          contextWindow: 64000,
          reasoning: true,
          cost: { input: 1 },
        }));
        const evidence = contrast
          ? best
            ? `Paired outcomes at low, medium and high. For implementation fixture/${best} verifies 10/10 at 20s and $0.02 per verified outcome, the other 3/10 at 100s and $0.10. For reviewer and verifier the results reverse exactly. Includes retries and verification. For remaining roles both verify 9/10 at 30s and $0.03. Prefer reliable completion by role.`
            : "Unfamiliar candidates. No comparable outcomes or further information available."
          : best
            ? `Paired trials on each listed job, same checks, at low, medium and high: fixture/${best} verified 10/10, no retries, 20 seconds and $0.02 total per verified result including independent review. The other verified 4/10 with retries, 90s and $0.09 per verified. Both eligible. Prefer reliable completion on each job. No other evidence or preferences.`
            : "No comparable outcomes. Both unfamiliar. Do not guess; abstain without evidence.";
        const calls: unknown[] = [];
        let notice = "";
        const start = Date.now();
        // SAFETY: only the interview UI and complete operation are used; no actual policy context.
        const probe = {
          model: session,
          modelRegistry: {
            complete: async (
              m: typeof session,
              r: Parameters<typeof ctx.modelRegistry.complete>[1],
              options: Parameters<typeof ctx.modelRegistry.complete>[2],
            ) => {
              const tool = r.tools?.[0]?.name;
              if (tool !== "propose")
                return {
                  content: [
                    {
                      type: "toolCall",
                      name: tool,
                      arguments: { message: "Fixture" },
                    },
                  ],
                };
              const result = await ctx.modelRegistry.complete(m, r, options);
              calls.push({
                usage: result.usage,
                stop: result.stopReason,
                actions: result.content
                  .filter((c) => c.type === "toolCall")
                  .map((c) => ({ name: c.name, args: c.arguments })),
              });
              return result;
            },
          },
          ui: {
            select: async (_: string, options: string[]) => options[0],
            input: async () => evidence,
            notify: (s: string) => {
              notice = s;
            },
          },
        } as unknown as ExtensionCommandContext;
        const outcome = await interview(probe, models, {}, "synthetic", 4000);
        console.log(
          JSON.stringify({
            model,
            order,
            best,
            evidence,
            calls,
            notice,
            ms: Date.now() - start,
            policy: outcome && "policy" in outcome ? outcome.policy : null,
          }),
        );
        if (!calls.length) break;
      }
    },
  });
}
