# Chapter outline

[Русский](chapter-outline.md)

The outline lists headings in document order. It marks the heading for the section containing the caret and moves the marker as you move through the chapter.

## Set up the outline

The host can add the **Outline** button to the `entry` slot. The list starts closed.

```ts
createEditorUi({
  editor, editorElement, slots, locale: 'en', profile,
  outline: true,
})
```

For the vanilla mount, set `ui.outline` to `true`. If the host omits `outline`, the editor shows no button and ignores the shortcut.

The outline takes up the full width of the host panel. Long lists scroll independently. On narrow screens, the list and the close button stay in the normal flow of the panel so the text stays visible.

## Navigate the chapter

Click **Outline** to open the list and **Close outline** to close it. Ctrl/Cmd+Shift+O toggles the list while the text or the outline has focus. On a Russian keyboard layout, use the same physical O key (Щ). Each toggle updates the button’s `aria-expanded` state and sets the live status to “Outline open” or “Outline closed”.

Indentation shows heading levels 1 through 6. Each entry’s accessible name includes the level, such as “Level 2”. You can still jump to a heading without text, listed as **Empty heading**. If there are no headings, the outline says “This document has no headings”.

| Action | Result |
| --- | --- |
| Up or Down arrow | Move focus to the previous or next entry without moving the caret. |
| Home or End | Move focus to the first or last entry without moving the caret. |
| Click an entry or press Enter | Scroll to the heading and place the caret at its start. |
| Escape in the outline | Close the list and return focus to the text. |

You can jump to headings outside the visible part of a long document, whether the page scrolls or the editor sits inside a scrollable container.

## How the outline stays current

The open list updates after edits, heading level changes, deletions, Undo and document replacement. While the outline is closed, the editor skips scanning the document tree for headings. When you reopen it, the list reflects the current chapter.

Opening the outline and jumping to a heading leave the canonical document bytes and export unchanged and add no Undo steps.
