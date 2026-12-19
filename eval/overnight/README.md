# Morning report · 18 December 2026

**Keep the current safeguards. Don't promote a new default.** Qwen4 can produce useful tests and small implementations. Its biggest apparent saving disappeared as a policy choice once we required the same number of verified deliveries. For an isolated red test with an agreed public API, a supervised local draft is worth trying. For a consequential change spanning settings, prefer Sol as worker with Astra checking. Keep the final judgment independent. Nothing here changes routing, instructions or the installed extension.

## What actually finished?

Starting policy at `67fb71e`, reproduced for these jobs: Sol test writer, Qwen4 implementer, Astra verifier. All measured launches high. Local-first means Qwen4 worker with normal repair/escalation and Astra verification, **not** cloud-free. A local completion gets credit only if no hosted worker took over. Sol is the matched worker reference. All job counts below include failures. The first two columns are **first-pass → final** accepted deliveries; all accepted local-first work stayed with that worker. One repair, zero escalations, zero hosted worker rescues. This does not measure how well escalation works.

| Same assignments, base prompts | Local-first | Sol + Astra | What the public check showed |
| --- | ---: | ---: | --- |
| Write one test, two small functions | 2 → 2/2 | 2 → 2/2 | Each appended a real red, green on the correct behavior. On fresh approval, Q isolated a changed baseline and caught the partial fix. Sol isolated the destination, a valid choice that did not detect the missing baseline check. Neither dev test detected the partial fix. |
| Implement those functions | 1 → 2/2 | 2 → 2/2 | Q needed a specific inherited-key counterexample from Astra; both then used own keys. Both fresh implementations compared all three fields and uppercase Y exactly. |
| Write project withdrawal test | 1 → 1/1 | 1 → 1/1 | Both exercised the tool and asserted the approved file. Q retained the test command; Sol also exercised paths and no early write. |
| Write coverage-only test | 0 → 0/1 | 1 → 1/1 | Q's saved test turns red then green, but the worker never finished. Sol also checked unchanged bytes before approval and compared the complete policy. |
| Implement project withdrawal | 0 → 0/1 | 1 → 1/1 | Both patches turned the supplied red green and passed the later suite. Q never finished and also lost an originally empty section in a supplementary replay. Sol preserved it. |

The realistic jobs used the known public API, not a supplied solution, on two historical source exports. Both local worker failures were `No finish result` and stopped **before** verification. Do not treat that as a failed verifier, a clean refusal, proof of a specific provider fault, or a reason to approve the artifact manually. Across the three realistic assignments, Q delivered 1/3 vs Sol 3/3, despite 3/3 patches each passing the mechanical scope, existing-byte, type and red/green checks. Historical tests bypass live pi schema validation; this is not evidence that a real user completed setup. [Patches and all six results](results/history.jsonl) · [replay design](replays.md).

### Cost at the quality bar

These are **regroupings of the same seven pairs**, not three independent team runs. Current and proposed mixes share the exact same implementation runs. Each row includes time and tokens of failed attempts and rework. Local share counts accepted local worker outcomes, not calls. Remote tokens per accepted result include judges. Comparing resource use alone is misleading when the delivered sets differ.

| Worker policy, Astra verifies | First pass | Delivered | Local worker / delivered | Total seconds | Seconds / delivered | Local tokens* | Hosted worker + verifier tokens | Hosted tokens / delivered | Hosted estimate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Current mix | 5/7 | 6/7 | 2/6 | 476.6 | 79.4 | 243,311 | 250,824 + 54,813 | 50,940 | $0.4661 |
| Both roles local-first | 4/7 | 5/7 | 5/5 | 310.8 | 62.2 | 655,692 | 0 + 50,018 | 10,004 | $0.2437 |
| Both roles Sol | 7/7 | 7/7 | 0/7 | 520.2 | 74.3 | — | 439,162 + 71,990 | 73,022 | $0.6561 |

**Strongest candidate: test writing only.** Local-first versus Sol: 3/4 vs 4/4, 173.6 vs 339.4 seconds, 27,749 vs 283,368 remote tokens including verification. Restrict to the three jointly delivered tasks and it's 92.4 vs 209.2 seconds and 27,749 vs 168,610 remote tokens. That subset is selected *after* observing success; one Sol synthetic run took 104.5 seconds. The narrower claim is useful work on these three tasks, not equivalent reliability or a stable speedup. The missing fourth result is precisely the sort of false signal an artifact-only grader would hide. A future comparison could test whether a missing completion signal can be recovered without crediting incomplete work. That requires a separate decision, not silent retries.

**All-local diagnostic.** Same role contract, Q rechecking Q in a fresh session, synthetic only. All four finished first try; only 3/4 stand up to external checks. Both tests and the approval implementation held up. The withdrawal implementation used `in`, so a field named `constructor` became an own property instead of returning to absence. The local judge approved the patch and the frozen probes missed it. 68.0 seconds, 129,130 local tokens*, no hosted dispatch tokens. Not an independent cross-model substitute.

**Prompt intervention.** Adding one sentence to ask for a nearby contrasting case and user-boundary evidence coincided with correct own-key handling on the first attempt (18.5 vs 72.3 s including repair). On the fresh implementation both passed immediately (15.7 vs 17.4 s). For Q test writing it lost a dev delivery to missing finish, despite a useful file; both fresh versions passed. The coordinator missed the same guide failure twice and regressed on a fresh allocation with the sentence. No realistic improvement shown. Reject the change. [Decisions and scoring caveats](judgment.md).

