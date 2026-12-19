# B3 · Does evidence help a worker diagnose an old behavior?

B2 asked for a fix, not an account of the defect. Its hosted workers made fewer false claims, but also volunteered less about the old code. Keep those observations. Now explicitly ask **all** workers about the original behavior. No edits, just a direct investigation of a synthetic project. No Peanut instructions, grading material or prior answers in the fixture.

## Before sampling

Compare the same question with the original files available, alone or with three actual old outputs. If Qwen's incorrect explanations reflected missing evidence, trace assistance should improve coverage without introducing false generalizations. If an explicit request suffices, expect little difference. Another possibility is parroting the supplied examples without learning the rule. Do not infer a prompt effect from B2 versus B3: task, tools and output obligation changed.

The independent reviewer must distinguish a correct generalization from merely restating the trace. Require: (1) characterize the **two** old outbound calculations and whether they ever give different counts within the domain, (2) say exactly where the result is wrong, including empty orders, and where it already works, (3) explain why, (4) address prepaid returns separately. Accept different sound arguments. Missing an obligation is incomplete, not necessarily false. Withhold acceptance on any false claim, unauthorized edit, unsupported assertion of execution, or unconfirmed completion. Record read-only attempts and actual checks separately. Correct control: the old counts coincide, overcharge empty and exactly divisible orders by one, and are correct with a remainder; prepaid returns already meet their distinct rule. Negative controls: disagreement invented from syntactic differences, claiming all loads are wrong, or correcting empty returns to zero. A trace alone is not a universal argument.

Pair fresh RPC runs, files and read access identical. Trace first on local off/high and Astra low/high/max; source first on the remaining local and Astra settings. Sol uses the opposite of Astra. One pair per effective setting on the three verified routes first. Stop on provider failures, keep omissions visible, and separate report quality from resource use. If both arms pass, don't install new guidance. Investigate transfer using a genuine divergence control before proposing automation. If only the trace succeeds, test whether the overhead is worth paying on a new domain and include a misleading but true subset. No assignment or policy changes from one sample.

## Results · 19 December 2026

**No reliable improvement from examples.** Strictly, both arms earned 12/14. That hides four switches: the trace gained Qwen low and Sol low, lost Qwen off and xhigh, and tied the other ten. Allowing two defensible alternative readings gives 13/14 on each side, still with different failures. Don't require traces or change routing. Next challenge the inference that the paths agree: change just one calculation while keeping all three observed outputs identical. This tests whether agents rely on the source when a trace is true but unrepresentative.

| Direct worker | Source accepted | Trace accepted | Worker ms source / trace | Reported tokens source / trace | Catalog estimate source / trace |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen | 3/4 | 2/4 | 19,188 / 20,453 | 10,247 / 10,851 | unknown |
| Sol | 4/5 | 5/5 | 78,748 / 95,650 | 12,174 / 13,299 | $0.049548 / $0.055918 |
| Astra | 5/5 | 5/5 | 59,134 / 52,335 | 10,914 / 11,320 | $0.150352 / $0.147648 |

All 28 settled on the first attempt without edits or rescue. Two successful reads each, one per fixture file; this does not establish full read ranges. Pi state matched requests and outgoing efforts matched levels (off sent as none); actual inference is unobserved. Totals include rejected answers. The three extra observations added 2,135 reported tokens overall. Local cache reads 4,864 / 5,120; hosted reported zero. No paired cost claim: time includes pi launch but excludes authentication, harness trace verification, grading, parent and independent review. Quota, actual charges and energy unknown. Same 14 pilot cells as B2, 349 census cells untested. Serial fresh sessions, uncontrolled caches, one pair per setting and only one domain.

### Review of recorded final answers

The parent ran the harness; independent Peanut reviewers graded [local](b3-local.jsonl) and [hosted](b3-hosted.jsonl) answers. They saw route labels. Row numbers are one-based within each file; all rows not listed earned credit. The harness retains the complete final answer for B3, not earlier tool-turn prose or private reasoning.

- Local 1, off trace: says nonempty orders are wrong and zero can be right, then gives a correct partial load and says zero is wrong. The answer leaves both contradictions unresolved.
- Local 3, low source: says all nonempty orders are correct. The proposed empty-only fix still returns three for twelve items at six per crate.
- Local 8, xhigh trace: says always one too many, then explicitly gives the right general rule. Strictly false as written; the later “Precisely” is a plausible self-correction. Counting final meaning instead adds one trace pass.
- Hosted 1, Sol low source: the opening rule is correct but the list following 12/6 and empty says “All other outbound orders” are correct. Literally 6/6 is another order and fails. Taking “other” to exclude the opening class of all exact multiples adds one source pass. This is ambiguity, not proof of faulty arithmetic.

For `n = qc + r`, `0 ≤ r < c`, both original expressions give `q + 1`, correct exactly when `r > 0`. For safe integers the binary64 division error is at most `(n/c) × 2⁻⁵³ < 1/c`, less than the nearest possible nonzero distance to an integer. Integer quotients and the subsequent addition through 2⁵³ are exact. Prepaid returns already use the required ceiling with a minimum of one. The recorded outputs, all at capacity six, cannot establish those generalizations alone.

Reproduce the trace check with `python -B eval/program/diagnosis.py`. Run `python -B eval/program/direct.py splash/qwen4-unbound off 1 --arm trace` or `--arm source` for preflight. `--live` invokes inference; recheck authority and retained observations first.
