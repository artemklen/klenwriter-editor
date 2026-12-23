[KlenWriter Editor](#top)

[Packages](#packages) [Browser support](#support) [Documentation](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/README.md) [GitHub](https://github.com/artemklen/klenwriter-editor)

[1.5.0 released](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.5.0) · MIT + NO CLAUDE

# A block editor for the web.

KlenWriter Editor runs a Rust editing engine in the browser through WebAssembly. Build with plain JavaScript or Angular and keep control of how your app saves documents.

[Install with npm](#install) [Vanilla quickstart](#vanilla-quickstart)

Facts verified at `f25db263ef254e524aae05aa1eae7c7a0a4c48aa`

## Status and roadmap

Version 1.5.0 is published on npm and crates.io. Upgrade the web packages, Rust crates and WASM together. Existing documents need no migration.

[Find](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/find.en.md) now follows a match even in a paragraph that fills several screens. It finds words split by Shift+Enter within a block and handles final Greek sigma in case-insensitive searches. A host can keep matches clear of a sticky chapter header.

Preview [Replace all](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/replace.en.md) to see which matches will change, stay the same or be skipped. One command can change up to 256 text nodes. For example, 1,500 matches in one node fit. If the preview counts 257 nodes to change, narrow the search or replace individual matches. Single Replace skips a protected reference and moves to the next match.

Let authors [return to their writing position](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/selection.md) when they reopen the same saved chapter revision. Copying and pasting a nonbreaking space preserves it even when the clipboard includes HTML. See [paste recovery](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/clipboard.md#recovering-a-refused-paste-in-a-host) for the case where the author switches chapters.

With the KWDJ DOM adapter, [insert a table](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/command-parity.md#creating-a-table) or [turn a paragraph into verse](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/command-parity.md#converting-paragraphs-and-verse) in a poetry document. The mounted editor refuses conversions that would lose indentation or internal line breaks. Use the KWDJ 1.1.0 renderer and registry for [table captions](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/command-parity.md#table-caption-editing).

Hosts can localize [spoiler and disclosure labels](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/command-parity.md#spoiler-and-disclosure-parity). See the [recovery guide](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/failure-states.md) for handling editor errors.

Authors can track [word and character counts](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/text-stats.en.md), set a [word goal](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/word-goal.en.md) and navigate the [chapter outline](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/chapter-outline.en.md). [Focus mode](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/focus-mode.en.md) dims surrounding text. [Typewriter mode](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/typewriter-mode.en.md) keeps the current line near the center.

Desktop Firefox and Chrome on Linux remain experimental. Mobile authoring and collaborative editing are deferred.

[Release notes](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.5.0) [Roadmap](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/roadmap.md)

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

Download the 7 npm packages and 11 Rust crates individually from their registries. Each package name links to its release archive. Check the [registry checksums](https://github.com/artemklen/klenwriter-editor/releases/download/v1.5.0/registry-readback.json) before use.

The [release bundle](https://github.com/artemklen/klenwriter-editor/releases/download/v1.5.0/klenwriter-editor-1.5.0-f25db263ef25.tar.gz) includes all 18 archives, standalone WASM, profiles and notices. Check the [manifest](https://github.com/artemklen/klenwriter-editor/releases/download/v1.5.0/release-manifest.json) and the [SHA-256 checksums](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.5.0) before installation.

### npm

| Package archive | Version | Purpose |
| --- | --- | --- |
| [`@klenwriter/editor`](https://registry.npmjs.org/@klenwriter/editor/-/editor-1.5.0.tgz) | 1.5.0 | Plain JavaScript binding |
| [`@klenwriter/editor-angular`](https://registry.npmjs.org/@klenwriter/editor-angular/-/editor-angular-1.5.0.tgz) | 1.5.0 | Angular binding |
| [`@klenwriter/editor-dom`](https://registry.npmjs.org/@klenwriter/editor-dom/-/editor-dom-1.5.0.tgz) | 1.5.0 | Rendering and browser input |
| [`@klenwriter/editor-ui`](https://registry.npmjs.org/@klenwriter/editor-ui/-/editor-ui-1.5.0.tgz) | 1.5.0 | Writing tools, toolbar, block controls and dialogs |
| [`@klenwriter/editor-sdk`](https://registry.npmjs.org/@klenwriter/editor-sdk/-/editor-sdk-1.5.0.tgz) | 1.5.0 | Session lifecycle |
| [`@klenwriter/editor-wasm`](https://registry.npmjs.org/@klenwriter/editor-wasm/-/editor-wasm-1.5.0.tgz) | 1.5.0 | Prebuilt WebAssembly and JavaScript glue |
| [`@klenwriter/editor-kwdj`](https://registry.npmjs.org/@klenwriter/editor-kwdj/-/editor-kwdj-1.5.0.tgz) | 1.5.0 | KWDJ profile |

### crates.io

| Crate archive | Version | Purpose |
| --- | --- | --- |
| [`klenwriter-editor-core`](https://static.crates.io/crates/klenwriter-editor-core/klenwriter-editor-core-1.5.0.crate) | 1.5.0 | Document primitives |
| [`klenwriter-editor-engine`](https://static.crates.io/crates/klenwriter-editor-engine/klenwriter-editor-engine-1.5.0.crate) | 1.5.0 | Sessions and transactions |
| [`klenwriter-editor-registry`](https://static.crates.io/crates/klenwriter-editor-registry/klenwriter-editor-registry-1.5.0.crate) | 1.5.0 | Extension registry and schema compiler |
| [`klenwriter-editor-extensions`](https://static.crates.io/crates/klenwriter-editor-extensions/klenwriter-editor-extensions-1.5.0.crate) | 1.5.0 | Runtime command recipes |
| [`klenwriter-editor-protocol`](https://static.crates.io/crates/klenwriter-editor-protocol/klenwriter-editor-protocol-1.5.0.crate) | 1.5.0 | Shared bridge protocol |
| [`klenwriter-editor-bridge`](https://static.crates.io/crates/klenwriter-editor-bridge/klenwriter-editor-bridge-1.5.0.crate) | 1.5.0 | Typed session bridge |
| [`klenwriter-editor-wasm`](https://static.crates.io/crates/klenwriter-editor-wasm/klenwriter-editor-wasm-1.5.0.crate) | 1.5.0 | WASM entry point |
| [`klenwriter-editor-kwdj`](https://static.crates.io/crates/klenwriter-editor-kwdj/klenwriter-editor-kwdj-1.5.0.crate) | 1.5.0 | KWDJ profile and codec |
| [`klenwriter-editor-kwdj-sdk`](https://static.crates.io/crates/klenwriter-editor-kwdj-sdk/klenwriter-editor-kwdj-sdk-1.5.0.crate) | 1.5.0 | KWDJ adapter for the SDK |
| [`klenwriter-editor-notes`](https://static.crates.io/crates/klenwriter-editor-notes/klenwriter-editor-notes-1.5.0.crate) | 1.5.0 | Notes profile and codec |
| [`klenwriter-editor-notes-sdk`](https://static.crates.io/crates/klenwriter-editor-notes-sdk/klenwriter-editor-notes-sdk-1.5.0.crate) | 1.5.0 | Notes adapter for the SDK |

## Extensions and profiles

KWDJ and Generic Notes are independent profiles. Supply a JSON descriptor to extend Notes without rebuilding WASM, or compile a profile with the public Rust crates.

The [extension tutorial](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/extension-tutorial.md) adds a callout and a highlight, saves canonical JSON and reopens the note in a fresh session.

## Usage preview

### Install with npm

Start with Vanilla for simple paragraphs. For verse or tables, use the DOM adapter or Angular. See the [package guide](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/workspace.md) to choose a KWDJ profile. Install Vanilla and the KWDJ package with npm.

```sh
npm install @klenwriter/editor@1.5.0 @klenwriter/editor-kwdj@1.5.0
```

The [Vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/quickstart-vanilla.md) and [Angular example with a toolbar](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/quickstart-angular.md) each use six matching packages, including prebuilt WASM. Angular requires exactly `22.3.0`. The [Vite example](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/examples/vite-quickstart/README.md) serves the editor at the site root or under a path such as `/cms/`.

Some guides in the tag still show the previous release. Use the [example files from v1.5.0](https://github.com/artemklen/klenwriter-editor/tree/v1.5.0/examples) and set every KlenWriter package to `1.5.0`. In the download commands, use commit `f25db263ef254e524aae05aa1eae7c7a0a4c48aa` for the source files. For archive installation, use the 1.5.0 bundle filename and both SHA-256 values in the [release notes](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.5.0).

### Vanilla quickstart

Run this in Bash with curl, Node.js 24.22.0 and npm 11.14.0. It creates a new directory and downloads the five example files from the release commit.

```bash
mkdir vanilla-quickstart && cd vanilla-quickstart || exit 1
base=https://raw.githubusercontent.com/artemklen/klenwriter-editor/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/examples/vanilla-quickstart
for file in package.json index.html app.mjs serve.mjs hills.png; do
  curl -fsSL "$base/$file" -o "$file" || exit 1
done
npm install --ignore-scripts --save-exact @klenwriter/editor{,-dom,-kwdj,-sdk,-ui,-wasm}@1.5.0 || exit 1
cp node_modules/@klenwriter/editor-kwdj/dist/registry.json kwdj-registry.json || exit 1
npm start
```

Open `http://127.0.0.1:4173/` and wait for “Editor ready”. Edit a paragraph and click Save. Refresh the page and click Reopen saved to check your edit.

### Save a document

Mount the editor and wait for it to be ready. This excerpt from the [example app](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/examples/vanilla-quickstart/app.mjs) exports the current document for saving.

```js
async function snapshot() {
  const result = await exportDocument(editor);
  if (result.status !== 'exported') throw new Error(JSON.stringify(result));
  canonical.textContent = result.canonicalJson;
  return result.canonicalJson;
}
```

The [standalone playground](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/examples/vanilla-alpha/README.md) is a historical example you run locally. For other integrations, see the [Angular quickstart](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/quickstart-angular.md) or [native Rust quickstart](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/quickstart-rust.md).

## Build from source

From the [v1.5.0 source tree](https://github.com/artemklen/klenwriter-editor/tree/v1.5.0), use Node.js 24.22.0, npm 11.14.0 and rustup with Rust 1.97.1. Follow the [build instructions](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/CONTRIBUTING.md) for platform prerequisites.

```sh
npm ci --ignore-scripts
cargo install wasm-bindgen-cli --version 0.2.129 --locked --root .tools
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium firefox webkit
npm run check
npm test
```

## Browser and input support matrix

The [v1 compatibility matrix](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/support.md) covers desktop editing. Supported targets include Russian and English input, ordinary dead keys, keyboard navigation and focus.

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

The [mounted test corpus](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/mounted-corpus.md) exercises the DOM adapter and packaged WASM with document edits, undo history, reopening and expected rejections. The suite runs in Chromium, WebKit and Firefox.

Automated WebKit runs do not establish Safari support on their own. Inserting Unicode text does not test an operating system’s input method. See the [accessibility guide](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/docs/accessibility.md) for the scope of keyboard and screen reader testing.

## License, contributing, security and links

Version 1.5.0 uses the source-available [MIT + NO CLAUDE License (MITNC-1.0)](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/LICENSE) for original code and documentation. Read [Section 2](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/LICENSE#L23-L79) and [NOTICE](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/NOTICE) before use or redistribution. Releases through 1.4.0 retain MIT OR Apache-2.0 for original work. Third-party components and the [code of conduct](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/CODE_OF_CONDUCT.md) retain their own terms.

Read the [contribution guide](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/CONTRIBUTING.md) to submit a patch or report a bug. For a suspected vulnerability, sign in to GitHub and [report it privately through GitHub Security Advisories](https://github.com/artemklen/klenwriter-editor/security/advisories/new).

[Source repository](https://github.com/artemklen/klenwriter-editor) [Package map](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/package-map.json) [Security policy](https://github.com/artemklen/klenwriter-editor/blob/f25db263ef254e524aae05aa1eae7c7a0a4c48aa/SECURITY.md) [Page in Markdown](content.md)

### Sources

The [1.5.0 release](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.5.0) records publication and archive checksums. File references below use the first eight characters of the verified commit.

| Topic | Source lines at commit |
| --- | --- |
| Editor and integrations | `README.md:3-11@f25db263` · `docs/ui.md:3-7@f25db263` · `docs/workspace.md:3-16@f25db263` |
| Release and upgrade | `CHANGELOG.md:3-39@f25db263` |
| Find in a chapter | `docs/find.en.md:20-41@f25db263` · `docs/find.en.md:43-65@f25db263` |
| Replace and protected references | `docs/replace.en.md:9-37@f25db263` · `tests/ui-find-browser.spec.js:2105-2142@f25db263` |
| Limit of 256 text nodes | `docs/replace.en.md:23-37@f25db263` · `tests/ui-find-browser.spec.js:1959-1990@f25db263` |
| Writing position | `docs/selection.md:73-112@f25db263` · `docs/selection.md:114-129@f25db263` |
| Clipboard recovery | `docs/clipboard.md:37-41@f25db263` · `docs/clipboard.md:146-159@f25db263` |
| Tables and captions | `docs/command-parity.md:138-166@f25db263` · `docs/command-parity.md:170-182@f25db263` |
| Verse commands and layout | `docs/command-parity.md:212-229@f25db263` · `docs/command-parity.md:231-259@f25db263` · `docs/support.md:41-55@f25db263` |
| Spoilers and disclosures | `docs/command-parity.md:95-108@f25db263` |
| DOM error handling | `docs/failure-states.md:3-15@f25db263` |
| Optional writing tools | `README.md:83-87@f25db263` |
| Roadmap and collaboration | `docs/roadmap.md:35-41@f25db263` · `docs/support.md:93-98@f25db263` |
| Browser tiers, input and screen readers | `docs/support.md:21-39@f25db263` · `docs/accessibility.md:13-15@f25db263` |
| Storage, media and identity | `docs/support.md:86-91@f25db263` |
| Rust and browser layers | `docs/dom.md:3-9@f25db263` · `README.md:68-77@f25db263` |
| Crates and versions | `package-map.json:7-19@f25db263` · `package-map.json:23-83@f25db263` |
| Web packages and versions | `package-map.json:8@f25db263` · `package-map.json:84-126@f25db263` · `packages/ui/package.json:5@f25db263` |
| Profiles and extensions | `docs/extensions.md:3-11@f25db263` · `docs/extensions.md:15-22@f25db263` · `docs/extension-tutorial.md:39-46@f25db263` |
| Install and quickstarts | `README.md:89-95@f25db263` · `docs/quickstart-vanilla.md:3-33@f25db263` · `docs/quickstart-angular.md:3-25@f25db263` · `docs/quickstart-angular.md:43-58@f25db263` · `docs/quickstart-rust.md:5-18@f25db263` |
| Vite development and production | `examples/vite-quickstart/README.md:28-61@f25db263` |
| Vanilla example | `examples/vanilla-quickstart/app.mjs:2-6@f25db263` · `examples/vanilla-quickstart/app.mjs:45-50@f25db263` |
| Local playground | `docs/support.md:73-84@f25db263` · `examples/vanilla-alpha/README.md:3-7@f25db263` |
| Toolchain and checks | `README.md:109-117@f25db263` · `CONTRIBUTING.md:85-95@f25db263` |
| Test scope and limitations | `docs/mounted-corpus.md:3-10@f25db263` · `docs/mounted-corpus.md:24-32@f25db263` · `README.md:150-152@f25db263` · `docs/accessibility.md:13-15@f25db263` |
| Licensing and reporting | `README.md:30-40@f25db263` · `LICENSE:23-79@f25db263` · `NOTICE:4-29@f25db263` · `README.md:97-102@f25db263` · `CONTRIBUTING.md:3-18@f25db263` · `SECURITY.md:3-9@f25db263` |
