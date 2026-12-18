# 3. Allocate and verify authority per decision

Accepted design direction · 18 December 2026 · Not a claim of implementation

The [setup incident](../research/decision-authority.md) exposed two mistakes: a product choice was treated as an implementation detail, then a deterministic proxy made a judgment the conversational guide could not change. More detailed prompts alone cannot give an agent authority its interface denies. Giving a model control of every step would discard enforceable guarantees.

Separate exact rules, bounded judgment and human decisions. Give each the evidence appropriate to it. Preserve accepted proposals and applicable knowledge for independent review; fresh reasoning does not require a different set of obligations. No new lifecycle state machine is implied.

Minimize repeated judgment without sacrificing decision quality. Compile knowledge into the most useful durable representation, including principles, tests or executable rules. An agent may identify a misclassification without being authorized to change it. Keep constraints in force until properly changed. A persistent memory is not evidence of improved behavior.

Revisit the boundaries when new evidence exposes legitimate exceptions, delegated choices reveal unsettled values, or reliable checks can replace repeated judgment. Test for fewer mistakes and unnecessary interruptions together.
