# Applying the engineering principles in Peanut

A design notebook for the [workbench](../../PRODUCT.md). The [architecture](../../ARCHITECTURE.md) sets direction. These examples explain how to apply it; they are not instructions loaded by agents or a claim that the current runtime supports every example.

## Start with one user outcome

A developer wants useful model assignments without having to know every identifier. They have a local server, a subscription, an occasional metered option and some history. They ask for advice, not a change yet.

A useful outcome is a policy they can challenge: which model at which effective thinking level for which responsibility, what a fallback gives up, what triggers escalation, what remains unknown, and what the whole route is likely to cost. The developer can decline or change the proposal. The existence of a wizard, a valid JSON file or a plausible explanation does not establish that outcome.

Trace one observed choice from the request to the actual proposed policy. If changing a relevant fact cannot influence the proposal, inspect the interface before editing the prompt. A model given a tool that accepts only explanatory text cannot replace an ordering it disagrees with.

### Split the decisions

| Decision | Who decides and on what basis? | Evidence and failure behavior |
| --- | --- | --- |
| May code leave this machine? What is a tolerable delay or spend? | The person sets the boundaries. Distinguish a hard limit from a preference. | Confirm scope. Don't infer permission from a configured provider or a past exception. |
| Is a route eligible? | Code checks explicit constraints, catalog identity, supported thinking and context fit. | Exercise each rejection independently. Unknown locality cannot establish compliance with a local-only restriction. |
| Is an eligible route fit for this responsibility? | Bounded judgment uses role, risk, comparable outcomes and available evidence. | Compare contrasting cases. Abstain or propose a scoped trial where evidence is weak. |
| May the proposal take effect? | The person approves the exact proposal. Code verifies the destination and unchanged baseline. | Reject stale writes even after approval. Demonstrate that a valid but declined proposal makes no change. |

A rule about where code can go applies **before** invoking the guide, a worker, a classifier or a reviewer. Filtering the final tier list is too late if a prompt already crossed that boundary. Current Peanut is not an isolation mechanism. Do not rely on it for a network guarantee it has not demonstrated.

### A worked comparison, not a built-in policy

Assume two eligible models have comparable task samples and the same effective thinking setting. In ten trials L costs 12 units across all attempts and verifies four results; S costs 20 and verifies ten. The observed cost per verified result is 3 for L and 2 for S. These are invented units. This does not measure L followed by S: the cases S would inherit are selected failures, not a random sample. Measure that route separately, including retries and verification. Report elapsed time, unanswered tasks and human interventions alongside cost.

An inexpensive bounded implementation trial may make sense where tests expose errors and rollback is cheap. The same evidence doesn't establish fitness for investigation or independent review. A verifier needs evidence about missed defects **and** false objections, not how often it agrees with workers. A facilitator must recognize unsettled product decisions. A manager must preserve purpose through delegation. A deliverer needs precise external authority and reliable readback. Evaluate the distinct responsibility, not an assumed prestige ordering of model families.

If the developer challenges a fallback, distinguish “this is not permitted” from “this has been unreliable” and “I don't think this is worth paying for.” The first can eliminate a candidate; the second calls for comparable evidence; the third may require a new priority from the owner. Don't silently infer a permanent global preference from any of them.

## How to preserve the agreement when work moves

Suppose the developer accepts a proposal with “yes, do that.” A useful brief preserves the substance of the proposal, not only the assent. The following is a synthetic example, not a historical quotation or a required schema.

- **Purpose:** A developer should be able to make an informed, role-specific choice without knowing model identifiers. The proposed order should reflect their constraints and evidence.
- **Agreement:** Discover eligible models, ask about missing facts, allow challenge and explain whether a fallback is a substitute or an escalation. Preview only. No background benchmarks or settings writes.
- **Open:** No spending ceiling supplied. An option that needs a paid trial is a proposal, not authorization to run it.
- **Observable counterexample:** Swap otherwise comparable reliability histories. A guide that describes the swap while always returning catalog order has not exercised the delegated choice.

Give the worker and independent reviewer the same accepted scope, constraints, project evidence, role responsibilities and relevant knowledge. The reviewer need not inherit the worker's private reasoning, tool permissions or interpretation of success. Inspect the result against the agreement first. Then consider the worker's summary. If the agreement cannot be recovered, ask for the missing decision rather than inventing consent.

A narrow verifier can assess a supplied contract. A separate product question remains: if the implementation is flawless, could it still fail the human's purpose? A reviewer should be able to identify that risk without treating an equally valid alternative as a defect. See the [paired cases](judgment-evaluation-design.md).

## Keep the engineering opinions, not the workflow machinery

Use the [earlier survey](ai-plugins-lessons.md) as historical input. Its descriptions of upstream rules are not adoption decisions here. This is a first editorial pass, not a completed migration or a requirement to load every reference into every prompt.

| Subject | What to preserve | What not to import by default |
| --- | --- | --- |
| Discovery and modeling | Name the actor, outcome, rejected cases and source of displayed facts. Preserve human approval and reopen it when behavior changes. | A prescribed interview sequence or treating schema validation as consent. |
| Slicing and testing | Start at a stable public effect. For changed behavior, first observe the missing behavior fail. Include stale state and no-effect cases. | Assertions about a particular algorithm when several answers satisfy the contract. |
| Architecture | Parse real invariants once. Keep decisions distinct from effects. Describe the proposed change separately from performing it. | A wrapper for every string, or a state machine for a simple request. |
| Failure and recovery | Distinguish ineligible, unavailable, declined and stale. Preserve causes and explain recovery. Read back an uncertain external operation before retrying. | Treating every surprise as a permanent hold or retrying a human refusal. |
| Documentation | Current specification for new and modified code, ADR for rationale and revisit conditions, separate migration scope. | Reconstructing current intent from all historical decisions or copying accidental patterns. |
| Review and security | Test realistic trust boundaries. Give the reviewer the actual increment, agreed scope and evidence. | Assuming tool visibility, a successful check or a remembered preference grants authority. |
| Agent knowledge | Give the role a short principle and a route to detail. Test whether it can find that detail when needed. | Copying whole manuals, fixed context budgets or a checklist for every request. |

For example, when an adopted project rule separates domain logic from storage, keep the decision being modified independent of the database. An old module violating the rule is evidence of reality, not permission to repeat the violation. Investigate the ADR when a premise is in question. A separate mandate or agreed migration may require broader work; otherwise do not refactor unrelated modules.

## When a correction is worth compiling

Correct the immediate result first. Investigate a recurring mechanism only within scope. A correction about one pairing might mean that the particular recommendation was wrong, the recommender lacks evidence, or the development process never tested judgment. These call for different changes. Authorization for one does not authorize all three.

If a reviewer repeatedly detects the same prohibited dependency, propose a check for the precise subset, show a permitted adapter as well as a violation, and leave ambiguous leakage to review. Keep the source principle, owner, scope and conditions for removal. If legitimate exceptions appear, propose a narrower check; don't disable the existing one on the agent's initiative. Compare missed defects and false blocks on fresh work. Sometimes the right intervention is to remove an obsolete instruction. No mandatory retrospective or learning ledger is implied.
