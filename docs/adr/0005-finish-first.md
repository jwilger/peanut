# Remember delivery obligations, not a schedule

Superseded by [ADR 7](0007-forge-owned-delivery.md) for delivery state, selection and verification. The finish-first preference remains guidance, not a workflow gate.

## Context and Problem Statement

A manager held integration for a release credential, accumulated seven approved PRs and started an eighth feature. A current-branch requirement made each merge capable of invalidating other checks and reviews. An ancestry-only check rejected a squash. Neither failed conclusions nor pending merges were carried reliably into subsequent decisions. Approval, successful tests and a finished child are not delivery.

## Considered Options

- Reminders alone: cheap, but compaction and restarted sessions can discard the only evidence of what is owed.
- Lock the whole repository to one increment or enforce FIFO: simple, but stalls independent, authorized work behind a human dependency and ignores merge queues and differing integration costs.
- Remember open obligations, refresh facts, enforce evidence and delegate prioritization.

## Decision Outcome

Choose the third option. Keep only pending records in the Git common directory. Require selection and explain parallel starts. Preserve scope, constraints and the reviewed revision. Reconcile live state through Git and an explicitly configured project observer rather than assuming a forge or encoding a scheduler. Return current facts to the manager on continuation independent of the source of that continuation. Keep independent review and live checks. Verify content and the observed integration update, not just ancestry or a commit title.

The manager should advance the oldest actionable change first. A merge queue, blocked review or stacked dependency can change that choice. A preserved release revision need not prevent another authorized integration. The human owns scope, overrides, targets and external actions. No model can certify its own authority by filling in a field.

This costs an explicit selection, repository-local coordination and a project-specific evidence source for external delivery. It does not coordinate separate clones, classify arbitrary shell commands, or run background merges. The former observer contract and recovery procedure are in the Git history of `docs/delivery.md`. The pilot used continuation, recovery, scoped verification and Git history cases in the historical `test/delivery.test.ts` and `test/checks.test.ts`. Revisit if real assignments still lose obligations, adapters become a barrier to safe delivery, or policy differences cannot be addressed by better evidence and judgment.
