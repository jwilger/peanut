# Commits and delivery

Commit only coherent, checked work in scope. Preserve hooks and signing. Use a Conventional Commit subject, a nonempty body explaining why and no AI attribution or co-author trailers. History should explain decisions, not repeat the diff.

Stay local unless the user explicitly authorizes the external action and target. Project policy constrains delivery but cannot grant consent. Amend, force-push and draft status each need specific permission. Never discard unrelated work to obtain a clean tree.

Read back remote state before retrying an uncertain action to avoid duplicate effects. CI must succeed on the exact pushed SHA; a branch name can move. Pending is not success. Failed CI holds unrelated work until resolved.
