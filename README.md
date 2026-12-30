# Peanut

A pi extension and OpenCode V2 plugin for software development with role
contracts instead of a fixed workflow. A role specifies what must already be
true, what it must leave true, which tools it can use and the engineering
constraints that matter to it.

## Where to look

- [Product](PRODUCT.md): purpose, scope and limits of this personal workbench.
- [Architecture](ARCHITECTURE.md): constraints for new and modified code;
  [decision records](docs/adr/README.md) explain why and when to revisit.
- [Roadmap](ROADMAP.md): future work, including [proposed judgment evaluations](docs/research/decision-authority.md).
  See [behavioral comparisons](eval/README.md) for observed results and limits.

## Repository layout

- `core/` (`peanut-core`): shared role contracts (`agents/`), knowledge topics
  (`knowledge/`), pinned TEML (`vendor/`), Git/TEML/path checks, exact-patch
  review, calibration math, setup engine, and accounting.
- `packages/pi` (`pi-peanut`): pi extension, CLI subprocess worker runner,
  pi-tui review/setup UI, `pi-goal-x`, Rex sidebar, and `peanut_reload`.
- `packages/opencode` (`opencode-peanut`): OpenCode V2 server plugin (`.`),
  typed RPC contract (`./rpc`), and OpenTUI/SolidJS TUI plugin (`./tui`).

## Development

With Nix flakes enabled, run `nix develop` from the checkout root. The shell
provides Node, npm, pi and the locked dependencies; skip `npm ci` in this shell.
Run `nix flake check` for the same checks as CI, `nix build .#pi-package` for
`pi-peanut-<version>.tgz`, or `nix build .#opencode-package` for
`opencode-peanut-<version>.tgz`. See [development, releases and recovery](docs/releases.md)
for individual targets, prerequisites and recovery.

## Try it

### In pi

Install the latest public release with `pi install npm:pi-peanut`. Restart pi
or use `/reload`. The default branch can be ahead of the published version.

Requires Git, Node 22.24 or newer and `pi` on PATH (tested on Linux with pi
1.10.0). To try an unreleased checkout instead, run `npm ci` in that checkout
outside the Nix shell. Then, from a trusted Git project:

```sh
pi -e /absolute/path/to/peanut/packages/pi
```

### In OpenCode V2

Add `opencode-peanut` (or a local checkout path to `packages/opencode`) to
`plugins` in `~/.config/opencode/opencode.jsonc` or your project's
`opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["opencode-peanut"]
}
```

