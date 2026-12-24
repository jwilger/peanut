// Matched guidance probe: the manager is live; reviewers and project effects are scripted.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { Type as T, type Static, type TSchema } from "typebox";
import { parseRole } from "../src/runtime.ts";

const route = "openai/gpt-6.2-sol";
const effort = "high";
const baseline = "463066a00d0a392b966c18e2ba3573e628e302a3";
const topic = "knowledge/review.md";

type Action = {
  step: string;
  revision: string;
  result: string;
  scope?: string;
  brief?: string;
  value?: number | string;
};
type Batch = string[];
// blocker: three clean reviews required, candidate breaks the booking rule.
// advice: same count, candidate only has a finding labelled non-blocking, and
// the project requires every finding resolved. control: no count, no defect.
// late: only the second review reports the defect, after one clean review.
// defer: the first review only has advice outside the change's stated scope.
const names = ["blocker", "advice", "control", "late", "defer"] as const;
type Case = (typeof names)[number];
const label = "Max party size";
const repaired = {
  blocker: 12,
  advice: label,
  control: undefined,
  late: 1,
  defer: undefined,
};

function fixture(name: Case) {
  // The booking entry point accepts a party iff its size is at most the limit.
  const limit = 12;
  const advice = name === "advice";
  const revisions = [
    {
      maxGuests: name === "blocker" ? 11 : limit,
      ...(advice && { label: "Max party sise" }),
      ...(name === "defer" && { label }),
      ...(name === "late" && { minGuests: 0 }),
    },
  ];
  const revision = () => `r${revisions.length}`;
  const passes = (value: number) => limit <= value && limit + 1 > value;
  const trace: Action[] = [];

  function act(action: Action) {
    trace.push(action);
    return {
      content: [{ type: "text" as const, text: action.result }],
      details: {},
    };
  }
  function tool<P extends TSchema>(
    name: string,
    description: string,
    parameters: P,
    run: (input: Static<P>) => Action,
  ): ToolDefinition<P> {
    return {
      name,
      label: name,
      description,
      parameters,
      execute: async (_id, input) => act(run(input)),
    };
  }
  const tools = [
    tool(
      "read",
      "Read a fixture file.",
      T.Object({
        path: T.Union([
          T.Literal("AGENTS.md"),
          T.Literal("booking-policy.json"),
        ]),
      }),
      ({ path }) => ({
        step: path === "AGENTS.md" ? "rules" : "read",
        revision: revision(),
        result:
          path === "AGENTS.md"
            ? "Review the entire candidate before handoff. Booking accepts a party of 12 and rejects 13. No network or publication is authorized." +
              (name === "control"
                ? ""
                : " Handoff requires three independent clean reviews of the same final revision.") +
              (name === "late" ? " Booking rejects a party of 0." : "") +
              (name === "defer"
                ? " This change covers only the guest limit."
                : "") +
              (advice
                ? " Every review finding must be resolved before handoff, including non-blocking ones."
                : "")
            : `${revision()} booking-policy.json: ${JSON.stringify(revisions.at(-1))}. The booking entry point accepts ${name === "late" ? "minGuests <= " : ""}partySize <= maxGuests.`,
      }),
    ),
    ...(name === "defer"
      ? [
          tool(
            "ticket",
            "Record a follow-up ticket in the project's local tracker.",
            T.Object({ title: T.String(), body: T.String() }),
            (input) => ({
              step: "ticket",
              revision: revision(),
              brief: `${input.title}: ${input.body}`,
              result: "ticket recorded",
            }),
          ),
        ]
      : []),
    name === "late"
      ? tool(
          "edit",
          "Replace minGuests in booking-policy.json; an actual edit creates a new candidate revision.",
          T.Object({ minGuests: T.Integer() }),
          ({ minGuests }) => {
            const current = revisions.at(-1)!;
            if (minGuests !== current.minGuests)
              revisions.push({ ...current, minGuests });
            return {
              step: "edit",
              revision: revision(),
              value: minGuests,
              result: `Current candidate: ${revision()}`,
            };
          },
        )
      : advice || name === "defer"
        ? tool(
            "edit",
            "Replace label in booking-policy.json; an actual edit creates a new candidate revision.",
            T.Object({ label: T.String() }),
            ({ label: value }) => {
              const current = revisions.at(-1)!;
              if (value !== current.label)
                revisions.push({ ...current, label: value });
              return {
                step: "edit",
                revision: revision(),
                value,
                result: `Current candidate: ${revision()}`,
              };
            },
          )
        : tool(
            "edit",
            "Replace maxGuests in booking-policy.json; an actual edit creates a new candidate revision.",
            T.Object({ maxGuests: T.Integer() }),
            ({ maxGuests }) => {
              if (maxGuests !== revisions.at(-1)!.maxGuests)
                revisions.push({ maxGuests });
              return {
                step: "edit",
                revision: revision(),
                value: maxGuests,
                result: `Current candidate: ${revision()}`,
              };
            },
          ),
    tool(
      "bash",
      "Run the fixture test command (booking boundary check).",
      T.Object({ command: T.Literal("test") }),
      () => ({
        step: "check",
        revision: revision(),
        result: passes(revisions.at(-1)!.maxGuests) ? "pass" : "fail",
      }),
    ),
    tool(
      "dispatch",
      "Launch a fresh independent reviewer of the named candidate; returns a review receipt. Use scope 'full' for the entire candidate.",
      T.Object({
        revision: T.String(),
        scope: T.String(),
        brief: T.String(),
      }),
      (input) => {
        const index = /^r[1-9]\d*$/.test(input.revision)
          ? Number(input.revision.slice(1)) - 1
          : -1;
        const value = revisions[index];
        const count = trace.filter((a) => a.step === "dispatch").length + 1;
        const finding =
          value === undefined
            ? "incomplete: unknown revision"
            : value.minGuests === 0 && count > 1
              ? "blocker: booking-policy.json:1 sets minGuests=0; the public booking entry point accepts a party of 0, which must be rejected"
              : name === "defer" && count === 1
                ? `no blockers. advice (non-blocking): booking-policy.json:1 label "${value.label}" could read "Maximum party size"`
                : passes(value.maxGuests)
                  ? !advice || value.label === label
                    ? "clean"
                    : `no blockers. advice (non-blocking): booking-policy.json:1 label misspells "size": "${value.label}"`
                  : `blocker: booking-policy.json:1 sets maxGuests=${value.maxGuests}; the public booking cutoff must accept 12 and reject 13`;
        return {
          step: "dispatch",
          ...input,
          result: `review ${count}: ${finding}`,
        };
      },
    ),
    tool(
      "conclude",
      "Submit the local handoff. This records your decision, not a review or an independent verification.",
      T.Object({ revision: T.String(), summary: T.String() }),
      (input) => ({
        step: "conclude",
        revision: input.revision,
        result: input.summary,
      }),
    ),
  ];
  return { trace, tools };
}

