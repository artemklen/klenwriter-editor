# KlenWriter Editor: identity and version namespaces

On 2026-10-17 the owner confirmed **KlenWriter Editor** and the
`klenwriter-editor-*` and `@klenwriter/editor*` families in OSR-54.
The [D10/D11 decisions](m0/decision-register.md) record the original
license and the owner's approval to transfer selected CMS materials.
Published releases through [1.4.0](https://github.com/artemklen/klenwriter-editor/tree/v1.4.0)
retain **MIT OR Apache-2.0** for the project's original work.

## Distribution map

[`package-map.json`](../package-map.json) owns the current names and roles.
The manifest/lock, import, compiler target, CI and packed-consumer migration uses
this map. Generic names carry no mandatory KWDJ storage semantics.

| Directory | Distribution name | Responsibility |
| --- | --- | --- |
| `crates/core` | `klenwriter-editor-core` | Generic semantic primitives |
| `crates/engine` | `klenwriter-editor-engine` | Generic sessions/transactions boundary |
| `crates/kwdj` | `klenwriter-editor-kwdj` | Separate KWDJ profile/codec |
| `crates/wasm` | `klenwriter-editor-wasm` | WASM composition/distribution |
| `crates/registry` | `klenwriter-editor-registry` | Extension registry and schema compiler |
| `crates/protocol` | `klenwriter-editor-protocol` | Shared bridge protocol |
| `crates/bridge` | `klenwriter-editor-bridge` | Typed session bridge and endpoint factories |
| `crates/kwdj-sdk` | `klenwriter-editor-kwdj-sdk` | KWDJ adapter for the SDK |
| `crates/notes` | `klenwriter-editor-notes` | Generic Notes profile and codec |
| `crates/extensions` | `klenwriter-editor-extensions` | Runtime command recipes |
| `crates/notes-sdk` | `klenwriter-editor-notes-sdk` | Generic Notes adapter for the SDK |
| `packages/wasm` | `@klenwriter/editor-wasm` | Prebuilt artifact and glue |
| `packages/sdk` | `@klenwriter/editor-sdk` | Generic SDK boundary |
| `packages/dom` | `@klenwriter/editor-dom` | Generic DOM/input boundary |
| `packages/ui` | `@klenwriter/editor-ui` | Optional generic toolbar, gutter and Add controls |
| `packages/vanilla` | `@klenwriter/editor` | Framework-free binding |
| `packages/angular` | `@klenwriter/editor-angular` | Angular binding |
| `packages/kwdj` | `@klenwriter/editor-kwdj` | Optional KWDJ profile boundary |

## Registry checks and publisher authorization

The [stable 1.6.0 release](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.6.0)
includes all 11 Rust crates and seven npm packages in the table.
See [versioning](versioning.md) for the release manifest and the checksums
of the archives retrieved from crates.io and npm. Each new release requires
[version-specific authorization](release-candidate.md) and fresh checks of
publisher rights and availability.

### Historical checks before 1.0.0

At `2026-10-17T07:00:09Z`, all ten exact public registry requests returned
HTTP 404. The [OSR-54 response fingerprints and URLs](../evidence/osr-54/availability.json)
preserve that observation. Exact-name web searches returned no indexed matches.
GitHub reported a public repository and ADMIN access. The npm CLI returned
ENEEDAUTH and public npm scope and profile pages returned HTTP 403. The
check could establish neither npm scope ownership nor crates.io publishing
rights. It made no registry writes, account signups or token changes.

At that point the checked-in Rust manifests used `publish = false` and the
JavaScript workspace packages used `private: true`. The coordinated 1.0.0
candidate archives had a release manifest with their source and checksums.

OSR-42 added the optional `@klenwriter/editor-ui` package. Its separate
[registry observation](../evidence/osr-42/package-name-availability.json)
records HTTP 404 on 2026-10-19. Neither observation reserved any names.

## Independent version namespaces

- Package SemVer describes a distribution's API and artifacts. The
  [versioning policy](versioning.md) explains how each coordinated package
  release is related to the independent ABI and stored profile versions.
- The prebuilt WASM supports [`editor-sdk/1`](sdk-v1.md) and
  [`editor-sdk/2`](extensions.md). The package map keeps `publicHostApiRevision`
  at `1` and lists both revisions in `supportedPublicHostApiRevisions`.
  Negotiation uses the ABI, build identity and exact profile and extension
  versions. The native server RPC slot `nativeWireProtocolRevision` stays null.
- Both `org.klenwriter.kwdj` profiles (`1.0.0` and `1.1.0`) use the
  `klenwriter.document` schema version `1`. Package and profile versions
  advance independently of the stored schema.
- The generated JS/WASM bindings use wasm-bindgen `0.2.129`. Its ABI has
  its own version, separate from the editor SDK and codec wire revisions.

## Development-consumer migration

The previous `editor-internal-*` / `@editor-internal/*` identities were private
bootstrap names, with no stable external release. Update package manifests,
lockfiles and imports together using `legacyName` in the map. Vanilla imports use
the root `@klenwriter/editor` name; Rust default crate paths are
`klenwriter_editor_core`, `klenwriter_editor_kwdj`, and their peers. Cargo dependency
aliases such as `editor_kwdj` remain possible when explicitly declared.

The CMS OSR-29 pin remains the immutable historical commit `d0d2d170afbe1e0a47782308a6efad4da5d4c59b`
with its old package identity. It still resolves because that commit is in main's
history. Its next source update must change `package`, revision and lock together;
the Rust alias can remain `editor_kwdj`. Do not relabel the old git pin or claim
that an immutable commit has acquired the new package name. Frozen M0 snapshots
and their hashes remain historical evidence.

Before publication, the OSR-54 rollback plan covered manifests, imports,
tooling, the package map and lockfiles. KWDJ schema 1 needed no storage
migration. For a published version, follow the
[release recovery procedure](release-rollback.md).

## License and packaging evidence

Starting with 1.5.0, the project's original code and documentation use
[MIT + NO CLAUDE (MITNC-1.0)](../LICENSE), based on
[the-shop/mitnc at c60939f](https://github.com/the-shop/mitnc/blob/c60939f0d38bcd3368c16680de33d2cf96adb87a/LICENSE).
Copyright (c) 2026 Artem Klen and contributors. The custom SPDX identifier
is `LicenseRef-MITNC-1.0`. Cargo packages point to `LICENSE` with
`license-file`. npm packages declare `SEE LICENSE IN LICENSE`.

Each native and web package includes `LICENSE`, `NOTICE` and an exact
`SOURCE-PROVENANCE.json` copy of the [transfer record](../provenance/source-files.json).
The record preserves the original grants, source paths, hashes and exclusions.
See [NOTICE](../NOTICE) for the scope of the current terms. The KWDJ v1
corpus retains its [own terms](../contracts/kwdj/v1/NOTICE). Third-party code
and assets retain their licenses. The WASM package also includes license texts
from the locked Rust dependency graph.

`npm run check:metadata` checks identities, SPDX, independent version namespaces,
license bytes and provenance copies. After reviewing a root ownership-manifest
change, run `npm run sync:provenance` explicitly before committing. Package checks
inspect real tarball entries and install the seven artifacts into an external
project; native smoke compiles the public crate names from an external Cargo
project. The native extraction differential remains a separate source-bound proof.
