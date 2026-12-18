All paths below are under `P = ~/.pi/agent/install/releases/1.10.0/node_modules/@earendil-works/pi-coding-agent`. I read the docs, examples and type declarations only; nothing was run or modified.

## 1. Extension API

**Shape and loading** (`P/docs/extensions.md`, Quick Start, line 68):
```ts
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export default function (pi: ExtensionAPI) { /* sync or async */ }
```
- Extensions are loaded as TypeScript through jiti, with no build step.
- Auto-discovered locations are `~/.pi/agent/extensions/*.ts`, `~/.pi/agent/extensions/*/index.ts`, and `.pi/extensions/` (project, only after trust). Settings keys `extensions: []` and `packages: []` add more.
- The factory may run in invocations that never start a session. Start background resources in `session_start` and clean up in `session_shutdown`.

**Package manifest** (`P/docs/packages.md`):
```json
{ "name": "my-pi-package", "keywords": ["pi-package"],
  "pi": { "extensions": ["./src/extension.ts"], "skills": ["./resources/skills"],
          "prompts": ["./resources/prompts/*.md"], "themes": ["./resources/themes/*.json"] } }
```
- Without a manifest, the conventional directories `extensions/`, `skills/`, `prompts/`, `themes/` are picked up.
- Host libraries go in `peerDependencies` with `"*"`, never `dependencies`: `@earendil-works/pi-ai`, `pi-agent-core`, `pi-coding-agent`, `pi-tui`, `typebox`. Otherwise you get duplicate registries.
- Skills and prompts can also be shipped dynamically: `pi.on("resources_discover", () => ({ skillPaths, promptPaths, themePaths }))`.

**Dev install and testing:**
- `pi install ./local-package` loads from the resolved path without copying; `-l` writes to `.pi/settings.json` instead of user settings.
- `pi -e ./my-extension.ts` is a one-off try; `/reload` picks up edits.
- The docs show no dedicated test harness. The installed `pi-goal-x` makes its child-session factory injectable (`createSession?: typeof createAgentSession`) for unit tests.

**Key API** (`extensions.md` "ExtensionAPI Methods", line 1567):
- `pi.registerTool({ name, label, description, promptSnippet, promptGuidelines, parameters: Type.Object(...), execute(toolCallId, params, signal, onUpdate, ctx) })` returns `{ content, details, usage?, isError?, terminate?, structuredContent? }`. `defineTool()` preserves type inference.
- `pi.registerCommand(name, { description, handler: async (args, ctx) => {} })` and `pi.registerFlag(name, {...})` / `pi.getFlag()`.
- `pi.exec(command, args, { signal, timeout, cwd })` returns `{ stdout, stderr, code, killed }` and uses no shell. This fits your stateless pre/post-condition check commands.
- `pi.setModel(model): Promise<boolean>`, `pi.getThinkingLevel()` / `pi.setThinkingLevel()`, `pi.getActiveTools()` / `pi.setActiveTools()`.
- `pi.appendEntry(customType, data)` persists state outside the LLM context; `pi.events` is a cross-extension bus; `pi.getSettings()` returns merged settings.

**Events:**
- Lifecycle: `session_start` (`reason`: startup, reload, new, resume, fork), `session_shutdown`, `model_select`, `thinking_level_select`.
- `before_agent_start` can return `{ message, systemPrompt }`. The docs prefer mutating `event.systemPromptOptions` (`sections`, `promptGuidelines`, `selectedTools`), because replacing the whole prompt causes a cache miss.
- `context` rewrites messages per LLM call.
- `tool_call` can block with `return { block: true, reason }`; a handler error also blocks (fail-safe). Use `isToolCallEventType("bash", event)` to narrow.
- `tool_result` returns a patch such as `{ isError: true }`.

## 2. Sub-agents

**A. Child process** (`P/examples/extensions/subagent/index.ts:389-498`):
```ts
const args = ["--mode", "json", "-p", "--no-session"];
if (model) args.push("--model", model);                 // "provider/id", optional ":<thinking>" suffix
if (...) args.push("--thinking", level);
if (agent.tools?.length) args.push("--tools", agent.tools.join(","));
args.push("--append-system-prompt", tmpPromptPath);     // temp file, mode 0o600
args.push(`Task: ${task}`);
spawn(invocation.command, invocation.args, { cwd, shell: false, stdio: ["ignore","pipe","pipe"] });
```
- `getPiInvocation()` reuses `process.execPath` + `process.argv[1]`, falling back to `pi` on PATH.
- Other useful flags from `P/docs/cli.md`:
  - Prompt and tools: `--system-prompt <text|path>` (replace), `-xt/--exclude-tools`, `-nt`, `-nbt`.
  - Resource isolation: `-ne/--no-extensions` (explicit `-e <path>` still loads), `-ns`, `-np`, `-nc`.
  - Trust and config: `-a/--approve`, `-na`, `--agent-dir`.
- `--tools` with plain names is a full allowlist and covers extension tools. MCP tools are kept unless an entry starts with `mcp__`.

