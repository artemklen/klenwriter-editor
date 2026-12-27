# ADR-006: optional clipboard parser boundary

Status: accepted technical choice for OSR-47 implementation/proof, 21.10.2026.
Browser support, limits and product acceptance require actual task evidence.

Use the published [parse5 8.1.1](https://github.com/inikulin/parse5/releases/tag/v8.1.1)
package (MIT) and lock its `entities@^9.0.0` dependency to 9.0.0 (BSD-2-Clause)
for the build. OSR-422 replaces the version affected by
[GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84).
The package lock records both registry archive integrity values. The build
copies the original licenses and generates the notice from the verified
package metadata. The profile allowlist decoder and native fragment
validation remain separate authorities. Parsed nodes and source HTML
never enter the live editor.

The optional `@klenwriter/editor-kwdj/clipboard` subpath owns the KWDJ decoder.
Its parser module is lazy loaded. The concrete package runtime graph extends
ADR-005 to `kwdj -> {sdk, dom, parse5}`; generic DOM/SDK/core do not import parse5
or a concrete profile. The root KWDJ entry does not import clipboard parsing.
No new package identity or Angular dependency is introduced.

esbuild 0.28.2 is a build-only dependency used to produce and inspect an actual
browser ESM parser graph. It is absent from browser runtime and native/core
closures. The parser bundle has no external Node builtins or dynamic code
evaluation. Preserve parse5/entities license texts and generated legal notices.
Record exact inputs/outputs, metafile, raw/gzip sizes and hashes. These build
properties do not alone establish the pipeline's no-fetch/browser acceptance.

With Node 24.22.0 and esbuild 0.28.2 the lazy parser module grew from
280,685 to 307,848 bytes, or from 56,234 to 60,491 bytes compressed with
Node gzip. The extra 4,257 compressed bytes apply to the HTML parser
module alone. Recheck `sizes` in
`packages/kwdj/dist/clipboard-parser.manifest.json` after `npm run build`.

Before parser execution, enforce source limits. A metered tree adapter bounds
application-visible parser construction and decoder traversal; final output
also observes native profile limits. A deadline does not interrupt synchronous
parser work, and a post-read limit does not bound ClipboardData's initial
whole-string materialization. Keep those limits and raw-retention outcomes
explicit rather than presenting them as a process-memory guarantee.

Required proof covers the selected published graph in all three browser
engines, no unexpected resource loads/live DOM insertion, bounded failure and
profile/canonical conformance. If the parser gate fails, compare an isolated
DOMParser adapter under the same requirements before choosing a replacement.

Rollback: remove the optional clipboard subpath, parser bundle integration and
paired manifest/lock changes. Persisted KWDJ and existing clipboard/cut contracts
do not require migration.
