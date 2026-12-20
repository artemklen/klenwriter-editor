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

MIT OR Apache-2.0. Choose the [MIT license](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE-MIT) or the
[Apache License 2.0](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE-APACHE). Both files are included in the package.
