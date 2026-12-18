# Testing

New or changed first-party behaviour needs a failing test before production edits. Reuse a suitable existing failure. Only failure for the missing behaviour counts: an unexpected pass, compilation error or broken fixture cannot demonstrate the gap.

Assert one contract through a stable public boundary, not internal calls or repository text, so a correct rewrite still passes. Keep tests independent of the implementation under test.

Covered refactors, removals, documentation and tooling without product behaviour need no invented red test. Existing checks still matter because unrelated behaviour can regress.
