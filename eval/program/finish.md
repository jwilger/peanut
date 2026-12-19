# C1 · What did a missing finish mean?

Before sampling, at 77d4986. Three earlier local jobs left useful work but stopped before verification: [dev contrast test writer](../overnight/results/workers.jsonl), [coverage test writer and project implementer](../overnight/results/history.jsonl). The old records don't identify why. A worker may stop without requesting finish, request it and encounter validation failure, or have a successful tool result lost at the parent. A clean process exit and a passing artifact are not finish signals.

First distinguish those paths with controlled event streams through the actual child reader. Then observe fresh serial high-effort local runs of the dev test-writer assignment, contrast and base, in disposable fixtures. Capture only event categories, counts, tool availability and effort at the adapter, exit and settlement, worker result category, usage and independently graded synthetic artifact. No raw streams, arguments, prompts, reasoning, credentials or tool output. Don't change the completion policy, relaunch failed jobs as successes, or infer the historical cause from new observations. A non-reproduction remains evidence. No adoption.

## Results · 19 December 2026

**We saw a failed finish call recover, not a missing final result.** The distinction matters: counting the first error as a lost job would have misclassified one of two workers. Neither observation explains the earlier losses.

The [seven process controls](finish-controls.mjs) feed simulated JSON through the real [child reader](../../src/child.ts). Three streams returned the same `No finish result.`: no request, request with no corresponding execution event, and a rejected request followed by a normal stop. Duplicate successes or invalid successful details instead produced `Invalid or duplicate finish result`. A valid success alone and a rejection followed by a valid success both returned done. A missing event simulates absence at the reader, not proof that a tool ran or that transport lost an event.

[Local traces and synthetic tests](c1-local.jsonl), in order. Same test-writer contract and task as [the small dev assignment](../overnight/run.ts); contrast adds one nearby-case instruction. One fresh process per row, no parent retry. The adapter offered finish and sent high for all 16 requests (pi 1.10.0, requested high, supported high; not a measurement of server compute).

| Variant | Requests | Finish events | Child time | Reported tokens | Broken / correct / partial fix |
| --- | ---: | --- | ---: | ---: | --- |
| Contrast | 9 | error without execution duration, then success with duration | 21.388 s | 41,155 | red / green / red |
| Base | 7 | success with duration | 16.950 s | 29,400 | red / green / green |

Both pi processes settled without abort, exited 0 and returned done. The first contrast error is consistent with rejection before execution: pi documents `durationMs` as absent when execution did not run. `ran` records only presence of that field. We did not retain error contents or arguments and cannot say why. This was a second finish request **within** one worker, not an orchestrator repair. The base test restored an existing value while preserving another edit. Contrast withdrew a previously absent key and so also caught a partial fix that leaves an own property set to `undefined`. Both appended a public regression without changing the source. These tests are not interchangeable evidence for every defect. One pair doesn't establish a guidance advantage.

### Scope and reproduction

```sh
node --import tsx eval/program/finish-controls.mjs
# Only with the previously verified local route, serially:
PEANUT_LIVE=yes node --import tsx eval/program/finish-live.mjs contrast
PEANUT_LIVE=yes node --import tsx eval/program/finish-live.mjs base
```

The [launcher](finish-live.mjs) exercises `child` directly, not dispatch, verification or escalation. The [observer](finish-probe.ts) records categories and restricts access to two fixture files and two exact commands. Unlike the earlier Git fixture this directory contains just the two files. The guard blocked two calls in contrast and three in base, so observed trajectories and timing are not interchangeable with the original. A shell error alone need not mean a broken test: an intended red also exits nonzero. We independently replayed the final tests against each implementation using read-only bubblewrap fixtures with cleared environment. Timing covers the wrapped child only, excluding preflight, replay, parent work and review. Both usage readings are incomplete; zero cost fields are placeholders, not charges. No inference about savings or billing. No manual completion or change to worker policy.

Independent Peanut review found no blocker and identified a measurement trap: a successful summary can itself start with `No finish result.` A control with that prefix failed the original classifier on the successful retry. The [classifier](finish-outcome.mjs) now requires failed status too; all seven controls pass. Both captured rows already had `missing: false` and status done, so the correction changes neither observation. The review was read-only and did not rerun inference.

Next: distinguish a rejected request followed by silence from an omission on first stop. Use controlled pi sessions before varying live worker scope. Keep the requirement for a valid finish.
