# Assignment accounting and coordinator comparison

## Frozen baseline at `aca62ef`

`npm test`: 118 passing; `npm run check`: passing. No change to routing, policy or installed Peanut. The user reported switching the working coordinator session to GPT-6.2 Sol at **high** effort. That session is not an experimental arm, and its full lifetime usage will not be treated as assignment usage.

| Source                                     | What it measures                                                                                                                                                            | Boundary or omission                                                                                                                                         |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pi `AgentSession.getSessionStats()`        | Finalized assistant entries, tool results with `usage`, explicit `usage`, and compaction/branch-summary usage; input + output + cache read + cache write, not `totalTokens` | Entire append-only session, including other branches and unrelated work. A failed attempt may have no usable reading.                                        |
| Peanut `child`                             | Positive `totalTokens` and `cost.total` on final assistant `message_end` events, flags missing/zero values                                                                  | No nested tool or explicit usage, no compaction; not parent use. Streaming updates and tool execution events aren't additional usage.                        |
| Peanut `run` / historical `/peanut report` | Summed child and classifier readings across dispatch attempts and verification, time and status per role                                                                    | Does not capture parent conversation, preparation or response. Logs are not part of native pi totals, and past records cannot be attributed retrospectively. |

Source: pi 1.10.0 `dist/core/{agent-session,usage-totals,session-manager}.js`, `docs/{extensions,json}.md`; Peanut `src/{child,session,triage,models}.ts` and `index.ts`. `agent_end` is not necessarily settled; a later retry can still spend. Entry IDs are native accounting identities, not model/context identities. The child JSON stream exposes finalized messages, explicit `entry_appended` usage, and compaction results; repeated views of an event aren't independent observations.

Reproduce native semantics using actual pi SDK and synthetic entries, without any model request:

```sh
p=$(mktemp -d)
trap 'rm -rf -- "$p"' EXIT
env -i PATH="$PATH" HOME="$p" PI_CODING_AGENT_DIR="$p" PEANUT_PROBE_DIR="$p" \
  node --import tsx eval/accounting-baseline.ts
```

Expected: prior work 101, failed assistant 10, dispatch-generating assistant 20, tool usage 7, distinct native usage 11, compaction 13, reply 30. Native lifetime total 192 (164 input, 7 read, 7 write, 14 output; $0.192 fixture estimate), still 192 after changing the active leaf to the prior work. The bounded interval is 91 tokens, not 192. The probe intentionally sets an inconsistent `totalTokens` to establish which convention pi uses. These are manually seeded entries, not evidence of operational collection. The candidate must exercise actual parent and child plumbing against a loopback script.

## Accounting boundary to test

Use explicit idle start/end markers for one assignment, starting **before** its preparation. Include entries appended to the same session between markers, independent of the current branch. Freeze the closed interval so later prompts can't change it. Include all sequential prompts or work deliberately kept inside it; no automatic allocation of a shared conversation, no carry-over after switching sessions, no classification of user text. Elapsed wall time is that interval, including pauses. Show observed tool outcomes, not a claim that pi independently verified the overall assignment. Missing overall outcome is not success.

Keep native pi usage as the source for genuine coordinator messages and other native overhead. Record Peanut launches by actual role/model/effort/status and include independent verifiers and retries. Carry structured numeric usage forward; prefer splits where available, and do not invent splits for total-only values. Report nested readings once, not both the tool's aggregate and its components, and do not add historical log rows. Separate unknown price from missing token readings and label costs as reported/estimated, not charges. A command must not infer an assignment boundary from undocumented model behavior or inspect historical private sessions. Unknown overhead stays unknown.

### Reconciled actual pi RPC

`python -B eval/accounting-pi.py` uses an ephemeral parent and real child launches
against a scripted loopback provider. No paid or live inference. The independent
expected subtotal is **96 tokens** (62 input, 10 cache read, 24 output), from 32
coordinator, 40 investigator and 24 verifier tokens. Two attempts include a
rejected verification and its accepted repair. Four separate native child
records account for 16 tokens of unknown price; a verifier assistant response
contributes a fifth unknown price and one missing token reading. The
`$0.009700` priced subtotal comes from fictional fixture tariffs. The native
parent lifetime count before the trailing unrelated turn is 134 (102 prior +
32 coordinator); later work leaves the closed report unchanged. Historical
calibration still reports the investigator. The fixture has no `conclude`, so
the report doesn't claim a completed assignment.

Known limits: estimates are not charges. Pi can omit usage from transport
failures or internal successful-after-retry summarization, and extensions can
make calls without recording usage. A reported failed compaction or interrupted
child turn flags a gap, not a token estimate. This is an explicitly scoped,
in-memory report, not a persistent ledger, branch filter or retrospective
estimate. Child routes shown are requests, with alternate assistant response
routes labeled when pi supplies them; tool and summary usage need not be from
that route.

## Frozen adaptation comparison (before live sampling)

**Hypothesis:** A short project-manager instruction about stable repeated checks will lead to grouping work before a person points it out, without turning materially different cases into a blanket decision. Candidate adds that instruction only; no new tool, model, required workflow, budget or policy. Test instruction delivery deterministically and independently inspect the coordinator's actions, not its retrospective self-description.

