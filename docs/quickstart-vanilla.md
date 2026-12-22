# Vanilla quickstart

Edit and save a KWDJ document in a plain browser page with a local image sample.
Use Bash, curl, Node.js 24.22.0 and npm 11.14.0. You only need five example files.
The editor packages include prebuilt WASM. You can skip the repository checkout,
Rust toolchain and release bundle.

For an app built with Vite, follow the [Vite quickstart](../examples/vite-quickstart/README.md)
to serve WASM and the JavaScript helpers at the site root or under a path such as `/cms/`.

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
mkdir vanilla-quickstart && cd vanilla-quickstart || exit 1
base=https://raw.githubusercontent.com/artemklen/klenwriter-editor/0e37dd8c585180fb7dc9c872d55ca597e14517cd/examples/vanilla-quickstart
for file in package.json index.html app.mjs serve.mjs hills.png; do
  curl -fsSL "$base/$file" -o "$file" || exit 1
done
npm install --ignore-scripts --save-exact @klenwriter/editor{,-dom,-kwdj,-sdk,-ui,-wasm}@1.4.0 || exit 1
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
