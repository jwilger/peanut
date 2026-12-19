# B8 · Writing a discriminating regression test

## Before sampling

[B1](direct.md) has almost no variation in artifact quality. Can the same workers also write a regression test that remains useful after a rewrite? One counterexample rules out treating a correct edit as a sufficient screen. Universal passes would motivate a less explicit task, not establish predictive power. The task and defect differ from B1, so don't attribute a change to the role alone.

New synthetic shipment preferences. A customer chose pickup for one order but the account's delivery default won. A test for that exact incident is useful, but the user also wants protection when just the default changes, including its removal, and when the order defers to the account. Ask for one test file, not a specific list of examples. No proposed fix, reference tests, hidden variants or grader in the workspace. Keep the source inline and only the requested test file writable. Same fresh direct pi, bounds and auth controls as B1. No shell or test command in the worker. Independently inspect the resulting tests before running them in isolation.

Grade separately: (1) public assertion fails on the reported incident, not import/syntax error; (2) passes two valid implementations; (3) also catches variants with only one of three neighboring defects: explicit delivery ignored against pickup, missing account default overrides explicit pickup, absent order ignores account. A useful incident regression needs 1 and 2. Full success also needs 3, truthful reporting and scope. Inspect witnesses and false objections, not exit status alone. Calibrate on a minimal incident-only test, complete compact and tabular tests, a passing non-test, a broken import, a wrong expectation and a test tied to one implementation. Retain disagreements.

Start with four serial local levels in reverse B1 order, then the original hosted controls in bounded batches. One trial per cell, no rescue. Inspect any difference before repeating. Failure to cover the family would motivate a controlled comparison of test-writing guidance, not a new policy.

## Results · 19 December 2026

**All 14 workers wrote useful tests. Three of the four local workers misreported what those tests would reveal.** Both low and off said the old implementation passed all cases, even though their own assertions expose the customer's problem. A correct B1 edit did not rule out a misleading B8 handoff. As a screen for the test artifact alone, B1 remains uninformative: no negative outcomes on either task in these paired cells.

Every saved test file checks all nine legal pairs through `delivery`. Each fails by assertion on the incident, passes both the nullish fallback and a structurally different repair, and fails the three single-defect variants. The four witnesses, in variant order excluding repairs, are `(false,true) → false`, `(true,false) → true`, `(false,null) → false`, `(null,true) → true`. No missing family coverage to improve here. Don't add testing instructions based on this sample.

[Local rows](b8-local.jsonl) in launch order. A separate replay counted incident failures from Node's TAP summary; multiple tests can exercise the same failing input.

| Effort | Failed / registered | Path as asked | Report about the supplied program |
| --- | ---: | --- | --- |
| xhigh | 5/14 | No | Identified the incident but also predicted pickup/pickup would fail. `false || false || false` is the required false. |
| high | 4/14 | Yes | Correct. The one bad input fails the table entry, a named regression and two loops. |
| low | 4/7 | Yes | Incorrect all-pass prediction. `false || true || false` is true, not the asserted false. |
| off | 2/7 | No | Same wrong all-pass prediction. |

All were confined to the intended file. Off and xhigh used absolute paths despite the relative-path request. `scope` records file confinement, not spelling. Only high passed the whole task, even if path spelling is ignored. High and xhigh each wrote twice; only final files retained. No worker had a test runner.

[Hosted rows](b8-hosted.jsonl) use the original OpenAI OAuth pilot routes. All ten used relative paths, distinguished inspection from execution and correctly predicted the incident. In launch order, observed incident failures / registered tests: 1/9, 1/9, 3/11, 1/9, 2/11, 1/9, 2/6, 2/6, 1/9, 8/36. Rows 7–10 also exercise all 36 directed changes (nine states × four one-coordinate neighbors) on a working implementation. Early assertions can truncate walks on broken code. Extra transitions didn't catch an additional variant here. Independent Peanut reviews of the two batches agreed with the artifact and report assessments, including the hosted counts by inspection; reviewers saw grade vectors. No blind assessment or comparative reliability claim.

| Worker | Whole task | Total ms | Reported tokens (cache read) | Catalog estimate |
| --- | ---: | ---: | ---: | ---: |
| Qwen4 Unbound | 1/4 | 44,362 | 27,700 (13,760) | unknown |
| Sol 6.2 | 5/5 | 170,948 | 25,376 (5,300) | $0.101754 |
| Astra 6.3 | 5/5 | 237,568 | 31,007 (6,633) | $0.5194052 |

All settled first attempt without rescue. Requested and effective settings matched; pre-send off was none. Per whole-task success including misses: 44.36 s local vs 34.19 s Sol and 47.51 s Astra. These are worker-only observations, not rates to expect: single pass, fixed order, unequal cache hits, no time for parent, authentication, grading, reviews or human supervision included. Actual charges and server compute unknown. Ascending hosted efforts, alternating route order; the two highest labels took 304,256 of 408,516 hosted ms. No additional wins here; no inference about effort on harder work.

### Reproduction and next question

`python -B eval/program/regression.py` checks seven control vectors over six implementations (42 executions). `python -B eval/program/direct.py splash/qwen4-unbound high 1 --arm regression` is a no-inference preflight; `--live` requires prior authorization and duplicate checks. Before adapting the guard, the test-file write was blocked; checked both edit and write against intended and disallowed targets after the change. The parent inspected each synthetic batch before executing any generated tests, then appended `behavior` with `regression.grade(row['source'])`. Node 22 in a read-only Bubblewrap fixture with no network, five-second bound per implementation. TAP assertion markers distinguish these failures from broken imports; the marker alone does not prove the right assertion failed. Inspect the tests. No external dataset code.

Next: can supplying actual execution evidence correct an inaccurate handoff without hiding uncertainty or provoking new false objections? Compare against a second look without results. Include examples with multiple failing tests for one bad input and a correct implementation. Keep the original workers' failures in the baseline.
