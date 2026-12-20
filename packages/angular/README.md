# KlenWriter Editor · Angular binding

Attach an editable document to a standalone Angular component with
`KlenwriterEditorDirective`. The directive mounts the editor after rendering,
exposes its ready handle and releases the session when the view goes away.

## Install

```sh
npm install --save-exact @klenwriter/editor-angular
```

Keep all `@klenwriter/editor` packages and the WASM binary on the same release.

Use Angular 22.3.0 to match the peer dependency. Import
`KlenwriterEditorDirective` in the component and bind `[kwEditor]` to your
renderer and SDK options. The `editorReady` output signals when to check
`mounted()`. Use `editorRevision` to observe document changes.

The [Angular quickstart](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-angular.md) includes the build asset
configuration and an `@klenwriter/editor-ui` toolbar. Try selecting a word,
making it bold, saving and reopening it.

## License

MIT OR Apache-2.0. Choose the [MIT license](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE-MIT) or the
[Apache License 2.0](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE-APACHE). Both files are included in the package.
