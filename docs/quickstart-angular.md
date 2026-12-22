# Angular zoneless quickstart

Run a standalone Angular editor with a **Bold** toolbar, local save and reopen.
Use Bash, curl, Node.js 24.22.0 and npm 11.14.0. You only need five example files.
Angular and Angular CLI `22.3.0`, TypeScript 6.0.2 and RxJS 7.8.2 come from npm.
The editor packages include prebuilt WASM. You can skip the repository checkout,
Rust toolchain and release bundle.

## Angular compatibility

The adapter declares an exact `@angular/core` peer. The library compiler, host
runtime and CLI example are tested together. The release builder checks the
exact peer against the package map and lockfile. A range would claim support
for combinations outside that test set.

| Angular core | Support | Verification |
| --- | --- | --- |
| 22.3.0 | Supported | Clean install, AOT build, editor mount and teardown, IME input, chapter switch, save and reopen |
| 22.0.8, 22.1.8, 22.2.3, 22.3.4 | Excluded by the peer | npm returns `ERESOLVE` before compilation. Runtime compatibility is unknown. |
| Other versions | Untested and outside the peer | No support claim |

Use the same Angular version across the application and keep all Editor
packages on one release. When upgrading an Angular host, check the adapter
peer first. If it differs, keep the tested combination until the adapter
supports the target version. Avoid forcing npm to ignore peer conflicts.

Maintainers can repeat the matrix from the repository root after
`npm run check`. Run `npm run test:angular` for directive teardown and native
session counts, then `node scripts/test-angular-peer.mjs` for the clean
installation probes and AOT quickstart. The second command also accepts
the path to an extracted candidate's `npm/` directory. The input check uses
Chromium's DevTools composition events. Physical input methods need a
separate device check. Retest these scenarios and the host before changing
the peer, compiler pins, example or release checks.

## Test a local build

The example in this checkout uses `1.5.0` archives. Follow the
[candidate installation check](release-candidate.md#install-and-exercise-the-candidate)
to test a local build. The npm and download instructions below use the
published release and its matching example files.

## Start with npm

Run this block from a directory where you can create a new folder. It installs
the published `1.4.0` packages together. The explicit package arguments replace
the example's local archive paths in `package.json`.
To use the release archive instead, follow the [bundle instructions](#install-in-a-clean-directory).

```bash
mkdir angular-quickstart && cd angular-quickstart || exit 1
base=https://raw.githubusercontent.com/artemklen/klenwriter-editor/0e37dd8c585180fb7dc9c872d55ca597e14517cd/examples/angular-quickstart
for file in package.json angular.json tsconfig.json index.html main.ts; do
  curl -fsSL "$base/$file" -o "$file" || exit 1
done
npm install --ignore-scripts --save-exact @klenwriter/editor{-angular,-dom,-kwdj,-sdk,-ui,-wasm}@1.4.0 || exit 1
npm run build || exit 1
npm start
```

## Edit, save and reopen

1. Open the local URL printed by Angular CLI and wait for **Editor ready**.
2. Edit `Hello, editor.` and check that the document revision appears. Select a word and click **Bold**. Confirm that the word is bold, then click **Save**. The page displays **Saved in this browser**. **Canonical JSON** shows the native document written to local storage.
3. Refresh at the same address. When the sample reappears, click **Reopen saved** and check that your edit, formatting and canonical JSON have returned.

The standalone component bootstraps with `provideZonelessChangeDetection()` and imports `KlenwriterEditorDirective`. The `[kwEditor]` input supplies the initial document, renderer and SDK configuration. The `(editorRevision)` output publishes native document revisions. Save uses `snapshot` and `release_snapshot` on the ready editor handle. Reopen passes the saved bytes to `replace`, which validates the document before replacing the view. Angular destroys the editor when it removes the directive. The Angular build serves the prebuilt WASM, glue and snippets next to the application bundle.

The example attaches `createEditorUi` from `@klenwriter/editor-ui` when the directive is ready.
The toolbar, gutter and entry slots sit outside the editable element. The Bold button submits
the KWDJ `toggle_mark` command for `strong`. The component refreshes the UI after `replace`
and destroys it on teardown. The global DOM and UI styles are listed in `angular.json`.

## Install in a clean directory

To install the six editor packages from the release bundle, download the
[1.4.0 archive](https://github.com/artemklen/klenwriter-editor/releases/download/v1.4.0/klenwriter-editor-1.4.0-0e37dd8c5851.tar.gz)
into a fresh directory. Run these commands there with tar, jq and shasum.
They verify the archive and manifest, then use the recorded source revision
to fetch the matching example files.

```sh
bundle_file=klenwriter-editor-1.4.0-0e37dd8c5851.tar.gz
bundle_sha256=f82324a251b32be5e1661902adb6ad14617af3e2f46429a61156ad5cc7f8b38f
printf '%s  %s\n' "$bundle_sha256" "$bundle_file" | shasum -a 256 -c - || exit 1
tar -xzf "$bundle_file" || exit 1
bundle="$PWD/candidate"
manifest_sha256=1961b2ae54c5867d09a9482f2b6a936a6c3d1ece15ec20a9fe7166b9e1e48054
printf '%s  %s\n' "$manifest_sha256" "$bundle/release-manifest.json" | shasum -a 256 -c - || exit 1
revision=$(jq -er '.source.commit' "$bundle/release-manifest.json") || exit 1
source=https://raw.githubusercontent.com/artemklen/klenwriter-editor

mkdir angular-quickstart && cd angular-quickstart && mkdir vendor || exit 1

for file in package.json angular.json tsconfig.json index.html main.ts; do
  curl -fsS -o "$file" "$source/$revision/examples/angular-quickstart/$file" || exit 1
done

for name in editor-angular editor-dom editor-kwdj editor-sdk editor-ui editor-wasm; do
  archive="klenwriter-$name-1.4.0.tgz"
  digest=$(jq -er --arg path "npm/$archive" \
    '.artifacts[] | select(.kind == "npm" and .path == $path) | .sha256' \
    "$bundle/release-manifest.json") || exit 1
  cp "$bundle/npm/$archive" vendor/ || exit 1
  printf '%s  vendor/%s\n' "$digest" "$archive" | shasum -a 256 -c - || exit 1
done

npm install --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org || exit 1
npm run build || exit 1
npm start
```

The original `0.0.0` bootstrap archive pins are in the archived quickstart.
[Bootstrap quickstart](https://github.com/artemklen/klenwriter-editor/blob/6843463a05969cb44466e72e06501a140ec140d0/docs/quickstart-angular.md)
