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

To test a local build, follow the
[candidate installation check](release-candidate.md#install-and-exercise-the-candidate)
with the example from the same checkout. The instructions below use the
published release and its matching example files.

## Start with npm

Run this block from a directory where you can create a new folder. It installs
the published `1.6.0` packages together. The explicit package arguments replace
the example's local archive paths in `package.json`.
To use the release archive instead, follow the [bundle instructions](#install-in-a-clean-directory).

```bash
mkdir angular-quickstart && cd angular-quickstart || exit 1
base=https://raw.githubusercontent.com/artemklen/klenwriter-editor/08d0fd5c3523ed1918683767d625b4a26deaa349/examples/angular-quickstart
for file in package.json angular.json tsconfig.json index.html main.ts; do
  curl -fsSL "$base/$file" -o "$file" || exit 1
done
npm install --ignore-scripts --save-exact @klenwriter/editor{-angular,-dom,-kwdj,-sdk,-ui,-wasm}@1.6.0 || exit 1
npm run build || exit 1
npm start
```

## Edit, save and reopen

1. Open the local URL printed by Angular CLI and wait for **Editor ready**.
2. Edit `Hello, editor.` and check that the document revision appears. Select a word and click **Bold**. Confirm that the word is bold, then click **Save**. The page displays **Saved in this browser**. **Canonical JSON** shows the native document written to local storage.
3. Refresh at the same address. When the sample reappears, click **Reopen saved** and check that your edit, formatting and canonical JSON have returned.

The standalone component bootstraps with `provideZonelessChangeDetection()` and imports `KlenwriterEditorDirective`. The `[kwEditor]` input supplies the initial document, renderer and SDK configuration. The `(editorRevision)` output publishes native document revisions. Save uses `snapshot` and `release_snapshot` on the ready editor handle. Reopen passes the saved bytes to `replace`, which validates the document before replacing the view. Angular destroys the editor when it removes the directive. The Angular build serves the prebuilt WASM, glue and snippets next to the application bundle.

The [example component](https://github.com/artemklen/klenwriter-editor/blob/v1.6.0/examples/angular-quickstart/main.ts)
passes a factory and three slots to `[kwEditorUi]`. The directive calls the
factory to create the toolbar and releases the controls on teardown.
The factory uses `createKwdjUiProfile` to offer **Bold**, which submits the
KWDJ `toggle_mark` command for `strong`. The component calls `binding.refreshUi()`
in `finally` after `replace`. The global DOM and UI styles are listed in `angular.json`.

## Let the Angular directive own the toolbar

For a frozen renderer profile, wrap the plain configuration object once in
`createKlenwriterEditorOptions({ ... })` from `@klenwriter/editor-angular`
when preparing the document. Pass `profile: kwdjBasicRenderers.definition.binding.profile`
directly in `editor.options`. The helper takes `KlenwriterEditorInput` and copies
the profile and its extension descriptors into a mutable `KlenwriterEditorOptions`
configuration. Keep the result stable across renders. Existing bindings,
dependency injection and view queries retain the same types.

The example sets `kwEditorLocale="en"`. To change languages at runtime,
bind `[kwEditorLocale]` to a signal as shown below. For a canvas without
controls, omit `[kwEditorUi]`, `[kwEditorLocale]` and the UI import.

Add three distinct, non-nested slots outside the editor. Keep them connected
for the lifetime of the controls. Define the factory once in the component.

```ts
import type { KlenwriterEditorUiContext } from '@klenwriter/editor-angular';
import { createKwdjUiProfile } from '@klenwriter/editor-kwdj';
import { createEditorUi } from '@klenwriter/editor-ui';

// Inside the component
protected readonly createUi = (context: KlenwriterEditorUiContext) => createEditorUi({
  ...context,
  profile: () => createKwdjUiProfile(context.editor, { toolbar: ['strong', 'emphasis'] }),
});
```

```html
<div #toolbar></div>
<div #gutter></div>
<div [kwEditor]="options" #binding="kwEditor" aria-label="Document"
     [kwEditorUi]="{ create: createUi, slots: { toolbar, gutter, entry } }"
     [kwEditorLocale]="locale()" [kwEditorMode]="mode()"
     (editorReady)="onEditorReady($event)" (editorUiReady)="onUiReady($event)"></div>
<div #entry></div>
```

When the slots live in separate template branches, pass a function in place
of the slots object. For example, use `[kwEditorUi]="{ create: createUi, slots: uiSlots }"`
and read the rendered elements in that function. It runs once when the UI
opens. A missing required query fails UI creation.

```ts
// In the component, with ElementRef and viewChild imported from @angular/core
private readonly toolbar = viewChild.required<ElementRef<HTMLElement>>('toolbar');
private readonly gutter = viewChild.required<ElementRef<HTMLElement>>('gutter');
private readonly entry = viewChild.required<ElementRef<HTMLElement>>('entry');
protected readonly uiSlots = () => ({
  toolbar: this.toolbar().nativeElement,
  gutter: this.gutter().nativeElement,
  entry: this.entry().nativeElement,
});
```

* The directive reads `kwEditor` and `kwEditorUi` **once**, after the first
  render. New object references during loading or after readiness have no
  effect. Development builds warn once per rebound input. Keep the options,
  factory, profile and slots stable. Recreate the directive to change them.
* `kwEditorMode` and `kwEditorLocale` stay live. The locale defaults to
  `en` and also accepts `ru`. The native result reaches `editorReady` first.
  A refused document never creates controls. UI creation waits for the first
  ready editable mode because slash commands require input observation.
  The directive checks readiness on the next animation frame. If an
  `editorReady` listener starts a replacement, the directive waits until
  the editor can accept input again before reading the slots.
  A view that stays read-only or disabled gets no UI event. Once attached,
  the UI follows mode changes and the retry after composition.
* Return the result of `createEditorUi` directly. The directive awaits
  `ui.ready` and sends `editorUiReady` once for that attempt. Check
  `$event.status === 'ready'` before using the toolbar. A UI configuration
  error releases the controls and leaves the native editor available.
  A fatal SDK error reaches the same output as `sdk_failure`. The directive
  stops editing and releases the controls when Angular removes the view.
* For another document with the same configuration, call
  `binding.mounted()?.replace(bytes)` and inspect the native result.
  Call `binding.refreshUi()` in `finally` after awaiting the replacement.
  Even a refused replacement invalidates requests held by open menus.
  This also works without a toolbar. The host still decides when to save,
  how to handle errors and which commands to offer.

## Install in a clean directory

To install the six editor packages from the release bundle, download the
[1.6.0 archive](https://github.com/artemklen/klenwriter-editor/releases/download/v1.6.0/klenwriter-editor-1.6.0-08d0fd5c3523.tar.gz)
into a fresh directory. Run these commands there with tar, jq and shasum.
They verify the archive and manifest, then use the recorded source revision
to fetch the matching example files.

```sh
bundle_file=klenwriter-editor-1.6.0-08d0fd5c3523.tar.gz
bundle_sha256=de69193fc414958da581f24e13299262b5058db8780a3530d428e8ab706bd765
printf '%s  %s\n' "$bundle_sha256" "$bundle_file" | shasum -a 256 -c - || exit 1
tar -xzf "$bundle_file" || exit 1
bundle="$PWD/candidate"
manifest_sha256=18927f879fe17cc1bc7ec4b835d56e8b92c622856ebcfaaf165ee5e7f16cad95
printf '%s  %s\n' "$manifest_sha256" "$bundle/release-manifest.json" | shasum -a 256 -c - || exit 1
revision=$(jq -er '.source.commit' "$bundle/release-manifest.json") || exit 1
source=https://raw.githubusercontent.com/artemklen/klenwriter-editor

mkdir angular-quickstart && cd angular-quickstart && mkdir vendor || exit 1

for file in package.json angular.json tsconfig.json index.html main.ts; do
  curl -fsS -o "$file" "$source/$revision/examples/angular-quickstart/$file" || exit 1
done

for name in editor-angular editor-dom editor-kwdj editor-sdk editor-ui editor-wasm; do
  archive="klenwriter-$name-1.6.0.tgz"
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
