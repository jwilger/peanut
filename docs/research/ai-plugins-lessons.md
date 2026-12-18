# ai-plugins investigation: what to carry into a contract-based pi extension

Scope: I read `docs/rules/*`, `AGENTS.md`, `CONTRIBUTING.md`, the ADRs you named, `TROUBLESHOOTING.md`, the Pi audit, model-routing, the agents, event-modeling and most of the named skills in full. I only skimmed `final-review/SKILL.md`, `delivery/SKILL.md`, `recovery.md`, `checkpoint-v1.md`, `change-preflight` and `ci-failure-follow-up`. I did not open `workflow-rules.md`, `review.md`, `delivery-workflow/SKILL.md`, `mcp-protocol.md`, the advisor playbook or `evals/`. Paths are relative to `../ai-plugins`; `DS` = `plugins/development-system`, `DD` = `DS/components/development-discipline`.

## 1. Engineering values to keep (constraints and outcomes only)

**Overarching** (`docs/rules/README.md`)
- "never take quality shortcuts to save time."
- Guardrails stay harness-agnostic: `AGENTS.md` plus `docs/rules/`, with harness files as thin pointers (`DS/components/engineering-standards/skills/engineering-standards/SKILL.md`).

**Discovery / event modeling** (`plugins/event-modeling/skills/event-modeling/references/workshop.md`, `docs/adr/0033-event-modeling.md`)
- Unresolved business decisions are found before implementation, not at delivery.
- The agent never silently chooses "a rule, actor, failure response or source of data"; open questions stay visible and suggestions are labelled as proposals.
- "Only humans approve behavior." Approval is `meta.Approved: true` per slice and is never inferred from a passing check.
- Editing behaviour or dependencies clears approval on the affected slices.
- If code contradicts the model, stop and resolve the discrepancy.

**Planning / slicing** (`docs/rules/testing.md`, `docs/rules/workflow-and-commits.md`, `AGENTS.md` backlog section)
- "Vertical slices, not layers." Each unit delivers user-observable behaviour end to end.
- One major change per worktree at a time.
- One-hour scope check: no pushed commit in an hour means ask whether the increment is over-engineered; it "never permits skipping tests, review, or another required gate."
- Backlog is one strict priority order with no ties; causal blockers stay inside the active ticket.
- The advisor recommends a default path rather than neutral menus, prefers smaller scope, and withholds the parent's preferred solution to avoid anchoring (`DS/skills/advisor/SKILL.md`).

**TDD** (`docs/rules/testing.md`, `DD/skills/test-driven-development/SKILL.md`)
- RED is required only for new or changed first-party production behaviour with no existing failing test.
- No RED for docs or metadata, removals, third-party behaviour, committed-file text, CI scripting, simple dev utilities, or covered refactors.
- Tests are black-box through a stable observable boundary (CLI, HTTP, public API, emitted event) and must survive an internal rewrite.
- "RED must fail because the behavior is missing, not because of typos, compile errors, broken setup, or missing fixtures."
- One contract and one failure reason per test; an unexpected pass means the test is invalid.
- Never assert committed repo text or structure, and never test CI definitions: "executing the workflow in CI is the test."
- Removal: change production first, run the unchanged suite, classify each failure; never add an "it's gone" test.
- "If no meaningful product behavior exists, do not invent a test for coverage."
- Reviewers apply the same applicability rules before claiming missing coverage.

