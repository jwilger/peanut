# Peanut: plan for a contract-based development extension for pi

Status: **approved by the user on 2026-12-17.** Decisions are recorded in section 10.

Implementation notes after the [trial](trial/README.md):

- Dispatch is serialized, including reads, to give checks a stable baseline.
  A retry uses the same role and model with the prior summary and bounded tool
  output in a new process. There is no assumption of a cached session.
- The verifier receives the paths changed since dispatch as well as a bounded
  Git diff. This distinguishes pre-existing dirty files from worker edits.
- Catalogue availability is not a connectivity check. A configured but offline
  server can still fail at execution. The mapping is not changed automatically.
- Jev evaluates commit rationale as the small text condition. Test naming stays
  with review; an unavailable classifier cannot grant a pass. The trial did not
  establish a cost benefit for every classifier question.
- See the [usage guide](../README.md) for actual settings and limitations.

Peanut is a pi extension that sets pi up for a software development process built
from role agents. Each role has a contract: conditions that must hold before it
starts, conditions that must hold when it finishes, the knowledge it works from,
and the tools it may use. Inside the contract the agent chooses its own method.

Supporting research is in `docs/research/`:

- `prior-art.md`: what others tried, with sources
- `ai-plugins-lessons.md`: what to keep and leave from `../ai-plugins`
- `pi-extension-api.md`: the pi APIs this design relies on

## 1. Does the idea hold up?

Yes, with three corrections that the research forced on the design.

1. **A condition written in a prompt is a request, not a guarantee.** A study of
   496 LLM call sites found 63% of expected constraints unmet where they were only
   asked for. So every condition that can be checked by a command is checked by
   the extension, outside the agent.
2. **Contracts make work checkable; they do not make a strong model more
   correct.** The one direct test of delegation contracts found no gain in passing
   tests on small tasks, a clear gain in how reviewable the result was, and 13%
   more tokens and 38% more time. The design therefore keeps contracts short and
   lets small changes skip roles.
3. **The main risk is coordination, not model ability.** Multi-agent coding setups
   fail through lost context at handoffs, conflicting parallel writers, and
   pipelines that run every role for every change. One practitioner's 20-minute
   job took a day for that reason.

No source tests this exact design. The trial at the end of the build is the first
real evidence for it, and the plan treats it that way.

## 2. What comes from `../ai-plugins` and what does not

**Kept, as constraints in knowledge files or as checks**

- Only a human approves behaviour. Unresolved business decisions go to the user.
- Work in vertical slices, not layers.
- Tests first for new behaviour; a new test must fail because the behaviour is
  missing; tests are black-box.
- Functional core and imperative shell, semantic types, errors as values.
- Evidence before claims. Independent review in proportion to risk.
- Commits: Conventional Commit subject, a body that says why, no AI attribution.
- Delivery: CI evidence belongs to the exact commit; read back before retrying an
  external action.
- Debugging: find the causal mechanism before changing code.
- Model tiers that agents declare and a user table resolves.

**Left behind**

- The checkpoint and receipt machinery, review journals, and the discipline MCP
  server. These are the source of the rigidity: a session in an unexpected state
  was told not to edit, commit or infer progress.
- All persisted workflow state. Progress is read from git, the working tree and
  the project's own files each time it is needed.
- The roughly 180 KB of skills that describe procedures step by step.
- Codex support.

## 3. The contract

### Agent definition

One Markdown file per role. The front matter is the contract; the body states the
role's purpose and the result wanted, in a few sentences.

```markdown
---
name: implementer
description: Makes failing tests pass without changing them.
mode: dispatched            # or: interactive
needs: { capability: standard, effort: medium }
tools: [read, edit, write, bash]
knowledge: [design, testing, evidence]
pre:
  - say: At least one test fails for the requested behaviour.
    check: { run: test, expect: fail }
post:
  - say: The whole test suite passes.
    check: { run: test, expect: pass }
  - say: Lint and type checks pass.
    check: { run: static, expect: pass }
  - say: No test file was changed.
    check: { unchanged: tests }
  - say: The change follows the design constraints.
verify: independent
---
Make the failing tests pass with the simplest design that satisfies the
constraints. Report what you changed and anything you could not verify.
```

- `say` is the condition in words. Every condition has one, and the agent sees it.
- `check` is optional. `run` names a command defined by the project, so
  definitions stay free of project detail. `unchanged` and a few other built-in
  checks are answered from git.
