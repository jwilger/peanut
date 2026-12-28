# Development, releases and recovery

Peanut is public and MIT licensed. Install the published extension with
`pi install npm:pi-peanut` or use a separate verified snapshot for local trials.
[ADR 6](adr/0006-public-releases.md) restores npm distribution without making
it part of the local development loop.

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
nix build .#opencode-package-check --no-link
nix build .#pi-package
nix build .#opencode-package --no-link
```

Stage intended new files first; Git-based flakes cannot see untracked files.
The flake also offers `.#test`, `.#typecheck`, `.#lint` and `.#format`.
Package checks inspect the exact archives, licences and versions, load
`pi-peanut` in an isolated offline pi, and load `opencode-peanut`'s server and
RPC entrypoints against its bundled `peanut-core`. `result/pi-peanut-<version>.tgz`
is a local artifact, not a release. Don't rely on the version to distinguish
experimental revisions. Record the Git commit. Use `--no-link` for other targets
to avoid replacing `result`.

## Publish pi-peanut and opencode-peanut

CI runs read-only on PRs and main on x86-64 Linux. Other platforms need native
checks. On main, `release.yml` also calls that same check before Release Please
creates or updates a release PR from Conventional Commits. Enable both workflows
and allow GitHub Actions to create PRs. Protect workflow changes, main and `v*`
tags. The bot uses the built-in GitHub token; only the publishing job requests
`id-token: write`. Never store npm tokens in Actions.

**Before merging a release PR**, confirm the owner's authorization and review
rights, disclosure, dependencies, vendor notices and the archive. Check the
changelog, manifest, package version and npm lock together. Verify the PR run
belongs to the reviewed head and current base. GitHub checks the proposed merge;
also run `nix flake check` in a clean checkout of the exact PR head before
merging. If GitHub suppresses bot PR checks, a maintainer can close and reopen
the PR to trigger them. Don't bypass required checks.

Check [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) in
package settings or with `nix shell .#node -c npm trust list pi-peanut` (and
`opencode-peanut`) using a maintainer login. Expect GitHub `jwilger/peanut`,
workflow `release.yml`, no environment, direct publish allowed. For a brand-new
package name on npm, npm requires an initial published version before
`npm trust` can register a trusted publisher (otherwise `POST /-/package/<name>/trust`
returns `404`). Once the package exists, an authorized owner can add trust:

```sh
nix shell .#node -c npm trust github pi-peanut --repo jwilger/peanut --file release.yml --allow-publish
nix shell .#node -c npm trust github opencode-peanut --repo jwilger/peanut --file release.yml --allow-publish
```

Merging the release PR can create a GitHub release and **publish to npm**.
Use the release merge helper instead of GitHub's default squash message: the
bot's commit has no rationale, and the default can add a bot co-author trailer.
In the handoff, give the owner the reviewed PR number, full head and base SHAs,
exact subject, and a body that explains why this version should ship. Save the
body (not the subject) as a plain-text rationale file, then preview the merge:

```sh
node scripts/merge-release.mjs "$pr" "$reviewed_head" "$reviewed_base" "$rationale_file"
```

Review the exact message printed with the preview ID. Only after completing
all checks above and obtaining authorization to publish, copy that ID into
`preview_id` and run the separate merge command:

```sh
node scripts/merge-release.mjs --apply "$preview_id" "$pr" "$reviewed_head" "$reviewed_base" "$rationale_file"
```

The helper checks the PR and CI status, and refuses to merge if the subject or
rationale differs from the preview. GitHub pins the reviewed head at merge,
not the base: the helper checks the base before the request and verifies the
actual parent and message afterward. If either differs, inspect the merged
commit and release state; do not retry or rewrite published history. A merge
from the GitHub UI does not run this helper.

The workflow checks the exact commit, latest release tag and version, then
verifies its own Nix archive and publishes with OIDC and provenance. Verify
both main runs, `npm view pi-peanut@X.Y.Z dist --json`, and the published bytes
and provenance against the tag and checked revision. Cite those records in the
release handoff; Peanut does not track releases separately.

If the release was created but publication failed, inspect GitHub and npm
before retrying. Fix the cause and prefer `gh run rerun RUN_ID --failed` on
the original push. For a missed upload, `gh workflow run release.yml --ref vX.Y.Z`
rechecks the latest released tag without creating a new release. A successful
tag retry does not clear a failed main run: rerun that job or escalate.
An existing npm version skips upload;
that alone doesn't verify the artifact. Never move a tag or replace a version.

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