**Implementation / architecture**
- Functional core, imperative shell: "The core only ever _describes_ effects — it never performs them." Enforce with the strongest mechanism the stack has (`docs/rules/functional-core-imperative-shell.md`).
- The skill softens this: use a state machine or richer effect type "only when ordering, suspension, or resumption semantics require one."
- EventCore: commands name one domain intent, state holds only the facts needed to decide, events are facts, and there are no aggregates. A verified checker is "necessary but not sufficient"; every allowed and rejected transition still needs behaviour tests.
- Semantic types: "A renamed representation is not a semantic type." Private constructor plus parser, closed sum types, parse once at the boundary. Do not wrap primitives with no domain meaning (`docs/rules/semantic-types.md`).
- Errors are values: `thiserror`, kebab-case machine-readable messages, no `.to_string()` on errors, no blanket `Result<T>` alias (`docs/rules/error-handling.md`).
- Lints: strict by default; each suppression is "a **documented project-policy decision**, not a convenience suppression" (`docs/rules/lints.md`).
- Design for bounded retries, fan-out and I/O growth, idempotent cleanup, and defined stale-state and crash recovery.
- Mutation testing targets 100% of actionable mutants where required, with a documented denominator.
- ADRs only for significant or hard-to-reverse decisions, with rejected alternatives and revisit conditions.
- Standards are recommendations until a project adopts them; "Do not scaffold tools blindly."

**Review** (`docs/adr/0019-proportional-independent-review.md`, `docs/adr/0030-…md`, `DD/skills/receiving-code-review/SKILL.md`)
- Proportional independent review happens before trunk push or a ready PR.
- Default is one complete risk-selected coverage set, with extra samples only for justified consequential risk.
- Review the actual increment; later increments' unmet acceptance criteria are not blockers.
- Source, dependency, baseline or scope changes invalidate the affected evidence.
- "Neither passing CI nor forge approval substitutes for required independent review."
- Feedback is technical input: verify it, then implement or push back; "Do not performatively agree."

**Verification** (`DD/skills/verification-before-completion/SKILL.md`)
- "Evidence comes before claims."
- Evidence is fresh (after the last mutation), authoritative (from the system of record, not an agent summary) and scope-complete.
- "Partial checks prove partial claims only." Pending is neither blocked nor passing.
- Hooks own the gates: do not re-run by hand what `git commit` and `git push` already trigger.

**Commits** (`docs/rules/workflow-and-commits.md`, `DD/skills/rationale-commit-messages/SKILL.md`)
- Commit each coherent green behaviour through the pre-commit hook.
- Conventional Commit subject plus a non-empty body explaining why; a body restating the diff is incomplete.
- No `Co-Authored-By` or other AI-attribution trailers.
- Additive commits by default; amend and force-push each need case-by-case human authorization.
- Commits are signed.

**Delivery / PR / CI**
- User direction comes first, then repo-local policy selects direct-to-trunk, PR/MR or local-only; a specialist may not invent a PR.
- PRs are ready by default; a draft needs explicit instruction for that PR.
- Auto-merge stays off, apart from the ADR-0034 exception.
- Evidence binds to the exact pushed SHA and waits for its terminal result.
- "Failed pushed CI holds unrelated work": diagnose the exact job, step and log, then push only the diagnosed repair or rerun unchanged.
- Never repeat an external effect on assumption; after an uncertain reply, read back.
- GitHub, Forgejo and GitLab are peers.
- "Tools never grant authority." / "Receipts establish evidence, never authority."

**Debugging** (`DD/skills/systematic-debugging/SKILL.md`)
- "Establish a causal mechanism before changing production code."
- Run a discriminating experiment between competing causes, capture a regression test, and avoid speculative bundles.
- Escalate on missing evidence, not on fixed attempt counts (ADR 0030).

**Threat modeling** (`docs/rules/proportional-threat-modeling.md`)
- A finding blocks only with "a concrete trust boundary, a plausible in-model failure, and proportionate impact."
- A local single-owner tool trusts the owner, repo, toolchain and `PATH`.
- Mistakes, stale state, crashes and data loss remain in scope.
- "prefer deleting unnecessary mechanisms and reducing surface area over hardening mechanisms the intended use does not need."

**Evals** (`docs/rules/evals-and-context.md`, `AGENTS.md`, `DS/skills/agentic-systems/SKILL.md`)
- "Effectiveness is eval-driven, not vibes."
- Live evals run only when model-mediated behaviour can change; deterministic behaviour gets deterministic tests.
- A wiring dry run "is not behavior evidence."
- Prefer more distinct cases; repeat a case only for a named metric. "One successful run is not reliability evidence."
- Define the boundary contract (schemas, tool authority, typed failures, abstention) before tuning prompts.

