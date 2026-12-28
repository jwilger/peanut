import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { BoolQuestion, ClassifierPort } from "peanut-core/host";
import {
  runTriage,
  type Judgment,
  type TriageObserve,
} from "peanut-core/triage";

export type { Judgment };

type Request = Parameters<ExtensionContext["modelRegistry"]["classify"]>[1];

// Resolves the configured classifier without calling it, so callers can tell
// an unavailable classifier from one that actually ran.
export function classifierModel(
  ctx: ExtensionContext,
  classifier: string | undefined,
) {
  if (!classifier) return undefined;
  const slash = classifier.indexOf("/");
  if (slash < 1 || slash === classifier.length - 1) return undefined;
  return ctx.modelRegistry.findOfType(
    "classifier",
    classifier.slice(0, slash),
    classifier.slice(slash + 1),
  );
}

export function piClassifierPort(ctx: ExtensionContext): ClassifierPort {
  return {
    has: (classifier) => Boolean(classifierModel(ctx, classifier)),
    async classify(
      classifier: string,
      state: Record<string, unknown>,
      questions: Record<string, BoolQuestion>,
      signal?: AbortSignal,
    ) {
      const model = classifierModel(ctx, classifier);
      if (!model) throw new Error(`Unavailable classifier: ${classifier}`);
      const result = await ctx.modelRegistry.classify(
        model,
        {
          state: state as Request["state"],
          questions: questions as Request["questions"],
        },
        { signal: signal ?? ctx.signal },
      );
      return {
        stopReason: result.stopReason,
        answers: result.answers as Record<
          string,
          { type?: string; probability?: number } | undefined
        >,
        usage: result.usage,
      };
    },
  };
}

export function triage(
  ctx: ExtensionContext,
  classifier: string | undefined,
  state: Record<string, unknown>,
  observe?: TriageObserve,
): Promise<Judgment> {
  return runTriage(
    piClassifierPort(ctx),
    classifier,
    state,
    ctx.signal,
    observe,
  );
}
