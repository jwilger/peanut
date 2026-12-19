// Offline SDK probe: run from Peanut with an empty disposable HOME and agent dir.
import assert from "node:assert/strict";
import {
  createAgentSession,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";

const cwd = process.env.PEANUT_PROBE_DIR;
if (
  !cwd ||
  process.env.HOME !== cwd ||
  process.env.PI_CODING_AGENT_DIR !== cwd
) {
  throw new Error(
    "Use a disposable directory for PEANUT_PROBE_DIR, HOME and PI_CODING_AGENT_DIR",
  );
}
const manager = SessionManager.inMemory(cwd);
const { session } = await createAgentSession({
  cwd,
  sessionManager: manager,
  settingsManager: SettingsManager.inMemory(),
  noTools: "all",
});
function usage(tokens: number) {
  return {
    input: tokens - 4,
    output: 2,
    cacheRead: 1,
    cacheWrite: 1,
    totalTokens: tokens + 1000, // Pi uses the four splits, not this field.
    cost: {
      input: tokens / 1000,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: tokens / 1000,
    },
  };
}
function assistant(
  tokens: number,
  stopReason: "stop" | "toolUse" | "error" = "stop",
) {
  return manager.appendMessage({
    role: "assistant",
    content: [],
    api: "openai-completions",
    provider: "fixture",
    model: "coordinator",
    stopReason,
    usage: usage(tokens),
    timestamp: 0,
  });
}
try {
  const history = assistant(101);
  assistant(10, "error");
  const call = assistant(20, "toolUse");
  manager.appendMessage({
    role: "toolResult",
    toolCallId: "fixture",
    toolName: "dispatch",
    content: [],
    isError: false,
    usage: usage(7),
    timestamp: 0,
  });
  manager.appendUsage("fixture", "fixture", "nested", usage(11));
  manager.appendCompaction(
    "Discard fixture context, not its cost",
    call,
    38,
    undefined,
    false,
    usage(13),
  );
  assistant(30);
  manager.branch(history);
  assert.equal(
    manager.getBranch().filter((entry) => entry.type === "message").length,
    1,
  );
  const { tokens, cost } = session.getSessionStats();
  assert.deepEqual(tokens, {
    input: 164,
    output: 14,
    cacheRead: 7,
    cacheWrite: 7,
    total: 192,
  });
  assert.ok(Math.abs(cost - 0.192) < 1e-9);
  process.stdout.write(
    `${JSON.stringify({ tokens, cost, priorTokens: 101, nextWindowTokens: 91, activeBranchEntries: manager.getBranch().length })}\n`,
  );
} finally {
  session.dispose();
}
