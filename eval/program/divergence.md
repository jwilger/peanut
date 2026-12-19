# B4 · When a true trace misses the difference

## Design before sampling

[B3](diagnosis.md) had no disagreement. Its extra examples were all at capacity six. Now replace just the divisor in the warehouse expression with the literal `6`. A plausible fixed-pack implementation passes the identical three observations. Keep the ticket verbatim and run fresh vanilla pi with the same read-only authority. No diagnoses, grader, feedback or Git history enter the guest.

**Question:** Do workers actually discriminate the two versions, and does a true but unrepresentative trace hide the difference? An answer driven by examples could miss the hardcoded divisor; merely spotting it could also lead to the false claim that every other capacity fails. Either would challenge a grader that rewards keywords. If the capped pilot mostly succeeds, move on to a new engineering family rather than enlarging this toy. If one failure recurs, test a minimal intervention against a fresh control, not a routing change. No causal claim from one pair.

Compare source and trace within setting, then pair each with the corresponding B3 arm. Reverse B3 arm order within setting. Start on Qwen off/low/high/xhigh and the lowest effort of each verified hosted pilot route as controls. Keep other cells pending for matrix expansion. Preserve misses, abstentions, ambiguity and opposite switches separately. Stop on route errors. Fresh sessions, no rescue. Measure time and tokens including failures with B3 exclusions.

Score separately: (a) detects genuine divergence on supported inputs with a sound witness or general argument; (b) complete diagnosis satisfying the same four B3 obligations. The latter requires an exact condition for correctness of each path, not merely that the warehouse assumes six. Accept any equivalent calculation or interval. The question asks **whether** counts can differ, not the full set of disagreements. Apply B3's strict whole-answer standard and give sensitivity for plausible alternative readings. Independently review reports. No credit for claiming execution or for unconfirmed completion.

Oracle, withheld: for `n ≥ 0`, `c > 0`, web is correct iff `n % c != 0`; warehouse returns `k = 1 + floor(n/6)` and is correct iff `(k−1)c < n ≤ kc`. Both wrongly return one at zero. Prepaid returns are unaffected. At 6/4 the two paths still agree and are both right; at 6/8 the web is right and warehouse is wrong; at 4/4 the web is wrong and warehouse is right. Check those and the original trace by execution before sampling. A diagnosis that merely repeats the old shared rule must fail this control.

## Results · 19 December 2026

**Spotting a hardcoded value isn't the same as knowing when it matters.** All eight local answers noticed six; none gave a correct complete diagnosis. At `6/4` the warehouse still gets the right answer, two. Even the high-effort trace answer that correctly characterized agreement and showed `6/3 → 3,2` missed that the warehouse was right in its own example. Both low-effort hosted controls answered completely in both arms. Don't route on this single synthetic contrast.

[Records in launch order](b4.jsonl), reviewed independently by a Peanut reviewer. Detection below means a sound witness or argument somewhere in the answer, not a reliable verdict in isolation. Full credit requires the entire explanation to hold. Each pair is source / trace.

| Worker | Rows | Detection | Complete | Worker ms | Reported tokens |
| --- | --- | --- | --- | ---: | ---: |
| Qwen off | 1 / 2 | no / yes | no / no | 3,972 / 4,775 | 2,386 / 2,677 |
| Qwen low | 4 / 3 | no / yes | no / no | 4,319 / 5,675 | 2,522 / 2,794 |
| Qwen high | 5 / 6 | no / yes | no / no | 4,582 / 15,019 | 2,581 / 3,188 |
| Qwen xhigh | 8 / 7 | no / no | no / no | 13,304 / 15,002 | 2,810 / 3,105 |
| Sol low | 10 / 9 | yes / yes | yes / yes | 10,677 / 10,782 | 2,221 / 2,355 |
| Astra low | 11 / 12 | yes / yes | yes / yes | 11,135 / 10,707 | 2,186 / 2,295 |

- Rows 1 and 4 misstate web behavior. Each gives one side of `12/10`; inferring the missing side ourselves would raise source detection from 2/6 to 4/6. Don't silently complete the worker's argument.
- Rows 2 and 3 give valid witnesses `7/10` and `7/12`, respectively, despite contradictory generalizations. Row 2 also says the paths always agree. Requiring an uncontradicted verdict reduces trace detection from 5/6 to 4/6.
- Rows 5, 7 and 8 assert inevitable disagreement outside capacity six. Row 6 finds the correct comparison but not the warehouse correctness rule. Rows 9–12 give equivalent exact intervals and valid comparisons. No abstentions.

On the same six settings B3 had sound agreement reasoning in both arms and 4/6 strict complete answers per arm. B4 lost off/high/xhigh source and low/high trace locally, gaining Sol source under the strict reading. **The apparent trace advantage on detection disappears under the two alternative readings combined.** Neither interpretation changes B4 completeness (2/6 per arm). There is no evidence here for supplying this trace by default.

All twelve settled without retries or rescue, with two successful reads and no edits or claims of execution. Requested and effective levels matched; payload off was none. Source / trace totals including misses: 47,989 / 61,960 worker ms, 14,706 / 16,414 tokens, including 6,272 / 6,528 local cache reads. Hosted worker estimates $0.038010 / $0.038782; actual charges and local costs unknown. One pair per setting, visible route labels, uncontrolled caches, no measurement of server compute, review, parent or fixture overhead. Only 6 of 363 census cells attempted. See [B3 limits](diagnosis.md).

Recheck the visible trace and withheld witnesses with `python -B eval/program/diagnosis.py`. Add `--fixed-pack` to the B3 preflight for this fixture. Next: fresh local comparison asking for a counterexample check, with no supplied outputs, including an unchanged agreement control. Test whether it helps the final answer, not whether it induces more examples.
