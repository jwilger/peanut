# Onboarding trial

We bootstrapped this checkout with `.pi/peanut.json` (npm test, npm run check,
test/**) and used the installed 0.2.0 dispatch tool to build the next version.
The existing personal policy started test writing on openai/gpt-6.2-sol,
implementation on splash/qwen4-unbound, and independent verification and review
on openai/gpt-6.3-astra. All three used medium thinking for these roles.

| Slice | Observed red → green | Recovery |
| --- | --- | --- |
| Help and resolution | 61 passed, 1 failed → 62 passed | Verifier required no-fit reasons; Qwen retried. |
| Personal setup | 62 passed, 1 failed → 63 passed | Test writing escalated to Astra. Four implementation attempts failed verification; a new regression covered 8K context and 20 models. Qwen left green code without a finish result. Astra reviewed it and found a long subscription explanation. |
| Project init | Six failing subtests → 70 passed | Two Qwen attempts, Sol, then Astra accepted after repairing package discovery. |
| Calibration | 71 passed, 1 failed → 72 passed | Two test-writing attempts; implementation escalated after two Qwen attempts to Sol. |

The coordinating session configured project checks, adjusted a test helper,
added failing cases and fixes for the subscription preview and missing non-Node
settings (71 passing after init), tightened JSON typing and wrote documentation.
The incomplete setup dispatch was not counted as independently verified.
Final Astra review identified destination symlinks being replaced on rerun
and a false trial recommendation for equal costs. Sol reproduced both with
three red regressions. After one rejected attempt, Qwen fixed both, including
a second symlink check after confirmation. Astra accepted; 75 tests passed.

## Reassessment

Using a copy of the dispatch log before final review, `/peanut report` showed
5/5 verified test-writing dispatches with 3 retries and 1 escalation. Starting
implementation locally yielded 3/5 verified, 9 retries, 5 escalations,
2,534,342 tokens, 2,875.3 seconds and an estimated $2.06 total including
verification and escalation. That's about 958 seconds per verified result,
not a measurement of Qwen alone. No comparable implementation peer existed.
Try matched tasks starting on Sol before drawing conclusions. Subscription
limits, actual charges and local warmup were unknown.

## Isolated pi smoke

With a temporary project and PI_CODING_AGENT_DIR, load this checkout using
`pi --no-extensions --no-mcp --no-skills --no-session -e /absolute/path/to/peanut`.
In print mode, help and the report worked without a login, models reported
unavailability and both setup commands declined to write. With `--mode rpc`
and a placeholder provider key for catalogue discovery only, we answered the
two setup inputs with blanks, chose quality and confirmed the JSON. We then
confirmed init against a disposable package with test/check scripts and a test
directory. Both files were written in the fixture and models explained the
resulting capability choices. This tested pi's UI protocol, not a provider call.

## Completion audit follow-up

The first audit found weak subscription recommendations, no usage attribution
and missing readings treated as zero. Sol wrote red setup and report cases;
implementation escalated from Qwen to Sol (76 green). A second Sol regression
exercised child, classifier and dispatch telemetry, including a same-provider
repair outside coverage. The implementation reached 77 green but verification
found finish-only streams still looked measured. Sol strengthened the contract
for done, blocked and refused (three red); Qwen repaired it (78 green). The
coordinator added a red/green explanation case for a single eligible fallback.
An isolated pi RPC rerun confirmed that the preview listed input price units,
approval saved exact coverage, init and models worked and historical report
rows retained unknown coverage. No provider quota or warmup state was inferred.
Astra review caught two more partial-reading cases: a missing classifier cost
could discard a positive judgment, and truncated child JSON could leave partial
usage looking complete. Peanut reproduced both (78 green, two red) and fixed
them (80 green), retaining observed tokens without claiming full usage.

A second audit exposed numeric placeholders masked by positive verifier usage,
and missing subscription readings hidden by mixed histories. Sol reproduced
both (78 passed, three failed). After four implementation attempts and two
escalations, Astra accepted the fixes (81 green). Even a genuinely free model
with zero recorded cost is conservatively excluded from price comparisons:
zero cannot be distinguished from an unreported price. Mixed subscription
subtotals now show how many runs lack coverage or token readings.

A further audit found that verifier-only conclusions could drive recommendations
and unknown cost hid elapsed and token evidence. Peanut reproduced both (80
passed, two failed) and separated zero-attempt rows from worker comparisons
(82 passed after three implementation attempts). On a later isolated copy of
real history, the local-start implementer group showed 9/12 verified, 530.5s
and 656,632 tokens per verified result. The $4.01 subtotal was partial, so cost
per verified result remained unknown and no price-based trial was suggested.

The thinking-level audit reproduced a medium request on an off/high-only model.
Peanut's regression failed before the fix and passed after one implementation
retry. The coordinator added a failing non-reasoning case and fixed it (84
passed). A direct installed-catalogue check resolved ant-ling/Ling-3.0-flash
to high for medium; isolated pi also displayed a low→medium adjustment. New
launches and logs use the effective level, not the pre-clamp request.
