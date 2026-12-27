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

In long chapters, Find may paint only the blocks in and around the viewport. The highlights update as you scroll. The count, navigation and replacement preview still cover the entire chapter. The size of a set in `CSS.highlights` can be smaller than the total number of matches.

When the editor cannot map every match to the displayed text, the bar shows “Search unavailable” in place of the count and pauses navigation and replacement. The highlights and count return automatically when the displayed text matches the document again.

In browsers without the CSS Highlight API, the editor draws marks over visible matches and updates their positions as you scroll or resize the window.

Press Escape or click **Close find** to remove the highlights and return focus to the caret or directed selection. The next character goes at the original caret or replaces the selected text. Moving between matches leaves the insertion point in place.

Closing the bar uses the current chapter's latest selection. If the host holds all 64 [selection bookmarks](selection.md), the bar closes with focus on the **Find** button and keeps the model selection intact. Release unused bookmarks with `editor.selection.releaseBookmark(bookmark)`.

## How matching works

Find looks for literal, non-overlapping matches. A word can span changes in bold or other formatting. Within one block, Find ignores line breaks (Shift+Enter, `hard_break`) without adding a space. Searching for `клён` highlights both parts when a line break separates `кл` and `ён`. Atoms and block boundaries, including paragraph boundaries, still stop a match.

By default, `клён` also finds `Клён`. Select **Case: ignore** to switch to **Case: match**. The button label and `aria-pressed` both reflect this setting.

## Find under a sticky header

Pass a `UiFindOptions` object to `find` or to `ui.find` in Vanilla. In this example, the host owns a `header` element containing the chapter title and the `entry` slot.

```ts
createEditorUi({
  editor, editorElement, slots, locale, profile,
  find: {
    viewport: () => ({
      top: Math.max(0, header.getBoundingClientRect().bottom),
      bottom: window.innerHeight,
    }),
    preservePositionOnOpen: true,
    closeOnInput: true,
  },
})
```

Return the visible top and bottom from `viewport` in CSS pixels from the top of the window. The editor accounts for scroll containers. If the callback returns `null` or invalid bounds or throws, the editor uses the usual window bounds.

While focus is in the Find bar, the editor keeps the current match visible when the window or the `entry` slot changes size. It reads `viewport` again and scrolls only if needed. If the host changes the height of a header outside the slots, call `ui.refresh()` after updating the layout. The match, focus and history stay unchanged.

You can scroll away to read elsewhere. Once the match is fully out of view, resizing the window leaves you there. Press Enter or edit the query to resume navigating.

With `preservePositionOnOpen`, reopening Find keeps the text in place. Press Enter, edit the query or change case sensitivity to jump to a match. With `closeOnInput`, inserting or deleting text in the chapter or starting an IME composition closes the bar. The editor keeps the query and leaves focus in the text.

All three options are optional. With the object form, a new session or document generation closes Find and clears both the query and replacement. Use `find: true` for the default behavior.

## Measuring search input

After `npm run build`, run `node scripts/benchmark-find.mjs --typing` with Playwright Chromium and WebKit installed. The benchmark types “кот” one letter at a time, repeats it without pauses, erases it with Backspace and sends the whole word in one input event. Chapters contain 10,000 and 60,000 words. In the larger chapter the first letter has 20,400 matches. The next letter narrows the search to 600.

To exercise a real Ctrl+V in place of the single input event, use a disposable Linux display with Xvfb and xauth. This mode copies a word from a textarea inside that display.

```sh
env -u WAYLAND_DISPLAY GDK_BACKEND=x11 xvfb-run -a node scripts/benchmark-find.mjs --typing-x11
```

Each JSON line contains the samples and p50/p95 in milliseconds after three warm-ups and 20 measured runs. `dispatch` ends at the input listener after Find. `first` measures the first animation frame callback with the correct count and current match. A newer query can supersede a prefix before the callback, leaving its `first` empty. Compare the sample counts (`n`) too. `through2raf` includes two frame callbacks regardless of the query then displayed. `nextInput` includes Playwright delivery time between consecutive inputs in a burst. `totalToResult` starts at the beginning of the burst. These timings describe browser callbacks. They do not measure physical display latency.
