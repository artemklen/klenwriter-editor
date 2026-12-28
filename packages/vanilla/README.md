# KlenWriter Editor · Vanilla browser editor

Use `mountKwdj` for chapters with verse, tables or literary blocks (1.6.0).
Use `mount` for the [alpha subset](#alpha-node-types), including Notes.
Both return a `VanillaEditor`. Your application stores the document and
decides when to save.

## Install

```sh
npm install --save-exact @klenwriter/editor @klenwriter/editor-kwdj @klenwriter/editor-sdk
```

Keep all `@klenwriter/editor` packages and the WASM binary on the same release.

Follow the [Vanilla quickstart](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-vanilla.md) to open a
document, edit text and reopen the saved JSON. The example serves the
prebuilt WASM and a local image with a small development server.

## Full KWDJ

Use a bundler that supports CSS and JSON imports. Pass a connected, empty
element, the chapter bytes as a `Uint8Array` and the host's media and
reference identities. For a chapter without either kind of link, use
`{ media: [], references: [] }`.

```js
import { mountKwdj, export as exportDocument, destroy } from '@klenwriter/editor';
import '@klenwriter/editor/style.css';
import { createKwdjRenderers } from '@klenwriter/editor-kwdj/dom';
import registry from '@klenwriter/editor-kwdj/registry.json';
import { loadSdkV2, sdkAbiV2, sdkBuildId } from '@klenwriter/editor-sdk';

export async function openChapter(element, input, identities) {
  const renderers = createKwdjRenderers({ profileVersion: '1.0.0' });
  const editor = mountKwdj({
    element, renderers,
    editor: {
      input, loader: () => loadSdkV2(),
      options: {
        abi: sdkAbiV2, build_id: sdkBuildId,
        profile: renderers.definition.binding.profile,
        registry_json: JSON.stringify(registry),
        profile_options_json: JSON.stringify({ identities, limits: null }),
        admission: 'validate', access: 'editable',
      },
    },
  });
  const result = await editor.ready;
  if (result.status !== 'ready') {
    destroy(editor);
    throw new Error('Cannot open chapter', { cause: result });
  }
  return {
    editor,
    save: () => exportDocument(editor),
    close: () => destroy(editor),
  };
}
```

Store `canonicalJson` only when `await save()` returns `status: 'exported'`.
Call `close()` before reusing the element. Use `editor.replace(bytes)` for
a new chapter with the same profile and available identities. If validation
refuses a replacement, the current chapter stays open. Retrieve the attempted
bytes from `editor.originalInput()`.

`mountKwdj` uses the full KWDJ catalog, including stanza breaks, merged
table cells, literary blocks, warnings, spoilers and disclosures. The SDK
validates the document, registry and identities. The DOM adapter checks
the renderer binding and the nodes it can present. For table captions,
change both the renderer's `profileVersion` to `'1.1.0'` and the registry
import to `@klenwriter/editor-kwdj/registry-1.1.json`. Keep the stored
document's `schema_version` at `1`. See the
[profile guide](https://github.com/artemklen/klenwriter-editor/blob/main/docs/workspace.md#open-a-table-with-a-caption).

## Invalid mount options

Use booleans for `readOnly` and `disabled` and `'ru'` or `'en'` for `locale`.
If these options fail validation, `editor.ready` resolves with `status: 'dom_refused'` and `diagnostic.code` set to `dom.invalid_options`. The host
element stays untouched and no loader runs. Call `destroy(editor)` and pass
corrected options to the same entry point.

## Editor surface

Load `@klenwriter/editor/style.css` as a stylesheet through the host's asset resolver. The stylesheet applies to the mounted editor surface.

## Theme hooks

Set a custom property on the editor element in the host stylesheet.

| Custom property | Default | Applies to |
| --- | --- | --- |
| `--editor-focus-color` | `#767676` | Focus outline on the writing surface |

The 2px focus outline also appears when a browser matches `:focus-visible`
while typing after a click. Keep the color distinct from the page background.
In forced colors mode the outline uses the system `Highlight` color.

## Editor UI language

To attach the editor UI, pass `ui: { slots, profile }` to `mount` or `mountKwdj`. The three slots are connected elements outside the editor. The profile supplies the available editor actions.

Pass `locale: 'ru'` or `locale: 'en'` to select the initial language. The default is English. Once `editor.uiReady` resolves successfully, call `update(editor, { locale: 'en' })` to change the language on the mounted UI.

With either entry point, Vanilla 1.6.0 refreshes the attached UI after
each `editor.replace()` attempt. This also closes a host dialog whose
request was retired when replacement failed. When the editor starts in
read-only or disabled mode, the slash menu subscribes to input on the first
editable UI refresh.

Load `@klenwriter/editor-ui/style.css` for the UI controls. Either `destroy(editor)` or `editor.destroy()` retires the attached UI together with the editor.

## Alpha node types

The public `alphaBlockTypes` map applies to `mount` and to `editor.replace()` on that handle. A document containing other types returns a `dom.renderer_missing` refusal with `unsupportedTypes`. On mount, `editor.ready` includes the original input bytes in `recovery.originalInput`. After a refused replacement, `editor.originalInput()` returns the attempted bytes. The live document and interaction mode stay intact.

| Profile | Node type |
| --- | --- |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/blockquote` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/bullet_list` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/code_block` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/hard_break` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/heading` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/list_item` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/media_image` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/ordered_list` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/paragraph` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/scene_break` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/task_item` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/task_list` |
| `org.klenwriter.kwdj` | `org.klenwriter.kwdj/text` |
| `org.example.notes` | `org.example.notes/document` |
| `org.example.notes` | `org.example.notes/hard_break` |
| `org.example.notes` | `org.example.notes/paragraph` |
| `org.example.notes` | `org.example.notes/text` |

## License

The current source uses [MIT + NO CLAUDE (MITNC-1.0)](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE).
Section 2 excludes Anthropic and other defined parties. Keep the notices and
exclusion when redistributing the work. The npm manifest declares
`SEE LICENSE IN LICENSE`. Read the included `LICENSE` and `NOTICE` for details.

Published versions through 1.4.0 retain `MIT OR Apache-2.0` for the project's
original work.
