# Peanut decision history

For the current rules see [ARCHITECTURE.md](../../ARCHITECTURE.md). The [first approved plan](../plan.md) remains intact as evidence of the starting point. These records explain decisions, not retroactive migration orders.

- [1. Use pi as a personal workbench](0001-workbench.md)
- [2. Separate private development from distribution](0002-distribution.md)
- [3. Allocate and verify authority per decision](0003-decision-authority.md)
- [4. Keep setup discussion in pi and authorize one file at a time](0004-conversational-setup.md)
- [5. Remember delivery obligations, not a schedule](0005-finish-first.md) (superseded by ADR 7)
- [6. Resume public releases without coupling local use to npm](0006-public-releases.md)
- [7. Leave delivery state with Git and the forge](0007-forge-owned-delivery.md)
- [8. Support OpenCode V2 alongside pi over a shared core](0008-opencode-host.md)

## Writing new records

Use [MADR](https://adr.github.io/madr/) for new `NNNN-short-kebab-title.md` records. Start with **Context and Problem Statement**, **Considered Options** and **Decision Outcome**. Explain the evidence and trade-offs, how to confirm the decision and when to revisit it. A different format requires an explicit decision in this project's own ADRs. The earlier records above are history, not a format override.

The open pull request proposes a decision; landing on the default branch accepts it. Revise or withdraw a rejected decision before merge. Don't add a routine status field or a pre-merge status update.

Preserve merged records. The only status annotation is full or partial supersession, naming the newer ADR or ADRs and the exact scope replaced. Otherwise only formatting, grammar or editorial fixes that leave the decision, reasoning and evidence intact are appropriate. Use a new ADR for substantive corrections, and update the current architecture separately from any migration.
