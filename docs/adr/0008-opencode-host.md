# 8. Support OpenCode V2 alongside pi over a shared core

## Context and Problem Statement

ADR 1 committed Peanut to pi's execution and interaction facilities so engineering work would not be delayed by building a general runtime. Peanut's contract engine, Git/TEML checks, exact-patch review, calibration reporting, and atomic config handling turned out to have no pi runtime dependencies, while day-to-day work now spans both pi and OpenCode V2.

How should Peanut support OpenCode V2 without duplicating its contract and verification rules or destabilizing the existing `pi-peanut` package?

## Considered Options

1. **Maintain a separate repository (`opencode-peanut`)**: isolates dependencies, but duplicates role contracts, knowledge topics, checks, and calibration rules unless a third core package is published and synchronized across repos.
2. **Add OpenCode entrypoints to the single `pi-peanut` package**: minimal restructuring, but mixes pi-only bundled extensions (`pi-goal-x`) with OpenCode server/TUI/SolidJS peer dependencies and muddies package identity.
3. **Workspace monorepo with shared `core/` and dedicated host packages (`packages/pi`, `packages/opencode`)**: keeps all contract, verification, check, setup, and accounting logic in one shared workspace package (`peanut-core`, bundled into each host tarball), while each host package owns only its host adapter, entrypoints, and host-specific UI.

## Decision Outcome

Chosen option: **Option 3 — Workspace monorepo with shared `core/` and dedicated host packages (`packages/pi`, `packages/opencode`)**.

This decision partially supersedes [ADR 1](0001-workbench.md) for host exclusivity: Peanut now targets both pi and OpenCode V2, keeping each host adapter thin and preserving ADR 1's principle against building a standalone general runtime.

Key boundaries:

- **Shared project configuration**: Both hosts read `<cwd>/.peanut.json` first and fall back to `<cwd>/.pi/peanut.json` for backwards compatibility. Updating an existing configuration edits whichever file exists; initializing a new project writes `.peanut.json`.
- **Separate personal mappings**: Personal model mappings and measurement logs remain per-host (`~/.pi/agent/peanut.json` for pi; `$XDG_CONFIG_HOME/opencode/peanut.json` or `~/.config/opencode/peanut.json` for OpenCode) because provider identifiers, thinking/variant catalogs, and classifier routes differ by host.
- **Host-native trust and permissions**: Pi keeps its `ctx.isProjectTrusted()` gate. OpenCode V2 has no separate project-trust API and enforces tool/command access through its permission and policy rules; Peanut does not add a duplicate trust gate on OpenCode.
- **Full OpenCode parity via Server + RPC + TUI**: `packages/opencode` provides a V2 server plugin (`.`), typed RPC contract (`./rpc`), and OpenTUI/SolidJS TUI plugin (`./tui`) that preserves ADR 4's conversational setup, full-screen scrollable file/diff review, and explicit one-file confirmation before writing.
- **Host-specific extras stay with their host**: `pi-goal-x`, the Rex goal sidebar, and `peanut_reload` remain in `packages/pi` only. OpenCode already live-reloads plugins and configuration and provides native TUI sidebar slots.

### Confirmation

- `nix flake check` passes all core, pi, and OpenCode unit/integration tests, typechecks, lint/format checks, and tarball verification checks for both `pi-peanut` and `opencode-peanut`.
- Existing pi workflows and tests continue to pass without behavior regressions.

### When to Revisit

Revisit if maintaining two host adapters slows down core workbench experiments more than dual-host usage repays, or if OpenCode's experimental plugin APIs (`generate.decisions`, `metadata.experimental.instructions`) change in ways that require a different integration seam.
