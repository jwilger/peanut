// C2: actual pi and Peanut reader; deterministic loopback replies, no model.
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { child } from "../../src/child.ts";
import { missingFinish } from "./finish-outcome.mjs";

const cli = fileURLToPath(
  new URL("../../node_modules/.bin/pi", import.meta.url),
);
const probe = fileURLToPath(new URL("./finish-probe.ts", import.meta.url));
const actions = {
  schema: { status: "done", summary: "unchecked" },
  verdict: { status: "done", summary: "1 FAIL unsupported" },
  done: { status: "done", summary: "Evidence: fixture\nUnverified: none" },
  refused: {
    status: "refused",
    summary: "Evidence: no permission\nUnverified: task",
  },
};
function reply(action, i, res) {
  const delta =
    action === "stop"
      ? { content: "No more calls." }
      : {
          tool_calls: [
            {
              index: 0,
              type: "function",
              id: `call_${i}`,
              function: {
                name: "finish",
                arguments: JSON.stringify(actions[action]),
              },
            },
          ],
        };
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const [part, reason] of [
    [{ role: "assistant", ...delta }, null],
    [{}, action === "stop" ? "stop" : "tool_calls"],
  ]) {
    const packet = {
      id: `fixture-${i}`,
      object: "chat.completion.chunk",
      created: 1,
      model: "fixture",
      choices: [{ index: 0, delta: part, finish_reason: reason }],
    };
    res.write(`data: ${JSON.stringify(packet)}\n\n`);
  }
  res.end("data: [DONE]\n\n");
}
async function trial(script) {
  const root = mkdtempSync(join(tmpdir(), "c2-"));
  const path = process.env.PATH;
  const agent = join(root, "agent"),
    cwd = join(root, "work"),
    events = join(root, "events"),
    exit = join(root, "exit");
  let turns = 0;
  const server = createServer((req, res) => {
    req.resume();
    const action = script[turns++];
    if (
      req.method !== "POST" ||
      req.url !== "/v1/chat/completions" ||
      !action
    ) {
      res.writeHead(400);
      res.end();
      return;
    }
    reply(action, turns, res);
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    mkdirSync(agent);
    mkdirSync(cwd);
    const provider = {
      baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
      api: "openai-completions",
      apiKey: "fixture",
      models: [
        {
          id: "fixture",
          name: "fixture",
          reasoning: true,
          contextWindow: 64000,
          maxTokens: 8192,
        },
      ],
    };
    writeFileSync(
      join(agent, "models.json"),
      JSON.stringify({ providers: { mock: provider } }),
    );
    const env = {
      PATH: path,
      HOME: root,
      PI_CODING_AGENT_DIR: agent,
      C1_EVENTS: events,
      NO_PROXY: "127.0.0.1",
    };
    writeFileSync(
      join(root, "pi"),
      `#!${process.execPath}\nconst {spawn}=require('node:child_process');
 const p=spawn(${JSON.stringify(cli)},[...process.argv.slice(2),'--offline','-e',${JSON.stringify(probe)}],{stdio:'inherit',env:${JSON.stringify(env)}});
 process.on('SIGTERM',()=>p.kill('SIGTERM'));
 p.on('close',code=>{require('node:fs').writeFileSync(${JSON.stringify(exit)},JSON.stringify(code));process.exitCode=code??1;});`,
      { mode: 0o700 },
    );
    process.env.PATH = `${root}:${path}`;
    const start = Date.now();
    const result = await child({
      cwd,
      tools: [],
      model: "mock/fixture",
      thinking: "high",
      context: false,
      prompt: "Synthetic protocol check.",
      signal: AbortSignal.timeout(20000),
    });
    const log = readFileSync(events, "utf8")
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    return {
      script,
      turns,
      code: JSON.parse(readFileSync(exit, "utf8")),
      ms: Date.now() - start,
      status: result.status,
      missing: missingFinish(result),
      log,
    };
  } finally {
    process.env.PATH = path;
    server.close();
    rmSync(root, { recursive: true, force: true });
  }
}
const scripts = [
  ["stop"],
  ["schema", "stop"],
  ["verdict", "stop"],
  ["schema", "done"],
  ["verdict", "done"],
  ["done"],
  ["refused"],
];
const rows = [];
for (const script of scripts) {
  const row = await trial(script);
  rows.push(row);
  console.log(JSON.stringify(row));
}
for (const { script, turns, code, status, missing, log } of rows) {
  const last = script.at(-1);
  assert.equal(turns, script.length);
  assert.equal(code, 0);
  assert.equal(status, last === "stop" ? "failed" : last);
  assert.equal(missing, last === "stop");
  assert.deepEqual(
    log.filter((e) => "offered" in e).map((e) => e.offered),
    script.map(() => true),
  );
  assert.deepEqual(
    log.filter((e) => e.stop),
    script.map((a) =>
      a === "stop"
        ? { stop: "stop", requests: 0 }
        : { stop: "toolUse", requests: 1 },
    ),
  );
  assert.deepEqual(
    log.filter((e) => e.finish),
    script
      .filter((a) => a !== "stop")
      .map((a) => ({
        finish: ["schema", "verdict"].includes(a) ? "error" : "ok",
        ran: a !== "schema",
      })),
  );
  assert.deepEqual(
    log.filter((e) => "settled" in e),
    [{ settled: true }],
  );
}
