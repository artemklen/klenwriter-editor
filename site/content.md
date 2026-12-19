[KlenWriter Editor](#top)

[Packages](#packages) [Browser support](#support) [Documentation](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/README.md) [GitHub](https://github.com/artemklen/klenwriter-editor)

[1.3.0 released](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.3.0) · MIT OR Apache-2.0

# A block editor for the web.

KlenWriter Editor runs a Rust editing engine in the browser through WebAssembly. Build with plain JavaScript or Angular and keep control of how your app saves documents.

[Install with npm](#install) [Vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/quickstart-vanilla.md)

Facts verified at `0e0021727c446c0d16d3ed5f31a0dcf172213e66`

## Status and roadmap

Version 1.3.0 is published on npm and crates.io. Upgrade the web packages, Rust crates and WASM together. Existing documents need no migration.

Choose which writing tools to enable. Authors can track [word and character counts](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/text-stats.md), set a [word goal](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/word-goal.md) for each chapter and jump between headings in the [chapter outline](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/chapter-outline.md).

[Focus mode](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/focus-mode.md) dims surrounding text. [Typewriter mode](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/typewriter-mode.md) keeps the line you’re writing near the center of the editor.

[Find](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/find.md) matches text across formatting changes. [Replace all](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/replace.md) skips protected references. One Undo restores every replacement in the batch. Each batch can change up to 256 text nodes. Larger batches leave the document unchanged.

In Firefox on macOS, resizing the editor now keeps the scroll position steady as long paragraphs wrap. Firefox remains experimental. Mobile authoring and collaborative editing are deferred.

[Release notes](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.3.0) [Roadmap](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/roadmap.md)

## Is it a fit?

### When to use

- Embed a block editor in a desktop web app.
- Edit documents in a headless session with a native Rust core.
- Define your own blocks and commands while your app handles storage, media and links.

### When not to use

Look elsewhere if you need any of these today.

- Built-in collaborative editing.
- A supported mobile or touch editing surface.
- Verified Chinese, Japanese or Korean input composition.
- Acceptance testing with real screen readers.
- Built-in storage, media hosting or user identity.
- Official support for desktop Firefox or for Chrome on Linux.

## Architecture

### Rust core

The engine owns the document, selection, commands and undo history. A profile supplies the rules for a particular document format.

### WebAssembly and SDK

One prebuilt WASM module exposes the headless session through both SDK interfaces. Use ABI1 for compatibility or opt into ABI2 for extensions.

### Browser and host

The DOM adapter renders an editable surface and handles input. Add a toolbar and block controls as needed. Your app supplies persistence, media, references and dialogs.

## Packages

Download the 7 npm packages and 11 Rust crates individually from their registries. Each package name links to its release archive. Check the [registry checksums](https://github.com/artemklen/klenwriter-editor/releases/download/v1.3.0/registry-readback.json) before use.

### npm

| Package archive | Version | Purpose |
| --- | --- | --- |
| [`@klenwriter/editor`](https://registry.npmjs.org/@klenwriter/editor/-/editor-1.3.0.tgz) | 1.3.0 | Plain JavaScript binding |
| [`@klenwriter/editor-angular`](https://registry.npmjs.org/@klenwriter/editor-angular/-/editor-angular-1.3.0.tgz) | 1.3.0 | Angular binding |
| [`@klenwriter/editor-dom`](https://registry.npmjs.org/@klenwriter/editor-dom/-/editor-dom-1.3.0.tgz) | 1.3.0 | Rendering and browser input |
| [`@klenwriter/editor-ui`](https://registry.npmjs.org/@klenwriter/editor-ui/-/editor-ui-1.3.0.tgz) | 1.3.0 | Writing tools, toolbar, block controls and dialogs |
| [`@klenwriter/editor-sdk`](https://registry.npmjs.org/@klenwriter/editor-sdk/-/editor-sdk-1.3.0.tgz) | 1.3.0 | Session lifecycle |
| [`@klenwriter/editor-wasm`](https://registry.npmjs.org/@klenwriter/editor-wasm/-/editor-wasm-1.3.0.tgz) | 1.3.0 | Prebuilt WebAssembly and JavaScript glue |
| [`@klenwriter/editor-kwdj`](https://registry.npmjs.org/@klenwriter/editor-kwdj/-/editor-kwdj-1.3.0.tgz) | 1.3.0 | KWDJ profile |

### crates.io

| Crate archive | Version | Purpose |
| --- | --- | --- |
| [`klenwriter-editor-core`](https://static.crates.io/crates/klenwriter-editor-core/klenwriter-editor-core-1.3.0.crate) | 1.3.0 | Document primitives |
| [`klenwriter-editor-engine`](https://static.crates.io/crates/klenwriter-editor-engine/klenwriter-editor-engine-1.3.0.crate) | 1.3.0 | Sessions and transactions |
| [`klenwriter-editor-registry`](https://static.crates.io/crates/klenwriter-editor-registry/klenwriter-editor-registry-1.3.0.crate) | 1.3.0 | Extension registry and schema compiler |
| [`klenwriter-editor-extensions`](https://static.crates.io/crates/klenwriter-editor-extensions/klenwriter-editor-extensions-1.3.0.crate) | 1.3.0 | Runtime command recipes |
| [`klenwriter-editor-protocol`](https://static.crates.io/crates/klenwriter-editor-protocol/klenwriter-editor-protocol-1.3.0.crate) | 1.3.0 | Shared bridge protocol |
| [`klenwriter-editor-bridge`](https://static.crates.io/crates/klenwriter-editor-bridge/klenwriter-editor-bridge-1.3.0.crate) | 1.3.0 | Typed session bridge |
| [`klenwriter-editor-wasm`](https://static.crates.io/crates/klenwriter-editor-wasm/klenwriter-editor-wasm-1.3.0.crate) | 1.3.0 | WASM entry point |
| [`klenwriter-editor-kwdj`](https://static.crates.io/crates/klenwriter-editor-kwdj/klenwriter-editor-kwdj-1.3.0.crate) | 1.3.0 | KWDJ profile and codec |
| [`klenwriter-editor-kwdj-sdk`](https://static.crates.io/crates/klenwriter-editor-kwdj-sdk/klenwriter-editor-kwdj-sdk-1.3.0.crate) | 1.3.0 | KWDJ adapter for the SDK |
| [`klenwriter-editor-notes`](https://static.crates.io/crates/klenwriter-editor-notes/klenwriter-editor-notes-1.3.0.crate) | 1.3.0 | Notes profile and codec |
| [`klenwriter-editor-notes-sdk`](https://static.crates.io/crates/klenwriter-editor-notes-sdk/klenwriter-editor-notes-sdk-1.3.0.crate) | 1.3.0 | Notes adapter for the SDK |

## Extensions and profiles

KWDJ and Generic Notes are independent profiles. Supply a JSON descriptor to extend Notes without rebuilding WASM, or compile a profile with the public Rust crates.

The [extension tutorial](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/extension-tutorial.md) adds a callout and a highlight, saves canonical JSON and reopens the note in a fresh session.

## Usage preview

### Install with npm

For a plain JavaScript app with the KWDJ profile, install the editor and profile packages from npm.

```sh
npm install @klenwriter/editor@1.3.0 @klenwriter/editor-kwdj@1.3.0
```

For the complete example, follow the [vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/quickstart-vanilla.md). It uses the verified archives from the [1.3.0 bundle](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.3.0), including prebuilt WASM. No Rust toolchain is needed. After verifying the archives and preparing the example directory, run `npm install --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org` there.

### Save a document

Mount the editor and wait for it to be ready. This excerpt from the [example app](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/examples/vanilla-quickstart/app.mjs) exports the current document for saving.

```js
async function snapshot() {
  const result = await exportDocument(editor);
  if (result.status !== 'exported') throw new Error(JSON.stringify(result));
  canonical.textContent = result.canonicalJson;
  return result.canonicalJson;
}
```

The [standalone playground](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/examples/vanilla-alpha/README.md) is a historical example you run locally. For other integrations, see the [Angular quickstart](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/quickstart-angular.md) or [native Rust quickstart](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/quickstart-rust.md).

## Build from source

From the [v1.3.0 source tree](https://github.com/artemklen/klenwriter-editor/tree/v1.3.0), use Node.js 24.22.0, npm 11.14.0 and rustup with Rust 1.97.1. Follow the [build instructions](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/CONTRIBUTING.md) for platform prerequisites.

```sh
npm ci --ignore-scripts
cargo install wasm-bindgen-cli --version 0.2.129 --locked --root .tools
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium firefox webkit
npm run check
npm test
```

## Browser and input support matrix

The [v1 compatibility matrix](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/support.md) covers desktop editing. Supported targets include Russian and English input, ordinary dead keys, keyboard navigation and focus.

| Target | Platform or input | v1 status |
| --- | --- | --- |
| Chrome stable | macOS and Windows 11 | Supported |
| Safari stable | macOS | Supported |
| Firefox | Desktop | Experimental |
| Chrome | Linux | Experimental |
| Mobile editing | Touch | Deferred |
| Input composition | Chinese, Japanese and Korean | Deferred |
| Assistive technology | Real screen readers | Deferred |

## Quality and evidence

The [mounted test corpus](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/mounted-corpus.md) exercises the DOM adapter and packaged WASM with document edits, undo history, reopening and expected rejections. The suite runs in Chromium, WebKit and Firefox.

Automated WebKit runs do not establish Safari support on their own. Inserting Unicode text does not test an operating system’s input method. See the [accessibility guide](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/docs/accessibility.md) for the scope of keyboard and screen reader testing.

## License, contributing, security and links

Choose [MIT](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/LICENSE-MIT) or [Apache-2.0](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/LICENSE-APACHE) for the original code and documentation. The [code of conduct](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/CODE_OF_CONDUCT.md) has its own license.

Read the [contribution guide](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/CONTRIBUTING.md) to submit a patch or report a bug. For a suspected vulnerability, sign in to GitHub and [report it privately through GitHub Security Advisories](https://github.com/artemklen/klenwriter-editor/security/advisories/new).

[Source repository](https://github.com/artemklen/klenwriter-editor) [Package map](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/package-map.json) [Security policy](https://github.com/artemklen/klenwriter-editor/blob/0e0021727c446c0d16d3ed5f31a0dcf172213e66/SECURITY.md) [Page in Markdown](content.md)

### Sources

The [1.3.0 release](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.3.0) records publication and archive checksums. File references below use the first eight characters of the verified commit.

| Topic | Source lines at commit |
| --- | --- |
| Editor and integrations | `README.md:3-11@0e002172` · `docs/roadmap.md:5-10@0e002172` · `docs/ui.md:3-7@0e002172` |
| Release and upgrade | `README.md:24-28@0e002172` · `CHANGELOG.md:3-6@0e002172` · `CHANGELOG.md:19-21@0e002172` |
| Optional writing tools | `README.md:45-49@0e002172` · `CHANGELOG.md:14-18@0e002172` |
| Word and character counts | `docs/text-stats.md:3-19@0e002172` |
| Word goals | `docs/word-goal.md:3-20@0e002172` |
| Find across formatting | `docs/find.md:3-18@0e002172` |
| Replace and undo | `docs/replace.md:3-17@0e002172` · `CHANGELOG.md:7-10@0e002172` |
| Limit of 256 text nodes per replacement batch | `docs/replace.md:9@0e002172` · `crates/engine/src/transaction.rs:37-40@0e002172` · `crates/kwdj-sdk/src/factory/replace_ranges.rs:109-115@0e002172` · `tests/ui-find-browser.spec.js:932-955@0e002172` |
| Focus mode | `docs/focus-mode.md:3-12@0e002172` · `docs/focus-mode.md:20-26@0e002172` |
| Typewriter mode | `docs/typewriter-mode.md:3-12@0e002172` · `docs/typewriter-mode.md:20-28@0e002172` |
| Chapter outline | `docs/chapter-outline.md:3-22@0e002172` |
| Firefox scrolling on macOS | `CHANGELOG.md:22-24@0e002172` · `packages/dom/src/style.css:8-12@0e002172` · `packages/vanilla/src/style.css:8-12@0e002172` · `docs/support.md:16@0e002172` |
| Roadmap and collaboration | `docs/roadmap.md:24-29@0e002172` · `docs/support.md:59-65@0e002172` |
| Mobile, CJK and screen readers | `docs/support.md:18-25@0e002172` · `docs/accessibility.md:13-15@0e002172` |
| Storage, media and identity | `docs/support.md:52-57@0e002172` |
| Browser tiers and input | `docs/support.md:11-18@0e002172` |
| Rust and browser layers | `docs/dom.md:3-9@0e002172` · `README.md:30-39@0e002172` |
| Crates and versions | `package-map.json:7-19@0e002172` · `package-map.json:23-83@0e002172` |
| Web packages and versions | `package-map.json:8@0e002172` · `package-map.json:84-126@0e002172` · `packages/ui/package.json:5@0e002172` |
| Profiles and extensions | `docs/extensions.md:3-10@0e002172` · `docs/extensions.md:15-22@0e002172` · `docs/extension-tutorial.md:3@0e002172` |
| Install and quickstarts | `README.md:51-57@0e002172` · `docs/quickstart-vanilla.md:3-42@0e002172` · `examples/vanilla-quickstart/package.json:8-15@0e002172` |
| Angular and Rust quickstarts | `docs/quickstart-angular.md:3-8@0e002172` · `docs/quickstart-rust.md:3-17@0e002172` |
| Vanilla example | `docs/quickstart-vanilla.md:44-52@0e002172` · `examples/vanilla-quickstart/app.mjs:2-5@0e002172` · `examples/vanilla-quickstart/app.mjs:41-50@0e002172` |
| Local playground | `docs/support.md:3-9@0e002172` · `docs/support.md:45-50@0e002172` · `examples/vanilla-alpha/README.md:3-7@0e002172` |
| Toolchain and checks | `README.md:69-79@0e002172` · `CONTRIBUTING.md:80-95@0e002172` |
| Test scope and limitations | `docs/mounted-corpus.md:3-10@0e002172` · `docs/mounted-corpus.md:24-32@0e002172` · `README.md:112-114@0e002172` · `docs/accessibility.md:13-15@0e002172` |
| Licensing and reporting | `README.md:13-17@0e002172` · `README.md:59-64@0e002172` · `CONTRIBUTING.md:3-18@0e002172` · `SECURITY.md:3-9@0e002172` |
