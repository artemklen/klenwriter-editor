# Find in a chapter

[Русский](find.md)

Find highlights words and phrases in the open chapter. Searching leaves the document, exports and undo history unchanged.

## Set up Find

Pass `find: true` to `createEditorUi` to enable Find and [Replace](replace.en.md). For a vanilla mount, set `ui.find` to `true`. Omit the option to hide both controls and keep the browser’s Ctrl/Cmd+F shortcut.

```ts
createEditorUi({
  editor, editorElement, slots, locale: 'en', profile,
  find: true,
})
```

The find bar sits in the normal flow of the `entry` slot, clear of the text and block panel. Highlights appear only in the editor view.

## Navigate matches

Click **Find** or press Ctrl/Cmd+F while focus is in the text or the find bar. Type a word or phrase. The bar shows the current match and total, such as “1 of 3”, or “Nothing found” if there are no matches.

| Action | Button | In the search field | In the editor or find bar |
| --- | --- | --- | --- |
| Go forward | **Next** | Enter | F3 |
| Go back | **Previous** | Shift+Enter | Shift+F3 |

Navigation wraps in both directions. The editor highlights the current match and scrolls the page or the text area to its line, even when a single paragraph spans several screens.

When the editor cannot highlight every match, the bar shows “Search unavailable” in place of the count and pauses navigation and replacement. The highlights and count return automatically when the displayed text matches the document again.

In browsers without the CSS Highlight API, the editor draws marks over visible matches and updates their positions as you scroll or resize the window.

Press Escape or click **Close find** to remove the highlights, close the bar and return focus to the previous caret position.

## How matching works

Find looks for literal, non-overlapping matches. A word can span changes in bold or other formatting. Within one block, Find ignores line breaks (Shift+Enter, `hard_break`) without adding a space. Searching for `клён` highlights both parts when a line break separates `кл` and `ён`. Atoms and block boundaries, including paragraph boundaries, still stop a match.

By default, `клён` also finds `Клён`. Select **Case: ignore** to switch to **Case: match**. The button label and `aria-pressed` both reflect this setting.
