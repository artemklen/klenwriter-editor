# KlenWriter Editor · KWDJ document profile

Build typed editing commands for KWDJ documents. This package also exports
renderer catalogs, clipboard support and the JSON registries for KWDJ
profiles 1.0.0 and 1.1.0.

## Install

```sh
npm install --save-exact @klenwriter/editor-kwdj
```

Keep all `@klenwriter/editor` packages and the WASM binary on the same release.

Build a toolbar command for bold text and submit it through a mounted
editor with its current selection.

```ts
import { kwdjCommand } from '@klenwriter/editor-kwdj';

const bold = kwdjCommand({
  kind: 'toggle_mark',
  mark: { type_id: 'org.klenwriter.kwdj/strong', attributes: {} },
});
```

The [Angular example](https://github.com/artemklen/klenwriter-editor/blob/main/examples/angular-quickstart/main.ts) connects this
command to a toolbar. Match the renderer and registry to the profile when
opening a document. See [KWDJ commands](https://github.com/artemklen/klenwriter-editor/blob/main/docs/command-parity.md) and the
[document contract](https://github.com/artemklen/klenwriter-editor/blob/main/contracts/kwdj/v1/README.md).

## Optional UI profile

With 1.6.0, install the matching `@klenwriter/editor-ui` and use the same mounted
KWDJ editor for the profile and the UI. The factory supplies English and Russian
labels. Omit the second argument to enable the standard toolbar and Add catalog.

```ts
import { createKwdjUiProfile } from '@klenwriter/editor-kwdj';
import { createEditorUi } from '@klenwriter/editor-ui';

const ui = createEditorUi({
  editor, editorElement, slots, locale: 'en',
  profile: () => createKwdjUiProfile(editor, {
    toolbar: ['strong', 'emphasis', 'heading2', 'heading3', 'author-note'],
    insertions: ['paragraph', 'heading2', 'bullet-list', 'table', 'verse', 'author-note'],
  }),
});
```

To enable paragraph layout controls, add `align-default`, `align-left`,
`align-center`, `align-right`, `align-justify` and `first-line-indent` to your
toolbar list. The combined toolbar supports up to 32 actions including table
controls. [Paragraph layout](https://github.com/artemklen/klenwriter-editor/blob/main/docs/command-parity.md#paragraph-layout)
applies to paragraphs and headings, including an empty paragraph at the caret.

The insertion list applies to both Add and slash. The full SDK2 catalog
(`kwdjSlashCandidatesV2`) adds `table`, `verse`, `author-note`, `warning`
and `content-warning` to the original nine choices in `kwdjSlashCandidates`.
Verse requires a poetry document. Image and gallery selection belongs to the host.
Set `slash: false` to use
plain Add, or `insertions: []` to disable both. Pointer drag requires `drag: true`
and all four keyboard move directions. Dragging a list item's paragraph moves the whole item.
For a custom profile, import `kwdjMoves` and set `moves: ctx => kwdjMoves(editor, ctx)`.
Nest moves a whole list item into an existing compatible sublist at the end
of the previous item. Unnest preserves reading order and leaves the sublist
nonempty. Unavailable choices explain the reason in the current locale.

## License

The current source uses [MIT + NO CLAUDE (MITNC-1.0)](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE).
Section 2 excludes Anthropic and other defined parties. Keep the notices and
exclusion when redistributing the work. The npm manifest declares
`SEE LICENSE IN LICENSE`. Read the included `LICENSE` and `NOTICE` for details.

Published versions through 1.4.0 retain `MIT OR Apache-2.0` for the project's
original work.
