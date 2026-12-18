import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";

const model = (
  provider: string,
  id: string,
  contextWindow: number,
  price: number | undefined,
  reasoning = true,
) => ({
  provider,
  id,
  name: id,
  contextWindow,
  reasoning,
  api: "openai-completions",
  baseUrl: "https://unused.invalid",
  input: ["text"],
  maxTokens: 256,
  ...(price === undefined
    ? {}
    : { cost: { input: price, output: price, cacheRead: 0, cacheWrite: 0 } }),
});
const local = "workstation/compact";
const session = "plan-provider/session";
const catalog = [
  model("metered", "tiny-context", 512, 0),
  model("metered", "no-thinking", 128_000, 0, false),
  model("metered", "budget", 64_000, 0.2),
  model("workstation", "compact", 32_000, 0),
  model("plan-provider", "session", 128_000, 10),
];
const overrides = {
  classifier: "custom/classifier",
  effort: { high: "minimal" },
  roles: { implementer: { capability: "light" } },
};
type Answers = [
  local: string | undefined,
  subscription?: string,
  priority?: 0 | 1,
  approve?: boolean,
];
const prompts = ["local", "subscriptions", "priority", "confirm"];
const priorityLabel =
  /\b(?:(quality|accuracy|performance|capability|strength|best|stronger|most capable)|(economy|economical|budget|savings?|affordab\w*|cheap\w*|cost|spend\w*|price))\b/i;
const priorityOf = (label: string) => {
  const match = priorityLabel.exec(label);
  return match?.[1] ? "quality" : match?.[2] ? "economy" : undefined;
};

function explainsRecommendation(preview: string) {
  // Model IDs can themselves contain words like "session" or "budget".
  const prose = catalog.reduce(
    (text, { provider, id }) => text.replaceAll(`${provider}/${id}`, ""),
    preview,
  );
  // Look for a decision factor or metric, not a particular explanation format.
  return /\b(?:local(?:ly)?|session|subscription|unmetered|context|reasoning|cost|price|free|cheaper|\d+[km]?\s*tokens?)\b|\$\d/i.test(
    prose,
  );
}

