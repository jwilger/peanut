# Keep setup discussion in pi and authorize one file at a time

## Context and Problem Statement

Separate personal and project scopes protect different decisions. They don't require separate interviews. The former guide clipped explanations and the unscrollable confirmation could write on Enter with neither choice visible. See the [terminal reproduction](../setup-trial.md).

## Considered Options

- Repair the wizard and add more question types. It would still compete with the session for history and input.
- Let the ordinary assistant edit settings. This gives up independent validation and human authorization.
- Use normal pi turns to discuss draft-only tools, reserving terminal controls for review and approval.

## Decision Outcome

Use the third option. Keep the session model and a scoped setup prompt, not another configurable role that would itself need setup. Retain `init` as a project-focused entry point. Only a user command can open a draft for writing. Declining returns to discussion; each scope needs its own confirmation against unchanged bytes. No persistence of pending drafts across sessions. A non-AI path shares the same review boundary.

This exposes relevant tool results to the current session provider and requires a pi terminal to save. Use the [isolated trial](../setup-trial.md) to verify both constraints. Revisit the viewer if pi adds a native resize-safe document/diff review with explicit non-writing defaults.
