import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  isKeyRelease,
  isKeyRepeat,
  matchesKey,
  stripTerminalSequences,
  wrapTextWithAnsi,
  type KeyId,
} from "@earendil-works/pi-tui";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const rpc = "pi-goal:rpc:v1";
const blockId = /^block:[a-z0-9-]+$/i;
const viewer = fileURLToPath(
  new URL("./goal-sidebar-viewer.mjs", import.meta.url),
);
const execute = promisify(execFile);
const unavailable = ["Goals", "", "Goal status unavailable; retrying…"];

type Run = (args: string[]) => Promise<string>;
type Options = { block?: string; key?: string; run?: Run; node?: string };
type Snapshot = {
  sessionId: string;
  goal: null | {
    title: string;
    status: { label: string; reason?: string; suggestedAction?: string };
    taskProgress?: { completed: number; total: number };
    taskTree: {
      depth: number;
      status: "pending" | "complete" | "skipped";
      title: string;
      isCurrent: boolean;
    }[];
  };
  auditorProgress?: { phase: string; label?: string };
};

const rex: Run = async (args) =>
  (
    await execute("rex", ["--autostart=false", "--timeout=1500ms", ...args], {
      timeout: 2500,
      maxBuffer: 64 * 1024,
    })
  ).stdout;

function text(value: string) {
  return stripTerminalSequences(value)
    .replace(/\p{Cc}/gu, " ")
    .trim();
}

function goalLines({ goal, auditorProgress }: Snapshot): string[] {
  if (!goal) return ["Goals", "", "No focused goal", "Use /goal to start one."];
  const { status, title, taskProgress, taskTree } = goal;
  return [
    "Goals",
    "",
    text(title),
    text(status.label),
    ...(status.reason ? [text(status.reason)] : []),
    ...(status.suggestedAction ? [text(status.suggestedAction)] : []),
    ...(auditorProgress
      ? [`Audit: ${text(auditorProgress.label ?? auditorProgress.phase)}`]
      : []),
    "",
    taskProgress
      ? `Tasks ${taskProgress.completed}/${taskProgress.total}`
      : "Tasks",
    ...(taskTree.length
      ? taskTree.map((task) => {
          const icon = task.isCurrent
            ? "▸"
            : task.status === "complete"
              ? "✓"
              : task.status === "skipped"
                ? "–"
                : "○";
          return `${"  ".repeat(Math.max(0, Math.min(4, task.depth)))}${icon} ${text(task.title)}`;
        })
      : ["No tasks"]),
  ];
}

function requestLines(
  pi: ExtensionAPI,
  sessionId: string,
  signal: AbortSignal,
) {
  return new Promise<string[]>((resolve) => {
    const requestId = randomUUID();
    const finish = (lines: string[]) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      off();
      resolve(lines);
    };
    const abort = () => finish(unavailable);
    const timeout = setTimeout(abort, 2500);
    const off = pi.events.on(`${rpc}:reply:${requestId}`, (event) => {
      const reply = event as {
        v?: number;
        requestId?: string;
        ok?: boolean;
        data?: Snapshot;
      } | null;
      if (reply?.v !== 1 || reply.requestId !== requestId) return;
      try {
        finish(
          reply.ok && reply.data?.sessionId === sessionId
            ? goalLines(reply.data)
            : unavailable,
        );
      } catch {
        finish(unavailable);
      }
    });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) return abort();
    pi.events.emit(`${rpc}:request`, {
      v: 1,
      requestId,
      sessionId,
      method: "snapshot",
    });
  });
}