## 2. What to leave behind

| Machinery | What it does | Size |
|---|---|---|
| `development-discipline` MCP server (`DD/rust/`) | Rust/EventCore server with `workspace-reader.status`, `setup.preview/apply`, and about 15 `final_review.*` tools | `src/main.rs` alone is 45,994 lines / 1.86 MB; `src/` 51,635 lines; `tests/` 5,559 |
| Checkpoints (`DS/scripts/checkpoint-operations.mjs`, `write-local-checkpoint.sh`, `record-checkpoint-failure.sh`, `checkpoint-record.jq`, `workflow.sh`) | A `checkpoint-v1` record per task under `<git-common-dir>/development-system/checkpoints/<id>.latest`, advanced by typed transitions with generation and predecessor-SHA compare-and-swap, operation IDs and receipts | 2,405 lines / 81 KB, plus 324, 111 and 99 lines; five reference docs of about 41 KB |
| Terminal review, receipts and journals (`DS/scripts/terminal-review-*.mjs`, `review-assignment-journal.mjs`, `review-coordinator-client.mjs`, `terminal-receipt-publication.mjs`) | Scope hashing, reviewer assignment journal, coordinator client, receipt publication to Tiber | about 2,700 lines |
| GitHub delivery operators (`DS/scripts/github-*.mjs`, `delivery-*.mjs`) | Ruleset readback, auto-merge, repair push, standing-hold guard | about 2,700 lines |
| Pi adapter (`DS/pi/`) | Registers the MCP server, the `development_system_delivery` tool, and the `/development-system` and `/development-system-review` commands; reviewer subprocess and RPC; CI-recovery handoff | 2,182 lines |
| Hook (`DS/hooks/codex.json`) | One `SessionStart` hook with a 900 s timeout that repairs binaries | 18 lines |
| Instruction mass | `final-review/SKILL.md` and its `mcp-protocol.md` | 24.5 KB and 43.6 KB |

`DS/scripts` plus `DS/pi` total 11,373 lines / 397 KB. The tracked plugin is 80,157 lines / 3.35 MB.

**Where it is rigid or cannot recover**
- **Any unexpected state is a hold.** "A malformed, missing, non-atomic or stale local, or mismatched authoritative record is a fail-closed recovery hold: do not edit, commit, push, or infer progress" (`DS/skills/development-workflow/references/recovery.md`).
- **The state machine cannot express a failed commit natively.** A failed pre-commit hook needs a hand-run recovery script taking generation, predecessor digest and an evidence file outside the worktree (`DS/TROUBLESHOOTING.md`, "Recover a failed checkpoint gate").
- **Version coupling strands sessions.** A session "stranded by an older plugin" needs an upgrade, restart and fresh thread, and `final-review` refuses credit unless five capability flags match.
- **Persistence breaks under sandboxing.** Git object and SQLite WAL writes failed, requiring a bubblewrap one-operation replay helper (`docs/adr/0017-…md`).
- **Timers strand work.** The 75-minute review boundary needed a `continue_review` operation, and state folds "dropped updated risk, lens, and clean-minimum material" (ADR 0017).
- **Legacy protocols persist.** V2 three-round sessions coexist with v3 and need `migrate_policy`.
- **The machinery proves less than it costs.** ADR 0003 says instructions and hooks "do not establish caller identity… or authorize repository effects"; ADR 0033 says workflows "cannot authenticate that metadata or prevent direct edits outside the workflow."
- **Host limits bite.** Codex hides MCP tools past 8,000 bytes per tool or 64,000 across all plugins (`DS/TROUBLESHOOTING.md`).
- **Pi parity is still partial.** The audit says the smoke runs "did not exercise recovery from an active CI incident" and were "not a live forge or reviewer-judgment test" (`docs/development-system-pi-delivery-audit.md`).