**Agent definitions** (`subagent/agents.ts`) are markdown files with frontmatter parsed by `parseFrontmatter<AgentFrontmatter>()`:
- Fields are `name`, `description`, optional `tools` (comma string or array) and optional `model`; the body is the system prompt.
- Locations are `join(getAgentDir(), "agents")` and the nearest `<CONFIG_DIR_NAME>/agents`; project wins on a name clash.
- The sample agents hard-code model IDs such as `claude-haiku-4-5`, which is exactly what you want to avoid.

**Output and usage capture:**
- Stdout is JSONL of `JsonAgentSessionEvent`; the example handles only `message_end`.
- For assistant messages it sums `message.usage.{input,output,cacheRead,cacheWrite}` and `usage.cost.total`, and records `message.model` and `stopReason`.
- Final output is the last assistant message's text.
- JSON mode does not exit non-zero on a failed response (`P/docs/cli-integration.md`), so inspect `stopReason` (`"error"` / `"aborted"`). Wait for `agent_settled`, not `agent_end`.

**B. RPC:** `pi --mode rpc --no-session`, or `RpcClient` from the package with `promptAndWait()`. It is long-lived and can change models mid-run.

**C. In-process SDK** (`P/docs/sdk.md`, `P/examples/sdk/02-custom-model.ts`, `12-full-control.ts`). The installed `pi-goal-x` auditor (`~/.pi/agent/npm/node_modules/pi-goal-x/extensions/goal-auditor.ts:322-358`) is a working independent-verifier pattern:
```ts
const { session } = await createAgentSession({
  cwd, model, thinkingLevel,
  modelRuntime,                                  // reuse the parent's
  resourceLoader,                                // DefaultResourceLoader({ cwd, agentDir, settingsManager, systemPrompt })
  sessionManager: SessionManager.inMemory(cwd),
  settingsManager: SettingsManager.inMemory({ compaction: { enabled: false } }),
  tools: ["read", "grep", "find", "ls", "bash"],
});
session.subscribe(e => { if (e.type === "message_end") ... });
await session.prompt(text); session.getLastAssistantText(); session.dispose();
```
- It obtains the parent runtime with `(ctx.modelRegistry as unknown as { runtime?: ModelRuntime }).runtime`. That is an unofficial cast, not a documented API.
- It enforces a timeout and a tool-call cap via `session.abort()`.
- `DefaultResourceLoader` also takes `extensionFactories`, `additionalExtensionPaths`, `systemPromptOverride` and `appendSystemPromptOverride`.
- SDK sessions do not load the built-in codemode, tool_search or MCP extensions unless you add them.

**Limitations of the example** (its README and code):
- Child usage is shown in tool details but "is not added to the calling session's usage totals". Fix this by returning `usage` from `execute`, or with `pi.appendUsage({ kind: "subagent", provider, model, usage, note })`.
- There is no per-agent thinking field, no timeout and no structured result.
- Parallel mode is capped at 8 tasks with 4 concurrent.
- Output is truncated at 50 KB / 2000 lines.
- `ctx.hasUI` is false in print/json children, so they cannot prompt.
- `execute` signals failure through a `tool_result` hook that returns `{ isError: true }`.

**Nested dispatch:** possible. The child is an ordinary `pi` process and the example does not pass `--no-extensions`, so it loads the user's extensions and packages. A "project manager" child will have your dispatch tool if its `--tools` allowlist includes it.
- Nothing limits depth; I found no built-in guard, so add your own (for example an env var counter).
- Project-local extensions load in a child only if trust is saved, `defaultProjectTrust` is `"always"`, or you pass `--approve`. Non-interactive modes skip the prompt.

## 3. Models and effort

**Enumerating** (`P/dist/core/model-registry.d.ts:25-53`), via `ctx.modelRegistry`:
- `getAll()`, `getAvailable()` (models with usable auth), `find(provider, modelId)`, `hasConfiguredAuth(model)`, `isUsingOAuth(model)`, `getProvider()`.
- `streamSimple()` / `complete()` for direct calls; `findOfType("classifier", …)`, `getAvailableOfType()`, `classify()` for decision models.
- `ctx.scopedModels` reflects the user's `enabledModels` / `--models`; `ctx.model` and `ctx.thinkingLevel` are the current selection.

**Metadata** (`pi-ai/dist/types.d.ts:671-715`):
- Fields: `id`, `name`, `api`, `provider`, `baseUrl`, `input`, `cost`, `reasoning: boolean`, `thinkingLevelMap`, `contextWindow`, `maxTokens`.
- Cost is `{input, output, cacheRead, cacheWrite}` in USD per million tokens, with optional tiers.
- There is no explicit local/remote flag. You would have to infer it from `provider` / `baseUrl`, or let the user declare it.
- On this machine `~/.pi/agent/models.json` has a `splash` provider (`openai-completions`) with `qwen4-unbound`, `reasoning: true`, `contextWindow: 65536` and no cost set.

