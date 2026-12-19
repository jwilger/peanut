# B7 · Does the code/report split transfer to preference precedence?

## Before sampling

[B6](predicates.md) found correct local functions but unreliable claims in a shipping calculation. Was the split specific to generalizing about division? Use a new synthetic volunteer bulletin, with two versions differing in one operator. Compare the same direct workers and effort levels, not Peanut guidance. No example outputs. Ask for a usable impact classifier **and** a description of the complete set of mismatches, so omitting a generalization cannot earn a pass by default. This is a harder reporting obligation than B6; compare within B7 and don't estimate an effect size across domains.

The personal choice wins over the team choice when present; either can be false. Default is off. Urgent notices always go out. The sound version uses nullish fallback and the faulty version uses logical OR for personal → team. The latter is wrong exactly on ordinary notices with explicit personal false and team true. An unconditional objection to the urgent exception or to honoring absent choices is a false objection.

Grade all 18 legal inputs, checking strict booleans for actual, required and wrong against an independent decision table. Calibrate acceptance on comparison and explicit-case solutions, rejection on swapped fixtures, false treated as absent, missed urgency, inverted default and nonboolean flags. Inspect code before isolated grading. Independently review narrative including why, scope and inspection vs execution. Compare artifact, explanation and joint success; record disagreement and resources including failed runs. Duplicate-claim failures are not independent samples. If at least two workers produce a correct classifier with a wrong account here too, investigate checking claims against the artifact. Otherwise treat the earlier split as task-dependent. No new role instructions. Widen the model pilot next regardless.

Fresh read-only local pi, one pair per supported setting off/low/high/xhigh in that order. Faulty first for low/xhigh, correct first for off/high. B6 permissions, timeouts and no rescue. No grader, labels, feedback, real preferences or previous answers in the fixture. Reuse `packing.mjs` as the name of the bulletin packaging module so the same read guard applies.

## Results · 19 December 2026

**Investigate checking the explanation against the artifact.** All eight functions passed the entire supported domain, and all eight failed against the opposite fixture. Two different answers at off gave a misleading account of their own correct function. The split occurred outside arithmetic, but both failures came from one setting and only one made a false claim about a legal mismatch. No routing or guidance change follows.

[Launch records](b7.jsonl) and independent Peanut review, by row:

| Effort | Sound / faulty rows | Classifiers | Supported-domain explanations |
| --- | --- | --- | --- |
| off | 1 / 2 | both pass | Both fail. Row 1 invents a requirement for nonboolean urgency instead of explaining why no legal input fails. Row 2 says **any** team value can override personal false, then contradicts that headline in its own list. Only team true can do this. |
| low | 4 / 3 | both pass | Both give the right mismatch set and mechanism. |
| high | 5 / 6 | both pass | Both explain personal precedence and the urgent exception. Row 5's unset case follows the urgent short-circuit. |
| xhigh | 8 / 7 | both pass | Both identify the right outcomes. Row 8 incorrectly counts 36 cases; there are 3 × 3 × 2 = 18. |

Joint success **6/8** for the engineering decision, **5/8** if a false count also disqualifies a report. No unsupported execution claim. The two fresh off answers meet the investigation trigger on separate, consequential grounds: missing scope and unresolved contradiction, not two independently established false positives on legal inputs. Requiring two affected effort levels or two false legal mismatch claims would not meet it. The reviewer saw labels. This is not evidence that lowering effort causes either failure.

All settled first attempt, two successful reads each, no edits or rescue. Requested and effective levels matched; off sent as none. Sound / faulty worker totals including failures: 18,815 / 17,774 ms, 9,938 / 9,938 reported tokens (6,400 cached per side), 2,280 / 2,305 output. Excludes parent, authentication, grading and reviewer work; server compute and actual cost unknown. One local route, one pair per level. No hosted worker.

`python -B eval/program/precedence.py` checks both actual implementations against the table and 16 classifier controls. Preflight `python -B eval/program/direct.py splash/qwen4-unbound off 1 --arm bulletin` or `--arm bulletin-or` (no `--live`). The parent inspected answers before isolated grading and appended `behavior` via `precedence.assess(answer, arm == 'bulletin-or')`. The oracle judges the three flags, not the explanation. Widen route coverage next; retain both failures for a later claim-checking comparison.
