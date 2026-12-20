# Word and character counts

[Русский](text-stats.md)

The counter shows the current document’s word and character counts as you write. Counting leaves the document, exports and undo history unchanged.

## Set up the counter

The host enables the counter by passing `textStats` to `createEditorUi`. The vanilla mount accepts the same option at `ui.textStats`. Omit the option to leave the counter hidden.

```ts
import { createEditorUi } from '@klenwriter/editor-ui'
import { loadSdkV2WithKwdjTools } from '@klenwriter/editor-wasm'

const { kwdj } = await loadSdkV2WithKwdjTools()
createEditorUi({
  editor, editorElement, slots, locale: 'en', profile,
  textStats: { project: kwdj.projectTextStats },
})
```

The editor passes the current document’s canonical UTF-8 bytes to `project(canonicalUtf8: Uint8Array)`. The callback returns a `UiTextStatsReply` or a `Promise<UiTextStatsReply>`. Using `kwdj.projectTextStats` preserves the existing KWDJ counting rules and schema.

## How counts update

The counter shows `word_count` and `character_count` together. During input method editor (IME) composition, it keeps showing the counts for committed text. If `project` fails, returns `status: 'refused'` or omits a valid count for either field, “Count unavailable” replaces both numbers.

While a promise is pending, the editor shows “Counting…” and hides [word goal](word-goal.en.md) progress. Scrolling or moving the caret doesn’t trigger another count for the same document revision. The UI ignores late results for older revisions. The host can destroy the UI without waiting for a reply.

Labels and plural forms follow the UI locale (`en` or `ru`). The counter appears in the normal flow of the `entry` slot and inherits the host’s text color. Authors can reach it with Tab. Updates leave keyboard focus in place.
