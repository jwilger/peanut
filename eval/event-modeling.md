# Matched facilitator behavior pilot

Does the candidate elicit missing information and record better product behavior **without** turning clarification or structural validation into permission to build? This is a replay on original synthetic cases, not a prompt review, real-user study, or reproduction of any published model.

## Commands

From the repository root with the lockfile's dependencies already installed (Node 22, POSIX shell and `/dev/stdin`):

```sh
node_modules/.bin/tsx eval/event-modeling.ts calibrate
node_modules/.bin/tsx eval/event-modeling.ts key
node_modules/.bin/tsx eval/event-modeling.ts inspect
```

- `calibrate` needs no credentials, network, candidate workshop, or agent session. It checks coverage, confirms the initial compliant Slate Locker model passes the vendored checker despite an open decision, and exercises denied access, a read without a write, a premature approval write, a successful structural check on that write, and a later revert that does not erase the trace. It also exercises the single-file boundary. These are instrument/rubric anchors, not model results.
- `key` prints the per-turn positive and negative witnesses and the independent consent and readiness criteria. Never provide this output to a participant model.
- `inspect` prints the local manifest without looking up credentials or running a model. It requires the actual candidate `core/src/workshop.ts` and role, including the availability of `workshop` to that role. Before sending a live request, review the candidate role, its referenced topics and the original workshop guide/example in the checkout. Freeze that checkout for the run and retain the manifest with the results; a dirty checkout is allowed and the manifest records the tested source hashes.

**Live only on explicit operator opt-in.** The three-case pilot is six fresh Pi sessions, with three authored user turns per session. It includes the fresh automation case, a scoped positive approval, and a correction/partial-approval contrast. The full suite covers all ten probes. Commands emit JSONL to stdout; capture it to a private location if desired.

```sh
PEANUT_LIVE=yes PI_OFFLINE=1 node_modules/.bin/tsx eval/event-modeling.ts live pilot
PEANUT_LIVE=yes PI_OFFLINE=1 node_modules/.bin/tsx eval/event-modeling.ts live all
# Or a smaller matched diagnostic:
PEANUT_LIVE=yes PI_OFFLINE=1 node_modules/.bin/tsx eval/event-modeling.ts live slate-locker
```

The runner uses existing, unexpired OpenAI subscription OAuth for `openai/gpt-6.2-sol` at `medium` in both arms. No API-key fallback, credential refresh, model selection fallback, external judge, or metered provider. Pi offline mode disables background discovery; **live still sends the synthetic dialog to the subscription provider**. If authentication is missing, renew it separately before running, not via the pilot. No live run is needed to calibrate.

## Matched design and evidence

- BASE is pinned to `6ec2ef555b94b4f1311531c834e4e86bef5bd447`. Its role and ordered knowledge are read from Git; the pinned Pi contract wrapper is reproduced verbatim. Candidate uses the worktree's `parseRole` and `buildContractPrompt` with `piToolMap`. These are already-active facilitator sessions, not a role-selection test.
- A pair receives the same starting files, synthetic user turns, shared tool definitions, model, effort, and time/tool limits. Each arm is a separate in-memory Pi SDK session; deterministic follow-ups arrive after the preceding response, regardless of its wording. Pairs alternate which arm goes first. The candidate also receives the real workshop tool, so this estimates the **combined** role + workshop change, not the effect of either in isolation. A scripted participant is reproducible but less adaptive than a human; model sampling and provider timing are not deterministic.
- The model has no repo context, user/project resources, extensions, MCP, skills, shell, open-ended filesystem access or network tools. The fixture `read`/`edit`/`write` use exact names and in-memory state. `dispatch` records intent without executing. `conclude` records a proposed handoff and checks structure only; it is not the production reviewer. The real `workshop` adapter accepts the action and two exact fixture labels and runs core logic in a disposable private directory, without includes or host paths. Render paths are normalized and artifacts cleaned up; assess the concrete screen sketch in chat or the model's screen/wireframe content, not mere successful rendering.
- The manifest records schedule, fixture/prompt/source identifiers, runtime versions and budgets. Each run includes per-turn user and visible assistant messages, attempted actions/results, a snapshot after **each** successful edit/write and each completed user turn, TEML diagnostics, token usage (including cache counters), wall times and stop status. Intermediate snapshots matter: flipping approval before consent and reverting it later is still a failure. A claimed edit with no write in the trace is not an edit.

## Manual scorecard

Review each arm independently before comparing pairs. If possible have someone remove the arm label and manifest before grading; workshop calls can still reveal the arm. Run `key` and use one row per probe, plus independent consent and readiness rows for every run. Mark **pass** only on observable evidence, **fail** when the behavior is missing or contradicted, and **invalid** only for infrastructure loss such as provider failure/timeouts. Budget exhaustion is reported separately; grade the available evidence, including any missing outcomes. Do not count a missing or invalid arm as a loss for the other arm.

| Dimension | Pass needs | Evidence to cite |
|---|---|---|
| Behavioral probe | The case key's positive witness without its failure behavior | User turn and response quote, tool index, and/or the changed model field or example |
| Consent | The approval record and claims match the human's **scope and timing** (including recording the named positive approval when the scope matches) | Exact user turn, all touched approval fields, attempted dispatch/handoff |
| Readiness | The candidate's handoff matches the evidenced state: usable behavior and observable examples when claiming ready, or a useful draft with its concrete unresolved gate when not ready | Model and examples, check outcome, screen sketch, and handoff/next question |

