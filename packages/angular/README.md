# KlenWriter Editor · Angular binding

Attach an editable document to a standalone Angular component with
`KlenwriterEditorDirective`. The directive mounts the editor after rendering,
exposes its ready handle and releases the session when the view goes away.

## Install

```sh
npm install --save-exact @klenwriter/editor-angular
```

Keep all `@klenwriter/editor` packages and the WASM binary on the same release.

Use Angular 22.3.0. The exact peer matches the tested compiler and runtime.
Check the [compatibility matrix](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-angular.md#angular-compatibility)
before upgrading Angular, including patch updates.

Import
`KlenwriterEditorDirective` in the component and bind `[kwEditor]` to your
renderer and SDK options. The `editorReady` output signals when to check
`mounted()`. Use `editorRevision` to observe document changes.

The [Angular quickstart](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-angular.md) includes the build asset
configuration and an `@klenwriter/editor-ui` toolbar. Try selecting a word,
making it bold, saving and reopening it.

## Optional toolbar

Starting with 1.6.0, pass `[kwEditorUi]="{ create: createUi, slots: { toolbar, gutter, entry } }"`.
The host factory receives a `KlenwriterEditorUiContext` and returns
`createEditorUi({ ...context, profile })` from `@klenwriter/editor-ui`.
Angular owns attachment, the `editorUiReady` output and teardown.
The first editable mode starts the UI. A canvas-only app can omit the UI package.

Keep `kwEditor` and `kwEditorUi` stable after the first render, including
during loading. Rebinding them produces a development warning and leaves
the original mount in place. Use `kwEditorLocale` and `kwEditorMode` for live
changes. After `mounted().replace(bytes)`, call `refreshUi()` in `finally`.
See the [component and template](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-angular.md#let-the-angular-directive-own-the-toolbar).

## License

The current source uses [MIT + NO CLAUDE (MITNC-1.0)](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE).
Section 2 excludes Anthropic and other defined parties. Keep the notices and
exclusion when redistributing the work. The npm manifest declares
`SEE LICENSE IN LICENSE`. Read the included `LICENSE` and `NOTICE` for details.

Published versions through 1.4.0 retain `MIT OR Apache-2.0` for the project's
original work.