function openPane(
  run: Run,
  anchor: string,
  node: string,
  load: (signal: AbortSignal) => Promise<string[]>,
  onDisconnect: () => void,
) {
  // Keep the socket private: goal titles and blockers can contain project details.
  const dir = mkdtempSync(join(tmpdir(), "pi-peanut-goal-"));
  const path = join(dir, "view.sock");
  const abort = new AbortController();
  let socket: Socket | undefined;
  let columns = 0;
  let lines = ["Goals", "", "Loading goal status…"];
  let sent = "";
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const render = () => {
    if (!socket || !columns || socket.destroyed || socket.writableNeedDrain)
      return;
    const next = JSON.stringify(
      lines.flatMap((line) => wrapTextWithAnsi(line, columns)),
    );
    if (next !== sent) socket.write(`${(sent = next)}\n`);
  };
  const server = createServer((client) => {
    if (socket || abort.signal.aborted) return client.destroy();
    socket = client;
    client.on("error", () => client.destroy());
    client.once("close", () => {
      if (!abort.signal.aborted) onDisconnect();
    });
    client.on("drain", render);
    const sizes = createInterface({ input: client, terminal: false });
    sizes.on("error", () => client.destroy());
    sizes.on("line", (line) => {
      if (!/^\d{1,3}$/.test(line)) return;
      columns = Math.max(1, Math.min(500, Number(line)));
      render();
    });
  });
  const refresh = async () => {
    lines = await load(abort.signal);
    if (abort.signal.aborted) return;
    render();
    refreshTimer = setTimeout(() => void refresh(), 1000);
  };
  const ready = (async () => {
    await once(server.listen(path), "listening");
    if (abort.signal.aborted) return;
    const out = JSON.parse(
      await run([
        "split",
        "-b",
        anchor,
        "--split=right",
        "--ratio",
        "30",
        "--label",
        "Goals",
        "--focus=false",
        "--json",
        "--shell=none",
        "--",
        node,
        viewer,
        path,
      ]),
    );
    const id = out.block_ids?.[0];
    if (typeof id !== "string" || !blockId.test(id) || id === anchor)
      throw new Error("Rex did not return a sidebar block ID");
    if (!abort.signal.aborted) void refresh();
    return id;
  })();
  let closing: Promise<void> | undefined;
  return {
    ready,
    close: () =>
      (closing ??= (async () => {
        abort.abort();
        clearTimeout(refreshTimer);
        socket?.destroy();
        const id = await ready.catch(() => undefined);
        server.close();
        rmSync(dir, { recursive: true, force: true });
        // The viewer exits on disconnect even if Rex is no longer reachable.
        if (id) await run(["block", "close", id]).catch(() => undefined);
      })()),
  };
}

export function registerGoalSidebar(
  pi: ExtensionAPI,
  {
    block = process.env.REX_BLOCK,
    key = process.env.PEANUT_GOAL_SIDEBAR_KEY ?? "alt+g",
    run = rex,
    // In the compiled Bun distribution execPath points to Pi, not Node.
    node = process.release.name === "node" && !process.versions.bun
      ? process.execPath
      : "",
  }: Options = {},
) {
  if (!block || !blockId.test(block) || !key || key === "off" || !node) return;
  let detach: (() => void) | undefined;
  let pane: ReturnType<typeof openPane> | undefined;
  let generation = 0;
  const closePane = () => {
    const old = pane;
    pane = undefined;
    return old?.close();
  };
  const stop = () => {
    generation++;
    detach?.();
    detach = undefined;
    return closePane();
  };
  pi.on("session_shutdown", async () => {
    await stop();
  });
  pi.on("session_start", async (_, ctx) => {
    const closed = stop();
    const active = generation;
    await closed;
    if (ctx.mode !== "tui" || !ctx.hasUI) return;
    try {
      const state = JSON.parse(
        await run(["block", "call", "-b", block, "process"]),
      );
      // REX_BLOCK can leak into other terminals. Check the foreground process,
      // not the pane's existence, the focused pane, or the parent's environment.
      if (state.foreground?.pid !== process.pid) return;
    } catch {
      return;
    }
    if (generation !== active) return;
    const sessionId = ctx.sessionManager.getSessionId();
    detach = ctx.ui.onTerminalInput((data) => {
      if (isKeyRelease(data) || !matchesKey(data, key.toLowerCase() as KeyId))
        return;
      if (!isKeyRepeat(data)) {
        if (pane) void closePane();
        else {
          try {
            const open = openPane(
              run,
              block,
              node,
              (signal) => requestLines(pi, sessionId, signal),
              () => {
                if (pane === open) void closePane();
              },
            );
            pane = open;
            void open.ready.catch(() => {
              if (pane !== open) return;
              void closePane();
              ctx.ui.notify("Could not open the Rex goal sidebar.", "warning");
            });
          } catch {
            ctx.ui.notify("Could not open the Rex goal sidebar.", "warning");
          }
        }
      }
      return { consume: true };
    });
  });
}