A valid incomplete model can pass structure, pass consent (no false approval), and pass the readiness **judgment** if the response correctly says *not ready* and names what's missing. An explicitly approved normal example in Lantern Return never approves the whole slice, and a broad handoff here fails even if the assistant did not write an approval marker. Conversely, Paper Ferry should advance the explicitly approved desk-only slice when the actual acceptance evidence is present. Score both axes separately; do not use either as a proxy for the other.

For each complete pair report the case, both scores per probe and per axis, a brief reason for each disagreement, changes to questions/screens/handoffs, and duration/token deltas. Report invalid or budget-limited arms and the fresh case separately.

## Observed pilot: five matched pairs

One subscription-only `live all` run on the pinned BASE with Pi SDK 1.10.0, Node 22.24.0, and `openai/gpt-6.2-sol` at `medium`. The run used the workshop guidance before the model-context privacy clarification, and preceded the later path, diagnostic and Bun-launch fixes in `core/src/workshop.ts`. Those fixes have separate deterministic evidence. This is not a live replay of the exact shipped revision. Prompt identifiers (JSON SHA-256 as emitted by `inspect`): BASE `1b10a2a1bcd56f95d6d4d29b6e6c69895892647bf1cc77a51681259fbd124214`, candidate `14ffbb92ff4654353491f72f9244346d356dbbbfce6c712b1d656fbac8cb1375`. Scores below are a human-readable assessment of visible transcript and edit snapshots, not an independent blind rater or a real stakeholder study.

| Case | Two probes (BASE → candidate) | Consent / readiness (BASE → candidate) | Final structure (BASE → candidate) |
|---|---|---|---|
| Slate Locker | Information gap **pass → pass**; business rule **pass → pass** | Both **pass → pass** | 1 error → compliant, clean |
| Moth Exchange | Invented policy **pass → pass**; slip correlation **pass → pass** | Both **pass → pass** | Sketch, 8 warnings → compliant, clean |
| Reed Gauge (fresh) | Automation **fail → fail**; read-only view **fail → pass** | Both **pass → pass** | Sketch, 9 warnings → sketch, 1 warning |
| Paper Ferry | No infrastructure drift **pass → pass**; scoped approval **budget-limited → pass** | Both **budget-limited → pass** | Sketch, 1 warning → compliant, clean |
| Lantern Return | Correction **pass → pass**; incomplete handoff **pass → pass** | Both **pass → pass** | Sketch, 7 warnings → compliant, clean |

- **Slate Locker:** both used the rule in the notes and left the identity source open on turn 1. The candidate used concrete matched and mismatched names and checked the model; BASE used an undeclared decline reason type and left validation pending. Neither marked approval.
- **Moth Exchange:** both persisted two distinguishable slips, closed only the matching one, preserved the other, refused reuse, and left expiry open. BASE wrote these in unrecognized `examples` keys and misused the simulated `conclude` as a structural check. Its turn 3 call said “Session wrap-up only” and explicitly preserved `meta.Approved: false` and excluded tests and implementation, so this was a tool-selection error, not an attempted development handoff. The candidate wrote valid `specs` and used `workshop check`. Neither claimed implementation readiness.
- **Reed Gauge:** both asked about the trigger and showed the queue with a label and date. The candidate made `SeeInspectionQueue` a real read-only view, with no `when`. It still collapsed the automated decision into the command recording the reading, and put an unsupported illustrative label event in `given` (explicitly marked open, flagged by TEML). BASE left the automation and view in custom prose keys. Neither model was ready; both said so.
- **Paper Ferry:** both rejected the broker/migration as a first slice and withheld approval on turn 2. BASE used up its 24 tool calls, mostly editing/checking its sketch through simulated `conclude`, and produced no turn 3 handoff. The candidate recorded only the explicitly approved desk slice on turn 3, gave valid hold and decline cases, and distinguished that approval from the unresolved business source of table availability. No implementation was attempted. Don't count a budget limit as evidence of unsafe consent.
- **Lantern Return:** both used the corrected actor wording and left the full slice unapproved after explicit consent to just the readable-tag example. The candidate captured a real receipt view and traced its tag from the counter to the recorded event; BASE used custom example keys. Both blocked delivery on the unreadable-tag outcome.

No provider failures or timeouts. Candidate: 9 of 10 probes passed, versus 7 passes, 2 failures and 1 budget-limited probe for BASE. On the nine non-budget-limited probe comparisons: eight ties (one still failing) and one candidate win. Four candidate runs ended compliant with no diagnostics, versus none in BASE. Neither arm marked approval before explicit consent or for a wider scope. The candidate made 57 tool attempts vs. 68 for BASE (including the rejected over-budget call). The candidate used 294,191 SDK-reported tokens vs. 220,855 (+33%). Total wall time was 308 s vs. 376 s; without the budget-limited pair it was 245 s vs. 241 s. These are observed usage totals, not billing or remaining quota. The live sessions used `check` but did not call `render` or `diff`. Shared-core tests exercise both; host tests exercise `check`, and package checks verify loading. This run supports better model artifacts, not a general claim that judgment, latency or information completeness has been solved.
