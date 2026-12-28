import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { assignmentAccounting } from "../src/accounting.ts";
import { resolveProjectConfig } from "../src/config.ts";
import { defaultThinking, opencodeToolMap } from "../src/host.ts";
import { createSetupEngine } from "../src/setup-chat.ts";

test("resolveProjectConfig prefers .peanut.json and falls back to legacy .pi/peanut.json", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "peanut-config-path-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));

  const fresh = resolveProjectConfig(cwd);
  assert.equal(fresh.path, join(cwd, ".peanut.json"));
  assert.equal(fresh.exists, false);
  assert.equal(fresh.legacy, false);

  mkdirSync(join(cwd, ".pi"));
  writeFileSync(join(cwd, ".pi", "peanut.json"), "{}\n");
  const legacy = resolveProjectConfig(cwd);
  assert.equal(legacy.path, join(cwd, ".pi", "peanut.json"));
  assert.equal(legacy.exists, true);
  assert.equal(legacy.legacy, true);

  writeFileSync(join(cwd, ".peanut.json"), "{}\n");
  const shared = resolveProjectConfig(cwd);
  assert.equal(shared.path, join(cwd, ".peanut.json"));
  assert.equal(shared.exists, true);
  assert.equal(shared.legacy, false);
});

test("resolveProjectConfig detects dangling symlinks on both shared and legacy paths", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "peanut-config-link-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));

  mkdirSync(join(cwd, ".pi"));
  symlinkSync(join(cwd, "missing"), join(cwd, ".pi", "peanut.json"));
  const legacy = resolveProjectConfig(cwd);
  assert.equal(legacy.path, join(cwd, ".pi", "peanut.json"));
  assert.equal(legacy.exists, true);
  assert.equal(legacy.legacy, true);

  symlinkSync(join(cwd, "missing2"), join(cwd, ".peanut.json"));
  const shared = resolveProjectConfig(cwd);
  assert.equal(shared.path, join(cwd, ".peanut.json"));
  assert.equal(shared.exists, true);
  assert.equal(shared.legacy, false);
});

test("opencodeToolMap translates canonical role tools to OpenCode tools and permission actions", () => {
  const readonly = ["read", "grep", "find", "ls"];
  assert.deepEqual(opencodeToolMap.toHost(readonly), ["read", "grep", "glob"]);
  assert.equal(opencodeToolMap.isAllowed("glob", readonly), true);
  assert.equal(opencodeToolMap.isAllowed("read", readonly), true);
  assert.equal(opencodeToolMap.isAllowed("edit", readonly), false);
  assert.equal(opencodeToolMap.isAllowed("patch", readonly), false);
  assert.equal(opencodeToolMap.isAllowed("shell", readonly), false);
  assert.equal(opencodeToolMap.isAllowed("subagent", readonly), false);

  const writer = ["read", "edit", "write", "bash", "dispatch"];
  assert.equal(opencodeToolMap.isAllowed("patch", writer), true);
  assert.equal(opencodeToolMap.isAllowed("shell", writer), true);
  assert.equal(opencodeToolMap.isAllowed("subagent", writer), true);
  assert.equal(opencodeToolMap.isReadOnly("glob"), true);
  assert.equal(opencodeToolMap.isReadOnly("patch"), false);
});

test("defaultThinking maps OpenCode variants including none<->off and clamps cleanly", () => {
  const model = {
    provider: "demo",
    id: "reasoner",
    contextWindow: 128_000,
    reasoning: true,
    variants: ["none", "low", "high"],
  };
  assert.deepEqual(defaultThinking.supported(model), ["off", "low", "high"]);
  assert.equal(defaultThinking.clamp(model, "medium"), "high");
  assert.equal(defaultThinking.clamp(model, "minimal"), "low");
  assert.equal(defaultThinking.clamp(model, "off"), "off");
  assert.equal(defaultThinking.clamp(model, "max"), "high");
});

test("accounting and setup engine isolate state across concurrent sessions", () => {
  const accounting = assignmentAccounting();
  const entriesA = [{ id: "m1", kind: "ignore" as const }];
  const entriesB = [{ id: "b1", kind: "ignore" as const }];
  const startA = accounting.command("report start", {
    sessionId: "ses_a",
    isIdle: true,
    hostLabel: "OpenCode",
    entries: () => entriesA,
  });
  assert.match(startA ?? "", /started/i);
  assert.equal(accounting.recording("ses_a"), true);
  assert.equal(accounting.recording("ses_b"), false);
  assert.match(
    accounting.command("report end", {
      sessionId: "ses_b",
      isIdle: true,
      hostLabel: "OpenCode",
      entries: () => entriesB,
    }) ?? "",
    /No assignment recording/,
  );

  const dir = mkdtempSync(join(tmpdir(), "peanut-multi-setup-"));
  try {
    const engine = createSetupEngine({
      agentDir: dir,
      minimum: 4096,
      resolveRole: () => {
        throw new Error("unused");
      },
      contextSize: () => () => 0,
    });
    engine.start("ses_a", dir);
    assert.equal(engine.has("ses_a"), true);
    assert.equal(engine.has("ses_b"), false);
    assert.equal(engine.guidance("ses_b"), undefined);
    assert.ok(engine.guidance("ses_a"));
    engine.end("ses_a");
    assert.equal(engine.has("ses_a"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
