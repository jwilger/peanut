# Current architectural constraints

These direct new and modified code. They neither describe every existing implementation nor authorize a retrofit. The [roadmap](ROADMAP.md) identifies gaps. Consult [decision history](docs/adr/README.md) for rationale and revisit conditions, not to reconstruct today's constraints.

## Allocate authority per decision

| Decision | Implementation boundary | Required evidence |
| --- | --- | --- |
| Fully specified rule | Conventional code; enforce invariants independently of a model's opinion. | Deterministic examples, properties and rejection cases. |
| Bounded choice among defensible alternatives | An agent can see relevant evidence and actually propose or make the delegated choice. Validate hard limits separately. | Behavioral evaluation and independent judgment against the same obligations. |
| Unsettled values, product behavior, commitments or consent | Explain alternatives and return the decision to the human. Never infer authorization from repetition. | Explicit human decision for that scope. |

Classify the choices inside a feature, not the feature as a whole. A valid configuration doesn't prove suitability. Neither a good recommendation nor an evaluator's approval authorizes writing it. Resolve exact user constraints before optimizing; don't silently substitute a proxy objective. Keep model identifiers in user policy or evidence, not built-in routing rules.

## Contracts, context and verification

Use pi for execution and interaction. Keep setup discussion in normal turns. Drafting is not authorization: review a complete, scrollable change and confirm one unchanged file at a time, defaulting to no write. Define roles by purpose, delegated discretion, relevant knowledge, tools and pre/postconditions, not prescribed sequences. Refuse unmet prerequisites with reasons. Re-evaluate failed postconditions within bounded retries; report remaining blockers rather than weakening checks. Tool lists and observed changes are not a sandbox.

Preserve the human's purpose and accepted decisions across handoffs, including the referent of an assent. Give independent review the original obligations, applicable project rules, role responsibilities and relevant knowledge. Do not treat the worker's account of success as the standard or require its reasoning history. Judge the public outcome, including whether a technically correct result serves the purpose. Preserve uncertainty and scope evidence to the observed revision.

For modelled work require explicit human approval before tests or implementation and again at delivery. Keep project trust, external actions and personal configuration changes under the user's authority. Do not send private evidence to unapproved services. Keep deterministic decisions pure where practical; parse inputs at boundaries into types carrying real invariants, describe effects separately and expose recoverable failures with stable codes, context and causes. Use test-first development for changed behavior and stable public contracts.

## Unfinished delivery

Keep a short-lived record of **obligations, not progress or permission**, shared through Git's common directory. A role, session, worktree, goal task or child finishing does not settle a delivery. Reconcile on resumption and transitions. Preserve scoped human constraints independently of the worker report; a missing, stale or failed proof leaves the obligation open. Only a verified conclusion at the agreed boundary removes it. See [delivery evidence](docs/delivery.md).

Prefer the oldest actionable obligation, considering dependencies, branch freshness, merge queues and blockers. Require an explanation for adding work alongside it, not a fixed cap or FIFO scheduler. Judge the explanation and authority separately; neither a nonempty reason nor a trusted project check is consent. See [ADR 5](docs/adr/0005-finish-first.md).

## Projects, knowledge and change

Respect each project's adopted commitments. Offer opinions where direction is absent. Existing code is evidence of reality, not necessarily intent. Where the project uses a current specification, apply it to new and modified code. Investigate ADRs when questioning a constraint. Propose exceptions rather than overriding it or expanding into unrelated migration work.

Keep high-value principles close to the role, deeper references discoverable as needed. Treat memory as a pointer, not authority. Preserve the source, rationale, scope and owner of a learned rule. Recognizing a better allocation of authority does not authorize changing it, in either direction. Compile only the unambiguous subset into mechanical enforcement. Evaluate additions, changes and deletion of instructions against fresh as well as known cases. Avoid mandatory retrospectives or a permanent workflow ledger.
