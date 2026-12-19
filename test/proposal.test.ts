import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";

const models = ["a", "b", "c"].map((id) => ({
  id,
  provider: "fixture",
  contextWindow: 64000,
  reasoning: true,
}));
const a = "fixture/a",
  b = "fixture/b",
  c = "fixture/c";
const initial = {
  classifier: "fixture/judge",
  roles: { implementer: { capability: "light" } },
  effort: { low: "medium" },
  capability: { standard: [a] },
};
const proposal = {
  message:
    "Comparable results favor B. A is an unproven fallback. Escalate failed work to strong.",
  light: [a],
  standard: [b, a],
  strong: [b],
  low: "medium",
  medium: "high",
  high: "high",
  assignments: [
    { role: "investigator", capability: "standard", effort: "medium" },
  ],
};
for (const scenario of [
  "accept",
  "revise",
  "abstain",
  "propose plus abstain",
  "blank abstain",
  "excluded",
  "unknown",
  "unsupported",
  "duplicate",
  "decline",
  "stale",
  "cancel",
  "invalid role",
  "sort",
])
  test(`personal proposal: ${scenario}`, async (t) => {
    const root = mkdtempSync(join(tmpdir(), "proposal-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const path = join(root, "peanut.json");
    const initialText = JSON.stringify(initial);
    writeFileSync(path, initialText);
    let setup!: Parameters<ExtensionAPI["registerCommand"]>[1]["handler"];
    register(
      {
        registerCommand(
          name: string,
          c: Parameters<ExtensionAPI["registerCommand"]>[1],
        ) {
          if (name === "peanut") setup = c.handler;
        },
        registerTool() {},
        on() {},
      } as unknown as ExtensionAPI,
      root,
    );
    let count = 0,
      preview = "",
      previewShown = false,
      reviewed = false,
      challenge = false;
    const requests: string[] = [];
    const ctx = {
      hasUI: true,
      model: models[0],
      modelRegistry: {
        getAvailable: () => models,
        complete: async (_: unknown, r: { tools: { name: string }[] }) => {
          requests.push(JSON.stringify(r));
          let name = r.tools[0].name;
          let args: Record<string, unknown> = { message: "Question" };
          if (name === "propose") {
            count++;
            args = { ...proposal };
            if (scenario === "revise" && count === 2) args.standard = [a, b];
            if (scenario === "excluded") args.standard = [b, c];
            if (scenario === "unknown") args.light = ["fixture/z"];
            if (scenario === "unsupported") args.medium = "max";
            if (scenario === "duplicate") args.strong = [b, b];
            if (scenario === "invalid role")
              args.assignments = [
                { role: "invented", capability: "strong", effort: "high" },
              ];
            if (scenario === "abstain" || scenario === "blank abstain") {
              name = "abstain";
              args = {
                message:
                  scenario === "blank abstain" ? " \t\n " : "Evidence missing",
              };
            }
          }
          const content = [{ type: "toolCall", name, arguments: args }];
          if (name === "propose" && scenario === "propose plus abstain")
            content.push({
              type: "toolCall",
              name: "abstain",
              arguments: { message: "Evidence missing" },
            });
          return { content };
        },
      },
      ui: {
        notify() {},
        select: async (title: string, opts: string[]) => {
          if (title.includes("Setup mode") && scenario === "sort")
            return opts.find((o) => o.includes("descending context"));
          if (title.includes("Allowed routes"))
            return opts.find((o) => o.includes("Choose"));
          if (title.includes("Permitted models"))
            return (
              opts.find((o) => o.includes(`[ ] ${a}`)) ??
              opts.find((o) => o.includes(`[ ] ${b}`)) ??
              opts[0]
            );
          if (title.includes("Review recommendation")) {
            reviewed = true;
            if (scenario === "cancel") return undefined;
            if (scenario === "revise" && !challenge) {
              challenge = true;
              return opts.find((o) => o.includes("Revise"));
            }
          }
          return opts[0];
        },
        input: async () =>
          challenge
            ? "A now verifies more reliably"
            : "B verifies more reliably",
        confirm: async (_: string, text: string) => {
          previewShown = true;
          preview = text;
          if (scenario === "stale") writeFileSync(path, "{}");
          return scenario !== "decline";
        },
      },
    } as unknown as ExtensionCommandContext;
    await setup("setup", ctx);
    if (scenario === "blank abstain") {
      assert.equal(count, 1, "fixture must send abstain after collection");
      assert.deepEqual(
        {
          reviewed,
          previewShown,
          policyUnchanged: readFileSync(path).equals(Buffer.from(initialText)),
        },
        { reviewed: false, previewShown: false, policyUnchanged: true },
        "guided setup must stop when abstain has a whitespace-only message",
      );
      return;
    }
    const text = readFileSync(path, "utf8");
    if (scenario === "propose plus abstain") {
      assert.deepEqual(
        { reviewed, previewShown, policyUnchanged: text === initialText },
        { reviewed: false, previewShown: false, policyUnchanged: true },
        "guided setup must refuse a final completion containing both propose and abstain",
      );
      return;
    }
    const saved = JSON.parse(text);
    if (scenario === "sort") {
      assert.equal(requests.length, 0);
      assert.deepEqual(saved.capability.standard, [a, b, c]);
      return;
    }
    if (!["accept", "revise"].includes(scenario)) {
      assert.deepEqual(saved, scenario === "stale" ? {} : initial);
      if (!["decline", "stale"].includes(scenario)) assert.equal(preview, "");
      return;
    }
    assert.deepEqual(saved.capability.standard, challenge ? [a, b] : [b, a]);
    assert.equal(count, scenario === "revise" ? 2 : 1);
    assert.ok(preview.endsWith(text));
    assert.match(requests.at(-1)!, /escalation keeps the same effort/i);
    assert.match(preview, /escalation keeps the same effort/i);
    assert.match(preview, /risk reviewer: strong \(fixture\/b\) at high/i);
    assert.match(preview, /risk verifier: strong \(fixture\/b\) at high/i);
    assert.equal(saved.classifier, initial.classifier);
    assert.deepEqual(saved.roles.implementer, initial.roles.implementer);
    assert.equal(saved.roles.investigator.effort, "medium");
    assert.equal(saved.effort.medium, "high");
    assert.match(requests.at(-1)!, /B verifies more reliably/);
    if (challenge)
      assert.match(requests.at(-1)!, /A now verifies more reliably/);
  });