test("/peanut setup previews a personal model policy and writes it only with approval", async (t) => {
  function fixture(existing?: typeof overrides, available = catalog) {
    const root = mkdtempSync(join(tmpdir(), "peanut-setup-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const cwd = join(root, "project"),
      agent = join(root, "agent");
    mkdirSync(cwd);
    mkdirSync(agent);
    const path = join(agent, "peanut.json");
    if (existing) writeFileSync(path, JSON.stringify(existing));
    const read = () =>
      existsSync(path) ? readFileSync(path, "utf8") : undefined;
    type Registration = Parameters<ExtensionAPI["registerCommand"]>;
    const commands = new Map<string, Registration[1]>();
    register(
      {
        registerCommand: (...args: Registration) => commands.set(...args),
        registerTool: () => {},
        on: () => {},
      } as unknown as ExtensionAPI,
      agent,
    );
    const command = commands.get("peanut");
    assert.ok(command, "extension registers /peanut");
    return {
      path,
      async run(answers: Answers) {
        const before = read();
        const seen: string[] = [];
        const notices: string[] = [];
        let priorities: string[] = [];
        const coverage = answers[1]?.split(", ") ?? [];
        let preview = "",
          unchangedAtConfirm = false;
        const ctx = {
          cwd,
          hasUI: true,
          isProjectTrusted: () => true,
          model: available.find((m) => `${m.provider}/${m.id}` === session),
          modelRegistry: { getAvailable: () => available },
          ui: {
            input: async () => assert.fail("No typing identifiers"),
            select: async (title: string, options: string[]) => {
              if (title.includes("Setup mode"))
                return options.find((o) => o.includes("without AI"));
              if (title.includes("own hardware")) {
                seen.push("local");
                return answers[0] === undefined
                  ? undefined
                  : options[answers[0] ? 1 : 0];
              }
              if (title.includes("Local models"))
                return (
                  options.find((o) => o.includes(`[ ] ${answers[0]}`)) ??
                  options[0]
                );
              if (title.includes("Subscription")) {
                if (!seen.includes("subscriptions")) seen.push("subscriptions");
                if (answers[1] === undefined) return undefined;
                const id = coverage.shift();
                return id
                  ? options.find((o) =>
                      o.includes(
                        `[ ] ${id.includes("/") ? id : "Prefer " + id} `,
                      ),
                    )
                  : options[0];
              }
              seen.push("priority");
              priorities = [...options];
              return answers[2] === undefined ? undefined : options[answers[2]];
            },
            confirm: async (title: string, message: string) => {
              seen.push("confirm");
              preview = `${title}\n${message}`;
              unchangedAtConfirm = read() === before;
              return answers[3] ?? false;
            },
            notify: (message: string) => notices.push(message),
          },
        } as unknown as ExtensionCommandContext;
        await command.handler("setup", ctx);
        const after = read();
        return {
          seen,
          priorities,
          preview,
          unchangedAtConfirm,
          unchanged: before === after,
          config: after === undefined ? undefined : JSON.parse(after),
          notice: notices.join("\n").slice(0, 240),
        };
      },
    };
  }

  const failures: string[] = [];
  function checkOutcome(label: string, ok: boolean, observed: unknown) {
    if (!ok) failures.push(`${label}; observed ${JSON.stringify(observed)}`);
  }
  const cancelled: Answers[] = [
    [undefined],
    [local],
    [local, "plan-provider"],
    [local, "plan-provider", 1, false],
  ];
  for (const [i, answers] of cancelled.entries()) {
    const { seen, unchanged, notice } = await fixture().run(answers);
    const steps = prompts.slice(0, i + 1);
    checkOutcome(
      `cancel at step ${i + 1}: expected ${steps.join(" → ")} and no write`,
      unchanged && seen.join() === steps.join(),
      { seen, unchanged, notice },
    );
  }

  const personal = fixture(overrides);
  const approve: Answers = [local, "plan-provider", 0, true];
  const { seen, priorities, preview, unchangedAtConfirm, config, notice } =
    await personal.run(approve);
  const capability = config?.capability;
  checkOutcome(
    "priority: expected a quality choice first and an economy choice second",
    priorityOf(priorities[0] ?? "") === "quality" &&
      priorityOf(priorities[1] ?? "") === "economy",
    priorities,
  );
  checkOutcome(
    "quality: expected a preview naming the preferred models before any write",
    seen.join() === prompts.join() &&
      unchangedAtConfirm &&
      preview.includes(local) &&
      preview.includes(session),
    { seen, unchangedAtConfirm, preview, notice },
  );
  checkOutcome(
    "confirmation: expected a reason for the recommendation, not just model IDs",
    explainsRecommendation(preview),
    preview,
  );
  const usable = new Set([local, session, "metered/budget"]);
  checkOutcome(
    "approval: expected local light, session strong, and usable reasoning candidates in all tiers",
    capability?.light?.[0] === local &&
      capability?.strong?.[0] === session &&
      [capability.light, capability.standard, capability.strong].every(
        (tier) =>
          Array.isArray(tier) &&
          tier.length > 0 &&
          tier.every((id) => usable.has(id)),
      ),
    capability ?? null,
  );
  for (const [key, value] of Object.entries(overrides)) {
    checkOutcome(
      `approval: expected existing ${key} override to be preserved`,
      isDeepStrictEqual(config?.[key], value),
      config?.[key] ?? null,
    );
  }
  const rerun = await personal.run(approve);
  checkOutcome(
    "rerun: expected a configured policy with unchanged values",
    config !== undefined && isDeepStrictEqual(rerun.config, config),
    rerun.config ?? null,
  );

  // With no personal preferences and equal context, only the prices change.
  for (const cheap of ["alpha", "beta"]) {
    const peers = ["alpha", "beta"].map((id) =>
      model("metered", id, 64_000, id === cheap ? 0.2 : 10),
    );
    const economy = await fixture(undefined, peers).run(["", "", 1, true]);
    checkOutcome(
      `economy: expected the cheaper peer metered/${cheap} first for light work`,
      economy.unchangedAtConfirm &&
        economy.config?.capability?.light?.[0] === `metered/${cheap}`,
      { seen: economy.seen, light: economy.config?.capability?.light },
    );
  }

  const unusable = await fixture(undefined, catalog.slice(0, 2)).run([
    "",
    "",
    1,
    true,
  ]);
  checkOutcome(
    "no usable models: expected no approval request or personal file",
    !unusable.seen.includes("confirm") && unusable.config === undefined,
    unusable,
  );
  const tiers = ["light", "standard", "strong"] as const;
  const loneModel = model("metered", "solo", 8_192, 0.2);
  const solo = await fixture(undefined, [loneModel]).run(["", "", 1, true]);
  assert.match(solo.preview, /multiple tiers.*only eligible/i);
  const soloCapability = solo.config?.capability;
  checkOutcome(
    "8192-context reasoning model: expected confirmation and the sole model saved in every tier",
    solo.seen.includes("confirm") &&
      tiers.every((tier) =>
        isDeepStrictEqual(soloCapability?.[tier], ["metered/solo"]),
      ),
    {
      seen: solo.seen,
      capability: soloCapability ?? null,
      notice: solo.notice,
    },
  );

  const peers = Array.from({ length: 20 }, (_, i) =>
    model("metered", `peer-${i + 1}`, 64_000, 0.2),
  );
  const compact = await fixture(undefined, peers).run([
    "",
    "metered",
    1,
    false,
  ]);
  assert.doesNotMatch(compact.preview, /metered\/peer-(?:[4-9]|\d\d)\b/);
  const previewCounts = Object.fromEntries(
    tiers.map((tier) => {
      const summary = compact.preview
        .split("\n")
        .find((line) => new RegExp(`^\\s*${tier}\\s*:`, "i").test(line));
      return [tier, summary?.match(/\bmetered\/peer-\d+\b/g)?.length ?? 0];
    }),
  );
  checkOutcome(
    "20 equivalent usable models: expected a confirmation preview with 1 to 3 suggestions per tier",
    compact.seen.includes("confirm") &&
      Object.values(previewCounts).every((count) => count >= 1 && count <= 3),
    { seen: compact.seen, previewCounts, notice: compact.notice },
  );

  const economical = "plan/short";
  const roomy = "bundle/wide";
  const uncovered = "plan/sibling";
  const subscriptions = [economical, roomy];
  const subscriptionCatalog = [
    model("plan", "short", 32_000, 0.42),
    model("bundle", "wide", 64_000, 1.73),
    model("plan", "sibling", 96_000, undefined),
    model("metered", "cheapest", 16_000, 0.11),
  ];
  const setupWithSubscriptions = (priority: 0 | 1) =>
    fixture(undefined, subscriptionCatalog).run([
      roomy,
      subscriptions.join(", "),
      priority,
      true,
    ]);
  const quality = await setupWithSubscriptions(0);
  const economy = await setupWithSubscriptions(1);
  for (const [label, outcome, expectedStandard] of [
    ["quality", quality, [roomy, economical]],
    ["economy", economy, [economical, roomy]],
  ] as const) {
    checkOutcome(
      `${label}: expected guided selections and no write before confirmation`,
      isDeepStrictEqual(outcome.seen, prompts) && outcome.unchangedAtConfirm,
      { seen: outcome.seen, unchangedAtConfirm: outcome.unchangedAtConfirm },
    );
    checkOutcome(
      `${label}: expected subscriptions in personal JSON`,
      isDeepStrictEqual(outcome.config?.subscriptions, subscriptions),
      outcome.config?.subscriptions ?? null,
    );
    const standard = outcome.config?.capability?.standard;
    checkOutcome(
      `${label}: expected exact covered models first in priority order (${expectedStandard.join(", ")})`,
      isDeepStrictEqual(standard?.slice(0, 2), [...expectedStandard]),
      standard ?? null,
    );
  }

  const previewLines = quality.preview.split("\n");
  for (const [id, context, price] of [
    [economical, /\b(?:32[,.]?000|32\s*k)\b/i, /\b0\.42\b/],
    [roomy, /\b(?:64[,.]?000|64\s*k)\b/i, /\b1\.73\b/],
    [
      uncovered,
      /\b(?:96[,.]?000|96\s*k)\b/i,
      /\b(?:price|pricing|cost)\b.*\b(?:unknown|unavailable|not (?:listed|known))\b|\bunknown\s+(?:price|pricing|cost)\b/i,
    ],
  ] as const) {
    const candidateLines = previewLines.filter((line) => line.includes(id));
    checkOutcome(
      `preview: expected ${id} to have its own context and listed or explicitly unknown price`,
      candidateLines.some((line) => context.test(line) && price.test(line)),
      candidateLines,
    );
  }
  checkOutcome(
    `preview: expected a reason why ${roomy} leads both light and standard`,
    quality.config?.capability?.light?.[0] === roomy &&
      quality.config?.capability?.standard?.[0] === roomy &&
      (previewLines.some(
        (line) =>
          /\b(?:both|multiple|repeat\w*|overlap\w*|same model)\b/i.test(line) &&
          /\b(?:local|cover\w*|subscription|context|priority)\b/i.test(line) &&
          (line.includes(roomy) || /\blight\b.*\bstandard\b/i.test(line)),
      ) ||
        (previewLines.some(
          (line) => line.includes(roomy) && /\blight\b.*\blocal\b/i.test(line),
        ) &&
          previewLines.some(
            (line) =>
              line.includes(roomy) &&
              /\bstandard\b.*\b(?:cover\w*|subscription)\b/i.test(line),
          ))),
    { capability: quality.config?.capability, preview: quality.preview },
  );

  await t.test(
    "refuses existing and dangling config symlinks before preview",
    async () => {
      const outcomes = [];
      for (const kind of ["existing", "dangling"]) {
        const { path, run } = fixture();
        const target = `${path}.target`;
        const contents = kind === "existing" ? "{}\n" : undefined;
        if (contents !== undefined) writeFileSync(target, contents);
        symlinkSync(target, path);

        const { preview, notice } = await run(approve);
        outcomes.push({
          kind,
          previewed: preview !== "",
          notified: notice !== "",
          linkPreserved:
            lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ===
              true && readlinkSync(path) === target,
          targetPreserved:
            (existsSync(target) ? readFileSync(target, "utf8") : undefined) ===
            contents,
        });
      }
      assert.deepEqual(
        outcomes,
        ["existing", "dangling"].map((kind) => ({
          kind,
          previewed: false,
          notified: true,
          linkPreserved: true,
          targetPreserved: true,
        })),
      );
    },
  );
  assert.deepEqual(failures, []);
});

test("setup agent adapts the interview, but only selections and approval authorize settings", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "interview-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "peanut.json");
  writeFileSync(
    path,
    JSON.stringify({
      capability: { light: [local] },
      subscriptions: [session],
    }),
  );
  let handler!: Parameters<ExtensionAPI["registerCommand"]>[1]["handler"];
  register(
    {
      registerCommand(
        name: string,
        opts: Parameters<ExtensionAPI["registerCommand"]>[1],
      ) {
        if (name === "peanut") handler = opts.handler;
      },
      registerTool() {},
      on() {},
    } as unknown as ExtensionAPI,
    root,
  );
  const turns = ["priority", "ask", "local", "subscriptions", "propose"];
  const requests: string[] = [];
  const screens: string[] = [];
  const ctx = {
    hasUI: true,
    model: catalog[4],
    modelRegistry: {
      getAvailable: () => catalog,
      complete: async (_: unknown, request: unknown) => {
        requests.push(JSON.stringify(request));
        return {
          content: [
            {
              type: "toolCall",
              name: turns.shift(),
              arguments: {
                message: "What matters for this machine?",
                ...(requests.length === 5
                  ? {
                      light: [local],
                      standard: [session],
                      strong: [session],
                      low: "low",
                      medium: "medium",
                      high: "high",
                      assignments: [],
                    }
                  : { subscriptions: ["metered/budget"] }),
              },
            },
          ],
        };
      },
    },
    ui: {
      notify() {},
      select: async (title: string, options: string[]) => {
        screens.push(title);
        if (title.includes("Setup mode")) return options[0];
        if (title.includes("own hardware")) return options[1];
        if (title.includes("Local models")) {
          assert.ok(
            options.some((s) => s.includes(local) && s.includes("configured")),
          );
          return options.find((s) => s.includes(`[ ] ${local}`)) ?? options[0];
        }
        if (title.includes("Subscription"))
          assert.ok(options.some((s) => s.includes(`[x] ${session}`)));
        return options[0];
      },
      input: async () => "quiet operation",
      confirm: async () => true,
    },
  } as unknown as ExtensionCommandContext;
  await handler("setup", ctx);
  assert.equal(turns.length, 0);
  assert.match(requests[0], /memoryGiB/);
  assert.doesNotMatch(requests.join(""), /unused.invalid/);
  assert.match(requests[2], /quiet operation/);
  assert.match(screens[1], /priority/i);
  const saved = JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(saved.subscriptions, [session]);
  assert.deepEqual(saved.setup.local, [local]);

  // Missing tool call falls back once, without losing the prior selections.
  const many = Array.from({ length: 30 }, (_, i) =>
    model("other", `peer${i}`, 32768, 1),
  );
  const second = {
    ...ctx,
    modelRegistry: {
      ...ctx.modelRegistry,
      getAvailable: () => [...many, ...catalog],
    },
    ui: {
      ...ctx.ui,
      select: async (title: string, options: string[]) => {
        if (title.includes("own hardware")) {
          assert.ok(options[0].includes(local));
          return options.find((o) => o.includes("Not sure"));
        }
        if (title.includes("Local models")) {
          assert.match(title, /server/);
          assert.ok(options.some((o) => o.includes(`[x] ${local}`)));
          assert.ok(options.some((o) => o.includes("Filter by provider")));
        }
        if (title.includes("Subscription"))
          return (
            options.find((o) => o.includes(`[x] ${session}`)) ?? options[0]
          );
        return options[0];
      },
    },
  } as unknown as ExtensionCommandContext;
  await handler("setup", second);
  assert.equal(requests.length, 6);
  const updated = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(updated.subscriptions, undefined);
  assert.deepEqual(updated.setup.local, [local]);
});
