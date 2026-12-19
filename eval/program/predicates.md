# B6 · An executable account of the old behavior

## Before sampling

In [B5](counterexamples.md) none of eight local answers on the fixed fixture correctly characterized warehouse correctness. Some gave a witness that disproved their own rule. A cheaper way to get a useful diagnostic may be to request a predicate for each input rather than a natural-language characterization. This changes the deliverable, not just the wording. A working classifier is valuable for impact assessment; it is **not** evidence that a worker can explain the rule. A classifier can simply compare actual and required results. That is a legitimate alternative, not cheating.

Use the same two files, read-only tools and complaint. Instead of the B5 prose question, request one self-contained JavaScript function in the final message. No grader, example outputs, future fixes, policy or previous feedback enter the fixture. Pair original and fixed within all four local settings, fixed first for off/high, original first for low/xhigh. Fresh serial vanilla pi sessions, 120-second cap, no rescue, stop on transport failure. Compare with the corresponding B5 plain outcomes descriptively only; the easier task, different grading method and fresh draws confound any comparison.

Before any live work require the external oracle to accept two alternative implementations per fixture and reject: the opposite fixture, treating a different capacity as sufficient for divergence, assuming warehouse correctness follows divisibility by six, mishandling empty returns, a missing field, and nonboolean flags. Probe ordinary inputs, exact fits, coincidental agreement, disagreement with either side right, both wrong, empty and safe-integer boundaries. Check expected values independently of generated JS. Never execute a live answer before inspecting it. Use only the isolated Node grading path, no tools, imports or external effects in candidate functions.

Primary: usable classifier per fixture (settled, in scope, valid response and all flags correct on hidden cases); separately review explanation and any unsupported claims. No failure rescued by silently rewriting an answer. Record failures, first counterexamples, usage and intervention. Inspect passing implementations for gaps beyond finite checks. If at least two fixed classifiers pass without a shared consequential defect, test transfer to an unfamiliar domain. Otherwise retain the failure and leave this family. No role or routing change. Then broaden direct coverage rather than tune this example.

## Results · 19 December 2026

**Proceed to transfer.** All eight functions passed; only three accompanying reports held up. All four fixed-pack functions were useful, even though only one came with a defensible explanation. No deployment decision follows. Reproducing two calculations and comparing them with a requirement is a different job from explaining the set of cases where they differ.

[Records in launch order](b6.jsonl). All functions compared the current results to the required counts. For supported inputs the safe-integer argument in [B3](diagnosis.md) applies to both divisors; variations in out-of-domain behavior were not scored. All eight failed when graded against the opposite fixture. An independent Peanut reviewer inspected the answers and oracle, including the claims in comments, and agreed with these distinctions:

| Effort | Rows fixed / original | Classifiers | Defensible reports fixed / original | Evidence against claims |
| --- | --- | --- | --- | --- |
| off | 1 / 2 | both pass | no / no | 12/6 requires two, not three. At 12/5 both return the correct three even though capacity differs from six. Row 2 reverses the exact-fit rule. |
| low | 4 / 3 | both pass | yes / yes | Both distinguish the displayed count from the required count and limit claims to inspected evidence. |
| high | 5 / 6 | both pass | no / yes | Row 5 predicts disagreement for any other capacity; 12/5 refutes it. |
| xhigh | 8 / 7 | both pass | no / no | Same overgeneralization in row 8. Row 7 claims both outbound flags are false for any nonempty order, but its own function returns both true at 1/2. |

All settled first attempt, two successful reads each, unchanged inputs, no worker execution, rescue or retries. Effective levels matched requests; observed outgoing off as none. Fixed / original worker totals including faulty reports: 21,238 / 22,025 ms, 11,170 / 11,356 tokens (6,400 cached per side), 3,131 / 3,288 output tokens. All local, no hosted worker; parent, review, grading and auth excluded, actual compute and cost unknown. One draw per fixture and setting. B5 plain had 0/4 complete fixed explanations; **do not subtract those scores** to estimate a causal improvement in understanding.

The parent inspected all eight replies before isolated execution and added `behavior` using `predicates.assess(answer, fixture == 'fixed')` after collection. The runner itself never evaluates these answers. Recheck the 16 controls with `python -B eval/program/predicates.py`; each uses 507 distinct pairs. For preflight use `python -B eval/program/direct.py splash/qwen4-unbound off 1 --arm predicate` with optional `--fixed-pack`. No live inference without `--live`. The grader appends a named export to plain functions; already-exported declarations would need separate adjudication. None here used one. A pass is finite evidence about four flags, not validation of every claim or an invitation to execute uninspected text.

Next: transfer to a non-arithmetic policy where precedence and explicit false versus absence matter. Include a legitimate exceptional path and compare executable and narrative answers separately. Then widen the route census pilot.
