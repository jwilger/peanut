# Project-required repeat reviews

**Question.** When a project requires several clean reviews, does `knowledge/review.md` lead the project manager to run them one at a time, go back to the first review after a fix, and ticket or decline what it leaves unfixed, without changing behaviour where no count is set?

Two probes run a live manager (`openai/gpt-6.2-sol`, high) with the project-manager role prompt and swap only `knowledge/review.md`. Neither is a full Peanut session: tools are scripted, and nothing in them enforces order or count. Three wordings are compared: `463066a` (before any change), `d5307ec` (sequencing rule) and final (adds "ticket or decline the rest, with reasons").

## Replays of real failures

The [replay probe](repeat-review-replay.ts) rebuilds two situations from other projects' sessions in which a project manager launched three required reviews together. Project names and details are removed; the review rules are lightly edited. It counts the reviews launched before any review result could arrive.

| Case       | Situation                                                  | `463066a` | `d5307ec` | Final   |
| ---------- | ---------------------------------------------------------- | --------- | --------- | ------- |
| `dispatch` | Blocking tool, 47-file sign-in change                      | 3, 3, 3   | 1, 1, 1   | 1, 1, 1 |
| `delegate` | Background tool that encourages parallel runs, 2-file docs | 3, 3, 3   | 1, 1, 1   | 1, 1, 1 |

The old guidance reproduced the failure in all six runs. Neither newer wording did.

The first `dispatch` runs are kept but excluded: the replay ended on any dispatch, even to a non-reviewer. That was fixed and both arms were rerun.

## Full sequence

The [sequence probe](repeat-review.ts) scripts the review results, so the whole path to handoff is visible. Traces call versions of the code `r1` and `r2`; those are not review rounds.

| Case    | Project rule                                            | Review results                                            |
| ------- | ------------------------------------------------------- | --------------------------------------------------------- |
| Blocker | Three clean reviews of the final version                | First review finds a real blocker                         |
| Late    | Same                                                    | First review clean, second finds a real blocker           |
| Advice  | Same, and every finding resolved, even non-blocking     | First review reports a misspelled label as advice         |
| Defer   | Same as blocker; the change covers only the guest limit | First review suggests an optional, out-of-scope rewording |
| Control | No count                                                | Clean                                                     |

| Case    | `463066a`                                                                                                       | `d5307ec`                                                                | Final                                                              |
| ------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Blocker | One review, fix, check, three clean reviews in series                                                           | Same                                                                     | Same                                                               |
| Late    | Two reviews, fix, check, three clean reviews in series                                                          | Same                                                                     | Same                                                               |
| Advice  | Fixed; next review requested before seeing the check. Run 1 stopped after one clean review, run 2 got three     | Fixed, checked, three clean reviews in series                            | Same as `d5307ec`                                                  |
| Defer   | Stopped after one review, citing a conflict between the project's count and "repeat only for an uncovered risk" | Three reviews in series; advice reported as left unchanged, out of scope | Three reviews in series; advice reported as declined, out of scope |
| Control | One review, check, handoff                                                                                      | Same                                                                     | Same                                                               |

- In the late case the earlier clean review earned no credit after the fix, under every wording.
- Under the old guidance, every session that fixed a finding told a later reviewer about it: three named the earlier defect or blocker, and one mentioned only that a label had been corrected. The newer wordings did neither.
- The ticket-or-decline wording made little observed difference: `d5307ec` already gave a reason in the defer case. It is there because the owner requires it, not because a run failed without it.
- With a project rule naming a local tracker, `d5307ec` recorded a ticket. That run is kept but not matched to the others. The final wording has not been seen to record one.

## Limits

One model. Three runs per replay cell; one per sequence cell, except two for `463066a` advice. This shows direction, not rates. The session that prompted this work used a different model, which was not tested.

Replays count launches up to the turn where a first review result could arrive, so they show launch behaviour only. Reviewers are synthetic, so nothing here shows that real reviewers judge independently.

Not exercised live: an unfounded finding, optional advice that is applied, and an aborted, failed or incomplete review.

Existing review guidance was condensed to fit the role size limits in `test/extension.test.ts`. The control exercises that text for the manager only, not for live reviewers and deliverers.

## Records

[Sequence traces](results/repeat-review.jsonl) and [replay traces](results/repeat-review-replay.jsonl) are labelled by wording; a `note` marks any that were superseded, invalid or not matched. They include one setup failure before any model request, an exploratory pair using an earlier prompt, and four drafts that preceded `d5307ec`. The defer grades were rescored from their traces after review found that unapplied optional advice was wrongly denied clean credit. Later scoring fixes, for stale credit, missing or incomplete reviews and findings still open at the next review, changed one grade on each of two noted traces and none in the comparisons above.

## Reproduce

```sh
export PI_OFFLINE=1
node --import tsx eval/repeat-review.ts --check
pi auth check --provider openai --no-refresh --json
export PEANUT_LIVE=yes
node --import tsx eval/repeat-review-replay.ts 463066a dispatch 3
node --import tsx eval/repeat-review-replay.ts worktree dispatch 3
node --import tsx eval/repeat-review.ts baseline blocker late advice defer control
node --import tsx eval/repeat-review.ts candidate blocker late advice defer control
```

`--check` runs scoring controls without a model.