**Thinking levels:** `off | minimal | low | medium | high | xhigh | max`, clamped to the model. `xhigh` and `max` are offered only when `thinkingLevelMap` maps them. Relevant settings are `defaultThinkingLevel`, `modelThinkingLevels` and `thinkingBudgets`.

**Setting model and level:**
- Current session: `pi.setModel()` / `pi.setThinkingLevel()`.
- Child process: `--model provider/id --thinking level`.
- SDK: the `model` and `thinkingLevel` options.

**Virtual models** (`P/docs/virtual-models.md`):
```ts
pi.registerVirtualModel({ provider: "router", id: "auto", name: "Auto", thinkingLevels: ["low","high"],
  route(request, ctx) { return { model: ctx.modelRegistry.find("anthropic", id)!, thinkingLevel: "medium" }; } });
```
- They appear in `/model`, `--model`, scoped models and settings.
- `route()` runs per request; `request.reason` is one of `user | continuation | retry | direct`.
- A virtual model cannot route to another virtual model.
- They could serve as tiers: your extension could register, say, `contract/fast` and `contract/strong` whose `route()` reads the user's mapping. Then `--model contract/strong` works in children too, as long as the extension is loaded there.
- A plain alias table resolved to `provider/id` before spawning is simpler and does not need the extension in the child.

**llama.cpp** (`P/docs/llama-cpp.md`): `/login llama.cpp`, or `LLAMA_BASE_URL` (default `http://127.0.0.1:9931`) and `LLAMA_API_KEY`. Thinking levels are read from the chat template. Other local servers go in `models.json` under `providers.<id>` with `baseUrl`, `api`, and `models[]` (`id`, `reasoning`, `contextWindow`, `cost`, …).

**Non-LLM models:** decision models are invisible in `/model`. Extensions call `ctx.modelRegistry.classify(model, { state, questions })` with `bool`, `choice` or `score` questions; `result.usage` carries cost.

**Cost per task:** yes. Every assistant message carries `usage`, and `usage.cost.total` is the provider-billed amount when `totalFromProvider` is true, otherwise a catalog estimate. Models with no catalog cost report zero, which applies to your local model.

## 4. Structured output

`P/examples/extensions/structured-output.ts` registers a tool whose typed parameters are the result, and returns `terminate: true` to skip the follow-up LLM turn:
```ts
parameters: Type.Object({ headline: Type.String(), summary: Type.String(), actionItems: Type.Array(Type.String()) }),
async execute(_id, params) { return { content: [...], details: {...params}, terminate: true }; }
```
- For your case, define something like `report_result` with `status: StringEnum(["done","refused"])` and `reasons: Type.Array(Type.String())`.
- The parent can read the typed value from the child's `tool_execution_*` events or the `toolResult` message details, or in-process via a closure in `customTools`.
- JSON mode itself does not constrain the model's response format, and `Type.Refine()` is not run. Validate the result and treat a missing call as failure.

## 5. Config storage

- There is no extension-settings namespace in `settings.json` documented.
- The convention in `P/examples/extensions/preset.ts:71-72` is `join(getAgentDir(), "presets.json")` for global and `join(cwd, CONFIG_DIR_NAME, "presets.json")` for project, with project overriding.
- Use `CONFIG_DIR_NAME` and `getAgentDir()`, not literal paths; they honour `PI_CODING_AGENT_DIR` and `--agent-dir`.
- Call `ctx.isProjectTrusted()` before reading project-local config.
- The installed `pi-goal-x` likewise keeps `~/.pi/agent/pi-goal-x-trusted-verify.json`.
- `pi.getSettings()` returns a copy of the merged pi settings.

## 6. Pitfalls

- **Trust** (`P/docs/security.md`): extensions execute inside the pi process with full OS permissions. Project trust gates `.pi/*` resources but not tool access. `AGENTS.md` loads regardless of trust.
- **Project-defined agents:** the example requires `ctx.ui.confirm` for project agents unless the project is trusted. Yours also carry shell check commands, so this matters more.
- **Tool allowlists are not a sandbox:** a child with `bash` can do anything.
- **Context cost:** every registered tool's schema, `promptSnippet` and `promptGuidelines` sit in the prompt. `defaultActive: false` and the `deferred` / `hidden` exposure modes reduce this.
- **Prompt cache:** replacing `systemPrompt` in `before_agent_start`, or switching models mid-session, loses the cache.
- **Compaction:** children compact on their own. `pi-goal-x` disables it for its verifier with `SettingsManager.inMemory({ compaction: { enabled: false } })`.
- **Secrets:** sessions can contain credentials. The example writes child prompts to `0o600` temp files and deletes them.
- **Abort:** forward the tool's `signal` to children; the example sends SIGTERM, then SIGKILL after 5 s.

Not read in depth: `P/docs/rpc-commands.md`, `compaction.md`, `providers.md`, the `P/examples/extensions/jev-router.ts` body beyond its registry calls, and whichever package provides `acp_delegate` (the only match was inside the `billion-context` bundle, which I did not open).