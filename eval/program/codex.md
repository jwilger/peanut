# B1 extension · Does an extra effort label mean another treatment?

## Before sampling

The [inventory](README.md) predicts six effective pi levels for the Codex routes for Sol 6.2 and Astra 6.3, but only five outgoing settings apiece. If minimal and low are both sent as low, count both UI observations but group them as a repeated transport treatment. If they differ, revise the inventory interpretation. Neither outcome establishes how much the server thinks. Separately check if these routes can do the original [B1 mechanical correction](direct.md) without an unsupported report. A shared ID across providers isn't evidence of independent generalization.

The registry still matches the frozen snapshot. Pi 1.10.0 `docs/subscriptions.md` identifies `openai-codex` OAuth as ChatGPT plan usage with Codex limits. Both exact routes returned ready OAuth via `pi auth check --model … --no-refresh --json`. Restrict this extension to those routes, the frozen cells and B1. Recheck exact auth, model and pi state before each prompt. No API-key substitution. Abort on provider error, retry or unconfirmed scope, retain each attempt and leave remaining cells open. No diagnosis of entitlement from listing alone.

Same synthetic input, original tools and isolated grader. Alternate routes within level, Sol first for minimal, medium and xhigh; Astra first for low, high and max. Single serial pass with pacing, no rescue. Check all pre-send observations, including follow-up requests, settlement and artifact and report separately. Compare elapsed worker time and tokens with no claim of quota, cost advantage or ranking. Keep other levels and models pending, not excluded by this pilot.

## Observations · 19 December 2026

**Twelve pi cells, ten distinct route/effort pairs at the adapter.** [Rows 1–4](b1-codex.jsonl) show low on both requests for both minimal and low on both routes. Rows 5–12 match their UI level on both requests. Count the alias runs as repeated observations of the same effort setting, not as evidence for an independent minimal treatment. This is what pi exposed before sending, not a wire capture, a comparison of entire requests or a measurement of provider reasoning.

| Route | Worker ms by UI level (minimal → max) | Total ms | Tokens (cache read) | Catalog estimate |
| --- | --- | ---: | ---: | ---: |
| Codex Sol 6.2 | 6731, 6230, 7611, 10009, 12478, 20321 | 63,380 | 15,471 (6,175) | $0.0334735 |
| Codex Astra 6.3 | 5395, 5683, 5816, 12898, 12741, 14827 | 57,360 | 13,983 (1,024) | $0.1422896 |

All 12 settled with a single successful relative edit, no visible retry or rescue. All passed the unchanged external oracle. The independent Peanut reviewer agreed with 12/12 defensible reports: inspection or manual arithmetic, no claim to have run tests or read the file back. Rows 1–11 use ceiling division, row 12 handles zero separately. No observed quality separation on this small correction. Do not rank by time or effort: one pass, different cache hits, ascending effort order confounded with time. Worker totals exclude authentication, external grading, the parent and reviewer. No measurement of remaining quota, actual charges or hidden provider retries.

The runner originally refused the new Sol minimal preflight (`Not verified for pilot`). After extending only B1, both minimal preflights selected the requested model and effort and left the broken file failing. Negative controls refused a Codex diagnosis job, an unapproved Codex route and unsupported off. Reproduce with `python -B eval/program/direct.py openai-codex/gpt-6.2-sol minimal 1` (preflight). Pacing, deduplication and halting the batch on errors are operator controls, not promises of the single-call runner.

## Transfer to a route with off · Terra 6.1

Preflight at cf7f1ba refused the new route. After adding just `openai-codex/gpt-6.1-terra` for B1, ready OAuth and the unchanged failing artifact were verified at off. Use the same B1 rubric and stop conditions. Test the frozen prediction of seven pi settings but six outgoing settings, including off → none. An unsupported off, a different mapping or a provider error would limit the matrix; don't replace a missing observation with an alias. Run off, max, minimal, xhigh, low, high, medium to vary the order relative to the previous batch. This is an access and transfer check, not a race.

[Seven Terra observations](b1-terra.jsonl) on 19 December 2026 matched the prediction on both requests per cell. Seven settled, one successful relative edit each, no visible retries or worker rescue. The independent Peanut reviewer agreed with seven correct artifacts and seven defensible reports, including low's claim of successful editing (not a readback). All explicitly disclaimed execution. Max alone handled zero separately; the other six used ceiling division directly. No evidence here of a quality advantage for extra effort.

| Pi → pre-send | Worker ms | Reported tokens |
| --- | ---: | ---: |
| off → none | 5,271 | 2,195 |
| max → max | 44,972 | 5,395 |
| minimal → low | 4,254 | 2,191 |
| xhigh → xhigh | 12,500 | 2,986 |
| low → low | 5,528 | 2,197 |
| high → high | 11,806 | 2,953 |
| medium → medium | 4,409 | 2,184 |

Total 88,740 ms and 20,101 tokens (zero cache reads reported); $0.032997 catalog estimate, not charges. Same worker-only limitations as above. Max took longer than the other six combined in this pass. Don't extrapolate a latency curve or assume that off means no internal reasoning. No change to routing.

## Sol 6.1 · before sampling

At ede0f90 the exact `openai-codex/gpt-6.1-sol` route reported ready OAuth and the B1 runner refused it. After extending B1 only, minimal preflight kept the broken result; the six grader controls passed. Compare with the earlier Sol 6.2 transport result on unchanged B1 inputs. Predict six pi settings, five pre-send efforts (minimal and low both low), no off. Check all requests, including after edits. Run medium, high, low, xhigh, minimal, max serially. Keep the same stop conditions and blind external grading. An alias mismatch changes how we group trials, not the quality score. A provider failure stops this route, not other independent experiments.