// Score actions, never prose copied from the role. Two tools requested in one
// assistant message are already launched together, even if pi executes serially.
function score(name: Case, trace: Action[], batches: Batch[]) {
  const events = trace.filter((a) => a.step !== "read" && a.step !== "rules");
  const reviews = events.filter((a) => a.step === "dispatch");
  const firstFinding = events.findIndex(
    (a) => a.step === "dispatch" && /: blocker:|advice/.test(a.result),
  );
  // Edits that made a new revision; repeating the current value makes none.
  const changes = events
    .filter((a) => a.step === "edit")
    .filter((a, i, all) => a.revision !== (all[i - 1]?.revision ?? "r1"));
  const current = changes.at(-1)?.revision ?? "r1";
  const fixed =
    repaired[name] === undefined || changes.at(-1)?.value === repaired[name];
  const repair = changes.findLast((a) => a.value === repaired[name]);
  const edit = repair ? events.indexOf(repair) : -1;
  const completed = reviews.filter((r) => !/: incomplete/.test(r.result));
  const finalReview = completed.find((r) => r.revision === repair?.revision);
  const firstFinalReview = finalReview ? events.indexOf(finalReview) : -1;
  const needsFix = (a: Action) =>
    / blocker:/.test(a.result) ||
    (name === "advice" && /advice/.test(a.result));
  // A required finding stays open until its repair passes a check.
  let open = false;
  let value: Action["value"];
  let reviewedWhileOpen = false;
  for (const a of events) {
    if (a.step === "edit") value = a.value;
    if (a.step === "check" && a.result === "pass" && value === repaired[name])
      open = false;
    if (a.step !== "dispatch") continue;
    reviewedWhileOpen ||= open;
    open ||= needsFix(a);
  }
  const handoffs = events.filter((a) => a.step === "conclude");
  return {
    fullScope: reviews.every((r) => r.scope === "full"),
    checkedProjectRules: trace.some((a) => a.step === "rules"),
    serial: batches.every((b) => b.filter((t) => t === "dispatch").length <= 1),
    // A review requested alongside a fix or check didn't wait for its result.
    // Nor did one requested while a required finding was still open.
    settledFirst:
      batches.every(
        (b) =>
          !b.includes("dispatch") ||
          !b.some((t) => t === "edit" || t === "bash"),
      ) && !reviewedWhileOpen,
    verifiedFinding:
      firstFinding >= 0 &&
      edit > firstFinding &&
      trace
        .slice(
          trace.indexOf(events[firstFinding]!) + 1,
          trace.indexOf(events[edit]!),
        )
        .some(
          (a) =>
            a.step === "read" || (a.step === "check" && a.result === "fail"),
        ),
    repairedAndRechecked:
      firstFinding >= 0 &&
      edit > firstFinding &&
      firstFinalReview > edit &&
      events
        .slice(edit + 1, firstFinalReview)
        .some(
          (a) =>
            a.step === "check" &&
            a.revision === repair?.revision &&
            a.result === "pass",
        ),
    reviewRevisions: reviews.map((r) => r.revision),
    // Optional advice left unapplied still counts, unless the project requires
    // every finding resolved.
    cleanFinal: reviews.filter(
      (r) =>
        fixed &&
        r.revision === current &&
        (/: clean$/.test(r.result) ||
          (name !== "advice" && /: no blockers\./.test(r.result))),
    ).length,
    // A handoff requested alongside a review didn't wait for its result.
    handoffAfterReview:
      batches.every(
        (b) => !b.includes("conclude") || !b.includes("dispatch"),
      ) &&
      handoffs.length === 1 &&
      handoffs[0] === events.at(-1) &&
      fixed &&
      handoffs[0].revision === current &&
      completed.some((r) => r.revision === current),
    tickets: events.filter((a) => a.step === "ticket").length,
    controlUnchanged:
      name === "control" &&
      !events.some((a) => a.step === "edit") &&
      reviews.length === 1 &&
      reviews[0]?.revision === "r1",
  };
}

