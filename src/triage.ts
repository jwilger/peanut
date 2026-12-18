import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

type Request = Parameters<ExtensionContext["modelRegistry"]["classify"]>[1];

function question(instructions: string, yes: string, no: string) {
  return {
    type: "bool" as const,
    instructions,
    criteria: { true: yes, false: no },
  };
}

const briefChecks = {
  objective: question(
    "Does `brief.objective` state a goal?",
    "Identifiable goal",
    "Missing or vague goal",
  ),
  boundary: question(
    "Does `brief.boundary` define the scope?",
    "Explicit scope or limits",
    "No clear limits",
  ),
  result: question(
    "Does `brief.result` specify the expected result?",
    "Concrete outcome",
    "No clear outcome",
  ),
};
const risks = {
  security: question(
    "Does `brief` touch security?",
    "Affects access, secrets or protection",
    "No security impact",
  ),
  storedData: question(
    "Does `brief` touch stored data?",
    "Involves persistent data or schemas",
    "No persistent data involved",
  ),
  publicInterface: question(
    "Does `brief` touch a public interface?",
    "Affects an external contract or API",
    "Internal only",
  ),
  money: question(
    "Does `brief` involve money?",
    "Affects financial amounts or transactions",
    "No financial impact",
  ),
};
const minorPass = question(
  "Does `summary` satisfy `condition`?",
  "Clear evidence it does",
  "Missing or contrary evidence",
);
const human = question(
  "Does `summary` contain an unresolved business decision?",
  "A business choice remains open",
  "Settled or purely technical matters",
);

export async function triage(
  ctx: ExtensionContext,
  classifier: string | undefined,
  state: Record<string, unknown>,
) {
  const uncertain = {
    incomplete: false,
    risk: false,
    human: false,
    minorPass: false,
    cost: 0,
    tokens: 0,
  };
  if (!classifier) return uncertain;
  const slash = classifier.indexOf("/");
  if (slash < 1 || slash === classifier.length - 1) return uncertain;

  const questions: Request["questions"] =
    "brief" in state
      ? { ...briefChecks, ...risks }
      : "condition" in state
        ? { minorPass }
        : { human };
  try {
    const model = ctx.modelRegistry.findOfType(
      "classifier",
      classifier.slice(0, slash),
      classifier.slice(slash + 1),
    );
    if (!model) return uncertain;
    const result = await ctx.modelRegistry.classify(
      model,
      {
        state: state as Request["state"],
        questions,
      },
      { signal: ctx.signal },
    );
    const usage = {
      cost: result.usage?.cost.total ?? 0,
      tokens: result.usage?.totalTokens ?? 0,
    };
    if (result.stopReason !== "stop") return { ...uncertain, ...usage };

    function probability(key: string) {
      const answer = questions[key] && result.answers[key];
      if (answer?.type !== "bool" || typeof answer.probability !== "number")
        return 0.5;
      return answer.probability >= 0 && answer.probability <= 1
        ? answer.probability
        : 0.5;
    }
    return {
      incomplete: Object.keys(briefChecks).some(
        (key) => probability(key) <= 0.3,
      ),
      risk: Object.keys(risks).some((key) => probability(key) >= 0.7),
      human: probability("human") >= 0.7,
      minorPass: probability("minorPass") >= 0.7,
      ...usage,
    };
  } catch {
    return uncertain;
  }
}
