# Accepted architecture

The authoritative M0 decisions are [ADR-001](../m0/editing-host-decision.md),
[ADR-002](../m0/extensions-contract.md) and [ADR-003](../m0/unicode-positions.md).
Keep those versioned decisions as the source; subsequent ADRs go here.
[Architecture v2.0](../m0/architecture.md) defines package responsibilities.

[ADR-005](005-profile-dom-bindings.md) records explicit optional profile DOM
bindings and their native inventory/presentation coverage boundary.

[ADR-006](006-clipboard-parser-boundary.md) records the optional clipboard parser
and browser bundle boundary; runtime acceptance remains a separate task gate.

[ADR-007](007-kwdj-version-policy.md) records KWDJ version admission, original
byte recovery and the test-only explicit upgrade and rollback policy.
