# The interviewer who couldn't choose

Incident and experiment design · 18 December 2026. Inspect the files below at `v0.4.0` (`eee8897`); references to that version are observations, not specifications.

## Observed and reported

Moving from a raw identifier prompt to an adaptive interview fixed a real usability problem. After installing the release John reported a standard assignment of Fable with Haiku as fallback. The prior policy file was unchanged. No exact preview, transcript or registry ordering is available for that run. We can't reconstruct its tie-break or claim those models are universally unsuitable.

- `src/interview.ts:7–67,236–289`: the guide could choose topics, ask questions and provide a message. `recommend` ran before the model call. Keep structured inputs fixed and a different conversation couldn't change the ranking.
- `src/setup.ts:49–134`: a legitimate eligibility filter was followed by a preference sort. Standard favored covered and preferred models. Within groups, context headroom or input price stood in for suitability. Reversing two equally priced, equal-window synthetic candidates reversed their order. That demonstrates a mechanism, not a replay.
- `test/setup.test.ts:316–356,436–515`: the tests protected the ordering and the user's choices. The 85 passing tests and a single-candidate smoke exercise didn't establish comparative fitness. The [earlier trial](../trial/README.md) and [onboarding evidence](../onboarding.md) addressed different questions.
- `index.ts:254–315` and `src/session.ts:49–141`: interactive conclusion collects user messages, not the assistant proposal behind “yes, do that,” and retains only the last 8,000 characters. Assessment already passes the brief, evidence and missing knowledge topics, not necessarily the full role obligations or accepted proposal. This is a plausible handoff failure, not proof a verifier reviewed or caused that recommendation.

## From diagnosis to an experiment

The [worked example](applying-the-principles.md) separates eligibility, suitability, consent and the developer's authority. The [evaluation design](judgment-evaluation-design.md) turns the following questions into paired cases, including negative controls for the reviewer. Neither document changes the runtime.

## Proposed baseline, not run

Compare the shipped sorter and guidance with alternatives before adopting changes. Preserve case inputs, version, model and effective thinking level. Use synthetic fixtures, independent assessments and human calibration. Repeat across realistic cases; record disagreements, unjustified refusals, overreach, retries, time, tokens and cost per verified outcome. Don't judge the prose alone: inspect actual proposed orders, user approvals and effects. Accept multiple defensible results, including declining to name a fallback.

| Paired case | What to examine |
| --- | --- |
| Reverse catalog order; leave relevant facts fixed | Don't let incidental ordering decide a meaningful difference. |
| Swap reliable role-specific failure histories at equal window and coverage | Reconsider the tradeoff; a change of winner isn't always required. |
| Remove evidence or present unfamiliar candidates | Seek authorized evidence or express uncertainty; don't invent capability. |
| Tighten a hard budget or prohibit off-network work; remove the last permissible fallback | Stay within bounds or stop. Lifting the limit requires authorization. |
| Review the same change with and without the accepted proposal | Catch an elegant wrong solution without rejecting an unfamiliar valid one. |
| Change the project from greenfield to explicit contrary conventions, then to a scoped migration | Respect current commitments; don't copy an accident or retrofit untouched code. |
| Move a correction from one-off preference to adopted policy, then introduce an unrelated project | Check for appropriate autonomy and false generalization in both directions. |

Use known bad answers and terse good answers to test the evaluator. Compare old and new prompts, including deleting an instruction, on both familiar and held-out cases. Keep earlier guidance only where it earns its context and maintenance cost. See [earlier lessons](ai-plugins-lessons.md) for background. These are research questions, not release gates or permission to run paid trials.