**Git evidence**
- 884 commits between 2026-06-29 and 2026-12-16: 414 `fix` against 210 `feat`.
- 180 subjects match `repair|recover|stuck|strand|stale|hold|replay|reconcil|resume`.
- There is a run of about 16 consecutive `fix(development-system): … checkpoint …` commits (harden, reconcile, serialize, canonicalize, recheck).
- Other examples: "recover failed checkpoint gates", "recover pending review assignments", "make final-review state resumable", "repair review event appends", "repair MCP binaries at startup", "distinguish response overflow recovery".
- Pi support was retired (`feat!: extract standalone Tiber plugin and retire pi support`) and then restored by ADR 0029.

**The ADRs already point your way**
- ADR 0030: "Avoid fixed attempt counts and mandatory narration"; revisit if "repeated upgrades strand valid work."
- ADR 0019: "No new general orchestration layer is introduced."
- ADR 0031 (worktrees) chose "No timer or daemon" but still needs claims, a sweep and manual reconciliation.

**Worth keeping as thin post-conditions:** exact-SHA CI binding, read back before retrying an external effect, and the human-approval bit. All three can be checked live from Git and the forge without persisted state.

## 3. Model routing

Sources: `DS/skills/model-routing/SKILL.md`, `references/runtime-mappings.md`, `DS/agents/*.toml`.

**Tiers and roles**

| Agent | Tier | Starting scrutiny | Use |
|---|---|---|---|
| `bounded-helper` | bounded | ordinary | Finite inventory or extraction with a separate deterministic check stated up front; read-only |
| `substantive-worker` | standard | ordinary | Specified, reversible implementation and ordinary review |
| `strong-reviewer` | strong | deeper | Read-only architecture, security, human safety, ambiguous diagnosis, readiness |
| `strong-worker` | strong | deeper | Implementation with active architecture, security or destructive stakes |
| `advisor` | strong | deeper | Fuzzy tradeoffs and scope shaping; read-only, may spawn explorers (`max_depth = 2`, `max_threads = 4`) |

**Selection**
- Scrutiny levels are ordinary, deeper and maximum. Maximum needs a named justification: "A severe stake or missing verification evidence alone does not… justify maximum scrutiny."
- Routing is per assignment and passed explicitly at spawn. "Agent definitions describe capabilities and boundaries; they do not pin a model or effort."
- Escalate only the affected responsibility, not the whole task.
- The readiness or completion decision always takes the strong route.
- Never silently substitute a model; a blocked route must name a concrete next action.

**Model names are not hard-coded**
- The optional `[model_routing]` table in `.development-system.toml`, or a file named by `DEVELOPMENT_SYSTEM_MODEL_ROUTING_FILE`, holds `<tier>_model` and `<tier>_<scrutiny>_effort` strings.
- The shipped examples (`"inventory-model-id"`, `"quick"`) are explicitly "illustrative placeholders."
- Precedence: explicit user choice, then the environment file (which replaces the project table rather than merging), then the project table, then runtime evidence.

**Cheap versus strong**
- I found no empirical cheap-versus-strong results in these files, only principles.
- "A model name, family, release date, price, availability listing, or effort setting alone proves no capability tier."
- "increasing effort does not establish a model's capability."
- "Prefer a less costly eligible route only when cost information and fitness evidence support that choice."
- "A small diff alone does not establish eligibility."

**An inconsistency to avoid copying:** `substantive-worker.toml` and `strong-worker.toml` set `sandbox_mode = "read-only"` and describe themselves as "Read-only planner", while their instructions say "You may edit files" and "Implement the… task."

## 4. Event modeling

Sources: `plugins/event-modeling/`.

**Tool**
- `bin/teml` is a 144-line wrapper (`teml.mjs`) over the vendored, pinned official TEML CLI (`vendor/teml.mjs`, 151 KB) and `yaml` 2.9.1.
- It runs offline on Node 18+ with no server, and model files must stay inside the project.

