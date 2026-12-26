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

## Focus and theme

The writing surface uses a neutral `#767676` outline, 2px wide with a 2px
offset. Browsers can show it while typing after a click as well as on Tab.
To match your theme, set the color on the editor element after loading the
package stylesheet. Choose a color that stands out against the surrounding
background and keep the outline visible for keyboard users.

```css
.manuscript.editor-surface {
  --editor-focus-color: #586a80;
}
```

Selected table cells share the color and keep their inset outline.
In forced colors mode, both outlines use the system `Highlight` color.

## License

The current source uses [MIT + NO CLAUDE (MITNC-1.0)](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE).
Section 2 excludes Anthropic and other defined parties. Keep the notices and
exclusion when redistributing the work. The npm manifest declares
`SEE LICENSE IN LICENSE`. Read the included `LICENSE` and `NOTICE` for details.

Published versions through 1.4.0 retain `MIT OR Apache-2.0` for the project's
original work.