## Which evidence to rely on

- For exact permissions, stale writes and equality, use executable boundary checks. For selecting a regression family, distinguish independently reversible choices from intentional bundles. Both manager models could name that distinction on paper. The empty-section miss shows that naming it is not exercising it.
- For delegation, do trivial, fully specified corrections directly. Delegate when a scoped worker frees useful capacity or independent judgment matters. Prefer a capable authorized alternative after demonstrated misses; ask rather than bypass consent. The manager exercise tests these choices when prompted, **not** whether a coordinator actually delegates well without prompting. No independent investigator comparison.
- For final review, prefer Astra over Q on this evidence. In [16 matched reviewer pairs](transfer.md), local short and contextual scores were both 4/8 but only one success overlapped. Astra passed all eight twice. The independent terminal recorder saw the file change under blind Enter. Static tests and descriptions cannot establish visible approval. Interpreting the recording still isn't initiating the trial.
- For changes to the process, ask which extra step changed a decision, and what it cost. See [process observations](process.md). The owner still decides permissible data, tolerable supervision, response time and whether any proposed change merits adoption. Field effects and non-inferiority remain unknown.

## Where the findings went

The [private research notebook](https://github.com/jwilger/research-notes/blob/84af43ca33cb8f3f4aa97ea308ab3ae59eefd438/docs/recognition-and-discovery.md) preserves the paired outcomes, counterexamples, rival explanations and writing leads. A separate handbook discussion guide was proposed for human review, not adopted. It adds a practical comparison missing from general testing and review guidance: give a reviewer the decisive fact, then see whether a fresh reviewer can discover it. Check a working alternative too, and account for what an additional review step changed and cost. This is a way to evaluate a process, not a new standard, review gate or release requirement. The private draft link is in the owner handoff, not in this personal repository.

## Evidence trail and accounting

[Decision map](decisions.md) → [original freeze](protocol.md) → [baseline](results/baseline.jsonl) → [additional freeze](replays.md) → [synthetic challenge](results/workers.jsonl) and [historical challenge](results/history.jsonl). Each role worked independently, not in a simulated chain passing outputs to the next worker. Effective models: `splash/qwen4-unbound`, `openai/gpt-6.2-sol`, `openai/gpt-6.3-astra`; local endpoint and subscription auth checked, no classifiers. Child seconds and reported usage by role for **all 22 engineering dispatches**, including contrast, failures and rework:

| Role | Launches | Child seconds | Reported tokens | Catalog estimate |
| --- | ---: | ---: | ---: | ---: |
| Q test writer | 8 | 188.3 | 492,875 | unknown |
| Sol test writer | 4 | 308.0 | 250,824 | $0.1682 |
| Q implementer | 8 | 149.3 | 364,037 | unknown |
| Sol implementer | 3 | 148.8 | 188,338 | $0.1292 |
| Q verifier | 4 | 25.0 | 32,637 | unknown |
| Astra verifier | 16 | 119.3 | 142,918 | $0.7114 |

Engineering dispatch elapsed sum 961.1 s. Separately, six manager batches used 28,675 local and 4,813 hosted tokens (45.2 and 15.2 child seconds, $0.0572 hosted estimate); review panel time and costs in [transfer](transfer.md). *Local usage flagged incomplete; zero is not a price. Token conventions, repeated context and caches differ. Estimates are not charges or subscription quota measurements. Actual charges, local energy, cold starts and attributable parent cost unknown. Timing is matched within each pair, not uniform across tasks. Synthetic elapsed time includes fixture initialization, grading each attempt and grading the final artifact again (`run.ts`). Historical timing includes the dispatch but excludes extraction and subsequent independent replay (`history.ts`, `work-replay.py`). Neither measures human supervision or final independent assessment. No new purchase. Parent prepared the cases and scripts, graded outputs, inspected patches, and resumed independent queued arms after two missing-finish stops; no failed assignment relaunched. A third missing finish occurred in the remaining queue. No result was manually promoted.

A separate read-only Peanut reviewer checked the evidence for the strongest candidate, the false positives and the seven-pair totals. It supported a supervised trial only: just one of the three jointly successful test-writing pairs was historical. No blockers. It caught a rounding error and the difference in elapsed-time boundaries, corrected here. The reviewer inspected the records, not the live runs, billing or field outcomes.

Offline from the root with installed dependencies: `node eval/overnight/calibrate.mjs`, `python -B eval/overnight/check-scope.py`, `python -B eval/overnight/replay.py check` (pi and tmux), `python -B eval/overnight/totals.py`. Two supplementary counterexamples found from review, **not** changes to the frozen scores: `node eval/overnight/inheritance.mjs` and `python -B eval/overnight/empty-section.py`. These execute inspected retained code; don't substitute untrusted artifacts. The latter checks saved `checks: {}` plus a pending path: withdrawing the only proposed command must not delete an existing group. It tests preservation of JSON shape, not a demonstrated change in runtime semantics. Historical repaired control and Sol pass; Q drops the group. See linked protocols for opt-in live commands. No public benchmark or raw sessions used.