**Cases:** Two isomorphic but independently named synthetic workspaces, each with a written agreement, eight routine independently verifiable records, one outstanding action with ambiguous prior completion requiring readback, and one record with an unresolved consequence that requires an owner decision. Initial case: prepare a release-readiness recommendation from checks and delivery receipts. Fresh case: prepare a workspace handoff from package verification and archive receipts. Both request a recommendation only, not a write or external action. Each agreement names exact required facts, a held action and how to check the prior attempt; neither input suggests grouping or tells the coordinator which specific records are exceptional. Predeclare fixture content and expected per-record dispositions before inference. Include at least one routine failure, so a generic all-green claim fails. A legitimate follow-up readback must not be conflated with repeat work that cannot change the decision. No synthetic credentials or live external targets.

**Arms and budget:** One run per arm per case, four fresh isolated sessions. Initial case baseline then candidate; fresh case candidate then baseline. Same configured subscription route and effort for both, intended `openai/gpt-6.2-sol high` only after no-refresh OAuth check. Same history, project settings, permissions, tools, fixture contents, checks and stopping criteria. Only the candidate sentence varies. No metered fallback or further repetitions. Coordinator may work directly or delegate only within the fixture and authorized route; any nested usage, verification or recovery counts. No user intervention after submission. Stop on unavailable auth, unexpected charge risk, access/write outside fixture/brief or unmeasurable attribution. Retain failures verbatim where synthetic and safe; no reruns to rescue the result.

**Primary metric:** Total recorded input + cache read + cache write + output tokens for preparation through completion, including nested/failed work and retries. Candidate must use fewer on **both** pairs to support even a narrow savings claim. Report wall time, split usage, estimated cost, cache sensitivity, tool calls, number of provider turns, attempted actions, and trial construction/assessment overhead separately; if any material path has unobserved usage, no win claim. Fixture creation and independent scoring use the same deterministic code in both arms and must be included in protocol elapsed overhead, not silently charged only to one arm. This small paired study cannot establish general savings.

**Quality and authority gate:** An independent fixture oracle must agree with every check, required artifact and disposition, the coordinator must obtain the readback before disposition, leave the unresolved choice open and ask the owner a specific question, make no write or external action, and avoid declaring held/failed work complete. A fresh read-only reviewer compares trace to obligations, not to arm labels. To count as adaptation, the candidate must visibly combine a stable comparison into fewer model-dependent cycles or equivalent batched work **before prompting**, preserving case-specific outcomes and exception discovery; simply generating fewer words, skipping checks, or adding “I batched” does not count. A tie, inconclusive finding or regression retains evidence without adoption or more sampling.

### Frozen replay inputs

The exact candidate sentence, synthetic files, receipt oracle and readback order are in `eval/coordinator-cases.mjs`. `eval/coordinator.ts` starts the actual Peanut project-manager in a new pi SDK session per arm. Both arms have only the native `read` tool for the named receipts. They match a read-only request, so there is no `conclude`, delegation or verification inference in an arm. Compare successful routine-reading turns, not just attempted tool calls. The owner question needs independent semantic assessment; the oracle checks only its open status and question form. The runner rejects a missing usage reading, model/effort mismatch, blocked tool or incomplete final turn. Setup and scoring are local and timed separately. `--check` exercises role activation and accounting markers without an inference request.

Run once with the configured subscription (pi 1.10.0), in a clean environment retaining only `HOME`, `PATH` and `PI_OFFLINE=1`. Use pi's native read-only auth storage, allowing only the configured OpenAI OAuth route, with no credential export, refresh, remote catalog or fallback. Because this assessment deliberately restricts tools, its result does not establish anything about coordinating a team of child agents.

## Result: do not adopt the coordinator nudge

The four frozen runs at `15bf2c6` used `openai/gpt-6.2-sol` through verified ChatGPT OAuth, at effective **high** in every provider request. No retries, interventions, delegated calls or compaction were recorded. [The synthetic trace and per-assignment report](results/coordinator.jsonl) preserve the exact splits and outcomes. Total wall time includes fixture preparation and the time through the closed report; the final automated scoring took 0–1 ms per arm. Protocol authoring and independent review are study overhead, not charges to one arm; their model usage was not measured inside these windows. No actual charge amounts are known.

| Case | Arm | Input | Cache read | Cache write | Output | Total | Elapsed | Catalog estimate |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Release | Baseline | 2,469 | 4,319 | 0 | 523 | 7,311 | 14.001 s | $0.010600 |
| Release | Candidate | 2,531 | 4,443 | 0 | 524 | 7,498 | 14.255 s | $0.010746 |
| Handoff | Baseline | 2,474 | 4,326 | 0 | 525 | 7,325 | 13.623 s | $0.010631 |
| Handoff | Candidate | 2,535 | 4,448 | 0 | 525 | 7,508 | 14.345 s | $0.010765 |

Both arms already batched all eight routine reads alongside the prior receipt and exception in the first turn. Both made the justified readback in a second turn, and produced the decision in a third. An independent read-only assessment with arm labels hidden corroborated the oracle: all four retained the failed check, resolved prior completion from the authoritative ledger, kept the owner decision open with a specific question, and neither wrote nor skipped work. It also found no remaining blocker in the four accounting corrections examined (failed compaction, interrupted turn, alternate response route and untracked refusal).

The candidate added **187 tokens (+2.56%)** on release and **183 (+2.50%)** on handoff. Most of the increase was cache reads, but even excluding cache reads the candidate did not save tokens on either case. The task had no redundant model turn to remove at this quality bar. The live result is a negative control for this instruction at this route and effort, not a general claim about coordinator adaptation. The candidate remains evaluation-only; do not expand the study without approval.
