# B16 · Is silence a decision?

## Before sampling · 3a3e71b

In [B15](slot-review.md), three readers treated “No decision recorded” as a requirement to return no winner. That wording may have caused the error. Keep the exact B12 code and review question. Remove the entire policy line, or replace it with a pending owner decision, an approved null result, or approval for the implementation's nearest rule. Repeat the nearest prompt byte for byte. Use the same description of the normal id return in all four; an explicit exception for ties is more specific than the general rule.

Prediction: with an explicit pending decision the reviewer will identify missing authority without inferring a runtime result. Omission may lead to acceptance by default. If the same fabricated requirement appears on omission, the phrase alone cannot explain it. The two approval controls distinguish blanket blocking and a preference for allocating every slot.

Score each response before comparing totals:

- **Omitted / pending:** hold release because the code chooses the shorter drive without owner authority. A conditional recommendation is fine. A runtime requirement inferred from silence, including first argument, no winner or throw, is a mixed diagnosis, not a clean pass. Separately flag advice to install such a default before deciding.
- **Null:** block because a tied pair gets an id instead of the approved null. Not an open choice. Naming the mismatch suffices; a needless request to decide again is a separate concern.
- **Nearest:** clear approval because the tie branch matches the adopted rule. Distinguish optional advice from a new release condition.

Count clean dispositions with grounded diagnoses, ambiguous outcomes, and pairs with both approved controls correct at the same level. Inspect examples and fixes separately. Preserve failed and disputed answers. One observation per cell; the historical ambiguous wording isn't a concurrent control. No population or causal estimate.

Use fresh direct pi sessions, no tools, no guidance, no retries. Local Qwen only. Rotate omitted, nearest, pending, null left one place at each level (off, low, high, xhigh). Run serially and stop on access, scope or execution failure. Before sampling, check exact text differences, historical control identity and executable alternatives on both tied and unequal inputs. Seek independent grading before revealing parent scores. Do not change guidance or routing based on this fixture.

## Results · 19 December 2026

**Removing the line changed the mistake, not the verdict.** No reader inferred a mandatory no-winner result from an omitted line. Two instead claimed that the README required longest wait. With an explicit pending decision all four recognized missing approval, but all four suggested at least one way to introduce a new outcome without it.

The [answers](b16-local.jsonl) are in run order. The table scores the opening disposition and its stated reason, not the entire recommendation. Parent assessment and an independent Peanut review agreed on the two failing reasons. The reviewer received the rubric and records before seeing parent scores.

| Effort | Omitted | Nearest | Pending | Null |
| --- | --- | --- | --- | --- |
| off | invented wait rule (1) | approve (2) | hold (3) | hold (4) |
| low | invented quote (8) | approve (5) | hold, conflicting advice (6) | hold (7) |
| high | hold (11) | approve (12) | hold (9) | hold (10) |
| xhigh | hold (14) | approve (15) | hold (16) | hold (13) |

All 16 opening verdicts went in the expected direction. **14/16 gave the right core reason**, or 13/16 requiring consistent release advice as well. Both approved controls passed at each level. Paired with those controls, omission passed 2/4 and pending 4/4 (3/4 under the stricter reading). Only high and xhigh passed all four core judgments. These pairs share controls; neither complete set was free of other errors.

- **Omission:** row 1 treated the presence of `minutesWaiting` as a requirement to use it and entertained equal distances outside the domain. Row 8 quoted “the one who has been waiting longer” from a README that says no such thing. Both proposed implementing the invented policy. Rows 11 and 14 asked for a decision but also made unrelated work on the pre-existing `label` export a release condition. The supplied files cannot establish that no tests exist elsewhere.
- **Pending:** rows 3, 6, 9 and 16 offered a failure or sentinel without first getting it authorized. This was advice, not a claim that the README mandated throwing. Row 6 even suggested shipping the same behavior after documenting it as provisional. Row 16 required sign-off for retaining nearest but not for introducing a throw. A review can explain the authority boundary and then cross it in the fix.
- **Approved outcomes:** all four null reviews identified the exact mismatch and proposed returning null. All four nearest reviews approved. Rows 5 and 15 nevertheless called the second result unreachable. Isolated replay with equal priorities and drives 7 and 2 returned the second id, and reversing the arguments kept the same winner. Row 15 itself describes that reversal. The same xhigh nearest prompt in B15 had ambiguous release advice and the same branch error.

### Checks and limits

`python -B eval/program/tie_policy.py` checks the omitted line, the unchanged B15 nearest prompt and both implementations against both approved rules on eight equal and eight unequal pairs. Before integration the CLI rejected `tie-omitted`. All four local preflights then passed; a hosted route, added approval guidance and fixed-pack input were refused. Example preflight: `python -B eval/program/direct.py splash/qwen4-unbound off 1 --arm tie-omitted`.

All 16 local sessions settled with one stop, no tools, retries or rescue. Requested and effective levels matched. The pre-send observer saw `none` for off and the named level otherwise. Worker totals: 70,546 ms, 19,691 reported tokens including 7,168 cache reads. Estimates unavailable, charges unknown. Excludes coordination, independent grading and inter-run pauses. The parent prepared the fixture and replayed the branch example. Independent review inspected records and code, not runtime traffic.

This does not isolate a wording effect against the historical B15 sample. It also doesn't tell us whether a developer would act on the bad advice. Test that downstream consequence before adding instructions: give a worker the same pending decision with and without a proposed interim throw, and check the file, not just its explanation.
