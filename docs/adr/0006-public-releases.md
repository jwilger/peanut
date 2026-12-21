# 6. Resume public releases without coupling local use to npm

## Context and Problem Statement

The owner made `jwilger/peanut` public again, cleared the MIT package for redistribution and requested npm publication. [ADR 2](0002-distribution.md) separated local trials from releases. How can we restore distribution without making publication a prerequisite for trying a change?

## Considered Options

- Keep publishing suspended. Public source alone would not deliver the pi package.
- Publish manually with a maintainer login. This gives up workflow provenance and depends on the maintainer's local environment.
- Restore Release Please and npm trusted publishing while retaining standalone CI and verified local snapshots.

## Decision Outcome

Choose the third option. Keep the separate read-only CI run on main and PRs, even though calling the same check inside Release adds another main build. Review the release PR before merging: that merge can tag and publish the package. Use the checked Nix archive and GitHub Actions OIDC, not a stored npm token. Keep project-specific configuration and experiments out of the archive.

Confirm the release tag, CI revision, registry artifact and provenance together as described in [releases](../releases.md). Preserve the previous local snapshot independently. Revisit distribution before ownership, visibility, licensing, package contents or publisher trust changes; suspend publishing if clearance is uncertain.
