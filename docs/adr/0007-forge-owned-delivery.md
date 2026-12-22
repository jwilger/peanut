# 7. Leave delivery state with Git and the forge

## Context and Problem Statement

[ADR 5](0005-finish-first.md) tried to prevent unfinished work from disappearing between sessions. In practice, already merged squash PRs could fail conclusion because the checkout and tracked baseline did not match the delivery record. A published release needed a second approval just to close Peanut's ledger. Agents spent time satisfying duplicate state instead of delivering work.

## Considered Options

- Keep the observer and expand the proof rules for more forge and checkout states. That retains a second source of truth and more recovery paths.
- Make the observer optional. That stops some blocking, but still leaves a second ledger that can disagree with the forge.
- Remove the observer and ledger. Keep the local contract checks, agent judgment over external evidence, and exact-patch review independent of all delivery state.

## Decision Outcome

Choose the third option. Git, the forge and the registry are authoritative for work in progress and delivery. Agents inspect those sources on resume and prefer finishing existing work where appropriate. No Peanut selection, checkpoint, background observation, or closure is required. Local conclusions still run checks and require a new commit. For an authorized PR, merge or release, the agent supplies evidence for the agreed boundary and exact revisions; the independent verifier judges the handoff without requiring the local checkout to match. This judgment is only as good as the cited evidence. It does not replace branch protection, CI or user authorization.

Exact-patch review remains a separate, explicit request using pinned Git objects. It identifies what was reviewed, not what later shipped. Confirm with `test/role-tools.test.ts` and `test/patch-review.test.ts`. If resumes repeatedly lose work, improve handoffs from the authoritative records before introducing new persisted workflow state.
