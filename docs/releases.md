# Private development and recovery

Publication is suspended. Do not run a release, restore a trusted publisher,
or use `npm publish`. The MIT notices and previously published packages remain.
The former release process is historical (see `v0.4.0:docs/releases.md` in Git).
A decision to resume distribution requires a separate review of ownership,
licensing, confidentiality, package contents and release controls.

## Verify before installing

Use Node 22.24+ with `npm ci`, or `nix develop` for the locked toolchain (Node
24, npm, pi, Git, TypeScript, linters and formatters). The Nix shell links
read-only dependencies unless a local install already exists. Don't run
`npm ci` against that link. Initial dependency fetching requires network access.
For a lockfile update use `npm install --package-lock-only` outside the shell;
review dependency and flake changes before re-entering.

```sh
npm test
npm run check
nix flake check -L
nix build .#package-check --no-link
nix build .#package
```

Stage intended new files first; Git-based flakes cannot see untracked files.
The flake also offers `.#test`, `.#typecheck`, `.#lint` and `.#format`.
Package checks inspect the exact archive, licences and versions and load the
commands in an isolated offline pi. `result/pi-peanut-<version>.tgz` is a local
artifact, not a release. Don't rely on the version to distinguish experimental
revisions. Record the Git commit. Use `--no-link` for other targets to avoid
replacing `result`.

The CI definition here checks pull requests and main pushes on x86-64 Linux
with read-only permissions. Other platforms need native checks. The previous
Release workflow was disabled on GitHub; until an authorized push brings the
standalone CI definition to main, only the old PR check is active there.
Verify live GitHub workflow states and npm trusted publishers separately.
A private repository is not a publishing control.

## Keep the editing checkout separate

Install from a versioned directory outside the editing checkout. Export a
checked commit with `git archive`, unpack into a new empty directory, and
install the locked dependencies there with `npm ci --ignore-scripts`. Keep
the last known-good tree and dependencies intact. Never point pi at two
Peanut sources at once. Inspect `pi list` before changing package sources.

For recovery, launch `pi --no-extensions -e /absolute/path/to/known-good`
to bypass normal discovery. To switch persistently, remove **only** the
current Peanut source with `pi remove <source>` and use `pi install` with
the absolute known-good directory. Restart pi or `/reload`, verify the
commands, and reselect a role if needed. Do not reset personal settings,
provider logins or model policy. Keep a backup of package selection before
changes; never restore unrelated stale settings over more recent edits.

## Request a reload from chat

Use a stable local selection path pointing to one immutable, verified versioned
snapshot, for example `/absolute/path/to/peanut/current` pointing to
`/absolute/path/to/peanut/revisions/<commit>`. Load that path through pi. Start
pi with `--offline` (or `PI_OFFLINE=1`) to disable native package fetching on
reload. For a controlled session, also select project trust explicitly with
`--approve` or `--no-approve`; native TUI reload can otherwise persist implicit
trust if project resources appeared during the session.

1. End setup (`/peanut done`), close manual setup dialogs and any assignment
   report (`/peanut report end`), and restore the original role and tools
   (`/role off`). Save the closed report if you need it; reload clears Peanut's
   in-memory report, but not conversation history or historical measurements.
2. The operator switches the selection path to the verified new snapshot. Keep
   both the snapshots and the selection unchanged during the approval and
   reload; do not load the editing checkout or register a second Peanut copy.
3. Ask the agent to call `peanut_reload` with `action: request`. The tool
   requests approval after settlement; it does not install anything, change
   the selector, or confirm success. Verify the target shown in pi's dialog
   and approve only if you want a **whole-runtime** reload. Declining or
   dismissing it leaves the old runtime in use.
4. On the next turn, ask the agent for `peanut_reload` with `action: status`.
   Compare the loaded path to the verified snapshot. If it matches, continue
   the conversation and reselect a role if needed. Missing status or an
   unexpected path means the update has not been confirmed.

Native reload rereads settings and reconstructs extensions, skills, prompt
resources, themes and context. Other extensions may run lifecycle hooks; offline
mode is not a sandbox. The bridge rechecks the selected path at approval, but
does not verify a commit, lock the filesystem, or constrain what other pi
resources load. Avoid concurrent settings changes. If you configure Peanut by
its exact version directory instead of a stable selector, use native `/reload`
or restart after changing the configured source; the bridge does not edit it.

For rollback, restore the selector to the last verified snapshot. If the bridge
is still loaded, request and confirm the reverse transition. Otherwise the
operator can use TUI `/reload`, or restart with the known-good snapshot and
resume the saved pi session. There is no automatic rollback or retry.
