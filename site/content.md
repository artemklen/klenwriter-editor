[KlenWriter Editor](#top)

[Packages](#packages) [Browser support](#support) [Documentation](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/README.md) [GitHub](https://github.com/artemklen/klenwriter-editor)

[1.4.0 released](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.4.0) · MIT OR Apache-2.0

# A block editor for the web.

KlenWriter Editor runs a Rust editing engine in the browser through WebAssembly. Build with plain JavaScript or Angular and keep control of how your app saves documents.

[Install with npm](#install) [Vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/quickstart-vanilla.md)

Facts verified at `0e37dd8c585180fb7dc9c872d55ca597e14517cd`

## Status and roadmap

Version 1.4.0 is published on npm and crates.io. Upgrade the web packages, Rust crates and WASM together. Existing documents need no migration.

Shape a poem with [verse indentation](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/command-parity.md#poetry-admission-and-line-editing). Use the DOM editor with KWDJ renderers and the poetry profile. SDK2 lets you indent a line or selection by up to eight steps. One Undo restores the layout. Pasting multiple lines at the start of a line keeps their order and leading spaces.

The DOM editor shows [table captions](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/command-parity.md#table-caption-editing) above the rows. To edit a caption, use `set_table_caption` with the KWDJ 1.1.0 profile.

[Find](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/find.en.md) keeps focus after the last replacement. [Replace all](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/replace.en.md) counts only actual changes and skips protected references. One operation can change up to 256 text nodes. If the edit exceeds that limit, the document stays intact and the editor suggests narrowing the search or replacing individual matches.

Hosts that switch on `DomCode` should handle `dom.invalid_utf8` and `dom.replace_failed`. See [error handling and recovery](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/failure-states.md).

Authors can track [word and character counts](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/text-stats.en.md), set a [word goal](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/word-goal.en.md) and navigate the [chapter outline](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/chapter-outline.en.md). [Focus mode](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/focus-mode.en.md) dims surrounding text. [Typewriter mode](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/typewriter-mode.en.md) keeps the current line near the center.

Desktop Firefox and Chrome on Linux remain experimental. Mobile authoring and collaborative editing are deferred. The [verse layout tests](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/support.md#verse-layout-in-140) ran in Chromium, Firefox and WebKit. Installed Safari has yet to be retested for this change.

[Release notes](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.4.0) [Roadmap](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/roadmap.md)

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

Download the 7 npm packages and 11 Rust crates individually from their registries. Each package name links to its release archive. Check the [registry checksums](https://github.com/artemklen/klenwriter-editor/releases/download/v1.4.0/registry-readback.json) before use.

### npm

| Package archive | Version | Purpose |
| --- | --- | --- |
| [`@klenwriter/editor`](https://registry.npmjs.org/@klenwriter/editor/-/editor-1.4.0.tgz) | 1.4.0 | Plain JavaScript binding |
| [`@klenwriter/editor-angular`](https://registry.npmjs.org/@klenwriter/editor-angular/-/editor-angular-1.4.0.tgz) | 1.4.0 | Angular binding |
| [`@klenwriter/editor-dom`](https://registry.npmjs.org/@klenwriter/editor-dom/-/editor-dom-1.4.0.tgz) | 1.4.0 | Rendering and browser input |
| [`@klenwriter/editor-ui`](https://registry.npmjs.org/@klenwriter/editor-ui/-/editor-ui-1.4.0.tgz) | 1.4.0 | Writing tools, toolbar, block controls and dialogs |
| [`@klenwriter/editor-sdk`](https://registry.npmjs.org/@klenwriter/editor-sdk/-/editor-sdk-1.4.0.tgz) | 1.4.0 | Session lifecycle |
| [`@klenwriter/editor-wasm`](https://registry.npmjs.org/@klenwriter/editor-wasm/-/editor-wasm-1.4.0.tgz) | 1.4.0 | Prebuilt WebAssembly and JavaScript glue |
| [`@klenwriter/editor-kwdj`](https://registry.npmjs.org/@klenwriter/editor-kwdj/-/editor-kwdj-1.4.0.tgz) | 1.4.0 | KWDJ profile |

### crates.io

| Crate archive | Version | Purpose |
| --- | --- | --- |
| [`klenwriter-editor-core`](https://static.crates.io/crates/klenwriter-editor-core/klenwriter-editor-core-1.4.0.crate) | 1.4.0 | Document primitives |
| [`klenwriter-editor-engine`](https://static.crates.io/crates/klenwriter-editor-engine/klenwriter-editor-engine-1.4.0.crate) | 1.4.0 | Sessions and transactions |
| [`klenwriter-editor-registry`](https://static.crates.io/crates/klenwriter-editor-registry/klenwriter-editor-registry-1.4.0.crate) | 1.4.0 | Extension registry and schema compiler |
| [`klenwriter-editor-extensions`](https://static.crates.io/crates/klenwriter-editor-extensions/klenwriter-editor-extensions-1.4.0.crate) | 1.4.0 | Runtime command recipes |
| [`klenwriter-editor-protocol`](https://static.crates.io/crates/klenwriter-editor-protocol/klenwriter-editor-protocol-1.4.0.crate) | 1.4.0 | Shared bridge protocol |
| [`klenwriter-editor-bridge`](https://static.crates.io/crates/klenwriter-editor-bridge/klenwriter-editor-bridge-1.4.0.crate) | 1.4.0 | Typed session bridge |
| [`klenwriter-editor-wasm`](https://static.crates.io/crates/klenwriter-editor-wasm/klenwriter-editor-wasm-1.4.0.crate) | 1.4.0 | WASM entry point |
| [`klenwriter-editor-kwdj`](https://static.crates.io/crates/klenwriter-editor-kwdj/klenwriter-editor-kwdj-1.4.0.crate) | 1.4.0 | KWDJ profile and codec |
| [`klenwriter-editor-kwdj-sdk`](https://static.crates.io/crates/klenwriter-editor-kwdj-sdk/klenwriter-editor-kwdj-sdk-1.4.0.crate) | 1.4.0 | KWDJ adapter for the SDK |
| [`klenwriter-editor-notes`](https://static.crates.io/crates/klenwriter-editor-notes/klenwriter-editor-notes-1.4.0.crate) | 1.4.0 | Notes profile and codec |
| [`klenwriter-editor-notes-sdk`](https://static.crates.io/crates/klenwriter-editor-notes-sdk/klenwriter-editor-notes-sdk-1.4.0.crate) | 1.4.0 | Notes adapter for the SDK |

## Extensions and profiles

KWDJ and Generic Notes are independent profiles. Supply a JSON descriptor to extend Notes without rebuilding WASM, or compile a profile with the public Rust crates.

The [extension tutorial](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/extension-tutorial.md) adds a callout and a highlight, saves canonical JSON and reopens the note in a fresh session.

## Usage preview

### Install with npm

For a plain JavaScript app with the KWDJ profile, install the editor and profile packages from npm.

```sh
npm install @klenwriter/editor@1.4.0 @klenwriter/editor-kwdj@1.4.0
```

For the complete [Vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/quickstart-vanilla.md) or the [Angular example with a toolbar](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/quickstart-angular.md), use `@1.4.0` as the version suffix in the guide’s npm command. Each example installs six matching packages, including prebuilt WASM. No Rust toolchain is required.

### Save a document

Mount the editor and wait for it to be ready. This excerpt from the [example app](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/examples/vanilla-quickstart/app.mjs) exports the current document for saving.

```js
async function snapshot() {
  const result = await exportDocument(editor);
  if (result.status !== 'exported') throw new Error(JSON.stringify(result));
  canonical.textContent = result.canonicalJson;
  return result.canonicalJson;
}
```

The [standalone playground](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/examples/vanilla-alpha/README.md) is a historical example you run locally. For other integrations, see the [Angular quickstart](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/quickstart-angular.md) or [native Rust quickstart](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/quickstart-rust.md).

## Build from source

From the [v1.4.0 source tree](https://github.com/artemklen/klenwriter-editor/tree/v1.4.0), use Node.js 24.22.0, npm 11.14.0 and rustup with Rust 1.97.1. Follow the [build instructions](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/CONTRIBUTING.md) for platform prerequisites.

```sh
npm ci --ignore-scripts
cargo install wasm-bindgen-cli --version 0.2.129 --locked --root .tools
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium firefox webkit
npm run check
npm test
```

## Browser and input support matrix

The [v1 compatibility matrix](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/support.md) covers desktop editing. Supported targets include Russian and English input, ordinary dead keys, keyboard navigation and focus.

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

The [mounted test corpus](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/mounted-corpus.md) exercises the DOM adapter and packaged WASM with document edits, undo history, reopening and expected rejections. The suite runs in Chromium, WebKit and Firefox.

Automated WebKit runs do not establish Safari support on their own. Inserting Unicode text does not test an operating system’s input method. See the [accessibility guide](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/docs/accessibility.md) for the scope of keyboard and screen reader testing.

## License, contributing, security and links

Choose [MIT](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/LICENSE-MIT) or [Apache-2.0](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/LICENSE-APACHE) for the original code and documentation. The [code of conduct](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/CODE_OF_CONDUCT.md) has its own license.

Read the [contribution guide](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/CONTRIBUTING.md) to submit a patch or report a bug. For a suspected vulnerability, sign in to GitHub and [report it privately through GitHub Security Advisories](https://github.com/artemklen/klenwriter-editor/security/advisories/new).

[Source repository](https://github.com/artemklen/klenwriter-editor) [Package map](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/package-map.json) [Security policy](https://github.com/artemklen/klenwriter-editor/blob/0e37dd8c585180fb7dc9c872d55ca597e14517cd/SECURITY.md) [Page in Markdown](content.md)

### Sources

The [1.4.0 release](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.4.0) records publication and archive checksums. File references below use the first eight characters of the verified commit.

| Topic | Source lines at commit |
| --- | --- |
| Editor and integrations | `README.md:3-11@0e37dd8c` · `docs/ui.md:3-7@0e37dd8c` |
| Release and upgrade | `CHANGELOG.md:3-32@0e37dd8c` |
| Verse commands and layout | `docs/command-parity.md:159-187@0e37dd8c` · `docs/support.md:36-50@0e37dd8c` |
| Table captions | `docs/command-parity.md:117-119@0e37dd8c` · `docs/command-parity.md:136-140@0e37dd8c` |
| Find, replace and undo | `docs/find.en.md:3-14@0e37dd8c` · `docs/replace.en.md:5-23@0e37dd8c` · `CHANGELOG.md:11-16@0e37dd8c` |
| Limit of 256 text nodes | `docs/replace.en.md:23-27@0e37dd8c` · `tests/ui-find-browser.spec.js:1231-1260@0e37dd8c` |
| DOM error handling | `docs/failure-states.md:3-15@0e37dd8c` · `CHANGELOG.md:17-23@0e37dd8c` |
| Optional writing tools | `README.md:51-59@0e37dd8c` |
| Roadmap and collaboration | `docs/roadmap.md:30-38@0e37dd8c` · `docs/support.md:88-93@0e37dd8c` |
| Browser tiers, input and screen readers | `docs/support.md:18-30@0e37dd8c` · `docs/accessibility.md:13-15@0e37dd8c` |
| Storage, media and identity | `docs/support.md:81-86@0e37dd8c` |
| Rust and browser layers | `docs/dom.md:3-9@0e37dd8c` · `README.md:40-49@0e37dd8c` |
| Crates and versions | `package-map.json:7-19@0e37dd8c` · `package-map.json:23-83@0e37dd8c` |
| Web packages and versions | `package-map.json:8@0e37dd8c` · `package-map.json:84-126@0e37dd8c` · `packages/ui/package.json:5@0e37dd8c` |
| Profiles and extensions | `docs/extensions.md:3-11@0e37dd8c` · `docs/extensions.md:15-22@0e37dd8c` · `docs/extension-tutorial.md:6@0e37dd8c` |
| Install and quickstarts | `README.md:61-67@0e37dd8c` · `docs/quickstart-vanilla.md:3-32@0e37dd8c` · `docs/quickstart-angular.md:3-36@0e37dd8c` · `docs/quickstart-rust.md:6-17@0e37dd8c` |
| Vanilla example | `examples/vanilla-quickstart/app.mjs:2-6@0e37dd8c` · `examples/vanilla-quickstart/app.mjs:45-50@0e37dd8c` |
| Local playground | `docs/support.md:68-79@0e37dd8c` · `examples/vanilla-alpha/README.md:3-7@0e37dd8c` |
| Toolchain and checks | `README.md:81-89@0e37dd8c` · `CONTRIBUTING.md:80-95@0e37dd8c` |
| Test scope and limitations | `docs/mounted-corpus.md:3-10@0e37dd8c` · `docs/mounted-corpus.md:24-32@0e37dd8c` · `README.md:122-124@0e37dd8c` · `docs/accessibility.md:13-15@0e37dd8c` |
| Licensing and reporting | `README.md:13-17@0e37dd8c` · `README.md:69-74@0e37dd8c` · `CONTRIBUTING.md:3-18@0e37dd8c` · `SECURITY.md:3-9@0e37dd8c` |
