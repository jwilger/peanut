import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createConnection, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGoalSidebar } from "../src/goal-sidebar.ts";

const anchor = "block:parent";
const panel = "block:goal-panel";
const requestChannel = "pi-goal:rpc:v1:request";

type KeyListener = (data: string) => { consume?: boolean } | undefined;

function fixture({
  mode = "tui",
  block = anchor,
  pid = process.pid,
  node,
}: {
  mode?: string;
  block?: string;
  pid?: number;
  node?: string;
} = {}) {
  const events = new Map<string, Set<(data: unknown) => void>>();
  const emit = (channel: string, data: unknown) => {
    for (const cb of events.get(channel) ?? []) cb(data);
  };
  const hooks = new Map<string, (...args: unknown[]) => unknown>();
  let key: KeyListener | undefined;
  let viewer: Socket | undefined;
  const calls: string[][] = [];
  const frames: string[][] = [];
  const warnings: string[] = [];
  const ctx = {
    hasUI: mode === "tui",
    mode,
    sessionManager: { getSessionId: () => "current-session" },
    ui: {
      onTerminalInput(listener: KeyListener) {
        key = listener;
        return () => (key = undefined);
      },
      notify: (message: string) => warnings.push(message),
    },
  };
  const pi = {
    on: (event: string, listener: (...args: unknown[]) => unknown) =>
      hooks.set(event, listener),
    events: {
      emit,
      on(channel: string, listener: (data: unknown) => void) {
        const listeners = events.get(channel) ?? new Set();
        listeners.add(listener);
        events.set(channel, listeners);
        return () => listeners.delete(listener);
      },
    },
  } as unknown as ExtensionAPI;
  registerGoalSidebar(pi, {
    block,
    key: "alt+g",
    node,
    run: async (args) => {
      calls.push(args);
      if (args[0] === "split") {
        viewer = createConnection(args.at(-1)!);
        viewer.on("error", () => {});
        const output = createInterface({ input: viewer });
        output.on("error", () => {});
        output.on("line", (line) => frames.push(JSON.parse(line)));
        viewer.write("60\n");
        return JSON.stringify({ block_ids: [panel] });
      }
      if (args[1] === "call") return JSON.stringify({ foreground: { pid } });
      return "";
    },
  });
  let goal: unknown = null;
  let reply = true;
  let session: unknown;
  pi.events.on(requestChannel, (data) => {
    const req = data as {
      sessionId: string;
      requestId: string;
      method: string;
    };
    assert.equal(req.method, "snapshot");
    session = req.sessionId;
    if (reply)
      emit(`pi-goal:rpc:v1:reply:${req.requestId}`, {
        v: 1,
        requestId: req.requestId,
        ok: true,
        data: { sessionId: req.sessionId, goal },
      });
  });
  return {
    calls,
    warnings,
    frames,
    setGoal: (value: unknown) => (goal = value),
    loseReplies: () => (reply = false),
    askedSession: () => session,
    start: () => hooks.get("session_start")?.({}, ctx),
    stop: () => hooks.get("session_shutdown")?.({}, ctx),
    press: (data = "\x1bg") => key?.(data),
    closeViewer: () => viewer?.destroy(),
    pendingReplies: () =>
      [...events].filter(
        ([channel, listeners]) => channel.includes(":reply:") && listeners.size,
      ).length,
  };
}

async function eventually(expectation: () => void) {
  const deadline = Date.now() + 4_000;
  for (;;) {
    try {
      expectation();
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
  }
}

for (const [name, options] of [
  ["no Rex context", { block: "" }],
  ["headless Pi, even in Rex", { mode: "rpc" }],
  ["inherited Rex context for a different process", { pid: process.pid + 1 }],
  ["no Node runtime for the viewer", { node: "" }],
] as const) {
  test(`goal sidebar has no hotkey with ${name}`, async () => {
    const f = fixture(options);
    await f.start();
    assert.equal(f.press(), undefined);
    assert.equal(
      f.calls.some(([command]) => command === "split"),
      false,
    );
  });
}

test("Rex hotkey opens a real unfocused right split with live goal state, and closes only that split", async () => {
  const f = fixture();
  try {
    await f.start();
    assert.equal(f.press("g"), undefined);
    assert.equal(f.press()?.consume, true);
    await eventually(() =>
      assert.match(f.frames.at(-1)!.join("\n"), /No focused goal/),
    );
    const split = f.calls.find(([cmd]) => cmd === "split")!;
    assert.ok(split.includes("--split=right"));
    assert.ok(split.includes("--focus=false"));
    assert.equal(split[split.indexOf("--") + 1], process.execPath);
    assert.equal(split[split.indexOf("-b") + 1], anchor);
    assert.equal(f.askedSession(), "current-session");
    f.setGoal({
      title: "An active goal",
      status: { label: "Blocked", reason: "Needs approval" },
      taskProgress: { completed: 1, total: 2 },
      taskTree: [
        { title: "Parent", depth: 0, status: "pending", isCurrent: true },
        { title: "Child", depth: 1, status: "complete" },
      ],
    });
    await eventually(() => {
      const text = f.frames.at(-1)!.join("\n");
      assert.match(text, /An active goal/);
      assert.match(text, /Blocked.*Needs approval/s);
      assert.match(text, /1\/2.*\n.*Parent\n +.*Child/);
    });
    assert.equal(f.press()?.consume, true);
    await eventually(() =>
      assert.ok(
        f.calls.some((args) => args.join(" ") === `block close ${panel}`),
      ),
    );
    assert.equal(f.pendingReplies(), 0);
    assert.deepEqual(f.warnings, []);
  } finally {
    await f.stop();
  }
});

test("a missing parent socket exits the viewer cleanly and restores the terminal", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "peanut-test-view-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const viewer = fileURLToPath(
    new URL("../src/goal-sidebar-viewer.mjs", import.meta.url),
  );
  const output = execFileSync(
    process.execPath,
    [viewer, join(dir, "missing.sock")],
    {
      encoding: "utf8",
      timeout: 3000,
    },
  );
  assert.ok(output.endsWith("\x1b[?25h\x1b[?1049l"));
});

test("the next key after manually closing the viewer reopens it; shutdown cancels an in-flight snapshot", async () => {
  const f = fixture();
  try {
    await f.start();
    f.press();
    await eventually(() => assert.ok(f.frames.length));
    f.closeViewer();
    await eventually(() =>
      assert.ok(
        f.calls.some(([cmd, verb]) => cmd === "block" && verb === "close"),
      ),
    );
    f.loseReplies();
    assert.equal(f.press()?.consume, true);
    await eventually(() => {
      assert.equal(f.calls.filter(([cmd]) => cmd === "split").length, 2);
      assert.equal(f.pendingReplies(), 1);
    });
  } finally {
    await f.stop();
  }
  assert.equal(f.press(), undefined);
  assert.equal(f.pendingReplies(), 0);
});
