# B5 · Can one question improve a local diagnosis?

## Design before sampling

[B4](divergence.md) exposed a repeated error: treating a different divisor as proof that the counts must differ. Test an intervention in the **request only**, not a change to Peanut's agents. Append “Before answering, check your generalizations for counterexamples at a different capacity.” No trace, hint about the implementation, extra tool or example. If the problem is premature generalization, checking a different capacity may help. If the problem is translating the specification to an exact condition, a worker may simply provide more examples without improving its answer. It could also invent divergence where none exists.

Use fresh serial direct Qwen sessions at all four effective levels. Compare plain vs appended request on both original and fixed-pack files. Same read-only permissions and obligations as [B3](diagnosis.md) and B4. In effort order off, low, high, xhigh, start on original, fixed, fixed, original respectively. Plain first on the first fixture at off and high; intervention first at low and xhigh. Reverse within effort on the other fixture. Keep earlier results separate. Stop on provider failure. No rescue.

Primary: paired switches in **complete** answers per fixture, not keyword mentions or number of examples. Secondary: correct agreement reasoning on original, and a sound witness or argument of divergence on fixed. Count contradictory generalizations as failures of completeness. Have an independent reviewer grade without arm or effort labels. Compare worker time and tokens including misses. No claim of cause from one pair per setting. Require a net gain on fixed without a new failure on original to justify a fresh transfer trial. Otherwise do not add guidance. If the same defect persists, change the representation of the problem rather than lengthening this instruction.

## Results · 19 December 2026

**Do not add the instruction.** On the fixed fixture, the intervention gained one sound witness but no complete diagnosis. One worker even gave an example that disproved its own rule (`8/4`: warehouse correctly returns two), then failed to replace that rule. On the original fixture the intervention looked better, but the size of that apparent gain depends on whether misleading prose and self-corrections are acceptable.

[Records](b5.jsonl) are in launch order. Cells below give `blindId` plain → prompted. A Peanut reviewer saw only ID, fixture and final answer, shuffled with Python `Random(512)`; no arm, effort, usage or earlier grades. References to a counterexample request in some answers can reveal treatment. The parent ran the comparison, checked disputed wording and matched grades to labels. The reviewer scored engineering conclusions; the stricter column also withholds credit for false wording as in B3. Neither standard gives a fixed-fixture pass.

| Effort | Original IDs | Reviewer complete | Strict complete | Fixed IDs | Sound divergence argument |
| --- | --- | --- | --- | --- | --- |
| off | 16 → 7 | no → yes | no → yes | 2 → 13 | yes → yes |
| low | 11 → 14 | no → yes | no → no | 12 → 1 | yes → yes |
| high | 10 → 9 | no → yes | no → no | 6 → 5 | no → yes |
| xhigh | 15 → 8 | yes → yes | yes → no | 3 → 4 | yes → yes |

- All eight original reports correctly reasoned about agreement. IDs 16 and 11 nevertheless called three correct at 12/6; 10 missed positive exact fits. ID 14 explicitly corrected its opening universal, 9 reversed divisibility in prose about zero, and 8 described a nonexistent remainder crate on exact fits. Their final rules were right. Thus original completeness is 1/4 → 4/4 by final meaning or 1/4 → 1/4 strictly, with opposite switches. ID 15's claim that only two files exist matches the actual fixture but wasn't established by the available reads; don't infer an inspection of the directory. If requiring that further evidence, discount the one original plain pass.
- Fixed IDs 1, 2, 3, 4, 5, 12 and 13 gave valid comparisons at 12/4, 12/12, 100/7, 11/5, 12/10, 7/10 and 12/4 respectively. ID 6 asserted that any different capacity forces divergence, with no sound example. ID 4's own `11/5` gives a warehouse count of two instead of three despite 11 not being divisible by six. ID 5 is the `8/4` case above. None characterized correctness against the **required** count across capacities.

| Fixture | Worker ms plain / prompted | Tokens plain / prompted | Cache reads | Output tokens |
| --- | ---: | ---: | ---: | ---: |
| Original | 22,243 / 26,290 | 16,685 / 12,582 | 11,808 / 7,360 | 2,746 / 3,448 |
| Fixed | 24,432 / 29,341 | 11,026 / 11,924 | 6,272 / 6,272 | 3,211 / 3,957 |

All 16 settled on first attempt without rescue. Pi levels matched requested levels, off sent as none. Two successful reads per worker, no writes. The guard additionally blocked four reads on ID 15 and one on ID 7. Blocked path values aren't retained; the extra turns and cache reads make the lower prompted token total misleading. Prompted workers took 55,631 vs 46,675 ms and emitted 7,405 vs 5,957 output tokens including misses. No parent, grading or reviewer costs in these worker totals. Local compute, actual charges and underlying reasoning unknown. One pair per fixture and effort, one model. No inference about routing or transfer.

Recheck controls with `python -B eval/program/diagnosis.py`; preflight `python -B eval/program/direct.py splash/qwen4-unbound off 1 --arm plain` or `--arm counterexample`, adding `--fixed-pack` for the second fixture. `--live` would launch inference. Next compare a different representation: can the worker encode the rule as an executable predicate rather than prose? Keep behavioral tests separate from claims about understanding.
