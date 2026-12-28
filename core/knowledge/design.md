# Design

Apply adopted rules for affected paths from `AGENTS.md`, `ARCHITECTURE.md` and their references. Code shows reality; ADRs explain why. A patch cannot authorize its own exception. Ask about conflicts. Scope migrations separately; advise where direction is absent.

Keep domain decisions pure. The core describes effects as values; the shell executes them.

Parse at boundaries into types that enforce invariants. Renamed primitives do not exclude invalid states.

Use typed failures with stable codes, context and causes. Bound retries and make cleanup repeatable.