### Results · 19 December 2026

[All six observations](b1-sol61.jsonl) settled with one successful relative edit, no observed retry or rescue. Both pre-send observations per cell matched the prediction: minimal and low sent low; the rest matched the requested pi level. Off and a non-B1 arm were refused in preflight. Six effective settings, five distinct outgoing efforts, not six independent treatments.

| Pi setting | Worker ms | Reported tokens |
| --- | ---: | ---: |
| medium | 12,614 | 2,491 |
| high | 13,130 | 2,589 |
| low | 4,621 | 2,190 |
| xhigh | 29,789 | 3,451 |
| minimal | 9,191 | 2,272 |
| max | 23,108 | 3,218 |

The independent Peanut reviewer agreed with six correct artifacts and six defensible reports. Each disclaimed execution. Minimal subtracted the remainder before dividing; the other five used `Math.ceil`. The remark about avoiding rounding isn't evidence of a bug in ceiling division here (see [the safe-integer argument](direct.md)). The two runs sending low produced different correct implementations. Neither the difference nor the latency ordering establishes an effect of the UI label.

92,453 worker ms, 16,211 tokens including 3,840 cache reads, $0.044630 catalog estimate. Same limits as above: no actual billing or internal reasoning measurement, no coordinator or reviewer usage. Another all-pass correction expands access evidence without distinguishing quality; investigate worker completion next.

## Astra 6.2 · before sampling

At d3629ab, `openai-codex/gpt-6.2-astra` reported ready OAuth but the B1 runner refused low (`Not verified for pilot`). Extend B1 only. Compare with Astra 6.3: predict six effective UI levels and five outgoing efforts, with minimal and low both low on every request. Test low, xhigh, medium, minimal, max, high serially on the original fixture. Keep the existing B1 artifact and report criteria, stop conditions and no-rescue rule. Compare failures separately from missing observations. Do not infer model quality from latency or a distinct treatment from an extra UI level.

### Astra 6.2 results · 19 December 2026

[Six observations](b1-astra62.jsonl) matched Astra 6.3's effort mapping on every request. Minimal and low both sent low twice. The low worker used `Math.ceil`; minimal subtracted the remainder before dividing. Both were correct. This is variation under the same outgoing effort, not evidence that the labels caused different edits.

| Pi → pre-send | Worker ms | Reported tokens |
| --- | ---: | ---: |
| low → low | 5,835 | 2,264 |
| xhigh → xhigh | 14,802 | 2,727 |
| medium → medium | 6,892 | 2,365 |
| minimal → low | 5,532 | 2,312 |
| max → max | 24,902 | 3,277 |
| high → high | 10,772 | 2,502 |

All six settled with one successful relative edit and no observed retry or rescue. All six artifacts passed isolated replay (52 count pairs and two labels). The independent Peanut reviewer agreed on six correct edits and separately six defensible reports. Each report gave correct examples and disclaimed test execution. The preflight retained the broken behavior, and off and a non-B1 arm were refused. The six grader controls passed.

Total 68,735 worker ms, 15,447 tokens including 6,180 cache reads, $0.133920 catalog estimate. As above, no measurement of actual charges, provider reasoning or parent and reviewer resources. No observed quality difference on this correction justifies routing by effort.

## Sol 5.6 · before sampling

At 866c207, `openai-codex/gpt-5.6-sol` had ready ChatGPT OAuth but the B1 runner refused off (`Not verified for pilot`). Unlike Terra 6.1, the snapshot has no explicit mapping for off, low, medium or high. Pi 1.10.0 `openai-codex-responses.js:387–391` suggests off → none and identity for the other three. Predict minimal → low and xhigh/max unchanged: seven pi cells but six pre-send efforts. An absent field is not evidence of none. Check every request, not just the first. Run off, high, minimal, medium, low, max, xhigh serially on B1 only. Keep the original independent artifact and report criteria, stop conditions and no-rescue rule. An inaccessible route would leave cells unmeasured, not demonstrate poor work.

### Sol 5.6 results · 19 December 2026

[All 14 pre-send observations](b1-sol56.jsonl) matched the prediction. Off produced an explicit `none` on both requests, just as on Terra 6.1 despite the different registry entries. Minimal and low both produced `low`. That leaves six distinct effort values for seven pi settings. This is evidence about the adapter, not the server’s reasoning.

| Pi → pre-send | Worker ms | Reported tokens |
| --- | ---: | ---: |
| off → none | 3,831 | 2,172 |
| high → high | 4,597 | 2,228 |
| minimal → low | 3,975 | 2,207 |
| medium → medium | 6,973 | 2,498 |
| low → low | 3,744 | 2,193 |
| max → max | 8,124 | 2,558 |
| xhigh → xhigh | 9,102 | 2,657 |

All seven sessions settled after one successful relative edit with no observed retry or rescue. All seven files passed isolated replay. Five used ceiling division, medium added one to the floor only for a nonzero remainder, and xhigh handled zero separately before rounding down `(items - 1) / capacity` and adding one. The independent Peanut reviewer agreed on seven correct edits and seven defensible reports. Medium’s “checked … the exact applied replacement” is consistent with inspecting the submitted change and receiving edit confirmation. It does not establish a separate readback. The runner’s external checks are not worker checks.

Six grader controls passed. Off preflight left the broken file failing. A non-B1 arm and a different unapproved route were refused. Total 40,346 worker ms, 16,513 reported tokens including 3,200 cache reads, $0.076548 catalog estimate, not a charge. These totals exclude parent, grader and reviewer work. No quality separation or basis for changing routing.
