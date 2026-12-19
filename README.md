# Peanut

A pi extension for software development with role contracts instead of a fixed
workflow. A role specifies what must already be true, what it must leave true,
which tools it can use and the engineering constraints that matter to it.

## Where to look

- [Product](PRODUCT.md): purpose, scope and limits of this personal workbench.
- [Architecture](ARCHITECTURE.md): constraints for new and modified code;
  [decision records](docs/adr/README.md) explain why and when to revisit.
- [Roadmap](ROADMAP.md): future work, including [proposed judgment evaluations](docs/research/decision-authority.md).
  See [behavioral comparisons](eval/README.md) for observed results and limits.

## Development

With Nix flakes enabled, run `nix develop` from the checkout root. The shell
provides Node, npm, pi and the locked dependencies; skip `npm ci` in this shell.
Run `nix flake check` for the same checks as CI or `nix build .#package` for
`result/pi-peanut-<version>.tgz`. See [private development and recovery](docs/releases.md)
for individual targets, prerequisites and recovery.

## Try it

This is a private experimental workbench. Publication is suspended; npm
contains earlier releases only. Try a local checkout without Nix as follows.

Requires Git, Node 22.24 or newer and `pi` on PATH (tested on Linux with pi
1.10.0). In the Peanut checkout run `npm ci`. Then, from a trusted Git project:

```sh
pi -e /absolute/path/to/peanut
```

For persistent use, install a separate verified snapshot, not the editing tree.
Peanut needs no server, separate TEML installation or other plugin. The default
model must be available to a fresh child pi without other extensions.

### First run

1. Type `/peanut` for help. In an interactive session run `/peanut setup`.
   Choose a conversation with your session model or use the menus without AI.
   The guide sends model IDs, catalog details, pi host CPU/RAM information and
   your answers and current assignments to the session provider (up to nine calls, possibly billable).
   Never enter secrets. If the guide can't continue, the menus still work.

   - Running your own model server? Choose **Yes** and pick local models in
     preference order. Running pi locally alone doesn't count. Choose **Not sure**
     for help. A configured model isn't assumed to be local.
   - Check only models you know your subscription covers. **Prefer** favors a
     provider without claiming coverage. Use Enter to toggle items, **Done** to
     keep checked items, or Escape to cancel. Large lists offer a provider filter.
   - Pick more room for large tasks or lower listed input prices. Peanut remembers
     these choices in `setup` and exact coverage in `subscriptions` for reruns.

   Peanut uses pi's available reasoning models
   with room for the largest role prompt. In guided mode restrict permitted
   routes for this proposal, including substitutes and escalation. This does
   not restrict the guide itself or a separately configured classifier. Share
   relevant hardware and comparable `/peanut report` summaries if appropriate;
   Peanut never automatically uploads the log. The guide can abstain, or choose
   tier lists, effort levels and role overrides. Challenge the proposal up to
   three times before preview. Check every change against the existing file.
   Unmentioned role overrides persist; global effort changes can affect them.
   A rerun requires selecting route restrictions again. Free text is advice,
   not an enforceable budget or network policy.

   Without AI the preference rules favor local for light, covered for standard
   and session for strong, with context or input price as fallback heuristics.
   Neither predicts task success. Alternatively choose explicit descending
   context order for every tier. These rules leave role and effort overrides alone.

2. From a trusted project root run `/peanut init`. It reads package scripts,
   npm/pnpm/Yarn lockfiles and conventional test directories, without running
   commands. It preserves your settings and asks for missing checks or a test
   glob. Review commands carefully: workers can run them after setup.
3. Both commands show the path and exact JSON. Escape or decline to leave the
   file alone. Run `/peanut models` to check all eight choices, fallback reasons,
   thinking levels and role plus AGENTS.md sizes. Project context or a large
   request can rule out a model that fit at setup.

### Work and reassess

- `/role facilitator` starts a conversation about the intended behaviour and
  event model. Human approval is required, not inferred from schema validity.
- `/role project-manager` lets pi choose a proportionate approach to a direct
  request or approved slice. Ask it, for example, to _deliver AddNote locally,
  without pushing_. A role change applies to subsequent messages; give the
  objective **after** switching. `conclude` checks its result.
- Interactive roles keep active extension tools (including bili) and restrict
  core tools and `dispatch` at execution time. Forbidden tools remain visible,
  but pi rejects their calls even after another extension reactivates them.
  Only `conclude` is added on entry; disabling it prevents verification until
  restored. Extras are not permission to bypass role limits.
  Dispatched children still get only their own tools and `finish`.
- `/role off` restores the prior model and effort and undoes Peanut's tool
  changes without resetting unrelated tools. Re-enter roles after reload. If another extension resets
  tools, check the active list with the role off and reload the intended
  extensions. Peanut does not control compaction; for bili 0.1.219, manual
  `/compact` is outside its automatic cancellation hook.
- Even without a selected role you can ask pi to use `dispatch` with a role,
  objective, boundary and expected result. Available workers: `test-writer`,
  `implementer`, `reviewer`, `investigator`, `deliverer`. The `verifier` runs
  automatically in a separate read-only process. Don't ask read-only agents
  to run shell commands; include relevant command evidence in the brief.
