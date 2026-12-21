# 2. Separate private development from distribution

Accepted precaution · 18 December 2026

Partially superseded by [ADR 6](0006-public-releases.md) for private package status and the publication suspension only.

A public release cycle was the route to trying changes locally. It slowed feedback and risked disclosing experiments before the owner decided what could be shared. Making GitHub private alone would not disable npm publication.

Suspend publication instead of withdrawing historical MIT releases. Separate read-only verification from release triggers, mark the local package private and verify changes in isolation. Promote a checked snapshot rather than loading uncommitted edits into the tool needed to recover from them. Retain a known-good fallback.

This is not a license change, transfer of ownership or determination of confidentiality. Revisit before any renewed distribution, after the relevant owners have reviewed rights, disclosure, dependency notices and release controls. See [recovery](../releases.md).
