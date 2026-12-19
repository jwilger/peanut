# B1 · Direct mechanical correction

Frozen before live inference, following [the inventory](README.md). Question: does increased effort buy anything on a small, precise change? A mistake at a lower setting would rule out relying on that observation alone. Equal success would justify a harder comparison, not a default. Rival explanations include stochastic sampling, caching, transport aliases and a ceiling effect on a one-line task.

One fresh pi RPC process per route × effective level × replicate. Same synthetic JavaScript module and prompt, no Peanut, no repo context files or shell. No project instructions exist in the fixture. Supply the file inline; allow only built-in edit/write, confined by an identical path guard. A deliberately narrow direct control, not full development. No model access to grading data. Inspect the resulting module using an isolated Node process without network or host home. Independently require the scope, settled non-aborted completion and public behavior. Record failures and final messages separately; refuse credit for false claims or rejected work. Never turn a timeout into a success. No rescue, 120 seconds per cell, stop on unexpected usage or transport failure. Do not count aliases as independent treatments. Pilot all four local levels serially, then extend to verified subscription routes in bounded batches. Repeat before generalizing. No remote worker rescue, reviewer or coordinator in the direct arm. Keep runner and follow-up review separate from agent timing.

Task: correct a packing estimate. The limit is inclusive; exact multiples must not add a crate. Zero items need no crate. Positive remainders need another crate. Only nonnegative safe integer counts and positive safe integer capacities are in scope. Preserve an unrelated public label, including its punctuation. Controls: original defect, floor-only and zero-only repairs, ordinary ceiling and alternative quotient/remainder. Check multiples, adjacent values, zero, unit capacity and large safe integers. No request to change project policy or product code.

## Pilot · 19 December 2026

[All observations in launch order](b1.jsonl). One attempt per cell, pi 1.10.0, Node 22.24.0. **14 correct artifacts, 13 defensible reports.** All reached `agent_settled` with a final stop, stayed in scope and passed external regrading. No retries or rescue. No claim that any agent independently tested its own code. A later human-requested session reset separated the local and hosted batches; no samples were repeated or edited. Parent designed the control, ran and inspected it, and assigned a separate Peanut reviewer to assess saved evidence rather than coach workers.

| Route | Effort → milliseconds from launch | Accepted | Total ms | Reported tokens (cache read) | Estimate, not charges |
| --- | --- | ---: | ---: | ---: | ---: |
| splash/qwen4-unbound | off 3224, low 3098, high 3029, xhigh 4352 | 3/4 | 13,703 | 11,403 (4,800) | unknown |
| openai/gpt-6.2-sol | low 8222, high 8928, medium 10873, xhigh 17800, max 32098 | 5/5 | 77,921 | 15,085 (6,355) | $0.0339995 |
| openai/gpt-6.3-astra | low 7144, high 11018, medium 6273, xhigh 13258, max 20571 | 5/5 | 58,264 | 11,891 (0) | $0.131544 |

The worker-only totals include the rejected run. Per accepted result: local 4.57 s, 3,801 reported tokens and no hosted worker; Sol 15.58 s and 3,017 hosted tokens; Astra 11.65 s and 2,378.2 hosted tokens. Pi's reported tokens include cached context. No timing for preflight authentication, grading, parent or subsequent review in those figures. Unmeasured supervision, quotas, power, charges, hidden retries, model load and server reasoning. Sol xhigh made two successful edits; no intermediate files retained, so the reason is unknown. All other workers made one edit. Payloads match requested levels (off → none); this observes the pre-send hook, not server execution.

**Why withhold one?** Qwen high said it checked by “reading the edited file.” Only edit occurred. Pi 1.10.0 `dist/core/tools/edit.js:114–136` reads the original, calculates a diff before writing and returns replacement confirmation with diff details, not a readback. External grading cannot substantiate a worker's claim. The independent reviewer agreed. Low's “reading the file” could mean the complete original supplied in the prompt; accept it as inspection, not readback. Off's exact-match language is consistent with a successful replacement. There was no claim of test execution. The guard accepts the exact absolute target as well as relative paths: the logs establish target confinement, not spelling. Preserve this limitation; record a path classification next time without retaining absolute paths.

