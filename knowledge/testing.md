# Testing

New or changed first-party behaviour needs a failing test before production edits. Reuse a suitable existing failure. Only failure for the missing behaviour counts: an unexpected pass, compilation error or broken fixture cannot demonstrate the gap.

Assert one contract through a stable public boundary, not internal calls or repository text, so a correct rewrite still passes. Keep tests independent of the implementation under test.

Test exact limits independently. For judgment, compare public effects after changing one relevant fact and one irrelevant fact. Accept defensible alternatives; calibrate with a persuasive failure. Compare instructions against removal, not just longer prompts.

Covered refactors, removals, documentation and tooling without product behaviour need no invented red test. This is a testing rule, not permission to split off a product prerequisite for delivery. Existing checks still matter because unrelated behaviour can regress.
