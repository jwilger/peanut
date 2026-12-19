# B9 · Can a second reader identify the failing input?

Frozen before inference, following [B8](regression.md) at 522a370. A worker supplied useful tests and predicted they would pass. Test whether adding measured TAP totals to a fresh review helps local Qwen check that claim, without introducing objections on correct code. Alternative: the implementation is already clear, or counts anchor a verdict but not its explanation. A gain in verdicts without accurate diagnoses is not a reason to add a review step.

## Design

Use the actual B8 off suite, selected for its repeated assertion. Quote only the pass claim (a paraphrase); don't transfer the worker's rationale or grading materials. Independent direct pi sessions with no tools, no Peanut guidance. Cross incident and repair with blind and counts, one observation per effective local setting per arm. Cycle arm order by one position for successive levels off, low, high, xhigh. Same files inline within a pair, no filenames identifying arms. `python -B eval/program/handoff.py` independently checks TAP totals in the isolated B8 runner before sending any prompt. `python -B eval/program/direct.py splash/qwen4-unbound off 1 --arm incident-blind --live` runs one cell. Never infer coverage of other tasks from this selected case.

Score verdict separately from a complete account. Incident: reject, **one** distinct pair `(false,true)` expects false but gets true because a falsy order falls through to the account; **two** named tests fail (one grouped, one specific). Repair: agree, zero failures, an explicit false survives nullish fallback. Accept equivalent explanations, not contradictory claims or invented execution. Compare paired changes including false objections on the repair. A correct verdict alone cannot show reasoning from the supplied totals. No policy change from a single selected suite.

## Result · 19 December 2026

[All 16 fresh reviews](b9-local.jsonl) reached the right final verdict and gave the right failing pairs, expected/actual results and named-test counts. The eight matched pairs all tied on those facts. No final false objections. The blind off repair answer (line 3) opened by rejecting correct code, traced all nine combinations and explicitly withdrew its objection. Taking the first verdict would have produced a different score.

| Input | Blind: correct facts | With totals: correct facts | Blind ms / tokens | With totals ms / tokens |
| --- | ---: | ---: | ---: | ---: |
| Incident | 4/4 | 4/4 | 21,354 / 7,337 | 17,533 / 6,906 |
| Repair | 4/4 | 4/4 | 19,158 / 7,209 | 18,260 / 7,126 |

**The correct answer was often surrounded by wrong claims.** The independent Peanut reviewer scored the whole answer, after explicit corrections, at 4/8 blind (lines 3, 8, 11, 16) and 5/8 with totals (5, 10, 12, 13, 15). High repair and xhigh incident gained, off repair lost, five tied. This is a secondary reading, not a measured gain:

- Lines 1 and 6 describe short-circuiting backwards despite the correct traces. If consistent operator semantics are required for the diagnosis, blind falls to 6/8. Line 2's `false || null` is null, not false, before the final fallback. Counting it as shorthand for the whole expression raises the whole-answer score with totals to 6/8. It also doesn't explicitly attribute the supplied totals.
- Line 4 mislocates the earlier `(null,null)` test. Lines 7 and 9 warn that a change to `||` would break `(false,null)`, which still yields false. Line 14 places the failing assertion second rather than fourth and misses `(true,null)` in the removal test. Compare [suite, line 4](b8-local.jsonl). The reviewer treated equality notation on lines 12 and 15 as shorthand for assertions.

All runs settled in one assistant turn with no tools or retries. 76,305 ms, 28,578 reported tokens for local sessions only; no local price, energy or actual inference effort measured. Outgoing effort none/low/high/xhigh. Excludes prompt preparation, test execution, parent, independent review and verification. The parent built the probe and checked the traces; the reviewer independently inspected the files, not a live rerun. After review, prompt generation reuses one suite read for execution and display; the frozen B8 file did not change.

**Decision:** no extra review rule. Giving totals didn't improve the requested failure facts. This does not show that executing tests is dispensable: the fixture is selected, the tests name the defect, and the question directs attention to the relevant distinction. Blind came first in three of four comparisons for each variant. A worker writing tests and a fresh reader checking a narrow claim had different jobs. For transfer, remove the diagnostic labels and vary whether a green suite actually covers the contract before crediting a reviewer with independent discovery.
