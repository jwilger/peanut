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
