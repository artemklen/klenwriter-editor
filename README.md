# KlenWriter Editor

Rust/WASM editor: a general core with extensions, with KWDJ as the first CMS profile.

- **npm** — [Vanilla editor](https://www.npmjs.com/package/@klenwriter/editor) · [Angular bindings](https://www.npmjs.com/package/@klenwriter/editor-angular)
- **crates.io** — [Editor engine](https://crates.io/crates/klenwriter-editor-engine) · [KWDJ profile and codec](https://crates.io/crates/klenwriter-editor-kwdj)

The standalone workspace builds native Rust crates, prebuilt WASM and packages
for vanilla and Angular applications. Start with the
[compatibility matrix](docs/support.md) for browser targets, known behavior and
local document handling.

## Choose by document type

| If your document contains | Start with |
| --- | --- |
| Simple paragraphs | [Vanilla `mount`](packages/vanilla/README.md#alpha-node-types), [`mountKwdj`](docs/quickstart-vanilla.md) or the DOM adapter |
| Verse, tables or mixed chapters | [Vanilla `mountKwdj`](docs/quickstart-vanilla.md#edit-save-and-reopen) or [DOM `mountEditor`](docs/workspace.md) |
| A table with a caption | [Either full entry point with the KWDJ 1.1.0 renderer and registry](docs/workspace.md#open-a-table-with-a-caption) |

In Angular, use the [`kwEditor` directive](docs/quickstart-angular.md) with the
same DOM profile. The original Vanilla `mount` keeps its [smaller set of nodes](packages/vanilla/README.md#alpha-node-types).
See the [package guide](docs/workspace.md) for public imports, the optional
toolbar and the versioned dependency table.

## Project and releases

GitHub is the canonical repository. No GitLab mirror is configured or planned.

Starting with version 1.5.0, the project uses the
[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) for
original code and documentation. This source-available license excludes
Anthropic and the other parties defined in [Section 2](LICENSE#L23-L79).
Independent users may choose their tools for their own non-Anthropic purposes.
Do not knowingly provide the work or its derivatives to excluded parties.
When redistributing the work, keep the copyright and permission notices and
the Section 2 exclusion.
See [NOTICE](NOTICE) for scope, exceptions and historical terms.

Published releases through [1.4.0](https://github.com/artemklen/klenwriter-editor/tree/v1.4.0)
retain **MIT OR Apache-2.0** for the project's original work.

The distribution name is **KlenWriter Editor**. It uses
`klenwriter-editor-*` Rust crates and `@klenwriter/editor*` web packages. Names and
versions are recorded in the [package map](package-map.json).
[Distribution identity](docs/identity.md).

The current stable release is [`1.6.0`](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.6.0).
Try the published packages with the [Vanilla](docs/quickstart-vanilla.md)
or [Angular](docs/quickstart-angular.md) npm quickstart. Both guides also
cover installation from the release bundle. The [Rust quickstart](docs/quickstart-rust.md)
uses crates.io or locally built archives.

Use the web packages, native crates, prebuilt WASM and KWDJ corpus from the
same release. The internal `1.3.1` build was reserved for CMS testing.
Its changes shipped in `1.4.0`.

[Version 1.6.0](CHANGELOG.md#160) adds a [shared KWDJ toolbar](docs/ui.md),
[manual references](docs/command-parity.md#manual-references) and
[paragraph alignment and first-line indentation](docs/command-parity.md#paragraph-layout).
Vanilla can open mixed chapters with `mountKwdj`, and the Angular directive
can manage the toolbar. See the [upgrade notes](docs/versioning.md#testing-160).
Existing KWDJ documents need no migration.

[Version 1.5.0](CHANGELOG.md#150) added [chapter search controls](docs/find.en.md),
a [replacement preview](docs/replace.en.md) and [writing position restoration](docs/selection.md).
It also introduced commands to [insert tables and convert paragraphs to verse](docs/command-parity.md).

See the [1.4.0 changes](CHANGELOG.md#140) for verse indentation, visible
table captions and updated replacement behavior.

To test a local candidate, [build and check its archives](docs/release-candidate.md)
from the same revision. Find published bundles and their checksums on
[GitHub Releases](https://github.com/artemklen/klenwriter-editor/releases).

The headless SDK supports compatible ABI1 and explicit ABI2 in one prebuilt
WASM. [Extension authors](docs/extensions.md) can supply bounded runtime JSON
packages or compile independent native/WASM profile modules through public Rust
crates. The notes profile and KWDJ use the same composition API.

The [mounted DOM boundary](docs/dom.md) provides an editable SDK2 surface,
explicit profile renderers and bounded input reconciliation. The
[selection controller](docs/selection.md), [composition owner](docs/composition.md)
and optional [block chrome](docs/ui.md) define the corresponding input,
recovery and host integration behavior.

KWDJ consumers can explicitly enable [RU/EN typography](docs/typography-integration.md)
with a separate renderer catalog and immutable native configuration. It is off
by default; literal insertion and clipboard keep their existing semantics.

The UI and vanilla bindings support optional author tools. Enable
[word and character counts](docs/text-stats.en.md), a [word goal](docs/word-goal.en.md),
[find](docs/find.en.md) and [replace](docs/replace.en.md), [focus mode](docs/focus-mode.en.md),
[typewriter mode](docs/typewriter-mode.en.md) or the [chapter outline](docs/chapter-outline.en.md)
in the host configuration. The settings stay outside the KWDJ document.

## Get started

- [Vanilla quickstart](docs/quickstart-vanilla.md)
- [Vite quickstart](examples/vite-quickstart/README.md)
- [Native Rust quickstart](docs/quickstart-rust.md)
- [Zoneless Angular quickstart](docs/quickstart-angular.md)
- [Historical standalone playground (0.1.0-alpha.1)](examples/vanilla-alpha/README.md)
- [Extension tutorial](docs/extension-tutorial.md)

## Support and contributing

- Check release maintenance and deprecation in the [support policy](docs/support-policy.md).
- File a public issue or send a patch using the [contribution guide](CONTRIBUTING.md).
- Report a suspected vulnerability privately using the [security policy](SECURITY.md).
- Follow the [code of conduct](CODE_OF_CONDUCT.md) when participating.

The [public corpus](docs/corpus-contributor.md) shows how to contribute an
editor case. The [roadmap](docs/roadmap.md) tracks planned and deferred work.

## Build the standalone workspace

Use Node 24.22.0, npm 11.14.0 and rustup (Rust 1.97.1 is pinned automatically):

```sh
npm ci --ignore-scripts
cargo install wasm-bindgen-cli --version 0.2.129 --locked --root .tools
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium firefox webkit
npm run check
npm test
```

Canonical bytes and number representation: [ADR-004](docs/adr/004-canonical-json-v1.md);
independent reference vectors: `npm run test:canonical`.

Native extraction, compatibility and inherited limitations: [OSR-29 extraction](docs/extraction.md).

See [contribution workflow](CONTRIBUTING.md), [package map](docs/workspace.md) and
[versioned contracts](contracts/README.md). No CMS, database, private registry or
secrets are needed. These commands create local artifacts; they never publish.

## Architecture package

Start with the [master plan](docs/m0/master-plan.md), [detailed architecture and rationale](docs/m0/architecture.md), [decision register](docs/m0/decision-register.md) and [milestone/task map](docs/m0/delivery-map.md). The [module and scenario contract](docs/m0/architecture-flows.md) links the textual ADRs, [FigJam](https://www.figma.com/board/MfPnaBZYxczK6Yi9qd6fiv) and [eight editable Figma UX scenarios](https://www.figma.com/design/4Mkb3kl1RU3wV5H1hNYH7S).

Run `npm run test:contracts` for executable M0 profile/position reference vectors and `npm run check:m0` for artifact/traceability consistency. `npm run perf:verify` verifies sealed calibration sources, raw samples and derived reports without rerunning benchmarks. These do not prove production engine parity. The separate [performance calibration](docs/m0/performance-protocol.md) requires its pinned Rust toolchain; its tiny kernel is not the editor implementation.

## Run the M0 comparison

```sh
npm ci
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium firefox webkit
npm start
```

Open http://127.0.0.1:4173 (`?mode=single&native=1` for native Find/input without duplicate diagnostic text) and switch between one editing host and separate block fields. Runtime: plain browser APIs, no third-party editor library. The WASM probe is an empty module, not a Rust editor implementation.

```sh
npm test
node scripts/summarize-evidence.mjs
npm run report
```

Tests use native browser clipboard shortcuts and run sequentially because the OS clipboard is shared. They put sample text on the clipboard. Browser builds and test tools are pinned in the lockfile. `test-results/` contains traces, screenshots and videos for local runs; CI is build-only and does not upload test artifacts (OPS-625).

Read the [decision and results](docs/m0/editing-host-decision.md) and the [native RU/EN and accessibility protocol](docs/m0/native-protocol.md). Successful test execution is distinct from a fulfilled editor requirement; negative observations are retained. Playwright WebKit is not installed Safari, Unicode insertion is not OS IME, and axe/AX snapshots are not a real screen-reader acceptance test.
## Unstable codec transport (OSR-76)

The prebuilt WASM artifact now exposes versioned KWDJ validate/normalize/canonical
entry points for corpus parity. This is not the stable editing SDK (OSR-63).
See [ABI, input bounds, exact u64 and versioned test corpus](docs/codec-v1.md).
