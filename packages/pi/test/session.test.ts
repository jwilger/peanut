import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../src/session.ts";
import { loadRoles } from "peanut-core/runtime";
import type { Settings } from "../index.ts";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
const roles = loadRoles(),
  brief = { objective: "Add", boundary: "only test", result: "red" };
for (const scenario of ["approval", "risk", "human"])
  test(`dispatch handles ${scenario}`, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "peanut-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    execFileSync("git", ["init", "-q"], { cwd });
    writeFileSync(
      join(cwd, "model.yaml"),
      "slices: [{Add: {meta: {Approved: false}}}]",
    );
    writeFileSync(join(cwd, "preexisting.txt"), "user work");
    const calls: string[] = [];
    const ctx = {
      cwd,
      modelRegistry: {
        findOfType: () => ({}),
        classify: async () => ({
          stopReason: "stop",
          answers: {
            security: {
              type: "bool",
              probability: scenario === "risk" ? 1 : 0,
            },
            human: { type: "bool", probability: scenario === "human" ? 1 : 0 },
          },
        }),
      },
    } as unknown as ExtensionContext;
    const settings = {
      log: join(cwd, ".git", "metrics"),
      context: () => false,
      choose: () => ({ model: "test/model", thinking: "low" }),
      mapping: { classifier: "test/judge" },
      project: {
        checks: { test: "exit 1" },
        paths: { tests: ["*.test"] },
        ...(scenario === "approval"
          ? { model: "model.yaml", slices: ["Add"] }
          : {}),
      },
    } as unknown as Settings;
    const answer = await run(
      ctx,
      settings,
      roles.get("test-writer")!,
      roles.get("verifier")!,
      brief,
      undefined,
      undefined,
      async (options) => {
        const role = options.prompt.split("name: ")[1].split("\n")[0];
        calls.push(role);
        if (role === "verifier")
          assert.match(options.prompt, /"changedSinceDispatch":\[\]/);
        return {
          status: "done",
          summary:
            role === "verifier"
              ? "1 PASS test:1\n2 PASS test:1\n3 PASS review:1"
              : "Evidence: test:1 Unverified: none",
          tokens: 1,
          cost: 1,
        };
      },
    );
    if (scenario === "approval") {
      assert.equal(answer.status, "refused");
      assert.deepEqual(calls, []);
    }
    if (scenario === "risk")
      assert.deepEqual(calls, ["test-writer", "reviewer", "verifier"]);
    if (scenario === "human") {
      assert.equal(answer.status, "blocked");
      assert.deepEqual(calls, ["test-writer"]);
    }
  });
