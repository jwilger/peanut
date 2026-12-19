# C2 · What can pi events distinguish?

Before sampling, f00ca18. [C1](finish.md) measured a recovered finish error but could not establish where the failure occurred. Its simulated reader inputs also did not show which streams pi actually emits. Run the real pi CLI with a temporary agent directory and a loopback provider, no real model, credentials or worker tools other than finish. Keep the C1 observer and the production finish tool and child reader. Script responses rather than relying on a model to make specific mistakes.

Prediction: a plain stop and an invalid finish followed by a plain stop both give the reader a missing result. Only the latter will have a request and a failed finish event. Contrast schema rejection with a schema-valid verdict lacking evidence (rejected during execution): both should fail, but only the latter should have an execution duration. Follow each with a valid request instead of stopping: expect recovery within one session. Use direct success and explicit refusal as controls. Verify final reader status, signal category, tool availability, stop sequence, error and duration markers, settlement and process exit separately. Preserve disagreements; do not infer any earlier worker's cause, competence, or intent. No change to acceptance or retry rules.

## Result · pi 1.10.0, Node 22.24.0

**A missing result alone does not establish that the worker omitted the call.** All three scripts ending in a plain stop produced `failed` with `No finish result.`. The events distinguished them even though every process exited 0 and settled without abort.

| Scripted reply sequence | Finish events in order | Reader outcome |
| --- | --- | --- |
| Plain stop | None | Missing |
| Invalid summary → stop | Error, no duration | Missing |
| Unsupported verdict → stop | Error, duration present | Missing |
| Invalid summary → valid done | Error without duration, then success | Done |
| Unsupported verdict → valid done | Error with duration, then success | Done |
| Valid done | Success | Done |
| Explicit refusal | Success | Refused |

The [fixture](finish-session.mjs) sends `unchecked`, which fails the [summary schema](../../src/result-tool.ts), or `1 FAIL unsupported`, which fits the schema but lacks the evidence required by the tool body. In the [seven recorded sessions](c2-sessions.jsonl) the observer's `ran` marker means only that `durationMs` was present. Its absence separated the schema failure from the in-tool rejection here. Other pre-execution failures can also lack a duration. In particular, the similar marker in C1 does **not** identify that worker's mistake. A successful tool event can carry refusal, and an earlier error can be followed by valid completion. Judge the returned status separately.

Run `node --import tsx eval/program/finish-session.mjs` from the checkout. Each script uses a fresh temporary HOME and agent directory, the installed project CLI, the production child reader and finish tool, the [C1 observer](finish-probe.ts), and a loopback server. The script asserts stop reasons, requests, availability, finish errors and duration markers, settlement, exit, status and missing-result classification. The first pass took 1.748 s summed across the seven wrapped child calls and log reads. A repeat took 1.700 s with identical records apart from timing. Each pass made 11 scripted requests; no inference, subscription use or model cost. This checks the protocol, not whether a live worker chooses to recover. No verifier or orchestrator repair was involved.

Next: return to matched direct-work coverage. Keep these observables for future worker comparisons without treating a recovered error as a lost job.
