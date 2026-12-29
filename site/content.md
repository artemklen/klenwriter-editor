[KlenWriter Editor](#a-block-editor-for-the-web)

[Packages](#packages) [Browser support](#browser-and-input-support-matrix) [Documentation](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/README.md) [GitHub](https://github.com/artemklen/klenwriter-editor)

[1.6.0 released](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.6.0) · MIT + NO CLAUDE

# A block editor for the web.

KlenWriter Editor runs a Rust editing engine in the browser through WebAssembly. Build with plain JavaScript or Angular and keep control of how your app saves documents.

[Install with npm](#install-with-npm) [Vanilla quickstart](#vanilla-quickstart)

Facts verified at `08d0fd5c3523ed1918683767d625b4a26deaa349`

## Status and roadmap

Version 1.6.0 is published on npm and crates.io. Upgrade the web packages, Rust crates and WASM together. [Refresh your lockfile](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/workspace.md#check-the-clipboard-parser-after-an-upgrade) for the updated clipboard parser and [review callbacks](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/versioning.md#testing-160) passed directly to `map` or `then`. Existing documents need no migration.

Select a character’s name and [link it to a record](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/command-parity.md#manual-references) without changing the author’s spelling. Your app provides the picker and verifies new references.

Add [alignment and first-line indentation](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/command-parity.md#paragraph-layout) to the toolbar. One command can change up to 256 paragraphs and headings. The [KWDJ UI profile](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/ui.md) also provides contextual table controls and [14 choices in the Add and slash menus](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/command-parity.md#sdk2-insertion-menu).

[Copy and paste](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/clipboard.md) preserves intentional blank paragraphs and spaces. Copying a single reply across paragraph boundaries no longer adds blank lines on each paste. Hosts can offer [plain text copy from a verse line](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/clipboard.md#copy-text-from-a-verse-line) with confirmation. Cut stays unchanged.

[Find](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/find.en.md) keeps the current match in view when you resize the window. In long chapters it can limit highlights to nearby blocks while still counting and navigating every match in the chapter.

Preview [Replace all](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/replace.en.md) to see which matches will change, stay the same or be skipped. One command can change up to 256 text nodes. For example, 1,500 matches in one node fit. If the preview counts 257 nodes to change, narrow the search or replace individual matches. Single Replace skips a protected reference and moves to the next match.

Authors can track [word and character counts](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/text-stats.en.md), set a [word goal](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/word-goal.en.md) and navigate the [chapter outline](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/chapter-outline.en.md). [Focus mode](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/focus-mode.en.md) dims surrounding text. [Typewriter mode](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/typewriter-mode.en.md) keeps the current line near the center.

Desktop Firefox and Chrome on Linux remain experimental. Mobile authoring and collaborative editing are deferred.

[Release notes](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.6.0) [Roadmap](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/roadmap.md)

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

Download the 7 npm packages and 11 Rust crates individually from their registries. Each package name links to its release archive. Check the [registry checksums](https://github.com/artemklen/klenwriter-editor/releases/download/v1.6.0/registry-readback.json) before use.

The [release bundle](https://github.com/artemklen/klenwriter-editor/releases/download/v1.6.0/klenwriter-editor-1.6.0-08d0fd5c3523.tar.gz) includes all 18 archives, standalone WASM, profiles and notices. Check the [manifest](https://github.com/artemklen/klenwriter-editor/releases/download/v1.6.0/release-manifest.json) and the [SHA-256 checksums](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.6.0) before installation.

### npm

| Package archive | Version | Purpose |
| --- | --- | --- |
| [`@klenwriter/editor`](https://registry.npmjs.org/@klenwriter/editor/-/editor-1.6.0.tgz) | 1.6.0 | Plain JavaScript binding |
| [`@klenwriter/editor-angular`](https://registry.npmjs.org/@klenwriter/editor-angular/-/editor-angular-1.6.0.tgz) | 1.6.0 | Angular binding |
| [`@klenwriter/editor-dom`](https://registry.npmjs.org/@klenwriter/editor-dom/-/editor-dom-1.6.0.tgz) | 1.6.0 | Rendering and browser input |
| [`@klenwriter/editor-ui`](https://registry.npmjs.org/@klenwriter/editor-ui/-/editor-ui-1.6.0.tgz) | 1.6.0 | Writing tools, toolbar, block controls and dialogs |
| [`@klenwriter/editor-sdk`](https://registry.npmjs.org/@klenwriter/editor-sdk/-/editor-sdk-1.6.0.tgz) | 1.6.0 | Session lifecycle |
| [`@klenwriter/editor-wasm`](https://registry.npmjs.org/@klenwriter/editor-wasm/-/editor-wasm-1.6.0.tgz) | 1.6.0 | Prebuilt WebAssembly and JavaScript glue |
| [`@klenwriter/editor-kwdj`](https://registry.npmjs.org/@klenwriter/editor-kwdj/-/editor-kwdj-1.6.0.tgz) | 1.6.0 | KWDJ profile |

### crates.io

| Crate archive | Version | Purpose |
| --- | --- | --- |
| [`klenwriter-editor-core`](https://static.crates.io/crates/klenwriter-editor-core/klenwriter-editor-core-1.6.0.crate) | 1.6.0 | Document primitives |
| [`klenwriter-editor-engine`](https://static.crates.io/crates/klenwriter-editor-engine/klenwriter-editor-engine-1.6.0.crate) | 1.6.0 | Sessions and transactions |
| [`klenwriter-editor-registry`](https://static.crates.io/crates/klenwriter-editor-registry/klenwriter-editor-registry-1.6.0.crate) | 1.6.0 | Extension registry and schema compiler |
| [`klenwriter-editor-extensions`](https://static.crates.io/crates/klenwriter-editor-extensions/klenwriter-editor-extensions-1.6.0.crate) | 1.6.0 | Runtime command recipes |
| [`klenwriter-editor-protocol`](https://static.crates.io/crates/klenwriter-editor-protocol/klenwriter-editor-protocol-1.6.0.crate) | 1.6.0 | Shared bridge protocol |
| [`klenwriter-editor-bridge`](https://static.crates.io/crates/klenwriter-editor-bridge/klenwriter-editor-bridge-1.6.0.crate) | 1.6.0 | Typed session bridge |
| [`klenwriter-editor-wasm`](https://static.crates.io/crates/klenwriter-editor-wasm/klenwriter-editor-wasm-1.6.0.crate) | 1.6.0 | WASM entry point |
| [`klenwriter-editor-kwdj`](https://static.crates.io/crates/klenwriter-editor-kwdj/klenwriter-editor-kwdj-1.6.0.crate) | 1.6.0 | KWDJ profile and codec |
| [`klenwriter-editor-kwdj-sdk`](https://static.crates.io/crates/klenwriter-editor-kwdj-sdk/klenwriter-editor-kwdj-sdk-1.6.0.crate) | 1.6.0 | KWDJ adapter for the SDK |
| [`klenwriter-editor-notes`](https://static.crates.io/crates/klenwriter-editor-notes/klenwriter-editor-notes-1.6.0.crate) | 1.6.0 | Notes profile and codec |
| [`klenwriter-editor-notes-sdk`](https://static.crates.io/crates/klenwriter-editor-notes-sdk/klenwriter-editor-notes-sdk-1.6.0.crate) | 1.6.0 | Notes adapter for the SDK |

## Extensions and profiles

KWDJ and Generic Notes are independent profiles. Supply a JSON descriptor to extend Notes without rebuilding WASM, or compile a profile with the public Rust crates.

The [extension tutorial](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/extension-tutorial.md) adds a callout and a highlight, saves canonical JSON and reopens the note in a fresh session.

## Usage preview

### Install with npm

Use Vanilla’s `mountKwdj` for chapters with prose, verse and tables. The original `mount` accepts a smaller set of blocks. See the [package guide](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/workspace.md) to choose a profile. For [table captions](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/command-parity.md#table-caption-editing), use the KWDJ 1.1.0 renderer and registry.

```sh
npm install @klenwriter/editor@1.6.0 @klenwriter/editor-kwdj@1.6.0
```

The [Vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/quickstart-vanilla.md) and [Angular example with a toolbar](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/quickstart-angular.md) each use six matching packages, including prebuilt WASM. The Angular directive can manage the toolbar lifecycle. The adapter requires exactly `@angular/core@22.3.0`. The [Vite example](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/examples/vite-quickstart/README.md) serves the editor at the site root or under a path such as `/cms/`.

Some guides in the tag still show the previous release. Use the [example files from v1.6.0](https://github.com/artemklen/klenwriter-editor/tree/v1.6.0/examples) and set every KlenWriter package to `1.6.0`. In the download commands, use commit `08d0fd5c3523ed1918683767d625b4a26deaa349` for the source files. For archive installation, use the 1.6.0 bundle filename and both SHA-256 values in the [release notes](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.6.0).

### Vanilla quickstart

Run this in Bash with curl, Node.js 24.22.0 and npm 11.14.0. It creates a new directory and downloads the five example files from the release commit.

```bash
mkdir vanilla-quickstart && cd vanilla-quickstart || exit 1
base=https://raw.githubusercontent.com/artemklen/klenwriter-editor/08d0fd5c3523ed1918683767d625b4a26deaa349/examples/vanilla-quickstart
for file in package.json index.html app.mjs serve.mjs hills.png; do
  curl -fsSL "$base/$file" -o "$file" || exit 1
done
npm install --ignore-scripts --save-exact @klenwriter/editor{,-dom,-kwdj,-sdk,-ui,-wasm}@1.6.0 || exit 1
cp node_modules/@klenwriter/editor-kwdj/dist/registry.json kwdj-registry.json || exit 1
npm start
```

Open `http://127.0.0.1:4173/` and wait for “Editor ready”. Choose Open chapter sample, edit a verse line and a table cell, then click Save. Refresh the page and click Reopen saved to check both edits.

### Save a document

Mount the editor and wait for it to be ready. This excerpt from the [example app](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/examples/vanilla-quickstart/app.mjs) exports the current document for saving.

```js
async function snapshot() {
  const result = await exportDocument(editor);
  if (result.status !== 'exported') throw new Error(JSON.stringify(result));
  canonical.textContent = result.canonicalJson;
  return result.canonicalJson;
}
```

The [standalone playground](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/examples/vanilla-alpha/README.md) is a historical example you run locally. For other integrations, see the [Angular quickstart](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/quickstart-angular.md) or [native Rust quickstart](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/quickstart-rust.md).

## Build from source

From the [v1.6.0 source tree](https://github.com/artemklen/klenwriter-editor/tree/v1.6.0), use Node.js 24.22.0, npm 11.14.0 and rustup with Rust 1.97.1. Follow the [build instructions](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/CONTRIBUTING.md) for platform prerequisites.

```sh
npm ci --ignore-scripts
cargo install wasm-bindgen-cli --version 0.2.129 --locked --root .tools
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium firefox webkit
npm run check
npm test
```

## Browser and input support matrix

The [v1 compatibility matrix](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/support.md) covers desktop editing. Supported targets include Russian and English input, ordinary dead keys, keyboard navigation and focus.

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

The [mounted test corpus](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/mounted-corpus.md) exercises the DOM adapter and packaged WASM with document edits, undo history, reopening and expected rejections. The suite runs in Chromium, WebKit and Firefox.

Automated WebKit runs do not establish Safari support on their own. Inserting Unicode text does not test an operating system’s input method. See the [accessibility guide](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/docs/accessibility.md) for the scope of keyboard and screen reader testing.

## License, contributing, security and links

Version 1.6.0 uses the source-available [MIT + NO CLAUDE License (MITNC-1.0)](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/LICENSE) for original code and documentation. Read [Section 2](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/LICENSE#L23-L79) and [NOTICE](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/NOTICE) before use or redistribution. Releases through 1.4.0 retain MIT OR Apache-2.0 for original work. Third-party components and the [code of conduct](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/CODE_OF_CONDUCT.md) retain their own terms.

Read the [contribution guide](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/CONTRIBUTING.md) to submit a patch or report a bug. For a suspected vulnerability, sign in to GitHub and [report it privately through GitHub Security Advisories](https://github.com/artemklen/klenwriter-editor/security/advisories/new).

[Source repository](https://github.com/artemklen/klenwriter-editor) [Package map](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/package-map.json) [Security policy](https://github.com/artemklen/klenwriter-editor/blob/08d0fd5c3523ed1918683767d625b4a26deaa349/SECURITY.md) [Page in Markdown](content.md)

### Sources

The [1.6.0 release](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.6.0) records publication and archive checksums. File references below use the first eight characters of the verified commit.

| Topic | Source lines at commit |
| --- | --- |
| Editor and integrations | `README.md:3-11@08d0fd5c` · `README.md:13-25@08d0fd5c` · `docs/workspace.md:3-38@08d0fd5c` |
| Release and upgrade | `CHANGELOG.md:3-41@08d0fd5c` · `docs/versioning.md:18-43@08d0fd5c` · `docs/workspace.md:125-151@08d0fd5c` |
| Find in a chapter | `docs/find.en.md:20-39@08d0fd5c` · `docs/find.en.md:65-73@08d0fd5c` |
| Replace and protected references | `docs/replace.en.md:9-37@08d0fd5c` · `tests/ui-find-browser.spec.js:2921-2958@08d0fd5c` |
| Limit of 256 text nodes | `docs/replace.en.md:23-37@08d0fd5c` · `tests/ui-find-browser.spec.js:2775-2806@08d0fd5c` |
| Clipboard | `docs/clipboard.md:37-46@08d0fd5c` · `docs/clipboard.md:73-83@08d0fd5c` · `docs/clipboard.md:110-117@08d0fd5c` · `docs/clipboard.md:136-148@08d0fd5c` · `docs/clipboard.md:237-248@08d0fd5c` · `docs/clipboard.md:269-286@08d0fd5c` · `docs/clipboard.md:376-389@08d0fd5c` |
| Manual references | `docs/command-parity.md:109-122@08d0fd5c` · `docs/command-parity.md:161-178@08d0fd5c` |
| Paragraph layout | `docs/command-parity.md:49-78@08d0fd5c` |
| Shared controls and insertion | `docs/ui.md:41-75@08d0fd5c` · `docs/command-parity.md:80-107@08d0fd5c` |
| Tables and captions | `docs/command-parity.md:270-301@08d0fd5c` · `docs/command-parity.md:303-315@08d0fd5c` · `docs/workspace.md:82-101@08d0fd5c` |
| Verse commands and layout | `docs/command-parity.md:345-362@08d0fd5c` · `docs/command-parity.md:364-394@08d0fd5c` · `docs/support.md:42-58@08d0fd5c` |
| Optional writing tools | `README.md:88-92@08d0fd5c` |
| Roadmap and collaboration | `docs/roadmap.md:34-42@08d0fd5c` · `docs/support.md:96-101@08d0fd5c` |
| Browser tiers, input and screen readers | `docs/support.md:22-40@08d0fd5c` · `docs/accessibility.md:13-15@08d0fd5c` |
| Storage, media and identity | `docs/support.md:89-94@08d0fd5c` |
| Rust and browser layers | `docs/dom.md:3-9@08d0fd5c` · `README.md:73-82@08d0fd5c` |
| Crates and versions | `package-map.json:7-19@08d0fd5c` · `package-map.json:23-83@08d0fd5c` · `docs/versioning.md:71-86@08d0fd5c` |
| Web packages and versions | `package-map.json:8@08d0fd5c` · `package-map.json:84-126@08d0fd5c` · `docs/workspace.md:107-117@08d0fd5c` · `packages/ui/package.json:3-5@08d0fd5c` |
| Profiles and extensions | `docs/extensions.md:3-11@08d0fd5c` · `docs/extensions.md:15-22@08d0fd5c` · `docs/extension-tutorial.md:39-46@08d0fd5c` |
| Install and quickstarts | `README.md:94-101@08d0fd5c` · `docs/quickstart-vanilla.md:3-23@08d0fd5c` · `docs/quickstart-vanilla.md:27-47@08d0fd5c` · `docs/quickstart-rust.md:11-29@08d0fd5c` |
| Angular | `docs/quickstart-angular.md:3-25@08d0fd5c` · `docs/quickstart-angular.md:43-58@08d0fd5c` · `docs/quickstart-angular.md:74-86@08d0fd5c` · `docs/quickstart-angular.md:130-154@08d0fd5c` · `packages/angular/package.json:29-31@08d0fd5c` |
| Vite development and production | `examples/vite-quickstart/README.md:14-45@08d0fd5c` · `examples/vite-quickstart/README.md:49-64@08d0fd5c` · `examples/vite-quickstart/package.json:10-20@08d0fd5c` |
| Vanilla example | `examples/vanilla-quickstart/app.mjs:2-6@08d0fd5c` · `examples/vanilla-quickstart/app.mjs:28-50@08d0fd5c` · `examples/vanilla-quickstart/app.mjs:66-82@08d0fd5c` · `examples/vanilla-quickstart/app.mjs:94-109@08d0fd5c` |
| Local playground | `docs/support.md:76-87@08d0fd5c` · `examples/vanilla-alpha/README.md:3-7@08d0fd5c` |
| Toolchain and checks | `README.md:113-123@08d0fd5c` · `CONTRIBUTING.md:85-100@08d0fd5c` |
| Test scope and limitations | `docs/mounted-corpus.md:3-10@08d0fd5c` · `docs/mounted-corpus.md:24-32@08d0fd5c` · `README.md:156-158@08d0fd5c` · `docs/accessibility.md:13-15@08d0fd5c` |
| Licensing and reporting | `README.md:31-42@08d0fd5c` · `LICENSE:23-79@08d0fd5c` · `NOTICE:4-29@08d0fd5c` · `README.md:103-108@08d0fd5c` · `CONTRIBUTING.md:3-19@08d0fd5c` · `SECURITY.md:3-9@08d0fd5c` |
