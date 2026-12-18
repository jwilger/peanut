# Developing and releasing pi-peanut

## Local checks

Start in the checkout root with Nix (`nix-command` and `flakes` enabled).
Nix only sees Git-known files in a Git checkout. Add new files to Git before
checking them. Initial setup needs network access for the locked inputs; the
checks themselves need no npm login, pi configuration, or model server.

```sh
nix develop
node --version
pi --version
npm test
npm run check
exit
nix flake check -L
```

The shell includes Node 24, npm, Git, ripgrep, Oxlint, Prettier, nixfmt,
actionlint and ShellCheck. It links read-only `node_modules` built from the
npm lockfile (including pi, TypeScript and tsx) and puts its binaries on PATH.
It preserves an existing npm install with a warning. Move that directory aside
before entering for the locked environment. To update npm dependencies, unlink
only the Nix symlink, use `npm install --package-lock-only` with the desired
changes, then re-enter the shell. Don't run `npm ci` against the store link.
Update Nix inputs intentionally with `nix flake update nixpkgs` and review
`flake.lock`. Re-run the checks after either kind of update.

| Target | Purpose |
| --- | --- |
| `nix build .#test -L` | Entire automated suite, including workflow and negative archive tests |
| `nix build .#typecheck` | TypeScript, no emit |
| `nix build .#lint` | Oxlint, actionlint and ShellCheck |
| `nix build .#format` | nixfmt and Prettier checks for source, tests, package and workflow configuration |
| `nix build .#package` | `npm pack` into `result/pi-peanut-<version>.tgz` |
| `nix build .#package-check -L` | Verify the built archive against the checkout, both vendor licences and versions, then load it in isolated offline pi and check both commands |

`nix flake check` runs all check targets, including building the package via
`package-check`. A single target replaces the `result` link; use `--no-link`
if you don't need it. Linux x86-64 is the CI platform. Other declared Linux
and macOS platforms require separate native verification.

## GitHub setup

The workflows assume a **public** `jwilger/peanut` repository with `main` as
its default branch. Before enabling release automation, verify this against
`package.json` and the publish guard in `.github/workflows/release.yml`.
Public source is needed for npm provenance. Peanut is [MIT licensed](../LICENSE);
the licences under `vendor/` cover vendored code only.

Enable GitHub Actions, allow the pinned actions, and allow Actions to create
pull requests under Settings → Actions → General. CI runs the same read-only
`nix flake check` on pull requests and as a reusable job on main pushes and
manual release retries. Protect main and review workflow changes. Protect
`v*` tags from unauthorized creation or changes. Only Release Please requests
repository write permissions (contents, PRs and issue labels). It uses the
built-in GitHub token. GitHub may suppress or require approval for checks on
bot-created PRs; if required checks don't appear, close and reopen the PR as
a maintainer to trigger CI. Do not bypass required checks.

## First publication

`pi-peanut` is an unscoped public name. Confirm availability and your npm
account's publishing rights with 2FA enabled. The manifest starts at `0.1.0`.
If the package doesn't exist, bootstrap ownership before relying on the
package's trusted-publisher settings. From a reviewed, clean checkout of the
initial version, **only when explicitly ready to publish**, a maintainer can
run the following outside CI. This first manual upload uses interactive npm
authentication, not GitHub OIDC, and cannot claim Actions provenance.

```sh
nix flake check
nix build .#package
nix shell .#node -c npm login
nix shell .#node -c npm publish result/pi-peanut-0.1.0.tgz --access public --no-provenance --ignore-scripts
```

In npm package settings add a [GitHub Actions trusted publisher](https://docs.npmjs.com/trusted-publishers/):
owner `jwilger`, repository `peanut`, workflow filename `release.yml`, no
environment. Allow direct `npm publish`. Restrict token publishing and require
2FA. No npm token belongs in GitHub secrets. Only the publish job gets
`id-token: write`; it uses GitHub-hosted Linux and the flake's npm CLI to
publish with OIDC and provenance.

## Normal releases and recovery

Use Conventional Commits on main, including squash titles (`fix:`, `feat:`,
`feat!:` or a `BREAKING CHANGE:` footer as appropriate). After checks,
[Release Please](https://github.com/googleapis/release-please-action) opens
or updates a release PR. Review its changelog, version, npm lock and
`.release-please-manifest.json` together. Merge it to create `vX.Y.Z` and a
GitHub release. The same workflow uses Release Please's outputs, not a
second event from the GitHub token. Publication requires the checked SHA,
latest published GitHub release tag on main, package name and version to
agree. The publish runner validates its own Nix-built tarball before upload.

If checks or Release Please failed before creating a release, fix the cause
and rerun the failed job or push the correction. For a missed publication
(including a later push racing release creation), verify the latest release
and npm status. After correcting setup, a maintainer with authenticated GitHub
CLI can retry **the latest released tag**, not a branch:

```sh
gh workflow run release.yml --ref vX.Y.Z
```

This reruns checks and skips release creation. An existing npm version is a
no-op. Registry errors other than 404 stop the job. Never move a release tag
or overwrite a published version: ship code fixes through another release PR.
