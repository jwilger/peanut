import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { child } from "../src/child.ts";
import resultTool from "../src/result-tool.ts";

function fixture(t: TestContext, script: string) {
  const cwd = mkdtempSync(join(tmpdir(), "peanut-"));
  const path = process.env.PATH;
  t.after(() => {
    process.env.PATH = path;
    rmSync(cwd, { recursive: true, force: true });
  });
  writeFileSync(
    join(cwd, "pi"),
    `#!${process.execPath}
    const emit = x => console.log(JSON.stringify(x))
    const assistant = (stopReason, errorMessage) => emit({type:'message_end', message:{role:'assistant',
      stopReason, errorMessage, usage:{totalTokens:10,cost:{total:0.25}}}})
    const finish = (details, isError=false) => emit({type:'tool_execution_end', toolName:'finish', result:{details}, isError})
    ${script}`,
    { mode: 0o700 },
  );
  process.env.PATH = `${cwd}:${path}`;
  return {
    cwd,
    model: "vendor/id",
    thinking: "medium",
    tools: ["read"],
    context: false,
    prompt: "--task\n@file",
  };
}

const done = { status: "done", summary: "1 PASS src/a:2\n2 FAIL test/b:3" };

test("runs isolated pi with only requested tools and preserves verifier lines and usage", async (t) => {
  const extension = fileURLToPath(
    new URL("../src/result-tool.ts", import.meta.url),
  );
  const options = fixture(
    t,
    `
    const assert = require('node:assert/strict')
    const args = process.argv.slice(2)
    for (const flag of ['--print','--no-session','--no-extensions','--no-skills','--no-mcp','--no-prompt-templates','--no-context-files']) assert.ok(args.includes(flag),flag)
    for (const [flag,value] of Object.entries({'--mode':'json','--model':'vendor/id','--thinking':'medium','--tools':'read,finish','-e':${JSON.stringify(extension)}})) assert.equal(args[args.indexOf(flag)+1],value)
    assert.equal(require('node:fs').readFileSync(0,'utf8'),'--task\\n@file')
    assistant('error','temporary')
    emit({type:'message_update', usage:{totalTokens:8}})
    assistant('toolUse')
    emit({type:'message_end',message:{role:'toolResult',toolName:'read',content:[{type:'text',text:'read item'}]}})
    finish(${JSON.stringify(done)})
    emit({type:'agent_settled',aborted:false})`,
  );
  const history: string[] = [];
  assert.deepEqual(
    await child({ ...options, observe: (line) => history.push(line) }),
    { ...done, cost: 0.5, tokens: 20 },
  );
  assert.ok(history.some((line) => line.includes("read item")));
});

test("observes finalized nested and compaction usage once for assignment accounting", async (t) => {
  const options = fixture(
    t,
    `
    const usage = n => ({input:n,cacheRead:2,cacheWrite:0,output:1,totalTokens:n+3,cost:{total:0.25}})
    const tool = {role:'toolResult',toolName:'look',content:[],usage:usage(10)}
    assistant('toolUse');
    emit({type:'message_update',message:tool});
    emit({type:'tool_execution_end',toolName:'look',result:{usage:tool.usage},isError:false});
    emit({type:'message_end',message:tool});
    emit({type:'entry_appended',entry:{type:'usage',usage:usage(20)}});
    emit({type:'entry_appended',entry:{type:'compaction',usage:usage(30)}});
    emit({type:'compaction_end',result:{usage:usage(30)}});
    emit({type:'message_end',message:{role:'assistant',stopReason:'toolUse'}});
    finish(${JSON.stringify(done)});`,
  );
  const seen: (number | undefined)[] = [];
  const tracked: Parameters<typeof child>[0] & {
    measure: (reading?: { totalTokens?: number }) => void;
  } = {
    ...options,
    measure: (reading) => seen.push(reading?.totalTokens),
  };
  const result = await child(tracked);
  assert.deepEqual(seen, [10, 13, 23, 33, undefined]);
  assert.equal(result.tokens, 10, "historical assistant subtotal is unchanged");
});

test("marks unreported summarization retries and an interrupted assistant turn", async (t) => {
  const options = fixture(
    t,
    `
    emit({type:'summarization_retry_scheduled'});
    emit({type:'message_end',message:{role:'assistant',provider:'vendor',model:'substitute',stopReason:'toolUse',usage:{totalTokens:10}}});
    emit({type:'message_start',message:{role:'assistant'}});
    process.exitCode = 143;
  `,
  );
  const seen: unknown[] = [];
  const result = await child({
    ...options,
    measure: (...values) => seen.push(values),
  });
  assert.equal(result.status, "failed");
  assert.deepEqual(seen, [[], [{ totalTokens: 10 }, "vendor/substitute"], []]);
});

test("marks usage incomplete for a done finish-only stream", async (t) => {
  const options = fixture(t, `finish(${JSON.stringify(done)})`);
  assert.deepEqual(await child(options), {
    ...done,
    cost: 0,
    tokens: 0,
    usageIncomplete: true,
  });
});