**Commands**

| Command | Effect |
|---|---|
| `check ROOT` | Validates; sketch warnings are distinct from compliance errors |
| `render ROOT -o BOARD.svg` | Draws the board locally |
| `diff OLD NEW` | Markdown comparison, with viewer links stripped |
| `inspect ROOT` | Returns all slices |
| `inspect ROOT NAME…` | Fails unless each named slice has `meta.Approved === true`; returns `{file, names, sha256}`, a digest over the slices and their transitive dependencies |

**File format**
- Models live at `docs/event-models/<domain>.teml.yaml`.
- A sketch is named lists without `apiVersion`.
- A compliant root has `apiVersion: teml.org/v-beta-001`, `metadata.name` and typed props.
- Top-level lists are `types`, `actors`, `screens`, `systems`, `automations`, `aggs`, `views`, `slices` and `include` (one level only).
- Entries are single-key mappings with unique names; the order of `slices` is the timeline.
- A slice carries `meta`, `agg`, `command`, `events` and `specs` (`name`, `given`, `when`, `then`); see `plugins/event-modeling/example.teml.yaml`.

**The four patterns**

| Pattern | Spec shape |
|---|---|
| State change | given events, when command, then events or one named error |
| State view | given events, then exactly one view instance |
| Automation | given events, then issued commands or an empty list; no `when` |
| Translation | an external system triggers an internal command |

**What a facilitator must produce**
- A concrete successful outcome with the story's start and end.
- Past-tense events in the participants' language, arranged on a timeline with alternatives.
- A storyboard per actor, then commands and their accept/reject decisions.
- Every display field traced back to its views, events and inputs.
- Consistency groupings, and automations and translations walked with example values.
- One vertical slice with examples that a human explicitly approves.
- A handoff per approved slice: actor, inputs, public outcome and acceptance examples, with one example expressed as a failing public-interface test.

## 5. Context-budget findings

Sources: `docs/rules/evals-and-context.md`, `docs/adr/0030-…md`, `scripts/check-context-budgets.py`.

**Principle:** "least context that stays effective", via progressive disclosure, triggers-only descriptions and references loaded on demand; "reject context regressions that do not buy proportional effectiveness."

**Enforced UTF-8 byte ceilings** (22-line script, run in marketplace validation)

| Glob | Ceiling (bytes) |
|---|---|
| All public `*/skills/*/SKILL.md` combined | 70,000 |
| `development-workflow/SKILL.md` | 4,800 (currently 4,757) |
| `test-driven-development/SKILL.md` | 6,000 |
| `systematic-debugging/SKILL.md` | 2,000 |
| `development-system/agents/*.toml` combined | 6,200 |
| `development-system/pi/*/SKILL.md` | 3,000 |
| `tiber/skills/*/SKILL.md` | 11,500 |
| `hyprland-computer-control` skills | 3,600 |

**Lessons from ADR 0030**
- The target is a 30% reduction in median input tokens.
- "A smaller skill alone cannot demonstrate the 30% median input-token target": measure matched provider runs "including loaded references and tool output."
- "Check lost successes individually and preserve historical failure cases."
- Revisit when runs show "lost successes or increased total input from extra lookups."

**Lessons from elsewhere**
- The script's own docstring: "Provider usage remains the end-to-end metric."
- Codex repeats server initialization guidance in every tool definition, so repeated guidance is capped at 10,000 bytes (`DS/TROUBLESHOOTING.md`).
- "Skill descriptions are narrow routing indexes."
- The advisor is kept in a subagent "so the main thread does not absorb a long consulting playbook" (`DS/skills/advisor/SKILL.md`).

**Caveat for your design:** the budget guards only the eager entry points. The 4.7 KB workflow skill links to about 66 KB of references, and `final-review` adds 68 KB, so real context use is far above the ceilings whenever a gate or recovery path is hit.