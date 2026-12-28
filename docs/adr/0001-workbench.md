# 1. Use pi as a personal workbench

Accepted direction · 18 December 2026
Partially superseded by [ADR 8](0008-opencode-host.md) for host exclusivity (Peanut now supports both pi and OpenCode V2 over a shared core while still avoiding a standalone general runtime).

John wanted to get back to doing engineering work in pi. The earlier system's rigid recovery paths and large instruction context were costly. Building a general runtime before returning to real work would reproduce that cost at a different level.

Keep pi's execution and interaction facilities. Use Peanut for day-to-day engineering and inexpensive experiments. Retain engineering opinions and their rationale without importing a required sequence of phases. Prefer a useful lesson to an artificial shared software dependency. Do not presume that a personal tool can house company research.

Revisit if real work repeatedly requires capabilities pi cannot support, experiments cost more than they teach, or a different owner deliberately takes on a broader mission.