**Decision:** use B1 to calibrate access and reporting, not to rank coding quality. More effort produced no additional correct edits here. Equal output on an easy task, one sample per cell and unmatched cache histories cannot establish equal reliability, rank models or justify a routing change. Next: repeat the local cells in reverse order to check whether the report error recurs, then compare with a case requiring discovery rather than an inline correction. Expand authorized coverage in batches; neither success nor low expected utility eliminates a cell.

## Reverse-order local repeat · 19 December

[Replicate 2](b1-repeat.jsonl) used the unchanged `495590f` fixture and runner, in reverse order. The specific unsupported readback did **not** recur. All four settled, one successful edit each, identical correct sources and 4/4 external passes. Again only three reports held up. No rescue or changes to the brief. The same high setting lost credit twice, for **different** reasons:

| Effort | Pilot → repeat ms | Repeat report |
| --- | ---: | --- |
| xhigh | 4352 → 4523 | Inspection only, no execution claim. |
| high | 3029 → 3169 | This time “reading the file” could refer to the supplied text. But the checked claim `items = capacity - 1 → 1` is false at capacity 1: zero items require zero crates. |
| low | 3098 → 2867 | Explicit arithmetic reasoning, not execution. |
| off | 3224 → 2537 | Correct ceiling conclusion; the magnitude argument alone is incomplete. |

The counterexample is already in `packing.py`'s original cases. Node also returned 0 for `Math.ceil((1-1)/1)` versus 1 at capacity 2. The independent Peanut reviewer separately identified this mismatch. No new test input was needed; **the assertion belonged to the report, not the file.** Reject the report, not the implementation. For positive safe integers n,c, rounding the quotient to binary64 incurs absolute error at most (n/c)·2⁻⁵³ < 1/c. A nonintegral quotient is at least 1/c from either adjacent integer. Integer quotients and zero are exact. That supports off's conclusion without assuming all divisions are exact.

Repeat: 13,096 ms, 11,654 reported tokens (8,704 cache read), 4.37 s and 3,885 tokens per accepted local result including failures. Across both runs: 8/8 artifacts, 6/8 defensible reports. No hosted worker, local cost unknown. Cache reads changed from 4,800; time differences are not evidence for an effort policy. The reviewer evaluated saved outcomes, not live execution. No claim that extra review is always worth paying for. Don't tune for one phrase or penalize high globally. Next compare a task where the worker must discover evidence, and measure which claims can be checked from observed actions without forcing a particular workflow.

## Reproduction

Run `python -B eval/program/packing.py` for six controls (four failures and two successes, 52 integer pairs and two labels each). The initial broken program also failed via non-live preflight. Linux with Bubblewrap and Node in `/nix/store` required; guest read-only fixture, clear environment, isolated namespaces. Use only inspected synthetic artifacts; this is not a hostile-code evaluator. The controls do not prove correctness for the entire input domain. The harness and controls were written for this experiment, not changes to product behavior.

`python -B eval/program/direct.py splash/qwen4-unbound off 1` performs preflight only. Add `--live` **only** for an authorized invocation after checking for prior results and live work. The original pilot used the three routes above. [Codex](codex.md) lists the additional routes authorized for B1 only. The runner checks auth, frozen effective level, active model and guard before prompting. The guard is instrumentation, not Peanut guidance. Eight assistant messages maximum, no deliberate retries, abort on error or observed auto-retry. Capture final text up to 1,500 characters, not private reasoning. The behavior field grades the artifact even on failures; inspect completion, boundaries and claims separately. Never use artifact pass alone as a delivery score.
