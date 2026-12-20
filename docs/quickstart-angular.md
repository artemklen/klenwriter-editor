# Angular zoneless quickstart

Run a standalone Angular editor with a **Bold** toolbar, local save and reopen.
Use Bash, curl, Node.js 24.22.0 and npm 11.14.0. You only need five example files.
Angular and Angular CLI `22.3.0`, TypeScript 6.0.2 and RxJS 7.8.2 come from npm.
The editor packages include prebuilt WASM. You can skip the repository checkout,
Rust toolchain and candidate bundle.

## Start with npm

Run this block from a directory where you can create a new folder. It installs
the published `1.3.0` packages together. The explicit package arguments replace
the example's local archive paths in `package.json`.
For the local `1.4.0` candidate, use the [bundle instructions](#install-in-a-clean-directory).
Once all packages are published, you can change the version suffix in the
npm command to `@1.4.0`.

```bash
mkdir angular-quickstart && cd angular-quickstart || exit 1
base=https://raw.githubusercontent.com/artemklen/klenwriter-editor/68a5c885f974ba225b04322819708506bff1d5a7/examples/angular-quickstart
for file in package.json angular.json tsconfig.json index.html main.ts; do
  curl -fsSL "$base/$file" -o "$file" || exit 1
done
npm install --ignore-scripts --save-exact @klenwriter/editor{-angular,-dom,-kwdj,-sdk,-ui,-wasm}@1.3.0 || exit 1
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

For the `1.4.0` candidate, use this alternative to the npm steps above.
Start in a fresh directory with jq, shasum, the candidate bundle and its approved
manifest SHA-256. Keep all six editor packages from that bundle together.

Set `bundle` to the absolute path of the candidate directory and verify the
manifest. The source revision in that manifest selects the matching public
example files.

```sh
bundle=/absolute/path/to/editor-candidate
manifest_sha256=REPLACE_WITH_APPROVED_MANIFEST_SHA256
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
