# ADR-007 · KWDJ schema versions and recovery

Accepted for OSR-79 on 2026-12-19. This records the implementation of
[D13 in the decision register](../m0/decision-register.md) and the
[SDK failure contract](../failure-states.md).

## Admission

The stored document grammar is identified by `schema` and `schema_version`.
Its version is independent of the profile version, wire version and package
version. KWDJ still accepts `schema_version = 1` under the existing validation,
normalization and canonicalization rules. Opening a document never upgrades it.

For inputs within the parsing and resource limits, [preflight](../../crates/kwdj/src/lib.rs)
checks the schema name before the version. Native and WASM codecs return
the following diagnostics for an otherwise valid envelope.

| Input | Code | Path |
| --- | --- | --- |
| `klenwriter.document` with integer version 2 | `kwdj.unsupported_schema_version` | `/schema_version` |
| A different string in `schema` | `kwdj.unsupported_schema` | `/schema` |
| Missing `schema_version` | `kwdj.invalid_envelope` | `/schema_version` |

The codec uses the unsupported-version code for any parsed u64 other than 1.
A host should keep the original bytes. The diagnostic does not supply a pair
of observed and supported schema versions.

## What the host can do after a refused initial open

In SDK2 the refusal leaves no editable session, stamp or context. State reads
and snapshot export return `sdk.disposed` without a value. While the controller
still owns the recovery bytes, `originalInput()` returns an independent copy.
Take that copy before explicit destruction if the host needs it for recovery.
A host can offer to download the source or reopen it with a compatible reader.

The Angular directive reports the failure through `editorReady`. It exposes no
mounted handle and emits no `editorRevision` for the rejected chapter. A host
must leave the stored revision intact and must never schedule a save of an
empty fallback document. The Angular test observes this boundary in a host
that schedules autosave on document revisions. It does not exercise a CMS
server. Failure to replace a document in an existing live session follows
the separate retention rule in the SDK failure contract.

## Explicit conversion only

There is no public upgrade API. A private Cargo test target registers one
explicit 1 → 2 transition for a synthetic note. The caller selects the target.
The step validates the input, counts Unicode scalar values and validates the
complete output, including preservation of the text, before returning bytes
and a diagnostic. The rollback artifact owns the original version and exact
input bytes, including whitespace. Rollback requires no reverse serialization.

This test has no route into KWDJ admission. [DOC-024](../../contracts/kwdj/v1/README.md)
remains deferred. No later KWDJ grammar or storage migration is defined here.

## Executable checks

- OSR-239, `npm run test:codec`. [tests/codec.node.mjs](../../tests/codec.node.mjs)
  runs `OSR-239 native and WASM distinguish future KWDJ from invalid envelopes`
  for validate, normalize and canonical. The [corpus](../../tests/corpus.node.mjs)
  test `every declared corpus stage has an explicit runtime result; supported native/WASM stages agree`
  covers `DOC-018/future_schema_version`.
- OSR-241, `npm run test:sdk`. [tests/sdk-integration.node.mjs](../../tests/sdk-integration.node.mjs)
  runs `OSR-241 SDK2 refuses future KWDJ without a session, state or export and keeps the original bytes`.
  For AC5, `npm run test:angular` runs `runAngularBindingProbe` in
  [tests/support/angular-binding-fixture.ts](../../tests/support/angular-binding-fixture.ts),
  including an accepted edit as the autosave control.
- OSR-240, `cargo test -p klenwriter-editor-kwdj --locked --test explicit_upgrade`.
  [crates/kwdj/tests/explicit_upgrade.rs](../../crates/kwdj/tests/explicit_upgrade.rs)
  covers `ordinary_load_never_upgrades`, `explicit_upgrade_validates_and_reports_the_step`,
  `invalid_output_never_reaches_the_caller` and `rollback_restores_exact_bytes_and_source_version`.