- A condition with no check is judged, not run (see below).

### Project configuration

A project file, `.pi/peanut.json`, names the commands and paths the checks refer
to:

```json
{
  "checks": { "test": "npm test", "static": "npm run check" },
  "paths": { "tests": ["test/**", "**/*.test.ts"] }
}
```

If a role needs a check the project has not defined, the dispatch is refused with
a message saying which entry is missing. Peanut does not guess commands.

### How conditions are enforced

| Step | Who acts | What happens |
|---|---|---|
| Brief | extension | Rejects a brief with no objective, boundary or expected result |
| Pre-conditions with a check | extension | Runs them before the agent starts. A failure refuses the task at no model cost |
| Pre-conditions in words only | agent | Must refuse with a reason if one does not hold |
| Work | agent | Free choice of method |
| Post-conditions with a check | extension | Runs them when the agent says it is done |
| Post-conditions in words only | verifier | Judged in a fresh context, read-only, with evidence required |
| Failure | extension | Sends the failed output back for one retry, then escalates, then reports failure |

The agent ends its work by calling a result tool with a fixed shape: `done`,
`refused` or `blocked`, a short summary, and what it could not verify. A run that
ends without that call counts as a failure. Results returned to the caller are
kept short, because the caller's context is one of the largest costs.

**Nothing is persisted between steps.** Within one dispatch the extension holds
the starting commit in memory so it can answer "what changed". If the session
dies, the next one reads git and the working tree and carries on. There is no
state file that can disagree with the repository.

### The verifier

- Runs in a fresh context and is never the agent that did the work. Evidence says
  this matters more than using a different model family.
- Receives the brief, the conditions to judge, the diff and the check results.
- Returns a verdict per condition. A failing verdict must cite a file and line or
  a command and its output. A finding without evidence does not block.
- Is asked for a verdict only, not for fixes. Asking reviewers to propose
  corrections raises false alarms.

### Retry and escalation

1. Post-condition fails: the same agent gets the failing output and one more try.
   Its context is cached, so this is cheap.
2. Still failing: a fresh agent one capability level up gets the brief, the
   current tree and the failure evidence.
3. Still failing at the top level: the dispatch returns `failed` with the
   evidence. The working tree is left as it is and the caller is told so. Peanut
   never resets work automatically.

The ladder has at most three levels. Evidence shows long ladders cost more than
any single model.

## 4. Two kinds of role

**Interactive roles** run in the main session, because they talk to the user and
a child process cannot. Entering one (`/role <name>`) adds the role's contract and
knowledge to the session and sets the model and effort. The role claims completion
with a `conclude` tool, which runs its post-conditions.

**Dispatched roles** run as child `pi` processes in a fresh context, started by
the `dispatch` tool. They cannot dispatch further. One writing agent runs at a
time; read-only agents may run in parallel.

### Roster for the first version

| Role | Mode | Result | Main checked conditions |
|---|---|---|---|
| facilitator | interactive | An event model with slices the user has approved | Model file validates; every slice ready for work is marked approved by the user |
| project-manager | interactive | The next slice delivered, in proportion to its size and risk | Pre: an approved slice or a direct user request. Post: checks pass, work committed, anything unverified reported |
| test-writer | dispatched | A failing test for one behaviour | Post: test command fails; only test paths changed |
| implementer | dispatched | Passing tests | Pre: tests fail. Post: tests and static checks pass; test paths unchanged |
| reviewer | dispatched, read-only | Evidence-backed findings on a change | Post: every blocking finding cites evidence |
| investigator | dispatched, read-only | An answer or a causal explanation | Post: claims cite files, lines or command output |
| deliverer | dispatched | A commit, and a push or pull request where project policy says so | Pre: checks pass. Post: commit message rules hold; tree clean; CI result belongs to the pushed commit |
| verifier | built in | Verdicts on worded post-conditions | As described above |

