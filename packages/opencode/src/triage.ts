import type { Plugin } from "@opencode/plugin";
import type { BoolQuestion, ClassifierPort } from "peanut-core/host";
import type { OpenCodeModel } from "./thinking.ts";

function findDecisionModel(
  models: readonly OpenCodeModel[],
  classifier: string | undefined,
) {
  if (!classifier) return undefined;
  const slash = classifier.indexOf("/");
  if (slash < 1 || slash === classifier.length - 1) return undefined;
  const providerID = classifier.slice(0, slash);
  const id = classifier.slice(slash + 1);
  return models.find(
    (m) =>
      m.enabled &&
      m.type === "decision" &&
      m.providerID === providerID &&
      m.id === id,
  );
}

export function opencodeClassifierPort(
  ctx: Plugin.Context,
  models: readonly OpenCodeModel[],
): ClassifierPort {
  return {
    has: (classifier) => Boolean(findDecisionModel(models, classifier)),
    async classify(
      classifier: string,
      state: Record<string, unknown>,
      questions: Record<string, BoolQuestion>,
      signal?: AbortSignal,
    ) {
      const model = findDecisionModel(models, classifier);
      if (!model) throw new Error(`Unavailable decision model: ${classifier}`);
      const entries = Object.entries(questions);
      const result = await ctx.experimental.generate.decisions(
        {
          model: { providerID: model.providerID, id: model.id },
          input: [{ type: "json", value: JSON.parse(JSON.stringify(state)) }],
          questions: entries.map(([name, q]) => ({
            type: "predicate" as const,
            name,
            instructions: q.instructions,
            criteria: q.criteria,
          })),
        },
        signal ? { signal } : undefined,
      );
      const answers: Record<
        string,
        { type?: string; probability?: number } | undefined
      > = {};
      let failed = false;
      for (const answer of result.answers) {
        if (answer.type === "predicate") {
          answers[answer.name] = {
            type: "bool",
            probability: answer.probability,
          };
        } else if (answer.type === "error") {
          failed = true;
        }
      }
      const inputTokens = result.tokens?.input;
      const outputTokens = result.tokens?.output;
      const totalTokens =
        typeof inputTokens === "number" || typeof outputTokens === "number"
          ? (inputTokens ?? 0) + (outputTokens ?? 0)
          : undefined;
      return {
        stopReason: failed && !Object.keys(answers).length ? "error" : "stop",
        answers,
        usage: {
          input: inputTokens,
          output: outputTokens,
          totalTokens,
          cost:
            typeof result.cost === "number"
              ? { total: result.cost }
              : undefined,
        },
      };
    },
  };
}
