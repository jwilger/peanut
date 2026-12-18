# First-version acceptance review

Reviewed both pages of the confirmed objective (5,140 characters) and its verification contract on 2026-12-17.

## Criteria in objective order

1. **Prior art:** [source notes](research/prior-art.md) distinguish studies from reports and list implications. [Plan](plan.md) section 1 connects them to live checks, small contracts and proportionate orchestration.
2. **Plan:** sections 2–9 cover retained and discarded plugin lessons, definition format, enforcement, roster, knowledge, routing, Jev, build order, tests and risks. Section 10 records approval decisions.
3. **Model strategy:** section 6 specifies capability and effort per activity. `src/models.ts` aggregates all dispatch spend and elapsed time per success; [trial](trial/README.md) includes failed work, model comparisons and price limitations. No cheap model was promoted to a default.
4. **Portability:** `test/models.test.ts` covers remapping and fit. In the final live pair, the only config difference was `roles.implementer.capability: light`. Both arms used medium effort and the same independent verifier. The source scan below found no provider or model pins.
5. **Approval:** the user approved the plan and roster before implementation, then specified a bundled pin rather than running a sibling checkout. The approved plan was updated before the goal resumed.
6. **Lifecycle:** pi's actual `/peanut models` output is summarized below. All eight contracts loaded. The [usage guide](../README.md) describes interactive and dispatched work. The trial used fixed briefs, not an automated imitation of user consent.
7. **Contract behaviour:** `docs/trial/results.jsonl` records precondition refusal, bounded repair, independent rejection and acceptance. `test/orchestration.test.ts` checks that the verifier sees applicable author constraints once, excludes unrelated knowledge and private worker observations, and that verifier failure doesn't rerun a writer.
8. **Statelessness:** `src/checks.ts` compares live commands, Git and ephemeral baselines. `src/session.ts` appends measurements only; deleting them affects reporting, not execution. The dirty-tree retry experiment exposed and corrected a baseline attribution problem.
9. **Jev:** section 7 explains the questions; `test/triage.test.ts` covers thresholds and fallback. Real classifier calls in the final pair reported 758 brief tokens each. Role-level risk review and business-decision stops are covered by `test/session.test.ts`.
10. **Engineering knowledge:** nine topics, 426–749 bytes each, 4,799 bytes total. Definitions are 595–1,040 bytes. `test/extension.test.ts` enforces the individual and combined limits. Review includes applicable worker topics as criteria, not the worker's tool history.
11. **Trial:** red test through signed local delivery, controlled failure, read-only reviewer mismatch and cost comparison are reported in [the trial](trial/README.md). One synthetic slice cannot establish general quality or the provenance of human approval.

## Constraints and process exception

Implementation is in Peanut; the sibling repository was a read-only reference. No Codex adapter, workflow ledger, push or publication. `vendor/README.md` documents the upstream pin and licences. `npm pack --dry-run` includes the command and both licences. The package depends on `yaml` separately.

**Original test-first sequencing was not fully met.** The first `src/session.ts` adapter preceded its own session tests. Core dispatch tests existed first, but that does not make the adapter test-first. This historical mistake cannot be undone. The original adapter was replaced after adding `test/orchestration.test.ts` and observing three behavioural failures against the old implementation, not just a missing module:

```text
not ok 2 ... verifier gets applicable rules once ... /Keep domain decisions pure/ missing
not ok 3 ... facilitator rules ... /Only humans approve behaviour/ missing
not ok 4 ... unavailable verifier ... expected blocked, actual failed
```

The replacement separates contract decisions from process, check and measurement effects. The four orchestration tests then passed, including the preflight characterization. The user explicitly accepted this historical exception for this version after reviewing the remediation. It does not relax test-first development for future work.

## Final checks after the replacement

- `npm test`: 55 passed, 0 failed, 0 skipped. `npm run check`: `tsc --noEmit` exited 0.
- Configuration validation: all 16 new refusal tests failed before the change (15 reached model selection, one exposed a JSON parse error), then passed. `src/config.ts` validates project and personal settings before routing. Empty or whitespace model paths, missing slice selections, invalid checks, path groups, tiers, effort and classifier IDs now produce actionable refusals. Both valid trial configs loaded successfully.
- `pi --no-extensions --no-mcp --no-skills --no-session -e . -p '/peanut models'`: deliverer 3697, facilitator 2251, implementer 3975, investigator 2074, project-manager 4218, reviewer 3828, test-writer 2346, verifier 1024 bytes of role text before task-specific evidence. AGENTS.md here was 0 bytes; the trial project's was 103.
- `rg -ni 'openai|anthropic|gpt-[0-9]|claude-|qwen|splash/|typesafe/|jev-latest' src index.ts agents`: no matches.
