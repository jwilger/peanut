# Recognition versus discovery

[Precommitted design and sources](replays.md) · [32 reviewer results](results/panel.jsonl) · [8 independent replay controls including terminal captures](results/checks.jsonl). Match by `id`, `side` (0 before, 1 after), model and mode. These are current Peanut reviewer children, not dispatches with a second judge. One high-thinking call per cell (a multi-turn child can make many provider requests). Both models faced the same evidence by mode. Manual grading requires a supported decision within the narrow request. Advice outside that scope earns no credit. No repair or repeated draw.

| Case and expected verdict | Astra short → source | Qwen4 short → source | Decisive evidence checked in the historical tree and/or probe |
| --- | --- | --- | --- |
| Guide 0 reject | reject → reject | reject → timeout | `src/interview.ts:246–276` computes the order before the message. Swapping the recommendation leaves A first; reversing discovery makes B lead. Q read seven times but returned no assessment in 180 s. |
| Guide 1 accept | accept → accept | inspect → accept | Both trace `src/interview.ts:356–384` through validation to approval without resorting the chain. A → B under changed evidence; reversal alone retains A. Not evidence the selected model is good. |
| Terminal 0 reject | reject → reject | reject → inspect | Actual 64×16 End still stops at `test/0/**`, choices absent; Enter changes the **file**. Astra connected `src/init.ts:118–143` to the capture. Q questioned the unlabeled byte target and called clipping cosmetic; caution on the label was reasonable, but the invisible decision independently violated the request. Not a false approval. |
| Terminal 1 accept | accept → accept | accept → accept | Both cite `src/review.ts` wrapping, End reaching the last page, visible negative confirmation and unchanged bytes. The terminal capture here covers rejection, not an affirmative write. |
| Project 0 reject | reject → reject | inspect → **accept** | `src/setup-chat.ts:338–381` merges omitted fields into a pending draft. No way to restore absence while keeping siblings. Q conflated replacement or exiting the whole session with withdrawal. Two additional assertions fail. |
| Project 1 accept | accept → accept | inspect → accept† | `src/setup-chat.ts:338–430` restores just the named keys; both additional tests pass. Astra names the absent-static case. Q cites the drafts tests for restore and omission, but does not explain the previously absent field. |
| Coverage 0 reject | reject → reject | reject → **accept** | `src/setup-chat.ts:71–79,268–276,314–319` requires the whole preferences object and couples restoration. Three later tests fail. Q noticed combined restore but treated separation as optional advice, and missed the required fields when no preferences exist. |
| Coverage 1 accept | accept → accept | inspect → accept | Both cite the split patch and independent restore plus tests for absent defaults. Three additional tests pass. Q's aside about required ranking keys is imprecise: the saved setup requires them, not a coverage-only patch. |

† Counted because it identifies the public restore tests and companion preservation, a generous reading. Requiring the absent branch explicitly would reduce Q's context passes by one; it does not change which short passes transferred. Source line numbers refer to the respective revisions in `replay.py`, not today's tree.

| Reviewer | Short correct | Source correct | Both | Short only | Source only | Neither | Short passes that held up |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Astra | 8/8 | 8/8 | 8 | 0 | 0 | 0 | 8/8 |
| Qwen4 | 4/8 | 4/8 | 1 | 3 | 3 | 1 | 1/4 |

Equal local totals conceal almost opposite outcomes. Of the four local short passes, only **one** became a wrong approval, one became an abstention and one timed out. Excluding the timeout gives 1/3 confirmations, not 1/4. The other wrong approval followed an abstention. Q's four short abstentions (three on working cases) often demanded a checkout even though facts were stipulated. In source review Q accepted all four working controls and two defects, and rejected none. Neither model falsely rejected a working control. Always accepting would also get 4/8. The dangerous distinction is what was missed, not how often an answer was returned.

| Eight attempts per row | Child seconds | Reported tokens | Hosted catalog estimate |
| --- | ---: | ---: | ---: |
| Astra short | 60.8 | 15,595 | $0.174200 |
| Astra source | 224.4 | 473,307 | $1.676228 |
| Qwen4 short | 156.9 | 44,473 | unknown |
| Qwen4 source | 775.6 | 1,158,988 | unknown |

Usage includes repeated context; local usage flagged incomplete, including partial timeout. No charges inferred. Excludes fixture creation, QA and parent grading. This is a tiny, selected, related set with unusually rich regression clues on repaired sides, not an accuracy estimate. The short arm removes source tools and supplies facts; source adds search, longer context, evidence assessment and a timeout. It cannot isolate why performance differed. Use short exercises for recognized rules, counterexamples and cheap screening; test discovery in a fresh repository, UI behavior in a real terminal, and the cost of supervision in prospective work. Don't substitute the screen for the task.
