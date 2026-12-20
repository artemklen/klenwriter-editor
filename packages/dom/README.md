# KlenWriter Editor · DOM editor

Use `mountEditor` to connect a document session to an editable HTML element.
The DOM adapter reconciles browser input, selection and composition with the
native session. It accepts a renderer catalog for your document profile.

## Install

```sh
npm install --save-exact @klenwriter/editor-dom
```

Keep all `@klenwriter/editor` packages and the WASM binary on the same release.

Load `@klenwriter/editor-dom/style.css` and give the element the
`editor-surface` class. In a host with SDK2 options and a renderer catalog,
mount once per editing surface.

```ts
import { mountEditor, type MountEditorOptions } from '@klenwriter/editor-dom';

export async function open(options: MountEditorOptions) {
  const editor = mountEditor(options);
  const result = await editor.ready;
  if (result.status !== 'ready') {
    editor.destroy();
    throw new Error('Cannot open document');
  }
  return editor;
}
```

Call `editor.destroy()` when the surface leaves the page. See the
[DOM integration guide](https://github.com/artemklen/klenwriter-editor/blob/main/docs/dom.md) for input ownership and recovery,
or the [Vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md) for a complete host.

## License

MIT OR Apache-2.0. Choose the [MIT license](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE-MIT) or the
[Apache License 2.0](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE-APACHE). Both files are included in the package.
