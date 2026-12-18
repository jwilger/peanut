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