- `/peanut report` groups attempts by starting role, model and thinking level.
  Compare similar work at the same effort. Try another model via a personal
  override and collect at least three dispatches per variant. Peanut suggests
  a trial only for lower cost, time **and** tokens per verified result with no
  worse verification, retry or escalation rates. Failed work counts. The report
  never changes routing. Estimates are not bills or remaining subscription
  quota. Covered calls count child launches and classifier invocations matching
  your list, not individual API requests. Their token totals are observed usage,
  not a provider's quota meter. Earlier logs can't establish coverage. Missing
  usage or zero cost/token totals prevent cost-based recommendations.
  Explicit `warmup` labels (`cold` or `warm`) are shown separately;
  pi does not supply them by default, so slow starts remain unknown.

See [the onboarding trial](docs/onboarding.md) for real results and limitations.

## Project settings

Create `.pi/peanut.json` at the working directory root. Example for a Node project:

```json
{
  "checks": { "test": "node --test", "static": "npm run check" },
  "paths": { "tests": ["**/*.test.mjs", "test/**"] },
  "model": "docs/event-models/notes.teml.yaml",
  "slices": ["AddNote"],
  "context": true,
  "roles": { "investigator": { "context": false } }
}
```

Use commands that terminate, return nonzero on failure and check the whole relevant
scope. Only configure checks that exist. Missing required commands or path groups
refuse dispatch. Path checks use Node glob matching and compare the index, dirty
and non-ignored untracked files with an in-memory baseline. They detect, not
prevent, edits. Ignored files and changes made and undone are not covered.

Omit `model` and `slices` for unmodelled work. For modelled work select the
current slices; the built-in checks validate the model with [pinned TEML](vendor/README.md)
and require literal `meta.Approved: true` on each selected root-file slice.
The flag records a decision; it cannot prove who made it. Approval lookup does
not follow split-file includes. The facilitator needs a model path and selected
slices by conclusion. The CLI can also run directly: `node /path/to/peanut/vendor/teml.mjs check model.teml.yaml`.

`context: false` disables pi context-file discovery for a child (including inherited
files), not for the interactive session. Defaults to true. Sizes in `/peanut models`
exclude inherited instructions, pi's own prompt and tool schemas.

## Personal model mapping

Optional `~/.pi/agent/peanut.json` (or pi's configured agent directory):

```json
{
  "capability": {
    "light": ["local/small", "vendor/fast"],
    "standard": ["vendor/general"],
    "strong": ["vendor/best"]
  },
  "effort": { "low": "low", "medium": "medium", "high": "high" },
  "roles": { "implementer": { "capability": "light" } },
  "classifier": "typesafe/jev-latest"
}
```

Replace placeholders with `provider/id` entries from `pi --list-models`.
A missing tier uses the session model. An explicit list uses the first available
catalogue entry with room for the estimated prompt and a reserve; no matching
entry is an error. Catalogue availability doesn't guarantee a server is online.
Setup lists supported thinking levels. `/peanut models` shows the mapped request
and effective level (`requested→effective`) using pi's model catalogue. New
measurements use the effective level; older logs may contain requested levels.
A role override is for a measured trial,
not a recommendation to move all implementation to a cheaper model.

For Jev, configure the classifier and authenticate in pi. Brief and result text
(and for delivery, commit context) go to that service. Peanut asks about missing
intent, risk, open decisions and commit rationale. Risk flags require strong
review without cheaper role overrides. A detected business decision stops for
human input. With no classifier or on error, Peanut still runs local checks and
independent verification, with no extra classifier-triggered review or shortcut.

## What is enforced

Role files in `agents/` contain YAML front matter and a short purpose. Each
`pre` or `post` entry has `say` and optionally a `check`; see `agents/implementer.md`.
Shared `knowledge/` topics are included only by name. Run `npm test` and
`npm run check` after editing. More: [original plan](docs/plan.md), [trial](docs/trial/README.md).

A failed pre-check returns the reason before starting a worker. Prose preconditions
rely on the worker. A `done` claim must pass the live post-checks and independent
verdicts. A failure gets one same-role retry with the prior summary, bounded tool
observations and failure evidence, then one fresh attempt per higher tier. Each
attempt uses a new ephemeral process, not a persistent transcript. Refusal,
blocking, cancellation or missing `finish` stops the dispatch. No automatic reset.
Interactive checking depends on `conclude`; it returns failures to the interactive
agent for correction rather than taking over the conversation.

Dispatch is serialized within a pi session. Use one writer per working tree.
Children disable extension discovery, skills and MCP. This is **not a sandbox**:
project check commands and agents with shell access run as you. Use trusted
repositories only. External delivery requires explicit authorization by policy;
there is no OS-level network or Git restriction.

`peanut.jsonl` in the agent directory contains measurement rows, not prompts or a
workflow ledger. Delete it to start a fresh comparison. Cost per success includes
failed dispatches, retries, triage, review and verification attributed to the
starting role/model. Time is elapsed dispatch time. Parent chat, setup, hardware
and models with no catalogue price are not priced. Interactive rows cover only
`conclude`, not the conversation. Compare similar tasks, speed and pass rates,
not token prices alone.
