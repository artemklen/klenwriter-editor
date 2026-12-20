# Vanilla quickstart

Edit and save a KWDJ document in a plain browser page with a local image sample.
Use Bash, curl, Node.js 24.22.0 and npm 11.14.0. You only need five example files.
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
mkdir vanilla-quickstart && cd vanilla-quickstart || exit 1
base=https://raw.githubusercontent.com/artemklen/klenwriter-editor/68a5c885f974ba225b04322819708506bff1d5a7/examples/vanilla-quickstart
for file in package.json index.html app.mjs serve.mjs hills.png; do
  curl -fsSL "$base/$file" -o "$file" || exit 1
done
npm install --ignore-scripts --save-exact @klenwriter/editor{,-dom,-kwdj,-sdk,-ui,-wasm}@1.3.0 || exit 1
cp node_modules/@klenwriter/editor-kwdj/dist/registry.json kwdj-registry.json || exit 1
npm start
```

## Edit, save and reopen

1. Open `http://127.0.0.1:4173/` and wait for **Editor ready**.
2. Edit `Hello, editor.` and click **Save**. The page displays **Saved in this browser**. Expand **Canonical JSON** to see the stored native document.
3. Refresh at the same address. When the sample reappears, click **Reopen saved** and check that your edit and its canonical JSON have returned.

Choose **Open image sample** to display a centered illustration with an editable caption. The host maps its asset ID to the local `hills.png` file.

The app uses `mount` and `export` from `@klenwriter/editor`. It waits for `ready` before exporting, and calls `destroy` before it mounts the saved bytes. The development server serves the WASM binary and its JavaScript alongside the app. Save stores the JSON in local storage for the page's origin. Keep the address and port the same when testing reload.

## Install in a clean directory

For the `1.4.0` candidate, use this alternative to the npm steps above.
Start in a fresh directory with jq, shasum, the candidate bundle and its approved
manifest SHA-256. Keep all six editor packages from that bundle together.

Set `bundle` to the absolute path of the candidate directory and verify the
manifest. Its source revision selects the matching example files.

```sh
bundle=/absolute/path/to/editor-candidate
manifest_sha256=REPLACE_WITH_APPROVED_MANIFEST_SHA256
printf '%s  %s\n' "$manifest_sha256" "$bundle/release-manifest.json" | shasum -a 256 -c - || exit 1
revision=$(jq -er '.source.commit' "$bundle/release-manifest.json") || exit 1
source=https://raw.githubusercontent.com/artemklen/klenwriter-editor

mkdir vanilla-quickstart && cd vanilla-quickstart && mkdir vendor || exit 1

for file in package.json index.html app.mjs serve.mjs hills.png; do
  curl -fsS -o "$file" "$source/$revision/examples/vanilla-quickstart/$file" || exit 1
done
for name in editor editor-dom editor-kwdj editor-sdk editor-ui editor-wasm; do
  archive="klenwriter-$name-1.4.0.tgz"
  digest=$(jq -er --arg path "npm/$archive" \
    '.artifacts[] | select(.kind == "npm" and .path == $path) | .sha256' \
    "$bundle/release-manifest.json") || exit 1
  cp "$bundle/npm/$archive" vendor/ || exit 1
  printf '%s  vendor/%s\n' "$digest" "$archive" | shasum -a 256 -c - || exit 1
done

registry_path=$(jq -er '.kwdjProfile.path' "$bundle/release-manifest.json") || exit 1
registry_sha256=$(jq -er '.kwdjProfile.sha256' "$bundle/release-manifest.json") || exit 1
cp "$bundle/$registry_path" kwdj-registry.json || exit 1
printf '%s  kwdj-registry.json\n' "$registry_sha256" | shasum -a 256 -c - || exit 1

npm install --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org || exit 1
npm start
```

For the historical `0.1.0-alpha.1` archives, use the archived quickstart with
its `revision` set to `6843463a05969cb44466e72e06501a140ec140d0`.
[Alpha quickstart](https://github.com/artemklen/klenwriter-editor/blob/6843463a05969cb44466e72e06501a140ec140d0/docs/quickstart-vanilla.md)
