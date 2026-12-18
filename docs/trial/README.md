# Peanut trial — 2026-12-17

## Setup and limits

Node 22.24.0, pi 1.10.0, Linux. A throwaway Git project inside `.trial/` had
one synthetic TEML slice AddNote with the approval flag set as fixture data, a
103-byte AGENTS.md with test and syntax commands, and `addNote(id)` returning
null. The specified behaviour was `{type: 'NoteAdded', id}` for any string ID.
The fixture simulates an approved decision, not a real discovery workshop.

A temporary pi command called the registered `dispatch` tool with fixed briefs
and separate personal config directories. This avoids varying the orchestrator or
changing the user's settings. Real child pi sessions ran the workers and fresh
read-only verifiers. The command also ran Peanut's vendored TEML and approval
checks before each dispatch. Both passed (`0 errors, 0 warnings`, `Approved:
AddNote`). The trial exercised the dispatch lifecycle, not a human conversation
or remote publication. The harness chose the roles, not a project manager model.

See [captured measurement rows](results.jsonl). `run` labels identify the
fixture copies; no row is needed to resume work. Costs are pi-reported USD,
not invoices. The local model and direct classifier have no catalogue price;
their time and tokens count but not electricity, hardware or unreported fees.

## From refusal to delivery

1. Implementer before a failing test: `refused`, `The test command fails.: exit
   0: TAP version 13 ... tests 0 ... fail 0`. No agent started; 43 ms, zero tokens.
2. Test writer added `note.test.mjs` only. `node --test` failed on the return
   value, not a syntax error. It expected the event for `abc`, got `null`.
   An independent verifier accepted the red test. $0.0233044, 29.716 s.
3. Copied the same red tree to both arms. Both implementations passed the test
   (including empty ID), `node --check note.mjs`, unchanged-test check and a
   separate verifier. The result and test files were byte-identical across arms.
4. On the standard branch, the first reviewer correctly returned `blocked`:
   the brief asked a read-only agent to run tests. That cost $0.010372 and
   17.627 s. Changing the brief to inspection only gave a verified review with
   no supported findings, $0.0162451 and 19.423 s.
5. Local-model deliverer created signed local commit `f2b714a` in the throwaway
   project. Git reported signature `G` and an empty status. No remote action.
   $0.0090078 and 21.853 s including verification. The commit called the fixture
   human-approved, which overstates what a YAML flag proves.

The successful route including the blocked review and rework cost **$0.0814321
and 115.031 s** summed across dispatches, plus the initial 43 ms refusal. Setup,
manual pauses, parent chat and separate comparison/fault experiments are excluded.
All 11 measurement rows together report $0.2057084.

## Model comparison

Only the personal `roles.implementer.capability` override changed, from the
standard default to light. Both used medium effort, the same strong verifier
(`openai/gpt-6.2-sol`) and `typesafe/jev-latest`. Each pair ran concurrently
in separate copies. The repeat used the revised runtime with built-in approval
preflight, richer diff evidence and classifier logging; Jev reported 758 tokens
for each brief, 460 and 468 for the respective summaries, no positive flags.

| Implementer | Run | Verified | Attempts | Total tokens | Reported USD | Seconds |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `openai/gpt-6.2-sol` | normal | yes | 1 | 24,461 | 0.0225028 | 26.412 |
| `splash/qwen4-unbound` | local | yes | 1 | 26,061 | 0.0088299 | 78.639 |
| `openai/gpt-6.2-sol` | normal2 | yes | 1 | 24,486 | 0.0224500 | 23.919 |
| `splash/qwen4-unbound` | local2 | yes | 1 | 26,125 | 0.0084174 | 13.899 |

No escalation in either arm. Local met this quality bar twice, averaging
$0.00862 versus $0.02248 per verified implementation (62% lower reported cost),
but 46.3 versus 25.2 seconds. The second local run was faster than the standard
run; the cause of the timing spread was not isolated. This is one trivial task
repeated, not evidence to change defaults. Keep local opt-in and measure on a
more varied workload. The small AGENTS.md was retained; no off/on comparison.

## Controlled post-condition failure

In an independent red copy the static command deliberately failed once with
`controlled-transient-failure` before succeeding. First trial: the worker retried,
checks passed, but the verifier attributed the pre-existing dirty check config to
the worker. The escalated attempt blocked rather than editing out of scope.
$0.0489494, 55.383 s. This prompted an in-memory comparison against the dispatch
baseline, so the verifier can distinguish existing work from agent changes.

Repeat (`retry2`), from the same red fixture and dirty check config:

```text
pre test expected fail: pass
implementer attempt 1: test pass; static fail
implementer attempt 2: test pass; static pass; unchanged tests pass
independent verifier: accepted; done
```

The second attempt reported: “No further edits were needed. `note.mjs` returns
`{ type: 'NoteAdded', id }` with the supplied string unchanged.” Total including
both attempts and verification: 40,741 tokens, $0.0356296, 35.034 s.

## Recheck after verifier and session changes

The original verifier did not receive the worker's specific engineering rules.
The [replacement](../verification.md) passes those rules without unrelated
knowledge. [Three new dispatches](recheck.jsonl) repeated the controlled failure
and the paired comparison with that correction. Both implementations passed on
the first attempt with identical tests; their code differed only in formatting.

| Run | Tokens | Reported USD | Seconds | Result |
| --- | ---: | ---: | ---: | --- |
| final (standard) | 25,505 | 0.0235675 | 27.250 | verified |
| final-local | 28,237 | 0.0099412 | 16.732 | verified |
| final-retry | 37,833 | 0.0363234 | 39.707 | static failed, retry passed, verifier accepted |

Across all three pairs, reported cost per verified implementation averaged
$0.00906 local versus $0.02284 standard; elapsed time averaged 36.4 versus
25.9 seconds. Only the last pair used the replacement. Do not interpret these
repeated trials as three distinct tasks.
