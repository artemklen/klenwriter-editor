# Versioning KlenWriter Editor

The [stable release](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.5.0)
uses distribution SemVer `1.5.0` for all crates and npm packages in the
[published package map](https://github.com/artemklen/klenwriter-editor/blob/v1.5.0/package-map.json).
This release adds optional APIs while retaining the existing SDK ABI offers, KWDJ
profile versions, schema and corpus. Version `1.3.1` was reserved for
internal integration testing and skipped registry publication.

The [release manifest](https://github.com/artemklen/klenwriter-editor/releases/download/v1.5.0/release-manifest.json)
identifies the exact source commit and the bytes tested by consumers. The
[registry checksums](https://github.com/artemklen/klenwriter-editor/releases/download/v1.5.0/registry-readback.json)
record the archives retrieved from npm and crates.io. A local candidate with
final version numbers in its [package map](../package-map.json) becomes a
published release only after authorized publication and registry readback. Existing
local bootstrap and alpha artifacts keep their own versions and hashes.

## Testing 1.6.0

The [local package map](../package-map.json) pins the `1.6.0` candidate.
Upgrade the Rust crates, web packages and prebuilt WASM together. Refresh
the [application lockfile](workspace.md#check-the-clipboard-parser-after-an-upgrade).
The SDK ABI offers, KWDJ profiles, document schema, codec and corpus retain
their versions. Existing documents need no migration.

- For mixed chapters in Vanilla, choose [`mountKwdj`](quickstart-vanilla.md#test-a-local-build).
  The original `mount` still accepts its smaller set of nodes. A table caption
  requires the [1.1.0 renderer and registry](workspace.md#open-a-table-with-a-caption).
- When enabling [Angular UI](quickstart-angular.md), give one owner responsibility
  for creating and destroying the controls. Remove a separate host call to
  `createEditorUi` if the directive builds those same controls.
- If a host passes functions directly to `map` or `then`, use the wrappers
  below when upgrading from 1.5.0. The codec now accepts optional copy
  settings and `status` can check a specific captured request. Passing the
  array index or readiness result into those slots fails validation.

```ts
const codecs = policies.map(policy => kwdjClipboardCodec(policy));
const availability = editor.ready.then(() => editor.hostRequests.status());
```

See the [changelog](../CHANGELOG.md#160) for changes to insertion, search
and clipboard behavior.

## Five versioned surfaces

| Surface | Version and identity | When to advance it |
| --- | --- | --- |
| Rust API | Distribution SemVer for each public `klenwriter-editor-*` crate in the package map. The current release uses `1.5.0`. | Patch for a compatible implementation fix, minor for a compatible addition such as a new opt-in command, major for removing or changing a supported public type, trait requirement, feature contract or documented behavior incompatibly. Adding a variant to an exhaustive public enum is a breaking change. |
| JavaScript and TypeScript API | Distribution SemVer for `@klenwriter/editor` and its public bindings, SDK and helpers. The current release uses `1.5.0`. | Patch for a compatible fix, minor for a compatible new export or optional capability, major for removing an export or tightening a supported call, event, type or peer dependency incompatibly. Renaming an exported revision event requires a major release. |
| Prebuilt WASM and glue | Distribution SemVer for `@klenwriter/editor-wasm` and its exact sealed runtime. The current release uses `1.5.0`. Record the SDK build ID, ABI offers, wasm-bindgen tool/ABI and checksums for the paired WASM and glue. | Patch when distributing a compatible runtime fix or changed artifact bytes with the same public contract. Additive negotiated capability can ship in a minor. Removing an ABI offer or changing the public host contract incompatibly requires a major package release and, for a new incompatible wire contract, a distinct ABI identifier with a migration path. |
| Profile and document contract | KWDJ profile `org.klenwriter.kwdj` at `1.0.0` and `1.1.0`, codec `org.klenwriter.kwdj/json` at wire `1` and persisted schema `klenwriter.document` at `schema_version: 1`. The registry format is `editor-registry/1` and the base extension carries its own version. | Patch for a compatible correction, minor for a compatible opt-in capability, major for an incompatible normative profile change. An incompatible codec encoding requires a new wire revision. An incompatible persisted format requires a new schema revision, explicit migration and tests with existing documents. A new node in a closed vocabulary needs its own compatibility decision because an older reader may refuse it. |
| Corpus | The `klenwriter-kwdj-contract` data package currently uses corpus version `1.1.0`. Pin the version, canonical content digest and compressed artifact checksum. | Patch for editorial or provenance corrections that preserve fixture meaning and expected outcomes, minor for additive fixtures or assertions that preserve existing IDs and expectations, major for incompatible changes to corpus format or established fixture expectations. Keep the linked schema version explicit. |

The first WASM distribution exposes the existing `editor-sdk/1` and
`editor-sdk/2` host ABI offers. The prebuilt glue uses wasm-bindgen `0.2.129`.
The native server RPC slot `nativeWireProtocolRevision` is unset in the package
map. These identifiers do not advance when package SemVer advances. Profile
SemVer, codec wire revision, persisted schema and corpus version also advance
independently. Negotiation matches the ABI and build identity with the exact
profile, codec, wire and extension versions. [Host API](sdk-v1.md),
[compiled profile negotiation](extensions.md), [KWDJ contract](../contracts/kwdj/v1/README.md).

Version `1.5.0` advertises both KWDJ profile versions. Profile `1.1.0`
and its base extension `1.1.0` add the optional table caption. A host
selects this exact tuple before saving a caption. The `1.0.0` tuple remains
the default for existing session and renderer integrations. Both profiles use
codec wire revision 1 and document schema 1. The optional typing extension
retains version `1.0.0`.

## Rust package matrix

The supported Rust API of all eleven crates is stable under the SemVer policy
above. Keep all `klenwriter-editor-*` dependencies at the same release.
Each row gives the minimum Rust version for that group. A project that combines
groups needs the higher version. The toolchain for building the complete
distribution is Rust `1.97.1`.

| Crate suffix | Rust | Start here |
| --- | --- | --- |
| `core`, `kwdj` | 1.89.0 | Document types and the KWDJ v1 codec |
| `engine` | 1.97.1 | [Open, edit and export a native document](quickstart-rust.md#run-with-cratesio) with `core` and `kwdj` |
| `registry`, `extensions`, `notes` | 1.89.0 | [Frozen schemas and recipes](extensions.md#exact-registration-and-finite-recipes) and the independent Notes profile |
| `protocol` | 1.89.0 | Shared SDK data types for `editor-sdk/1` and `editor-sdk/2` |
| `bridge`, `kwdj-sdk`, `notes-sdk` | 1.97.1 | [Compile an SDK distribution](extensions.md#a-compiled-rust-module) with selected profile factories |
| `wasm` | 1.97.1 | Build a custom WebAssembly module. For the [prebuilt module on npm](quickstart-vanilla.md#start-with-npm), no Rust toolchain is needed. |

For an existing integration, use the release manifest matching the installed
packages. The [compatibility matrix](support.md) lists maintained releases and
desktop environments. The low-level [`kwdj-codec/1` transport](codec-v1.md)
is experimental. Use the public session SDK for application code.

## Coordinate a release

1. Classify API changes in Rust, TypeScript and WASM using
   [Semantic Versioning](https://semver.org/). For a coordinated family release,
   use the largest required SemVer advance across those supported distribution
   surfaces. Align the Rust and npm members, their internal dependency pins and
   lockfiles to the chosen family version. Scope profile and corpus changes to
   their own contracts and record their selected versions separately.
2. Record the source SHA and reproducible package checksums. Include the paired
   WASM and glue, ABI/build identity, registry and profile tuple, and corpus
   digest. Update the changelog and migration instructions against the same
   source. Validate that clean native, vanilla and Angular consumers install
   the pinned artifacts and can save and reopen a document. Match
   [compatibility claims](support.md) to that evidence.
3. Rebuild and review a candidate if its sources, metadata or bytes change.
   Once a package name and version has been published, release changed bytes
   under a new version. Preserve earlier checksums and tags for audit and
   recovery. A compatible Rust or JavaScript fix can advance the family patch
   while preserving KWDJ schema `1`, the ABI offers and corpus `1.1.0`.
4. The release owner authorizes a specific version for publication after the
   candidate has been reviewed and merged. The authorized publisher checks
   current namespace permissions and name/version availability, then verifies
   the versions and checksums returned by the public registries against that
   manifest. A partial publication follows the
   [release recovery procedure](release-rollback.md).
