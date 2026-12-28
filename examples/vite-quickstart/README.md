# KlenWriter Editor with Vite

Build a plain JavaScript editor for a site served at `/` or a path such as
`/cms/`. This example uses Node.js 24.22.0, npm 11.14.0, Vite `8.3.8` and
the prebuilt editor packages. All six editor dependencies in the
[local manifest](package.json) are pinned to the `1.6.0` candidate.

To test a [local candidate](../../docs/release-candidate.md), run
`node scripts/test-vite.mjs --candidate /absolute/path/to/candidate` from
the repository root.

## Run the example

For the published `1.5.0` packages, copy `package.json`, `index.html`,
`app.mjs` and `vite.config.mjs` from the
[1.5.0 example directory](https://github.com/artemklen/klenwriter-editor/tree/v1.5.0/examples/vite-quickstart)
into an empty directory outside any workspace. Install the pinned
dependencies from npm and start Vite.

```sh
npm install --ignore-scripts || exit 1
npm run dev
```

Open the local URL Vite prints. When **Editor ready** appears, append
` Привет, мир!` to the paragraph and click **Save**. Expand **Canonical JSON**
and copy the result. Reload the same URL and click **Reopen saved**. The text
and canonical JSON should match your saved copy. This sample uses local storage
on the current origin, so repeat the save step when you change ports.

Stop the dev server and test the production build at `/` with the same steps.

```sh
npm run build
npm run preview
```

To serve the app under `/cms/`, use the same base in all three commands.
Stop the dev server before building. Deploy the contents of `dist/` at `/cms/`.

```sh
npm run dev -- --base /cms/
npm run build -- --base /cms/
npm run preview -- --base /cms/
```

## Check the runtime files

Vite follows the SDK's `new URL()` calls and emits two assets. The JavaScript
bindings (glue) import additional modules by relative path. The build hook in
[vite.config.mjs](vite.config.mjs) reads the entire `snippets/` tree beside the
original glue and emits it beside the bundled copy. It uses Vite's output path,
so the base and generated names can change.

| File in the default build | Purpose |
| --- | --- |
| `dist/assets/editor_wasm_bg-<hash>.wasm` | Editor engine |
| `dist/assets/editor_wasm-<hash>.js` | JavaScript bindings |
| `dist/assets/snippets/<generated-directory>/inline0.js` | Helper imported by the bindings |

If the page shows `sdk.load_failed`, check the browser's Network tab. A 404
for `/cms/assets/snippets/…/inline0.js` means the helper is missing even if the
two hashed files returned 200. Check the deployment base and copy the entire
build together. Keep all six editor dependencies on the same exact version.
If a file is missing from the installed package, reinstall that release and
rebuild. Mixing files from different releases can break initialization.

To see the failure locally, stop preview, move `dist/assets/snippets/` out of
`dist/`, and start preview again with the same base. Open a fresh browser tab
with caching disabled. Rebuild to restore the files.
