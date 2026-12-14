[KlenWriter Editor](#top)

[Packages](#packages) [Browser support](#support) [Documentation](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/README.md) [GitHub](https://github.com/artemklen/klenwriter-editor)

[1.2.0 released](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.2.0) · MIT OR Apache-2.0

# A block editor for the web.

KlenWriter Editor runs a Rust editing engine in the browser through WebAssembly. Build with plain JavaScript or Angular and keep control of how your app saves documents.

[Install with npm](#install) [Vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/docs/quickstart-vanilla.md)

Facts verified at `75df8e6af0700098fa37610cafd9045927861f9c`

## Status and roadmap

Version 1.2.0 is published on npm and crates.io. Upgrade the web packages, Rust crates and WASM together.

With SDK2 and KWDJ 1.1.0, authors can now edit a table caption and undo that change without losing earlier edits. The document schema stays the same.

Firefox remains experimental pending tests in an installed browser. Mobile authoring and collaborative editing are deferred.

[Release notes](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.2.0) [Roadmap](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/docs/roadmap.md)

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

Download the 7 npm packages and 11 Rust crates individually from their registries. Each package name links to its release archive. Check the [registry checksums](https://github.com/artemklen/klenwriter-editor/releases/download/v1.2.0/registry-readback.json) before use.

### npm

| Package archive | Version | Purpose |
| --- | --- | --- |
| [`@klenwriter/editor`](https://registry.npmjs.org/@klenwriter/editor/-/editor-1.2.0.tgz) | 1.2.0 | Plain JavaScript binding |
| [`@klenwriter/editor-angular`](https://registry.npmjs.org/@klenwriter/editor-angular/-/editor-angular-1.2.0.tgz) | 1.2.0 | Angular binding |
| [`@klenwriter/editor-dom`](https://registry.npmjs.org/@klenwriter/editor-dom/-/editor-dom-1.2.0.tgz) | 1.2.0 | Rendering and browser input |
| [`@klenwriter/editor-ui`](https://registry.npmjs.org/@klenwriter/editor-ui/-/editor-ui-1.2.0.tgz) | 1.2.0 | Toolbar, block controls and dialogs |
| [`@klenwriter/editor-sdk`](https://registry.npmjs.org/@klenwriter/editor-sdk/-/editor-sdk-1.2.0.tgz) | 1.2.0 | Session lifecycle |
| [`@klenwriter/editor-wasm`](https://registry.npmjs.org/@klenwriter/editor-wasm/-/editor-wasm-1.2.0.tgz) | 1.2.0 | Prebuilt WebAssembly and JavaScript glue |
| [`@klenwriter/editor-kwdj`](https://registry.npmjs.org/@klenwriter/editor-kwdj/-/editor-kwdj-1.2.0.tgz) | 1.2.0 | KWDJ profile |

### crates.io

| Crate archive | Version | Purpose |
| --- | --- | --- |
| [`klenwriter-editor-core`](https://static.crates.io/crates/klenwriter-editor-core/klenwriter-editor-core-1.2.0.crate) | 1.2.0 | Document primitives |
| [`klenwriter-editor-engine`](https://static.crates.io/crates/klenwriter-editor-engine/klenwriter-editor-engine-1.2.0.crate) | 1.2.0 | Sessions and transactions |
| [`klenwriter-editor-registry`](https://static.crates.io/crates/klenwriter-editor-registry/klenwriter-editor-registry-1.2.0.crate) | 1.2.0 | Extension registry and schema compiler |
| [`klenwriter-editor-extensions`](https://static.crates.io/crates/klenwriter-editor-extensions/klenwriter-editor-extensions-1.2.0.crate) | 1.2.0 | Runtime command recipes |
| [`klenwriter-editor-protocol`](https://static.crates.io/crates/klenwriter-editor-protocol/klenwriter-editor-protocol-1.2.0.crate) | 1.2.0 | Shared bridge protocol |
| [`klenwriter-editor-bridge`](https://static.crates.io/crates/klenwriter-editor-bridge/klenwriter-editor-bridge-1.2.0.crate) | 1.2.0 | Typed session bridge |
| [`klenwriter-editor-wasm`](https://static.crates.io/crates/klenwriter-editor-wasm/klenwriter-editor-wasm-1.2.0.crate) | 1.2.0 | WASM entry point |
| [`klenwriter-editor-kwdj`](https://static.crates.io/crates/klenwriter-editor-kwdj/klenwriter-editor-kwdj-1.2.0.crate) | 1.2.0 | KWDJ profile and codec |
| [`klenwriter-editor-kwdj-sdk`](https://static.crates.io/crates/klenwriter-editor-kwdj-sdk/klenwriter-editor-kwdj-sdk-1.2.0.crate) | 1.2.0 | KWDJ adapter for the SDK |
| [`klenwriter-editor-notes`](https://static.crates.io/crates/klenwriter-editor-notes/klenwriter-editor-notes-1.2.0.crate) | 1.2.0 | Notes profile and codec |
| [`klenwriter-editor-notes-sdk`](https://static.crates.io/crates/klenwriter-editor-notes-sdk/klenwriter-editor-notes-sdk-1.2.0.crate) | 1.2.0 | Notes adapter for the SDK |

## Extensions and profiles

KWDJ and Generic Notes are independent profiles. Supply a JSON descriptor to extend Notes without rebuilding WASM, or compile a profile with the public Rust crates.

The [extension tutorial](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/docs/extension-tutorial.md) adds a callout and a highlight, saves canonical JSON and reopens the note in a fresh session.

## Usage preview

### Install with npm

For a plain JavaScript app with the KWDJ profile, install the editor and profile packages from npm.

```sh
npm install @klenwriter/editor@1.2.0 @klenwriter/editor-kwdj@1.2.0
```

For the complete example, follow the [vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/docs/quickstart-vanilla.md). It uses the verified archives from the [1.2.0 bundle](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.2.0), including prebuilt WASM. No Rust toolchain is needed. After verifying the archives and preparing the example directory, run `npm install --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org` there.

### Save a document

Mount the editor and wait for it to be ready. This excerpt from the [example app](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/examples/vanilla-quickstart/app.mjs) exports the current document for saving.

```js
async function snapshot() {
  const result = await exportDocument(editor);
  if (result.status !== 'exported') throw new Error(JSON.stringify(result));
  canonical.textContent = result.canonicalJson;
  return result.canonicalJson;
}
```

The [standalone playground](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/examples/vanilla-alpha/README.md) is a historical example you run locally. For other integrations, see the [Angular quickstart](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/docs/quickstart-angular.md) or [native Rust quickstart](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/docs/quickstart-rust.md).

## Build from source

From the [v1.2.0 source tree](https://github.com/artemklen/klenwriter-editor/tree/v1.2.0), use Node.js 24.22.0, npm 11.14.0 and rustup with Rust 1.97.1. Follow the [build instructions](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/CONTRIBUTING.md) for platform prerequisites.

```sh
npm ci --ignore-scripts
cargo install wasm-bindgen-cli --version 0.2.129 --locked --root .tools
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium firefox webkit
npm run check
npm test
```

## Browser and input support matrix

The [v1 compatibility matrix](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/docs/support.md) covers desktop editing. Supported targets include Russian and English input, ordinary dead keys, keyboard navigation and focus.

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

The [mounted test corpus](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/docs/mounted-corpus.md) exercises the DOM adapter and packaged WASM with document edits, undo history, reopening and expected rejections. The suite runs in Chromium, WebKit and Firefox.

Automated WebKit runs do not establish Safari support on their own. Inserting Unicode text does not test an operating system’s input method. See the [accessibility guide](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/docs/accessibility.md) for the scope of keyboard and screen reader testing.

## License, contributing, security and links

Choose [MIT](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/LICENSE-MIT) or [Apache-2.0](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/LICENSE-APACHE) for the original code and documentation. The [code of conduct](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/CODE_OF_CONDUCT.md) has its own license.

Read the [contribution guide](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/CONTRIBUTING.md) to submit a patch or report a bug. For a suspected vulnerability, sign in to GitHub and [report it privately through GitHub Security Advisories](https://github.com/artemklen/klenwriter-editor/security/advisories/new).

[Source repository](https://github.com/artemklen/klenwriter-editor) [Package map](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/package-map.json) [Security policy](https://github.com/artemklen/klenwriter-editor/blob/75df8e6af0700098fa37610cafd9045927861f9c/SECURITY.md) [Page in Markdown](content.md)

### Sources

The [1.2.0 release](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.2.0) records publication and archive checksums. File references below use the first eight characters of the verified commit.

| Topic | Source lines at commit |
| --- | --- |
| Editor and integrations | `README.md:3-11@75df8e6a` · `docs/roadmap.md:5-10@75df8e6a` · `docs/ui.md:3-6@75df8e6a` |
| Release and upgrade | `README.md:24-28@75df8e6a` · `CHANGELOG.md:3-11@75df8e6a` |
| Roadmap and collaboration | `docs/roadmap.md:24-29@75df8e6a` · `docs/support.md:59-65@75df8e6a` |
| Mobile, CJK and screen readers | `docs/support.md:18-25@75df8e6a` |
| Storage, media and identity | `docs/support.md:52-57@75df8e6a` |
| Browser tiers and input | `docs/support.md:11-18@75df8e6a` |
| Rust and browser layers | `docs/dom.md:3-9@75df8e6a` · `README.md:30-39@75df8e6a` |
| Crates and versions | `package-map.json:3-15@75df8e6a` · `package-map.json:23-83@75df8e6a` |
| Web packages and versions | `package-map.json:8@75df8e6a` · `package-map.json:84-126@75df8e6a` |
| Profiles and extensions | `docs/extensions.md:3-7@75df8e6a` · `docs/extensions.md:14-21@75df8e6a` · `docs/extension-tutorial.md:3@75df8e6a` |
| Install and quickstarts | `README.md:45-51@75df8e6a` · `docs/quickstart-vanilla.md:3-41@75df8e6a` · `examples/vanilla-quickstart/package.json:8-15@75df8e6a` |
| Vanilla example | `docs/quickstart-vanilla.md:44-52@75df8e6a` · `examples/vanilla-quickstart/app.mjs:45-50@75df8e6a` |
| Local playground | `docs/support.md:3-8@75df8e6a` · `docs/support.md:45-50@75df8e6a` |
| Toolchain and checks | `README.md:63-73@75df8e6a` · `CONTRIBUTING.md:80-98@75df8e6a` |
| Test scope and limitations | `docs/mounted-corpus.md:3-10@75df8e6a` · `docs/mounted-corpus.md:24-31@75df8e6a` · `README.md:106-108@75df8e6a` |
| Licensing and reporting | `README.md:13-17@75df8e6a` · `README.md:53-61@75df8e6a` · `SECURITY.md:3-9@75df8e6a` |