The roster is a menu, not a pipeline. The project manager decides which roles a
piece of work needs. A one-line fix may need none. That choice is its job and is
stated in its knowledge as a constraint ("effort in proportion to size and
risk"), not as a procedure.

A separate refactoring role is left out on purpose. It is added only if the trial
shows the implementer leaves design problems the reviewer keeps finding.

## 5. Knowledge

- `knowledge/<topic>.md`, each stating constraints and the reason for each. No
  steps, no examples of how.
- Topics: behaviour and approval, slices, testing, design, evidence, review,
  commits and delivery, debugging, security.
- A role loads only the topics it lists.
- Target: under 1.5 KB per topic and under 5 KB of Peanut text in any role's
  starting context. A test fails the build if a role exceeds its ceiling. Sizes
  are reported.
- Method: start each role with the least text that could work. Add a constraint
  only after an observed failure, and note the failure beside it.

Dispatched agents start without skills and without other extensions, which is
where most startup context goes (one measurement: 68,168 tokens cut to 4,857).
The project's own `AGENTS.md` is kept by default, since it holds project facts.

## 6. Models and effort

### Roles declare a need, the user's table resolves it

Definitions and code never name a model. A role declares a capability (`light`,
`standard`, `strong`) and an effort (`low`, `medium`, `high`). The user's file,
`~/.pi/agent/peanut.json`, maps them:

```json
{
  "capability": {
    "light":    ["local/small-model", "vendor/fast-model"],
    "standard": ["vendor/mid-model"],
    "strong":   ["vendor/best-model"]
  },
  "effort": { "low": "low", "medium": "medium", "high": "high" },
  "roles": { "implementer": { "capability": "light" } }
}
```

- Each capability holds an ordered list. The first model that pi reports as
  available, and whose context window fits the role's starting context, is used.
  A laptop model that is switched off is skipped without an error.
- `roles` overrides a role's declared need. This is how a cheaper model is tried
  on one role without touching any definition.
- With no file at all, every role uses the session's current model. Peanut works
  for anyone on first install, and new models need only a config edit.
- `/peanut models` shows what each role resolves to right now.

### How the right model is used at the right time

- Dispatched roles: the extension passes the resolved model and thinking level to
  the child process. The calling agent has no say, so it cannot get it wrong.
- Interactive roles: entering the role sets the session model and thinking level.
  Switching model mid-session loses the prompt cache, so Peanut says so and
  suggests a fresh session when the model would change.

### Starting needs by activity

These are starting hypotheses, to be corrected by measurement.

| Activity | Capability | Effort | Reason |
|---|---|---|---|
| Discovery and event modeling | strong | high | Output is judged, not checked; mistakes are costly later |
| Planning and orchestration | strong | medium | Decides proportion and writes every brief |
| Writing a failing test | standard | medium | Checked by the failing run, but intent must be right |
| Making tests pass | standard | medium | Fully checked; first candidate for a cheaper model |
| Review and verification | strong | medium | Judged work. A cheaper reviewer missed 2 of 2 important findings in one measurement |
| Investigation | standard | medium | Escalates when evidence is not found |
| Commit and delivery | light | low | Small, fully checkable |

### Total cost to finish

Each dispatch appends one line to a local measurement log: role, model, effort,
attempts, escalations, check results, verifier verdict, tokens, money and elapsed
time. `/peanut report` sums it per role and model as:

- cost per verified task: all spend on a task, including failed attempts, retries
  and verification, divided by tasks that passed
- elapsed time per verified task
- first-attempt pass rate and escalation rate

A local model reports zero money, so time and pass rate are shown beside cost and
never merged into one invented figure.

This log is measurement, not workflow state. Nothing reads it to decide what to
do next, and deleting it changes no behaviour.

### How a cheaper model qualifies for a role

1. The role's results must be covered by checks, so its failures are caught.
2. Point the role at the cheaper model with a `roles` override.
3. Run real tasks. Compare cost and time per verified task against the current
   model, with escalations counted in.
4. Keep the override only if the quality bar is met (same checks, same verifier)
   and the total is lower.

Judged roles (discovery, planning, review) stay on the strongest model until
evidence says otherwise. Difficulty is not predicted from the wording of a
request, because the evidence says that works poorly. A cheap model is tried first
only where a check can catch its failure, and escalation handles the rest.

## 7. TypeSafe Jev

Jev answers narrow typed questions about a small piece of state in about 100 ms,
with a probability. It cannot read a repository and gives no reasons. That fits
triage, not judgment.

| Use | Question asked | Acts on |
|---|---|---|
| Brief check | Does the brief state an objective? Boundaries? An expected result? | A confident "no" returns the brief to the caller before any agent starts |
| Risk flags | Does this task touch security, stored data, a public interface, or money? | Any flag forces independent verification and a strong reviewer |
| Small worded conditions | Does this commit message explain why? Does this test name describe behaviour? | A confident "yes" passes; anything else goes to the verifier |
| Human decision | Does this result contain an unresolved business decision? | A likely "yes" is put in front of the user |

Rules for every use:

- Start with thresholds of 0.7 for yes and 0.3 for no. Anything between is
  uncertain and goes to the verifier or the user.
- A Jev "yes" can skip a model call only for low-risk conditions on small text. It
  never replaces a command check and never passes a judged role's main result.
- If Jev is unavailable, every answer is treated as uncertain. Peanut then costs
  more and behaves the same.
- Risk flags are about what is at stake, not how hard the task is, so they do not
  conflict with the finding that difficulty prediction is unreliable.
- Jev's answers are logged against outcomes. A use that does not earn its keep in
  the trial is removed.

## 8. Build

TypeScript, loaded by pi without a build step. Tests with Node's test runner and
a type check. Pure functions for parsing definitions, resolving models, and
deciding the next action from check results; a thin shell for running commands,
starting `pi`, and calling Jev.

**Order**

1. Core: definition loader and validation, project config, check runner, the
   decision function for refuse, retry, escalate and fail.
2. Dispatch: child process runner, result tool, verifier.
3. Model resolution and the measurement log.
4. Jev triage with its fallback.
5. Knowledge files, then role definitions.
6. Interactive roles (`/role`, `conclude`).
7. Trial and usage documentation.

**Tests**

- Unit tests for every pure function, written first.
- Dispatch tests with a scripted stand-in for the child process, covering:
  refusal on a failed pre-condition, retry on a failed post-condition, escalation,
  verifier pass and reject, a run that ends with no result, Jev unavailable.
- A test that changing only the user's model table changes the model a role uses.
- A test that fails if code or definitions contain a model or provider name.
- A size test for each role's starting context.
- One real run in pi to confirm the extension and every role load.

**Trial**

A small throwaway project inside this repository. One slice is taken from an
approved behaviour to a commit. The implementer role is run on the usual model and
again on the cheaper local model, and the two are compared on pass, attempts,
elapsed time and cost. Failures are reported as they happened.

## 9. Risks and open points

- **A sample of one.** The trial is small. It can show the mechanism works; it
  cannot prove the cheaper model is good enough in general.
- **Interactive roles enforce less.** A role in the main session is only checked
  when it calls `conclude`. If it never does, nothing stops it.
- **Tool lists are not a sandbox.** A read-only role with a shell can still write.
  The `unchanged` checks catch this after the fact; they do not prevent it.
- **Checks are only as good as the project's commands.** A weak test suite gives a
  weak guarantee.
- **Verifier false alarms.** The evidence rule limits these but will not remove
  them.
- **Local model limits.** The local model on this machine has a 65,536-token
  window and no price data, so it suits only small, well-bounded tasks.
- **Event modeling tooling.** Peanut ships a vendored, pinned copy of the
  official `teml` command (section 10). Updating it is a manual step: replace the
  file and its recorded hash together.
- **Under-instruction.** Starting minimal means early runs may miss things the old
  skills covered. That is intended, and each gap found becomes one added
  constraint.

## 10. Decisions

1. The plan is approved.
2. The roster in section 4 stands for the first version.
3. Dispatched agents keep the project's `AGENTS.md` by default. A project can turn
   this off for all roles or for one role. `/peanut models` shows the file's size
   beside each role's starting context. The user was unsure, so this is a default
   to be checked in the trial, not a settled rule.
4. The trial uses `teml` for the event model check.
5. `teml` is vendored with the extension, not run from `../ai-plugins` and not
   an npm dependency. No `teml` package was found on npm; the official
   distribution is a single file, `https://tools.teml.org/teml.mjs` (Apache-2.0,
   from `TEML-Org/teml-tools`).
   - The file is fetched from the official source at a pinned commit and stored
     unmodified in `vendor/`, with its licence and a note of the source, commit
     and SHA-256.
   - A test fails if the file's hash differs from the recorded one.
   - Peanut exposes it as a built-in check (`{ teml: check }`), so a project
     needs no setup to validate its event model.
   - Only the official command is vendored. The `inspect` wrapper in
     `../ai-plugins` is not copied; the "slice is approved" condition is a small
     built-in check written and tested here.
