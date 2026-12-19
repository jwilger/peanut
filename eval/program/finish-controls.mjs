// Run with node --import tsx. Real child reader, controlled pi process.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { child } from "../../src/child.ts";
import { missingFinish } from "./finish-outcome.mjs";

const done = {
  status: "done",
  summary: "No finish result. Evidence: sample\nUnverified: none",
};
const request = {
  type: "message_end",
  message: {
    role: "assistant",
    stopReason: "toolUse",
    content: [{ type: "toolCall", name: "finish" }],
  },
};
const stop = {
  type: "message_end",
  message: { role: "assistant", stopReason: "stop", content: [] },
};
const finish = {
  type: "tool_execution_end",
  toolName: "finish",
  isError: false,
  result: { details: done },
};
const rejected = { ...finish, isError: true, result: {} };
const cwd = mkdtempSync(join(tmpdir(), "finish-control-"));
const path = process.env.PATH;
try {
  process.env.PATH = `${cwd}:${path}`;
  for (const [name, events, expect] of [
    ["no request", [stop], "No finish result. "],
    ["missing execution event", [request], "No finish result. "],
    ["rejected", [request, rejected, stop], "No finish result. "],
    [
      "invalid details",
      [request, { ...finish, result: { details: {} } }],
      "Invalid or duplicate finish result",
    ],
    [
      "duplicate",
      [request, finish, request, finish],
      "Invalid or duplicate finish result",
    ],
    ["successful retry", [request, rejected, request, finish], done.summary],
    ["accepted", [request, finish], done.summary],
  ]) {
    writeFileSync(
      join(cwd, "pi"),
      `#!${process.execPath}\nrequire('node:fs').readFileSync(0);for(const event of ${JSON.stringify([...events, { type: "agent_settled", aborted: false }])}) console.log(JSON.stringify(event))`,
      { mode: 0o700 },
    );
    const result = await child({
      cwd,
      tools: [],
      model: "fixture/test",
      thinking: "high",
      prompt: "control",
      context: false,
    });
    assert.equal(result.summary, expect);
    assert.equal(result.status, expect === done.summary ? "done" : "failed");
    assert.equal(missingFinish(result), expect === "No finish result. ", name);
    console.log(name, result.status);
  }
} finally {
  process.env.PATH = path;
  rmSync(cwd, { recursive: true, force: true });
}