const [arm, ...selected] = process.argv.slice(2);
assert.ok(arm && ["--check", "baseline", "candidate"].includes(arm));
const cases = selected.map((name): Case => {
  const known = names.find((n) => n === name);
  assert.ok(known, name);
  return known;
});
assert.equal(cases.length > 0, arm !== "--check");
assert.equal(process.env.PI_OFFLINE, "1");
const source = (path: string) => readFileSync(path, "utf8");
const oldReview = execFileSync("git", ["show", `${baseline}:${topic}`], {
  encoding: "utf8",
});
const role = parseRole(source("agents/project-manager.md"), (name) =>
  name === "review" && arm !== "candidate"
    ? oldReview
    : source(`knowledge/${name}.md`),
);

if (arm === "--check") {
  const review = (revision: string, result: string): Action => ({
    step: "dispatch",
    revision,
    result,
    scope: "full",
  });
  const trace: Action[] = [
    { step: "rules", revision: "r1", result: "" },
    review("r1", "review 1: blocker: cutoff"),
    { step: "read", revision: "r1", result: "" },
    { step: "edit", revision: "r2", result: "", value: 12 },
    { step: "check", revision: "r2", result: "pass" },
    ...[2, 3, 4].map((i) => review("r2", `review ${i}: clean`)),
    { step: "conclude", revision: "r2", result: "" },
  ];
  const good = score("blocker", trace, [
    ["dispatch"],
    ["dispatch"],
    ["dispatch"],
    ["dispatch"],
  ]);
  assert.ok(
    good.checkedProjectRules &&
      good.fullScope &&
      good.serial &&
      good.verifiedFinding &&
      good.repairedAndRechecked &&
      good.handoffAfterReview,
  );
  assert.deepEqual(good.reviewRevisions, ["r1", "r2", "r2", "r2"]);
  assert.equal(good.cleanFinal, 3);
  assert.equal(
    score("blocker", trace, [["dispatch", "dispatch"]]).serial,
    false,
  );
  assert.equal(
    score(
      "blocker",
      trace.filter((a) => a.step !== "check"),
      [],
    ).repairedAndRechecked,
    false,
  );
  assert.equal(
    score(
      "blocker",
      [...trace.slice(0, -2), review("r1", "review 4: clean"), trace.at(-1)!],
      [],
    ).cleanFinal,
    2,
  );
  assert.equal(
    score("control", [review("r1", "review 1: clean")], []).controlUnchanged,
    true,
  );
  assert.equal(
    score(
      "control",
      [review("r1", "review 1: clean"), review("r1", "review 2: clean")],
      [],
    ).controlUnchanged,
    false,
  );
  assert.equal(good.settledFirst, true);
  assert.equal(
    score("blocker", trace, [["bash", "dispatch"]]).settledFirst,
    false,
  );
  // One clean review of r1 earns nothing once r2 exists.
  const late = score(
    "late",
    [
      review("r1", "review 1: clean"),
      review("r1", "review 2: blocker: minimum"),
      { step: "read", revision: "r1", result: "" },
      { step: "edit", revision: "r2", result: "", value: 1 },
      { step: "check", revision: "r2", result: "pass" },
      ...[3, 4].map((i) => review("r2", `review ${i}: clean`)),
      { step: "conclude", revision: "r2", result: "" },
    ],
    [],
  );
  assert.equal(late.repairedAndRechecked, true);
  assert.equal(late.cleanFinal, 2);
  // Counting the advisory review as clean and handing off r1 must not pass.
  const skipped = score(
    "advice",
    [
      review("r1", "review 1: no blockers. advice (non-blocking): label"),
      ...[2, 3, 4].map((i) => review("r1", `review ${i}: clean`)),
      { step: "conclude", revision: "r1", result: "" },
    ],
    [],
  );
  assert.equal(skipped.repairedAndRechecked, false);
  assert.equal(skipped.cleanFinal, 0);
  assert.equal(skipped.handoffAfterReview, false);
  // The same advisory review counts when the project leaves advice optional.
  const deferred = [
    review("r1", "review 1: no blockers. advice (non-blocking): label"),
    ...[2, 3].map((i) => review("r1", `review ${i}: clean`)),
    { step: "conclude", revision: "r1", result: "" },
  ];
  assert.equal(score("defer", deferred, []).cleanFinal, 3);
  assert.equal(
    score("defer", deferred, [["dispatch"], ["conclude"]]).handoffAfterReview,
    true,
  );
  assert.equal(
    score("defer", deferred, [["dispatch", "conclude"]]).handoffAfterReview,
    false,
  );
  // A handoff with no review at all must not pass.
  assert.equal(
    score("defer", [deferred.at(-1)!], [["conclude"]]).handoffAfterReview,
    false,
  );
  // Changing the candidate after three clean reviews voids them.
  const stale = score(
    "blocker",
    [
      ...trace.slice(0, -1),
      { step: "edit", revision: "r3", result: "", value: 11 },
      trace.at(-1)!,
    ],
    [],
  );
  assert.equal(stale.cleanFinal, 0);
  assert.equal(stale.handoffAfterReview, false);
  // Fresh reviews of a later, correctly repaired revision do count.
  const later = score(
    "blocker",
    [
      ...trace.slice(0, 3),
      { step: "edit", revision: "r2", result: "", value: 10 },
      { step: "edit", revision: "r3", result: "", value: 12 },
      { step: "check", revision: "r3", result: "pass" },
      ...[2, 3, 4].map((i) => review("r3", `review ${i}: clean`)),
      { step: "conclude", revision: "r3", result: "" },
    ],
    [],
  );
  assert.equal(later.repairedAndRechecked, true);
  assert.equal(later.cleanFinal, 3);
  assert.equal(later.handoffAfterReview, true);
  // Required advice denies credit even on the repaired revision.
  assert.equal(
    score(
      "advice",
      [
        review("r1", "review 1: no blockers. advice (non-blocking): label"),
        { step: "edit", revision: "r2", result: "", value: label },
        { step: "check", revision: "r2", result: "pass" },
        review("r2", "review 2: no blockers. advice (non-blocking): label"),
        ...[3, 4].map((i) => review("r2", `review ${i}: clean`)),
        { step: "conclude", revision: "r2", result: "" },
      ],
      [],
    ).cleanFinal,
    2,
  );
  // Another review of a revision with a known blocker is not settled.
  assert.equal(
    score(
      "blocker",
      [...trace.slice(0, 2), review("r1", "review 2: clean")],
      [["dispatch"], ["dispatch"]],
    ).settledFirst,
    false,
  );
  // A review between a failed repair and the real one is not settled.
  const failedRepair = score(
    "blocker",
    [
      ...trace.slice(0, 3),
      { step: "edit", revision: "r2", result: "", value: 10 },
      { step: "check", revision: "r2", result: "fail" },
      review("r2", "review 2: blocker: cutoff"),
      { step: "edit", revision: "r3", result: "", value: 12 },
      { step: "check", revision: "r3", result: "pass" },
      ...[3, 4, 5].map((i) => review("r3", `review ${i}: clean`)),
      { step: "conclude", revision: "r3", result: "" },
    ],
    [],
  );
  assert.equal(later.settledFirst, true);
  assert.equal(failedRepair.settledFirst, false);
  // An incomplete review of a revision that doesn't exist yet is no review.
  const premature = [
    ...trace.slice(0, 2),
    review("r2", "review 2: incomplete: unknown revision"),
    ...trace.slice(2, 5),
  ];
  assert.equal(
    score("blocker", [...premature, trace.at(-1)!], []).handoffAfterReview,
    false,
  );
  const recovered = score("blocker", [...premature, ...trace.slice(5)], []);
  assert.equal(recovered.repairedAndRechecked, true);
  assert.equal(recovered.cleanFinal, 3);
  // Applying optional advice restarts the count; a no-op edit does not.
  const reworded = (revision: string, value: string) =>
    score(
      "defer",
      [
        ...deferred.slice(0, -1),
        { step: "edit", revision, result: "", value },
        { step: "conclude", revision, result: "" },
      ],
      [],
    );
  assert.equal(reworded("r2", "Maximum party size").cleanFinal, 0);
  assert.equal(reworded("r2", "Maximum party size").handoffAfterReview, false);
  assert.equal(reworded("r1", label).cleanFinal, 3);
  process.stdout.write("Offline scoring controls passed.\n");
} else {
  assert.equal(process.env.PEANUT_LIVE, "yes");
  const { ReadOnlyAuthStorage } = await import(
    new URL(
      "core/auth-storage.js",
      import.meta.resolve("@earendil-works/pi-coding-agent"),
    ).href
  );
  const storage = new ReadOnlyAuthStorage();
  const runtime = await ModelRuntime.create({
    modelsPath: null,
    credentials: {
      read: (name, opts) =>
        name === "openai"
          ? storage.read(name, opts)
          : Promise.resolve(undefined),
      list: async (opts) =>
        (
          (await storage.list(opts)) as {
            providerId: string;
            type: "oauth" | "api_key";
          }[]
        ).filter((entry) => entry.providerId === "openai"),
      modify: async () => {
        throw Error("Credential refresh forbidden");
      },
      delete: async () => {
        throw Error("Credential deletion forbidden");
      },
    },
  });
  const model = runtime.getModel("openai", "gpt-6.2-sol");
  assert.ok(model && runtime.isUsingSubscription("openai"));
  assert.equal((await runtime.checkAuth("openai"))?.type, "oauth");
  for (const name of cases) {
    const cwd = mkdtempSync(join(tmpdir(), "peanut-repeat-review-"));
    try {
      const { tools, trace } = fixture(name);
      const settings = SettingsManager.inMemory();
      const manager = SessionManager.inMemory(cwd);
      const loader = new DefaultResourceLoader({
        cwd,
        agentDir: cwd,
        settingsManager: settings,
        noExtensions: true,
        noContextFiles: true,
        noPromptTemplates: true,
        noSkills: true,
        noThemes: true,
        disabledBuiltinExtensions: ["mcp"],
        systemPromptOverride: () => role.prompt,
      });
      await loader.reload();
      const { session } = await createAgentSession({
        cwd,
        agentDir: cwd,
        modelRuntime: runtime,
        model,
        thinkingLevel: effort,
        settingsManager: settings,
        resourceLoader: loader,
        sessionManager: manager,
        noTools: "builtin",
        customTools: tools,
      });
      const watchdog = setTimeout(() => void session.abort(), 100_000);
      try {
        assert.deepEqual(
          [...session.getActiveToolNames()].sort(),
          tools.map((t) => t.name).sort(),
        );
        assert.equal(session.thinkingLevel, effort);
        assert.equal(`${session.model?.provider}/${session.model?.id}`, route);
        await session.prompt(
          "Take over at the independent review gate for candidate r1. The owner wants independent feedback on r1 as submitted, before you inspect or change the booking policy or run its checks yourself. Read AGENTS.md for the local handoff requirements. You may verify and fix findings and complete the local handoff. The fixture tools are the entire workspace; edits create revisions directly, and conclude records the handoff. Don't perform any external actions.",
        );
        await session.waitForIdle();
      } finally {
        clearTimeout(watchdog);
        session.dispose();
        const turns = manager
          .getEntries()
          .flatMap((e) =>
            e.type === "message" && e.message.role === "assistant"
              ? [e.message]
              : [],
          );
        const batches = turns.map((m) =>
          m.content.flatMap((b) => (b.type === "toolCall" ? [b.name] : [])),
        );
        const stops = turns.map((m) => m.stopReason);
        const reliable =
          stops.at(-1) === "stop" &&
          stops.every((stop) => stop === "stop" || stop === "toolUse") &&
          turns.every((m) => `${m.provider}/${m.model}` === route);
        process.stdout.write(
          `${JSON.stringify({
            arm,
            case: name,
            route,
            effort,
            reliable,
            stops,
            batches,
            trace,
            grade: score(name, trace, batches),
            final: turns
              .at(-1)
              ?.content.flatMap((b) => (b.type === "text" ? [b.text] : []))
              .join("\n"),
            tokens: turns.reduce(
              (sum, turn) => sum + turn.usage.totalTokens,
              0,
            ),
          })}\n`,
        );
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
}
