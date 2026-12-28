import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { triage } from "../src/triage.ts";

const classifier = "gateway/team/decision";
const brief = {
  brief: {
    objective: "Fix export",
    boundary: "CSV only",
    result: "One header",
  },
};
const summary = { summary: "Should exports include tax?" };
const minor = { ...summary, condition: "Does the message explain why?" };
const uncertain = {
  incomplete: false,
  risk: false,
  human: false,
  minorPass: false,
  cost: 0,
  tokens: 0,
};

type Request = Parameters<ExtensionContext["modelRegistry"]["classify"]>[1];
function context(classify: (request: Request) => unknown) {
  const model = {};
  return {
    modelRegistry: {
      findOfType: (type: string, provider: string, id: string) =>
        type === "classifier" &&
        provider === "gateway" &&
        id === "team/decision"
          ? model
          : undefined,
      classify: async (selected: unknown, request: Request) =>
        selected === model && classify(request),
    },
  } as unknown as ExtensionContext;
}

const measured = { cost: 0.002, tokens: 81 };

function answer(probabilities: Record<string, number>) {
  return {
    stopReason: "stop",
    usage: { cost: { total: measured.cost }, totalTokens: measured.tokens },
    answers: Object.fromEntries(
      Object.entries(probabilities).map(([key, probability]) => [
        key,
        { type: "bool", probability },
      ]),
    ),
  };
}

test("batches the three brief checks and four independent risk flags and counts usage once", async () => {
  const requests: Request[] = [];
  const ctx = context((request) => {
    requests.push(request);
    return answer({ objective: 1, boundary: 0.3, result: 0.9, money: 0.7 });
  });
  assert.deepEqual(await triage(ctx, classifier, brief), {
    ...uncertain,
    incomplete: true,
    risk: true,
    cost: 0.002,
    tokens: 81,
  });
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].state, brief);
  assert.deepEqual(Object.keys(requests[0].questions).sort(), [
    "boundary",
    "money",
    "objective",
    "publicInterface",
    "result",
    "security",
    "storedData",
  ]);
  for (const question of Object.values(requests[0].questions))
    assert.equal(question.type, "bool");
});

test("retains a successful classifier judgment and tokens when cost is missing", async () => {
  const ctx = context(() => ({
    ...answer({ human: 1, money: 1 }),
    usage: { totalTokens: 81 },
  }));
  const expected = { ...uncertain, tokens: 81, usageIncomplete: true };
  assert.deepEqual(
    [
      await triage(ctx, classifier, summary),
      await triage(ctx, classifier, brief),
    ],
    [
      { ...expected, human: true },
      { ...expected, risk: true },
    ],
  );
});

test("uncertain answers neither reject a brief nor assert a risk or pass", async () => {
  const ctx = context(() =>
    answer({ result: 0.31, security: 0.69, minorPass: 0.69, human: 0.5 }),
  );
  for (const state of [brief, summary, minor])
    assert.deepEqual(await triage(ctx, classifier, state), {
      ...uncertain,
      ...measured,
    });
});

test("only asks and acts on the applicable summary question", async () => {
  for (const [state, key] of [
    [minor, "minorPass"],
    [summary, "human"],
  ] as const) {
    const requests: Request[] = [];
    const ctx = context((request) => {
      requests.push(request);
      return answer({ human: 0.7, minorPass: 0.7, objective: 0, security: 1 });
    });
    assert.deepEqual(await triage(ctx, classifier, state), {
      ...uncertain,
      ...measured,
      [key]: true,
    });
    assert.deepEqual(
      requests.map((r) => Object.keys(r.questions)),
      [[key]],
    );
    assert.deepEqual(requests[0].state, state);
  }
});

test("unavailable classifiers, failed calls and invalid answers cannot grant a pass", async () => {
  const ctx = context(() => answer({ minorPass: 1 }));
  for (const name of [undefined, "invalid", "missing/model"]) {
    assert.partialDeepStrictEqual(await triage(ctx, name, minor), uncertain);
  }
  for (const [classify, usage] of [
    [
      () => {
        throw new Error("offline");
      },
      {},
    ],
    [() => ({ ...answer({ minorPass: 1 }), stopReason: "error" }), measured],
    [() => answer({ minorPass: 2 }), measured],
    [
      () => ({
        stopReason: "stop",
        answers: { minorPass: { type: "score", score: 1 } },
      }),
      {},
    ],
  ] as const)
    assert.partialDeepStrictEqual(
      await triage(context(classify), classifier, minor),
      { ...uncertain, ...usage },
    );
});
