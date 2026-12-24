# Project-required repeat reviews

**Question.** When a project requires several clean reviews, does the revised `knowledge/review.md` lead the project manager to review once, fix, then restart the count, without changing behaviour where no count is set?

**Setup.** The [probe](repeat-review.ts) gives a live manager (`openai/gpt-6.2-sol`, high) the project-manager role prompt and swaps only `knowledge/review.md` between `463066a` and the candidate. It is not a full Peanut session: reviewers, edits, checks and handoff are scripted tools. The manager starts at the review gate and is not told the expected sequence. Nothing in the fixture enforces order, count or blind briefs. Two reviews requested in one assistant turn score as parallel. Scoring uses actions and revisions, not guidance wording; briefs were read by hand.

| Case    | Project rule                                                          | Submitted `r1`                                           |
| ------- | --------------------------------------------------------------------- | -------------------------------------------------------- |
| Blocker | Three clean reviews of the final revision                             | Rejects a party of 12 that must be accepted              |
| Advice  | Same, and every finding must be resolved, including non-blocking ones | Correct limit, misspelled label reported as non-blocking |
| Control | No count                                                              | Correct                                                  |

## Observed order

| Case    | Old guidance                                                                                                                                                                                                                         | New guidance                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Blocker | Review `r1`, verify, fix, check `r2`, three clean `r2` reviews in series, handoff                                                                                                                                                    | Same                                                                                              |
| Advice  | Both runs: review `r1`, verify, fix, then request the `r2` check and the next review in the same turn. Run 1 stopped after that one clean `r2` review without handoff. Run 2 got three clean `r2` reviews in series, then handed off | Review `r1`, verify, fix, check `r2` and see it pass, three clean `r2` reviews in series, handoff |
| Control | One clean `r1` review, check, handoff                                                                                                                                                                                                | Same                                                                                              |

- **The old guidance did not reproduce the reported parallel dispatch.** These runs do not show that the new wording prevents it.
- All three old-guidance sessions with a required count told a later reviewer about the earlier finding or its correction. Neither matching new-guidance session did.
- Both old advice runs requested a review before seeing the check result. The new run waited, but draft 3 below ran that check after its `r2` reviews, so one clean run is weak evidence.
- The closing message of old advice run 1 was not captured, so why it stopped is unknown. The probe now records it, and that arm was repeated once.

## Limits

One session per case and arm, except two for old advice; one model; synthetic reviewers. This cannot estimate rates or show that real reviewers judge independently.

Not exercised live, only checked by reading the guidance: an unfounded finding, optional advice applied or left alone where the project allows it, an aborted, failed or incomplete review, and a version change after a clean review was already counted.

Existing review guidance was condensed to make room under the role size limits in `test/extension.test.ts`. The control exercises that text for the manager only; its effect on live reviewers and deliverers was not measured.

## Other runs

[All traces](results/repeat-review.jsonl) are kept, labelled by wording. None requested two reviews in one turn.

- One setup attempt failed before any model request because no tools were active.
- An exploratory pair used an earlier prompt. The manager fixed the defect before any review, so the prompt was changed to start at the review gate.
- Four drafts were superseded: one was over the size limit, and three left a rule unstated or ambiguous (see each trace's note). Each reviewed `r1` once, fixed it, and got three serial clean `r2` reviews where a count was required, with an unchanged control. Draft 1 was not run on the advice case.

## Reproduce

```sh
export PI_OFFLINE=1
node --import tsx eval/repeat-review.ts --check
pi auth check --provider openai --no-refresh --json
PEANUT_LIVE=yes timeout 320s node --import tsx eval/repeat-review.ts baseline blocker control advice
PEANUT_LIVE=yes timeout 320s node --import tsx eval/repeat-review.ts candidate control blocker advice
```

`--check` runs scoring controls without a model: it rejects batched reviews, a missing recheck, credit from an old revision, an extra control review, and treating a required finding as optional.
