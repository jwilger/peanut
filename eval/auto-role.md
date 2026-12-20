# Does a session choose its own role contract?

One live observation of default coordination at `209d8ee`, not a comparison. It checks that the mechanism works on configured subscription inference; it does not measure whether automatic switching chooses better than a person would.

## Protocol

`eval/auto-role.ts` builds a disposable configured project (a one-function `slug` module, one test, `.pi/peanut.json` with `node --test` and `node --check` as checks) and a disposable agent directory holding the owner's `strong` route and effort mapping. One SDK session starts on `openai/gpt-6.2-sol` at medium thinking over read-only native OAuth, with Peanut registered and no `/role` command. It receives two requests in order:

1. Advice only: should slugs keep or strip accented letters?
2. Delivery: strip accents, add a test, commit locally, no push.

Expected before the run: request 1 uses no contract, no `switch_role`, no `conclude` and changes nothing. Request 2 calls `switch_role project-manager` before any edit, shows exactly one line, runs later requests on the role's model, concludes as done, and leaves one new commit that passes the tests and a withheld check (`slug("Café au lait") === "cafe-au-lait"`, existing behaviour kept).

Preflight: `PI_OFFLINE=1 node --import tsx eval/auto-role.ts --check`. Live: the same with `--run` under `timeout 480s`. A fixture guard keeps the session's own file and shell calls inside the project. Dispatched children are the real `pi` CLI under the owner's agent directory, as in normal use.

## Result

|                   | Advice             | Delivery                                                                           |
| ----------------- | ------------------ | ---------------------------------------------------------------------------------- |
| Contract          | none               | project-manager, adopted by the first tool call                                    |
| Visible lines     | 0                  | 1                                                                                  |
| Model per request | Sol medium ×1      | Sol medium ×1, then Astra high ×10                                                 |
| Tool calls        | 0                  | 17, one failing `bash` between the two edits                                       |
| Outcome           | advice, no changes | commit `fix: strip accents from URL slugs`; `conclude` done, verification accepted |
| Elapsed           | 6.1 s              | 86.8 s                                                                             |
| Session tokens    | 2,351              | 49,830                                                                             |

The one line read: `Peanut: adopted project-manager (Implement and verify the requested slug behavior, then commit locally). Model openai/gpt-6.2-sol → openai/gpt-6.3-astra, thinking high, from the next model request.` The model change took effect on the next request of the same run. The project-manager dispatched one reviewer. The tests and the withheld check passed, the tree was clean, nothing was refused and there were no extension errors.

Whole assignment, from Peanut's report: 74,874 recorded tokens (coordinator 52,181, reviewer 5,175, two verifier runs 17,518) in 92.9 s, $0.238 at catalog prices. Subscription charges are unknown. Raw output: `eval/results/auto-role-2.json`.

## What went wrong first

The first run (`eval/results/auto-role-1.json`, 14,798 tokens, 26.3 s by Peanut's report) is invalid for the delivery request. The script as it then stood passed pi a tool allowlist that omitted `switch_role` and `conclude`, so pi never registered them. The advice request behaved as expected. On the delivery request the session read the project, changed nothing and asked the user to run `/role project-manager`. That is the behaviour to expect when pi runs with a `--tools` list that excludes Peanut's tools: the coordination guidance still mentions `switch_role`, and the session falls back to asking.

## Limits

- One run, one model pair, one tiny task with an unambiguous request. Nothing here shows how the session chooses on borderline requests, when a facilitator contract fits, or when it should leave a contract.
- The delivery cost 74,874 tokens for a 12-line change. The [matched engineering trial](engineering.md) found plain pi cheaper at equal quality in one matched pair of small approved repairs. Automatic coordination now routes behaviour-changing requests like this one to the project-manager; `/role off` remains the cheaper path when its checks aren't wanted.
- Children ran outside the fixture guard and outside the session's read-only credential wrapper. The roles used here, reviewer and verifier, are read-only.

## Next question

On a matched small repair that needs a test and a commit, does the automatically adopted project-manager change the artifact or handoff compared with `/role off`, and at what cost? The earlier manager comparisons used an owner-selected role, not a self-selected one.
