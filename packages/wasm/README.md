# KlenWriter Editor · WebAssembly runtime

Load the prebuilt Rust editor engine from Node.js or the browser.
The package includes the WASM binary, JavaScript bindings, SDK types and
the matching build identity.

## Install

```sh
npm install --save-exact @klenwriter/editor-wasm
```

Keep all `@klenwriter/editor` packages and the WASM binary on the same release.

In a Node.js ES module, pass the bytes of the packaged artifact.

```js
import { readFile } from 'node:fs/promises';
import { loadSdkV2 } from '@klenwriter/editor-wasm';

const file = new URL(import.meta.resolve('@klenwriter/editor-wasm/artifact.wasm'));
const sdk = await loadSdkV2({ wasm: await readFile(file) });
```

In the browser, serve `editor_wasm.js`, `editor_wasm_bg.wasm` and the
`snippets` directory alongside the bundled loader. The
[Vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md) includes a local server
that copies these assets. See [distribution identity](https://github.com/artemklen/klenwriter-editor/blob/main/docs/identity.md)
for the relationship between release versions and SDK builds.

## License

The current source uses [MIT + NO CLAUDE (MITNC-1.0)](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE).
Section 2 excludes Anthropic and other defined parties. Keep the notices and
exclusion when redistributing the work. The npm manifest declares
`SEE LICENSE IN LICENSE`. Read the included `LICENSE` and `NOTICE` for details.

Published versions through 1.4.0 retain `MIT OR Apache-2.0` for the project's
original work.
