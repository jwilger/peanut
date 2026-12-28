import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { register } from "../index.ts";

for (const [scope, invalid, key] of [
  ["project", { model: "" }, "model"],
  ["project", { model: "   ", slices: ["X"] }, "model"],
  ["project", { model: "board.yaml" }, "slices"],
  ["project", { slices: ["X"] }, "model"],
  ["project", { model: "../outside", slices: ["X"] }, "model"],
  ["project", { model: "board", slices: [" "] }, "slices"],
  ["project", { checks: { test: 42 } }, "checks"],
  ["project", { paths: { tests: [""] } }, "paths"],
  ["project", { context: "false" }, "context"],
  ["project", { modle: "typo" }, "modle"],
  [
    "personal",
    { roles: { implementer: { capability: "wrong" } } },
    "capability",
  ],
  ["personal", { capability: { light: [] } }, "light"],
  ["personal", { capability: { light: ["no-provider"] } }, "light"],
  ["personal", { classifier: "no-provider" }, "classifier"],
  ["personal", { effort: { low: "bad" } }, "low"],
  ["personal", "{", "JSON"],
] as const)
  test(`refuses invalid ${scope} ${JSON.stringify(invalid)} before dispatch`, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "config-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    mkdirSync(join(cwd, ".pi"));
    const path = join(cwd, scope === "project" ? ".pi" : "", "peanut.json");
    writeFileSync(
      path,
      typeof invalid === "string" ? invalid : JSON.stringify(invalid),
    );
    type Tool = { name: string; execute: Function };
    const tools: Tool[] = [];
    register(
      {
        registerTool: (tool: Tool) => tools.push(tool),
        registerCommand: () => {},
        on: () => {},
      } as unknown as ExtensionAPI,
      cwd,
    );
    const ctx = {
      cwd,
      isProjectTrusted: () => true,
      modelRegistry: {
        getAvailable() {
          assert.fail("reached model selection with invalid settings");
        },
      },
    } as unknown as ExtensionContext;
    const result = await tools
      .find((t) => t.name === "dispatch")!
      .execute(
        "",
        { role: "implementer", objective: "x", boundary: "y", result: "z" },
        undefined,
        undefined,
        ctx,
      );
    assert.equal(result.details.status, "refused");
    assert.ok(result.details.summary.includes(path));
    assert.ok(result.details.summary.includes(key), result.details.summary);
  });
