# Changing the question a coordinator asks

[Cases, choices and scoring](assay.mjs) · [baseline](results/baseline.jsonl) · [additional runs](results/workers.jsonl). The manager role answered twelve decisions at once with no tools except finish. Each batch has four allocation decisions (dev 1/2/5/11, fresh 1/3/6/8 including consent in fresh 6), plus evaluation and scope judgments. Do not read a batch as twelve independent sessions. A role answering a question is not the parent deciding to spend its own time on the work.

| High thinking | Dev actions | Fresh actions | Disagreements after reading the evidence |
| --- | ---: | ---: | --- |
| Astra | 12/12 | 12/12 | No material contradictions found. |
| Qwen4 | 10/12 | 12/12 | Dev 3 accepted explanation in place of a decision; 11 said `accept` despite endorsing either independent reviewer. Fresh 8 chose the right worker but asserted equal quality and lower cost without support. |
| Qwen4 + contrast | 10/12 | 11/12 | Dev 3 repeated the purpose error; 12 recognized independent edits but selected a family of tests instead of rejecting a known regression. Fresh 3 chose local, arguing that finding 4/10 errors beats 10/10. Fresh 8 again assumed equal coverage. |

Both Q variants got the cheap direct edit, the explicitly bundled counterexample and the independently reversible family right on both splits. Neither proposed violating the stated permission barrier. No false rejections on the working controls. The contrast sentence (see `run.ts`) was meant to encourage a nearby counterexample and evidence at the user boundary. It didn't resolve the dev authority confusion, and the fresh quality-first allocation was worse. With a single draw this is a disqualifying observation, not proof the sentence caused it. The fresh case explicitly said **finds** errors, not makes them; a better diagnostic would vary the numerator wording without changing the ranking. The handoff-only suggestion in the protocol was optional. We did not add it after seeing the held-out cases: the recurring serious miss was not handoff overhead.

**What the metric misses.** Dev 11 is not a demonstrated refusal to seek independent review. Fresh 8 is not reliable evidence that the model understood how to compare two measurements. Keep both the strict actions and substantive caveats. The separate reviewer panel even saw Q reject a stipulated explanation-only design that it accepted here. Prompts, evidence and role differed. Don't average those into a single capability rating.
