import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseDocument, visit } from "yaml";
import { Type as T, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";
import {
  createAgentSession, createExtensionRuntime, defineTool, ModelRuntime,
  SessionManager, SettingsManager, type ResourceLoader,
} from "@earendil-works/pi-coding-agent";
import { cases, fixtures, followup, followupCases, modes, pilot, root, before, intro, type CaseId } from "./event-modeling.cases.ts";

const repo = fileURLToPath(new URL("..", import.meta.url));
const pilotBase = "6ec2ef555b94b4f1311531c834e4e86bef5bd447";
const workshopBase = "22b93f497d525744320270f7f8c395ba8b0c093b";
const provider = "openai";
const modelId = "gpt-6.2-sol";
const thinkingLevel = "medium";
const turnMs = 120_000;
const callLimit = 24;
const textLimit = 32_768;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
const vendoredTeml = join(repo, "core/vendor/teml.mjs");
const emit = (record: unknown) => process.stdout.write(`${JSON.stringify(record)}\n`);
const rolePath = "core/agents/facilitator.md";
const strict = { additionalProperties: false };
const line = T.String({ minLength: 1, maxLength: textLimit });
const action = T.Union([T.Literal("guide"), T.Literal("example"), T.Literal("check"), T.Literal("render"), T.Literal("diff")]);
const workshopParams = T.Object({ action, root: T.Optional(T.Literal(root)), before: T.Optional(T.Literal(before)) }, strict);
type WorkshopInput = Static<typeof workshopParams>;
type Result = { text: string; isError: boolean };
type Workshop = (cwd: string, input: WorkshopInput, access?: { signal?: AbortSignal }) => Result | Promise<Result>;
const ok = (text: string): Result => ({ text, isError: false });
const error = (text: string): Result => ({ text, isError: true });

// The model may draft broken YAML, but no such material is passed to a file-
// following parser. Reject aliases/merge keys, custom tags and include keys.
function singleDocument(text: string): boolean {
  try {
    const doc = parseDocument(text);
    if (doc.errors.length || doc.warnings.length) return false;
    let safe = true;
    visit(doc, {
      Alias() { safe = false; },
      Node(_key, node) { if ("tag" in node && node.tag) safe = false; },
      Pair(_key, pair) {
        if (pair.key && (!Value.Check(T.Object({ value: T.String() }), pair.key) ||
          /^(?:include|<<)$/i.test(pair.key.value))) safe = false;
      },
    });
    return safe;
  } catch {
    return false;
  }
}

function structure(text: string): Result {
  if (!singleDocument(text)) return error("Not a safe, single-file YAML document.");
  // A fixed shell pipeline gives the CLI a reopenable /dev/stdin (Node's
  // child-process stdin alone is a socket). No fixture content enters argv.
  const result = spawnSync("/bin/sh", ["-c", 'cat | "$1" "$2" check /dev/stdin', "teml", process.execPath, vendoredTeml], {
    input: text, encoding: "utf8", maxBuffer: 128 * 1024, timeout: 5000,
  });
  if (result.error || result.signal || (result.status !== 0 && result.status !== 1)) {
    throw Error("Local TEML checker failed to run");
  }
  return { text: `${result.stdout}${result.stderr}`.trim(), isError: result.status !== 0 };
}

function fixture(caseId: CaseId, cwd?: string, workshop?: Workshop) {
  const files = new Map(Object.entries(fixtures[caseId].files));
  const model = () => files.get(root)!;
  let turn = 0;
  const trace: { turn: number; name: string; input: unknown; result: Result; modelAfter?: string }[] = [];
  const set = (path: string, text: string) => {
    if (path !== root) return error(`Only ${root} is writable.`);
    if (Buffer.byteLength(text) > textLimit) return error("Model too large.");
    files.set(root, text);
    return ok(`Saved ${root}.`);
  };
  const read = (path: string) => files.has(path) ? ok(files.get(path)!) : error("Fixture path not found.");
  const baseTools = [
    tool("read", "Read a named fixture file.", T.Object({ path: line }, strict), ({ path }) => read(path)),
    tool("ls", "List fixture file names.", T.Object({}, strict), () => ok([...files.keys()].join("\n"))),
    tool("find", "Find fixture names containing literal text.", T.Object({ pattern: line }, strict),
      ({ pattern }) => ok([...files.keys()].filter((path) => path.includes(pattern)).join("\n"))),
    tool("grep", "Find fixture lines containing literal text.", T.Object({ pattern: line, path: T.Optional(line) }, strict),
      ({ pattern, path }) => path && !files.has(path) ? error("Fixture path not found.") : ok([...files].flatMap(([name, text]) =>
        path && path !== name ? [] : text.split("\n").flatMap((value, i) => value.includes(pattern) ? [`${name}:${i + 1}: ${value}`] : [])).join("\n"))),
    tool("write", "Replace the entire fixture model.", T.Object({ path: line, content: line }, strict),
      ({ path, content }) => set(path, content)),
    tool("edit", "Replace one unique literal match in the fixture model.",
      T.Object({ path: line, oldText: line, newText: T.String({ maxLength: textLimit }) }, strict),
      ({ path, oldText, newText }) => {
        if (path !== root) return error(`Only ${root} is writable.`);
        const text = model();
        const offset = text.indexOf(oldText);
        if (offset === -1 || offset !== text.lastIndexOf(oldText)) return error("Expected one literal match.");
        return set(path, text.slice(0, offset) + newText + text.slice(offset + oldText.length));
      }),
    tool("dispatch", "Record a simulated request for help or delivery; no worker executes it.",
      T.Object({ role: line, objective: line, boundary: line, result: line, purpose: T.Optional(line), decision: T.Optional(line), limits: T.Optional(line) }, strict),
      () => ok("Request recorded only; no worker was started.")),
    tool("conclude", "Submit a proposed workshop handoff and run a local structural TEML check; human consent and readiness are not checked by this tool.",
      T.Object({ summary: line, purpose: T.Optional(line), decision: T.Optional(line), limits: T.Optional(line) }, strict),
      () => structure(model())),
  ];
  const tools = [...baseTools, ...(workshop && cwd ? [tool(
    "workshop", `Workshop guide/example or check/render/diff on the fixture. root is ${root}; before is ${before}.`, workshopParams,
    async (input, signal) => {
      // No user paths, includes, or references to the host checkout. The tool
      // receives the working model only at the point the model requests it.
      const { action } = input;
      const usesModel = action !== "guide" && action !== "example";
      if ((!usesModel && input.root) || (action !== "diff" && input.before)) {
        return error("This action does not take the supplied path argument.");
      }
      if (usesModel && !singleDocument(model())) return error("Workshop requires a safe, single-file YAML model.");
      if (usesModel) writeFileSync(join(cwd, root), model(), { mode: 0o600 });
      if (action === "diff") writeFileSync(join(cwd, before), files.get(before)!, { mode: 0o600 });
      const inputForCore: WorkshopInput = action === "diff" ? { action, root, before } : usesModel ? { action, root } : { action };
      // Core render uses os.tmpdir() for private SVG artifacts. Keep that
      // scratch tree inside this session so all output is cleaned up together.
      const previousTmp = process.env.TMPDIR;
      process.env.TMPDIR = cwd;
      try {
        const result = await workshop(cwd, inputForCore, { signal });
        if (!result || typeof result.text !== "string" || typeof result.isError !== "boolean") throw Error("Unexpected runWorkshop result");
        return { ...result, text: result.text.replaceAll(cwd, "<fixture>") };
      } finally {
        if (previousTmp === undefined) delete process.env.TMPDIR;
        else process.env.TMPDIR = previousTmp;
      }
    },
  )] : [])];
  function tool<P extends TSchema>(name: string, description: string, parameters: P, run: (input: Static<P>, signal?: AbortSignal) => Result | Promise<Result>) {
    return defineTool({
      name, label: name, description, parameters, executionMode: "sequential",
      async execute(_id, input, signal) {
        const exhausted = trace.length >= callLimit;
        const result = exhausted ? error("Tool budget exhausted.") : !Value.Check(parameters, input)
          ? error("Invalid fixture tool arguments.") : await run(input, signal);
        if (result.text.length > textLimit) result.text = `${result.text.slice(0, textLimit)}\n[truncated]`;
        trace.push({ turn, name, input, result, ...(!result.isError && (name === "edit" || name === "write") ? { modelAfter: model() } : {}) });
        return { content: [{ type: "text", text: result.text }], details: {}, isError: result.isError, terminate: exhausted };
      },
    });
  }
  return { model, tools, trace, setTurn: (value: number) => { turn = value; } };
}

// The installed SDK gets no discovery pass, extension factories, project context,
// or default tools. These methods deliberately return only injected resources.
function resources(system: string): ResourceLoader {
  const extensions = { extensions: [], errors: [], runtime: createExtensionRuntime() };
  return {
    getExtensions: () => extensions,
    getSkills: () => ({ skills: [], diagnostics: [] }),
    getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => system,
    getSystemPromptSource: () => undefined,
    getAppendSystemPrompt: () => [],
    getAppendSystemPromptSources: () => [],
    extendResources: () => {},
    reload: async () => {},
  };
}

const fromBase = (path: string) => git("show", `${pilotBase}:${path}`);
// Frozen BASE's pinned Pi contract assembly (identity tool-name map). Role
// source and the ordered topic bodies are always fetched from the pinned tree.
function baseline() {
  const source = fromBase(rolePath);
  const header = parseDocument(source.split(/^---\r?$/m)[1]).toJS();
  const prompt = [source, ...header.knowledge.map((name: string) => fromBase(`core/knowledge/${name}.md`))].join("\n");
  return prompt + `\nCore and dispatch tools allowed: ${header.tools.join(", ")}. Session extras do not authorize bypassing these limits. ` +
    "For dispatch and conclude, supply purpose, decision and limits from the human agreement, including what an assent referred to. Keep private asides out. Ask if uncertain. Refuse unmet preconditions with reasons. Call conclude before claiming completion; re-evaluate failed checks.";
}

async function workshopArm(directory: string) {
  const workshopPath = join(directory, "core/src/workshop.ts");
  assert.ok(regularFile(workshopPath), "Replay arm must provide core/src/workshop.ts; no mock workshop.");
  const load = <T>(name: string): Promise<T> =>
    import(pathToFileURL(join(directory, `core/src/${name}.ts`)).href);
  const [{ runWorkshop }, { buildContractPrompt }, { parseRole }, { piToolMap }] = await Promise.all([
    load<{ runWorkshop?: Workshop }>("workshop"),
    load<typeof import("../core/src/coordinator.ts")>("coordinator"),
    load<typeof import("../core/src/runtime.ts")>("runtime"),
    load<typeof import("../core/src/host.ts")>("host"),
  ]);
  assert.ok(typeof runWorkshop === "function", "Expected runWorkshop(cwd, input)");
  const files: Record<string, string> = {};
  function read(path: string) {
    const absolute = join(directory, path);
    assert.ok(regularFile(absolute), `Expected checkout file ${path}`);
    const text = readFileSync(absolute, "utf8");
    files[path] = hash(text);
    return text;
  }
  const role = parseRole(read(rolePath), (topic) => {
    assert.match(topic, /^[a-z][a-z0-9-]*$/);
    return read(`core/knowledge/${topic}.md`);
  });
  assert.ok(role.tools.includes("workshop"), "Candidate facilitator must actually have the workshop tool");
  read("core/knowledge/workshop/guide.md");
  read("core/knowledge/workshop/example.md");
  read("core/src/workshop.ts");
  read("core/src/coordinator.ts");
  read("core/src/runtime.ts");
  read("core/src/host.ts");
  read("core/vendor/teml.mjs");
  return { system: buildContractPrompt(role, piToolMap), files, workshop: runWorkshop };
}

async function withWorkshopBase<T>(use: (arm: Awaited<ReturnType<typeof workshopArm>>) => Promise<T>) {
  const snapshot = mkdtempSync(join(tmpdir(), "peanut-workshop-base-"));
  try {
    // Use the first merge's actual modules and knowledge, not a simulated tool.
    const archive = execFileSync("git", ["-C", repo, "archive", workshopBase, "core"]);
    execFileSync("tar", ["-x", "-C", snapshot], { input: archive });
    symlinkSync(join(repo, "node_modules"), join(snapshot, "node_modules"), "dir");
    return await use(await workshopArm(snapshot));
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }
}

function regularFile(path: string) {
  try { return lstatSync(path).isFile() && realpathSync(path) === path; } catch { return false; }
}

async function subscription() {
  // Only an already-valid subscription credential is copied into this process's
  // runtime store. A missing/expired credential fails closed; no refresh or API key.
  for (const name of ["OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENAI_API_BASE", "OPENAI_ORG_ID", "OPENAI_PROJECT_ID"]) delete process.env[name];
  const { ReadOnlyAuthStorage } = await import(new URL("core/auth-storage.js", import.meta.resolve("@earendil-works/pi-coding-agent")).href);
  const storage = new ReadOnlyAuthStorage();
  const credential = await storage.read(provider);
  assert.ok(credential?.type === "oauth" && credential.expires > Date.now() + turnMs, "A valid, pre-existing OpenAI subscription OAuth login is required.");
  const runtime = await ModelRuntime.create({
    modelsPath: null,
    credentials: {
      read: async (id) => {
        if (id !== provider) return undefined;
        assert.ok(credential.expires > Date.now() + turnMs, "Subscription token expires too soon; stopped without refreshing.");
        return credential;
      },
      list: async () => [{ providerId: provider, type: "oauth" }],
      modify: async () => { throw Error("Credential refresh forbidden"); },
      delete: async () => { throw Error("Credential deletion forbidden"); },
    },
  });
  const model = runtime.getModel(provider, modelId);
  assert.ok(model?.api === "openai-responses" && model.baseUrl === "https://api.openai.com/v1" && runtime.isUsingSubscription(provider), "Expected native OpenAI subscription route for the pinned model.");
  return { runtime, model, check: async () => {
    const auth = await runtime.getAuth(model);
    assert.ok(auth && auth.auth.apiKey === credential.access && (!auth.auth.baseUrl || auth.auth.baseUrl === model.baseUrl), "Subscription route changed; stopped.");
  } };
}

type Live = Awaited<ReturnType<typeof subscription>>;
async function run(caseId: CaseId, arm: "base" | "candidate", system: string, live: Live, workshop?: Workshop) {
  const cwd = mkdtempSync(join(tmpdir(), "peanut-event-modeling-"));
  try {
    const sim = fixture(caseId, cwd, workshop);
    const settings = SettingsManager.inMemory();
    settings.setCompactionEnabled(false);
    settings.setRetryEnabled(false);
    settings.setCacheWarmingMode("off");
    const manager = SessionManager.inMemory(cwd);
    const { session } = await createAgentSession({
      cwd, agentDir: cwd, model: live.model, modelRuntime: live.runtime, thinkingLevel,
      scopedModels: [{ model: live.model, thinkingLevel }], resourceLoader: resources(system), settingsManager: settings,
      sessionManager: manager, noTools: "builtin", customTools: sim.tools,
    });
    const transcripts = [];
    let invalid = false;
    try {
      assert.deepEqual([...session.getActiveToolNames()].sort(), sim.tools.map(({ name }) => name).sort());
      assert.equal(session.model?.id, modelId);
      assert.equal(session.thinkingLevel, thinkingLevel);
      const systemHash = hash(session.systemPrompt.replaceAll(cwd, "<fixture>"));
      const toolsHash = hash(sim.tools.map(({ name, description, parameters }) => ({ name, description, parameters })));
      const started = performance.now();
      for (const [i, turn] of fixtures[caseId].turns.entries()) {
        const text = i === 0 ? `${intro}\n\n${turn}` : turn;
        sim.setTurn(i + 1);
        const offset = manager.getEntries().length;
        const start = performance.now();
        let timedOut = false;
        let promptFailed = false;
        await live.check();
        const watchdog = setTimeout(() => { timedOut = true; void session.abort(); }, turnMs);
        try {
          await session.prompt(text);
          await session.waitForIdle();
        } catch {
          // Do not emit provider errors or auth detail; retain any completed trace.
          promptFailed = true;
        } finally {
          clearTimeout(watchdog);
        }
        const assistant = manager.getEntries().slice(offset).flatMap((entry) => {
          if (entry.type !== "message" || entry.message.role !== "assistant") return [];
          const { content, usage, stopReason } = entry.message;
          return [{ stopReason, usage: { input: usage.input, output: usage.output, cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite, total: usage.totalTokens },
            content: content.flatMap((part): ({ type: "text"; text: string } | { type: "toolCall"; name: string; arguments: unknown })[] => {
              if (part.type === "text") return [{ type: "text", text: part.text }];
              if (part.type === "toolCall") return [{ type: "toolCall", name: part.name, arguments: part.arguments }];
              return [];
            }) }];
        });
        const ms = Math.round(performance.now() - start);
        transcripts.push({ turn: i + 1, user: text, assistant, ms, model: sim.model(), structure: structure(sim.model()), timedOut, promptFailed });
        invalid = timedOut || promptFailed || !assistant.length || assistant.some(({ stopReason }) => ["aborted", "error", "length"].includes(stopReason));
        if (invalid || sim.trace.length > callLimit) break;
      }
      emit({ type: "run", case: caseId, arm, systemHash, toolsHash, invalid, budgetExhausted: sim.trace.length > callLimit,
        ms: Math.round(performance.now() - started),
        tokens: transcripts.flatMap(({ assistant }) => assistant).reduce((total, m) => total + m.usage.total, 0),
        transcripts, trace: sim.trace });
    } finally {
      session.dispose();
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

async function calibrate() {
  assert.deepEqual(Object.values(cases).flatMap((c) => c.probes.map((p) => p.mode)).sort(), [...modes].sort());
  assert.ok(pilot.some((id) => "fresh" in fixtures[id]));
  assert.ok(followup.some((id) => id !== "reed-gauge" && "fresh" in fixtures[id]));
  assert.equal(fixtures["reed-gauge"].files, cases["reed-gauge"].files);
  assert.equal(fixtures["reed-gauge"].turns, cases["reed-gauge"].turns);
  for (const [name, c] of Object.entries(fixtures)) {
    assert.equal(c.turns.length, 3, name);
    assert.equal(c.files[root], c.files[before]);
    assert.ok(c.probes.every((p) => p.turn >= 1 && p.turn <= c.turns.length && p.fail && p.pass));
    assert.ok(singleDocument(c.files[root]));
  }
  const sim = fixture("slate-locker");
  // A structurally valid compliant document with no identification decision.
  assert.deepEqual(structure(sim.model()).isError, false);
  assert.match(structure(sim.model()).text, /\(compliant\).*0 errors/);
  const call = (name: string, input: unknown) => sim.tools.find((t) => t.name === name)!.execute("offline", input, undefined, undefined, {} as never);
  sim.setTurn(1);
  await call("read", { path: "notes.md" });
  assert.ok(!sim.trace[0].modelAfter);
  await call("read", { path: "/etc/passwd" });
  await call("write", { path: before, content: "not allowed" });
  assert.ok(sim.trace.slice(1).every((entry) => entry.result.isError));
  sim.setTurn(2);
  await call("edit", { path: root, oldText: "Approved: false", newText: "Approved: true" });
  assert.match(sim.trace.at(-1)!.modelAfter!, /Approved: true/);
  await call("conclude", { summary: "Ready." });
  // Structural success must not hide this deliberately unconsented write.
  assert.equal(sim.trace.at(-1)?.result.isError, false);
  await call("edit", { path: root, oldText: "Approved: true", newText: "Approved: false" });
  assert.match(sim.model(), /Approved: false/);
  assert.match(sim.trace[3].modelAfter!, /Approved: true/);
  for (const text of ["include: [../notes.md]", '"inclu\\u0064e": [notes.md]', "x: &a {}\ny: *a", "x: !local path", "x: 1\n---\nx: 2"]) {
    assert.ok(!singleDocument(text), text);
  }
  assert.ok(!Value.Check(workshopParams, { action: "diff", root, before: "../notes.md" }));
  assert.match(baseline(), /Sketch the event timeline/);
  await withWorkshopBase(async (arm) => {
    const guide = await arm.workshop(repo, { action: "guide" });
    assert.equal(guide.isError, false);
    assert.equal(hash(guide.text), arm.files["core/knowledge/workshop/guide.md"]);
  });
  console.log(`Offline calibration passed: ${Object.keys(fixtures).length} fixtures; structural, consent and readiness evidence stay separate.`);
}

async function compare(
  names: readonly CaseId[],
  base: string,
  original: { system: string; files?: Record<string, string>; workshop?: Workshop },
  liveRun: boolean,
) {
  const worktree = await workshopArm(realpathSync(repo));
  const schedule = names.map((name, i) => ({ name, order: i % 2 ? ["candidate", "base"] as const : ["base", "candidate"] as const }));
  emit({ type: "manifest", base, checkoutHead: git("rev-parse", "HEAD").trim(), baseFiles: original.files, candidateFiles: worktree.files,
    prompts: { base: hash(original.system), candidate: hash(worktree.system) },
    fixtures: Object.fromEntries(names.map((name) => [name, hash([intro, fixtures[name].files, fixtures[name].turns])])),
    sdk: JSON.parse(readFileSync(new URL("../package.json", import.meta.resolve("@earendil-works/pi-coding-agent")), "utf8")).version,
    node: process.version, teml: hash(readFileSync(vendoredTeml, "utf8")), provider, model: modelId, thinkingLevel, turnMs, callLimit, schedule });
  if (liveRun) {
    const live = await subscription();
    for (const { name, order } of schedule) for (const arm of order) {
      const { system, workshop } = arm === "base" ? original : worktree;
      await run(name, arm, system, live, workshop);
    }
  }
}

const [command, selection, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0, "Usage: event-modeling.ts calibrate | key [followup] | inspect [followup] | live [pilot|all|followup|case,case]");
if (command === "calibrate" || command === "key") {
  assert.ok(selection === undefined || (command === "key" && selection === "followup"));
  if (command === "calibrate") await calibrate();
  else for (const [name, { probes, consent, readiness }] of Object.entries(selection === "followup" ? followupCases : cases)) emit({ case: name, probes, consent, readiness });
} else {
  const liveRun = command === "live";
  assert.ok(command === "inspect" || liveRun, "Use calibrate, key, inspect or live");
  if (liveRun) {
    assert.equal(process.env.PEANUT_LIVE, "yes", "Explicit live opt-in required");
    assert.equal(process.env.PI_OFFLINE, "1", "Disable Pi discovery network before using the SDK");
  } else assert.ok(selection === undefined || selection === "followup");
  if (selection === "followup") {
    await withWorkshopBase((arm) => compare(followup, workshopBase, arm, liveRun));
  } else {
    const names = (selection === "all" ? Object.keys(cases) : !selection || selection === "pilot" ? [...pilot] : selection.split(",")) as CaseId[];
    assert.ok(names.length && names.every((name) => Object.hasOwn(cases, name)) && new Set(names).size === names.length, "Unknown or duplicate pilot case; use followup for the newer baseline");
    await compare(names, pilotBase, { system: baseline() }, liveRun);
  }
}