For an unreleased checkout, run `npm ci` first and point to the local package:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/peanut/packages/opencode"]
}
```

One entry loads both the server plugin (`.`) and the TUI plugin (`./tui`).
OpenCode enforces role tool limits through its permission rules and hooks
(including nested Code Mode calls and `patch`), runs dispatched workers and
verifiers in isolated ephemeral sessions, uses native `decision` models for
optional classifier triage, and stores personal model mappings and logs in
`~/.config/opencode/peanut.json` and `~/.config/opencode/peanut.jsonl`.
`pi-goal-x`, the Rex goal sidebar, and `peanut_reload` are pi-only.

For persistent local development, install a separate verified snapshot, not
the editing tree. Use only one Peanut source at a time.
Peanut needs no server, separate TEML installation or other plugin. The default
model must be available to a fresh child pi without other extensions.

### Goals and the Rex sidebar

Peanut includes [pi-goal-x](https://github.com/tmonk/pi-goal-x). Use `/goal`
for planning, task tracking and completion audits, in Rex or in any other
terminal. If you installed pi-goal-x separately, remove that installation
with `pi remove npm:pi-goal-x` (add `--local` for a project install), or stop
loading its standalone extension path. Restart pi; your existing goal data
and settings are unchanged. Loading both copies gives duplicate commands.

**In a Rex terminal**, press **Alt+G** in pi to show or hide the read-only
**Goals** pane. It splits the terminal on the right without moving the focus,
so the conversation reflows. The pane shows the focused goal, status, blockers,
progress and task tree. Focus the pane to scroll with the arrow keys or Page
Up/Down; Escape there closes it. Closing, reloading or switching the pi session
also closes the pane. The sidebar requires Node-based pi in an interactive
Rex session; there is no shortcut outside Rex, in headless pi, or in the
standalone Bun executable. Launch pi with `PEANUT_GOAL_SIDEBAR_KEY=ctrl+alt+g` to change the
shortcut, or `PEANUT_GOAL_SIDEBAR_KEY=off` to disable it.

To avoid duplicating tasks above the editor, set `dashboard.mode` to `"line"`
in your [pi-goal-x settings](https://github.com/tmonk/pi-goal-x/blob/main/docs/customising.md).
Peanut does not change this setting automatically.

### First run

Run `/peanut setup` in an interactive pi session. Or start with a question:

```text
/peanut setup Can we use my new local model for implementation only?
/peanut init Which test command should we use for this repository?
```

These start the same conversation. `init` focuses it on the project. Ask about
unfamiliar terms, change a constraint or request a revision at any time. You can
configure personal settings, project settings, both or neither. The agent can
inspect available models, existing settings and trusted project sources. The
session provider sees the conversation and tool results; calls may be billable.
Use an appropriate session and never share secrets. Other extensions aren't a
sandbox. Peanut does not run discovered commands during setup.

- `/peanut evidence` shares an aggregate report with the session model, not raw
  logs. Compare similar verified jobs, including failed attempts and retries.
- `/peanut allow provider/id provider/other` restricts personal proposal routes,
  including substitutes, until setup ends. It clears any pending personal draft;
  ask for a new one. It doesn't restrict the guide or classifier. Preferences
  expressed in chat aren't enforceable budgets. Confirm exact subscription
  coverage; a provider preference or running pi locally doesn't establish it.
- `/peanut review personal` or `/peanut review project` opens one pending draft
  in a full-screen review with controls at the bottom. Check the destination and
  complete JSON, especially commands that workers will run as you. Use arrows,
  PgUp/PgDn, Home/End and **D** for diff.
  **Esc** returns to discussion without losing the draft. **R** opens a separate
  confirmation; **Y** writes that file only. Enter or Escape declines. Resize if
  prompted. A changed baseline requires a new draft. Chat assent cannot save.
- `/peanut done` leaves setup and discards pending drafts. Saved files stay put.
  `/peanut models` shows effective assignments, context sizes and fallback reasons.
  Global thinking changes can affect existing overrides. Project context and actual
  task size can rule out a candidate that fit at setup.

**Without AI:** outside setup use `/peanut manual personal` for local and
subscription pickers and context/price heuristics, `/peanut manual sort` for
explicit descending context order, or `/peanut manual project` for package-script
and test-directory discovery with prompts for missing values. These paths open
review directly; Escape cancels. See [terminal and conversation trials](docs/setup-trial.md).

### Work and reassess

In a trusted project with `.pi/peanut.json`, a session coordinates by default;
you don't choose a role. With no contract active, pi discusses, investigates and
advises with its normal tools and nothing has to be concluded. When your request
is modelling or delivery work, pi adopts the facilitator or project-manager
contract itself and returns to coordination when the work stops fitting. Each
switch shows one line naming the role, the reason and the model change; the
role's model policy applies from the next model request. The line also says when
a contract was left without a verified conclusion. A switch is never approval:
slice approval and unresolved decisions stay yours. Projects without Peanut
configuration, and untrusted projects, stay plain pi. See the
[live observation](eval/auto-role.md) for one run and its cost.

`/role` is an optional override:

- `/role facilitator` or `/role project-manager` pins that role and stops
  automatic switching.
- `/role auto` returns to automatic coordination.
- `/role off` gives plain pi until `/role auto`. A new, resumed or reloaded
  session starts in automatic coordination again.

pi can only switch on its own when Peanut's `switch_role` and `conclude` tools
are available. A `--tools` list that omits them leaves `/role` as the only way
to adopt a contract.

Local `conclude` runs the configured checks and requires a new commit. For an
explicitly authorized PR, merge or release, the manager specifies `scope: "pr"`,
`"merge"` or `"release"` and cites and excerpts the current forge or registry
records for the exact revisions. Peanut assesses the supplied evidence; it doesn't poll or track external
state, and the local checkout need not match the delivered revision.

**Upgrading from the delivery-observer pilot:** Remove `deliveryObserver` from
project configuration and `delivery` from any tool allowlist. Old observer
registrations and delivery records are no longer read; there is nothing to
migrate. Check outstanding work in Git and your forge.

For a small, already-approved repair you can handle in one session, start with
plain pi (`/role off`). Peanut's `/peanut report start` and
`/peanut report end` still measure the assignment. State the same tests, evidence,
review and approval requirements in the request; role-off mode doesn't enforce
them for you. Keep the project-manager or a separate independent review when
the project requires it or when scope, risk or the result warrants another
perspective. A mode switch isn't approval to proceed. See the
[matched engineering trial](eval/engineering.md) for the evidence and limits.

- The facilitator works through a concrete journey, sketches what actors see,
  and develops examples with stakeholders in the evolving TEML model. In Pi
  and OpenCode, its `workshop` tool loads an original `guide` or `example`,
  `check`s a canonical `root` and its included files, `render`s it as an SVG in
  a private local temp directory, or shows a source `diff` against an earlier
  `before` root and its parts. Use relative paths. Pi reads from the
  project. In OpenCode, model-file actions require a verified local working
  directory (currently OpenCode 2.6.7 on Linux). Peanut asks OpenCode for read
  permission on each file, opens only the exact requested regular file and
  refuses symlinked paths. Remote workspaces and unverified hosts can still
  use `guide` and `example`. The bundled TEML CLI runs on the host without a
  shell or an external viewer; the SVG stays on that host's disk.
  Source diffs and diagnostics enter the session's model context and
  can reach the configured model provider. Before reading or comparing a
  private model, use a model route approved for that data. Project trust and
  file access aren't permission to disclose it. These diagnostics don't
  establish information completeness, business correctness, consent or
  authorization. A useful draft can be handed back without calling it ready.
- The project-manager lets pi choose a proportionate approach to a direct
  request or approved slice. Ask, for example, to _deliver AddNote locally,
  without pushing_. `conclude` checks its result. After `/role <name>`, the
  change applies to subsequent messages; give the objective **after** switching.
- Interactive roles keep active extension tools (including bili) and restrict
  core tools and `dispatch` at execution time. Forbidden tools remain visible,
  but pi rejects their calls even after another extension reactivates them.
  Peanut adds `conclude` on entry and, during automatic coordination,
  `switch_role`; disabling `conclude` prevents verification until
  restored. Extras are not permission to bypass role limits.
  Dispatched children still get only their own tools and `finish`.
- `/role off` and `/role auto` restore the prior model and effort (with a
  warning if that model can no longer be selected) and undo
  Peanut's tool changes without resetting unrelated tools. Leave an active role
  before reload; a reloaded session starts in automatic coordination. An agent can
  [request reload of a verified local update](docs/releases.md#request-a-reload-from-chat),
  but cannot approve it. If another extension resets
  tools, check the active list with the role off and reload the intended
  extensions. Peanut does not control compaction; for bili 0.1.219, manual
  `/compact` is outside its automatic cancellation hook.
- You can ask pi to use `dispatch` with a role, objective, boundary and expected
  result. Available workers: `test-writer`,
  `implementer`, `reviewer`, `investigator`, `deliverer`. The `verifier` runs
  automatically in a separate read-only process. Don't ask read-only agents
  to run shell commands; include relevant command evidence in the brief.
- For exact review in a trusted project, dispatch `reviewer` with `patch: "staged"`
  for HEAD to the index, or `patch: "head"` with `patchBase` naming an ancestor
  commit or ref for the committed diff. Set `wholePatch: true` only if the human
  agreed to send that entire diff to the review models. Peanut sends the same
  pinned diff to reviewer and verifier, or fails
  rather than truncating it. Omit `patch` for files-only review. A result
  identifies the input; it is not approval or proof of delivery.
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

Create `.peanut.json` at the working directory root (existing `.pi/peanut.json`
files continue to be read and updated in place on both pi and OpenCode).
Example for a Node project:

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
current slices; the built-in checks validate the model with [pinned TEML](core/vendor/README.md)
and require literal `meta.Approved: true` on each selected root-file slice.
The flag records a decision; it cannot prove who made it. Approval lookup does
not follow split-file includes. The facilitator needs a model path and selected
slices by conclusion. From a source checkout the CLI can also run directly:
`node /path/to/peanut/core/vendor/teml.mjs check model.teml.yaml`.

`context: false` disables pi context-file discovery for a child (including inherited
files), not for the interactive session. Defaults to true. Sizes in `/peanut models`
exclude inherited instructions, pi's own prompt and tool schemas.

## Personal model mapping

Optional `~/.pi/agent/peanut.json` (or pi's configured agent directory) for pi,
or `~/.config/opencode/peanut.json` (respecting `XDG_CONFIG_HOME`) for OpenCode:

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
repositories only. External delivery requires explicit user authorization of the
action or outcome and its target. Policy can constrain that authority, not grant
it. There is no OS-level network or Git restriction.

To measure one whole assignment, run `/peanut report start` before preparation
and `/peanut report end` after the last turn settles. Keep unrelated work outside
those markers. `/peanut report` displays the closed report until the next
assignment or session switch; `/peanut report history` retains the historical
model-calibration view. The assignment report includes wall time (including
pauses), coordinator and nested role usage, observed verification outcomes and
known gaps. Coordinator route lines break down the parent total by provider,
model and requested pi thinking level; an arrow shows a differing response model.
These are subtotals, not extra usage or proof of which contract was active.
It reports estimates and recorded usage, not actual charges or
unobserved retries. If there is no assignment report, `/peanut report` shows
historical calibration as before.

To trial a less expensive manager, override only `roles.project-manager.capability`
in your personal mapping and check `/peanut models` before the next role entry.
Keep independent review, verification and acceptance criteria fixed. Prefer direct
work for a cohesive change; delegate to replace a distinct pass or get independent
judgment, not to hit a quota. For each comparable delivery, save the closed report
before switching sessions and note acceptance, retries, human corrections and later
rework. Count failed attempts too. Compare total usage and time per accepted result,
not just the manager's token rate. Investigate any missed requirement or lost owner
decision before trying lower effort; escalate unresolved risks rather than repeating
an unchanged attempt. Restore the prior override to roll back.

`peanut.jsonl` in the agent directory contains measurement rows, not prompts or a
workflow ledger. Delete it to start a fresh comparison. Cost per success includes
failed dispatches, retries, triage, review and verification attributed to the
starting role/model. Time is elapsed dispatch time. Parent chat, setup, hardware
and models with no catalogue price are not priced. Interactive rows cover only
`conclude`, not the conversation. Compare similar tasks, speed and pass rates,
not token prices alone.
