import assert from "node:assert/strict";
import test from "node:test";
import type { Context } from "@opencode/plugin/tui/context";
import { runManualPersonal, runManualProject } from "../src/manual-ui.ts";

test("runManualPersonal sort mode prepares policy, opens review, and commits only on approval", async () => {
  const toasts: string[] = [];
  let committed = 0;
  const fakeContext = {
    client: {
      rpc: () => ({
        getManualPersonalInputs: async () => ({
          path: "/tmp/peanut.json",
          existing: {},
          minimum: 4096,
          models: [
            {
              provider: "demo",
              id: "small",
              contextWindow: 16_000,
              reasoning: true,
              variants: ["low", "high"],
            },
          ],
        }),
        prepareManualPersonal: async () => ({
          change: {
            path: "/tmp/peanut.json",
            json: '{"capability":{"light":["demo/small"]}}\n',
          },
          notes: "Preview notes",
        }),
        commitManualChange: async () => {
          committed++;
          return { message: "Wrote personal settings to /tmp/peanut.json." };
        },
      }),
    },
    ui: {
      toast: {
        show: ({ message }: { message: string }) => toasts.push(message),
      },
      dialog: {
        select: async () => undefined,
        prompt: async () => undefined,
      },
    },
  } as unknown as Context;

  await runManualPersonal(fakeContext, "ses_1", true, async () => false);
  assert.equal(committed, 0);
  assert.match(toasts.at(-1)!, /cancelled/i);

  await runManualPersonal(fakeContext, "ses_1", true, async () => true);
  assert.equal(committed, 1);
  assert.match(toasts.at(-1)!, /Wrote personal settings/);
});

test("runManualProject prompts for missing commands/globs and commits after review approval", async () => {
  const toasts: string[] = [];
  const prompts = ["make test", "make check", "spec/**"];
  let preparedChecks: unknown;
  let committed = 0;
  const fakeContext = {
    client: {
      rpc: () => ({
        getManualProjectInputs: async () => ({
          path: "/tmp/repo/.peanut.json",
          legacy: false,
          existing: {},
          discovery: {
            manager: "npm",
            testDirs: [],
            hasTest: false,
            hasCheck: false,
          },
        }),
        prepareManualProject: async (input: { checks: unknown }) => {
          preparedChecks = input.checks;
          return {
            change: {
              path: "/tmp/repo/.peanut.json",
              json: '{"checks":{"test":"make test","static":"make check"},"paths":{"tests":["spec/**"]}}\n',
            },
            notes: "Project preview",
          };
        },
        commitManualChange: async () => {
          committed++;
          return {
            message: "Wrote project settings to /tmp/repo/.peanut.json.",
          };
        },
      }),
    },
    ui: {
      toast: {
        show: ({ message }: { message: string }) => toasts.push(message),
      },
      dialog: {
        prompt: async () => prompts.shift(),
      },
    },
  } as unknown as Context;

  await runManualProject(fakeContext, "ses_1", async () => true);
  assert.deepEqual(preparedChecks, { test: "make test", static: "make check" });
  assert.equal(committed, 1);
  assert.match(toasts.at(-1)!, /Wrote project settings/);
});