test("keeps positive child usage totals but flags a zero placeholder in either field", async (t) => {
  const options = fixture(
    t,
    `
    const zero = require('node:fs').readFileSync(0, 'utf8');
    emit({ type: 'message_end', message: {
      role: 'assistant', stopReason: 'toolUse',
      usage: {
        totalTokens: zero === 'tokens' ? 0 : 5,
        cost: { total: zero === 'cost' ? 0 : 0.125 }
      }
    } });
    assistant('toolUse');
    finish(${JSON.stringify(done)});`,
  );
  const actual: { field: string; usageIncomplete?: true }[] = [];
  for (const [field, tokens, cost] of [
    ["tokens", 10, 0.375],
    ["cost", 15, 0.25],
  ] as const) {
    const { usageIncomplete, ...result } = await child({
      ...options,
      prompt: field,
    });
    assert.deepEqual(result, { ...done, cost, tokens });
    actual.push({ field, usageIncomplete });
  }
  assert.deepEqual(actual, [
    { field: "tokens", usageIncomplete: true },
    { field: "cost", usageIncomplete: true },
  ]);
});

for (const status of ["blocked", "refused"]) {
  test(`preserves ${status} and keeps project context when requested`, async (t) => {
    const result = {
      status,
      summary: "Evidence: missing input\nUnverified: tests",
    };
    const options = fixture(
      t,
      `
      if (process.argv.includes('--no-context-files') || !process.argv.includes('finish')) process.exit(1)
      finish(${JSON.stringify(result)})`,
    );
    assert.deepEqual(await child({ ...options, tools: [], context: true }), {
      ...result,
      cost: 0,
      tokens: 0,
      usageIncomplete: true,
    });
  });
}

for (const [name, script, reason] of [
  ["no result", "assistant('stop')", /finish/],
  ["tool error", `finish(${JSON.stringify(done)},true)`, /finish/],
  ["invalid result", "finish({status:'done',summary:'trust me'})", /finish/],
  ["assistant failure", "assistant('error','unavailable')", /unavailable/],
  [
    "aborted session",
    `finish(${JSON.stringify(done)}); emit({type:'agent_settled', aborted:true})`,
    /abort/i,
  ],
  [
    "nonzero exit",
    `finish(${JSON.stringify(done)}); console.error('bad config'); process.exitCode=1`,
    /bad config/,
  ],
] as const) {
  test(`fails on ${name} without losing usage`, async (t) => {
    const result = await child(fixture(t, `assistant('toolUse'); ${script}`));
    assert.equal(result.status, "failed");
    assert.match(result.summary, reason);
    assert.ok(result.tokens >= 10 && result.cost >= 0.25);
  });
}

test("preserves measured usage but marks it incomplete after a truncated JSON stream", async (t) => {
  const options = fixture(
    t,
    `
    assistant('toolUse');
    finish(${JSON.stringify(done)});
    process.stdout.write('{"type":"message_end","message":');`,
  );
  const { status, summary, cost, tokens, usageIncomplete } =
    await child(options);
  assert.equal(status, "failed");
  assert.match(summary, /invalid pi JSON stream/i);
  assert.deepEqual(
    { cost, tokens, usageIncomplete },
    {
      cost: 0.25,
      tokens: 10,
      usageIncomplete: true,
    },
  );
});

test("finish terminates the loop and exposes the result in details", async () => {
  type Tool = {
    name: string;
    execute: (
      id: string,
      params: typeof done,
    ) => Promise<{ details: unknown; terminate: boolean }>;
  };
  const tools: Tool[] = [];
  resultTool({
    registerTool: (tool: Tool) => tools.push(tool),
  } as unknown as ExtensionAPI);
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ["finish"],
  );
  await assert.rejects(
    tools[0].execute("call", { ...done, summary: "1 FAIL looks wrong" }),
    /evidence/,
  );
  const result = await tools[0].execute("call", done);
  assert.equal(result.terminate, true);
  assert.deepEqual(result.details, done);
});

test("enforces a wall-clock deadline", { timeout: 5000 }, async (t) => {
  const options = fixture(t, "setInterval(()=>{},1000)");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = child(options);
  t.mock.timers.tick(30 * 60_000);
  const result = await pending;
  assert.equal(result.status, "failed");
  assert.match(result.summary, /timed out/);
});

test("returns failure for spawn errors", async (t) => {
  const options = fixture(t, "");
  assert.equal(
    (await child({ ...options, cwd: join(options.cwd, "missing") })).status,
    "failed",
  );
});

test("aborts a running child", { timeout: 5000 }, async (t) => {
  const options = fixture(
    t,
    `
    process.on('SIGTERM', () => { assistant('aborted'); process.exitCode=1; clearInterval(timer) })
    const timer = setInterval(()=>{},1000)`,
  );
  const signal = AbortSignal.timeout(300);
  const result = await child({ ...options, signal });
  assert.equal(result.tokens, 10);
  assert.equal(result.status, "failed");
  assert.match(result.summary, /abort/i);
  assert.deepEqual(await child({ ...options, signal }), {
    ...result,
    tokens: 0,
    cost: 0,
  });
});
