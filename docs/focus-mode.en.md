# Focus mode

[Русский](focus-mode.md)

Focus mode dims the text around the block containing the caret. That block keeps its usual color as you write. When you move the caret to another block, the emphasis moves with it. If a selection spans several blocks, every block it touches stays at full color.

## Set up the control

The host can add the **Focus mode** button to the `entry` slot. With `focusMode: true`, the button appears and the mode starts off.

```ts
createEditorUi({
  editor, editorElement, slots, locale: 'en', profile,
  focusMode: true,
})
```

To start with focus mode on, pass an object instead.

```ts
createEditorUi({
  editor, editorElement, slots, locale: 'en', profile,
  focusMode: { enabled: true },
})
```

The vanilla mount accepts the same values at `ui.focusMode`. If the host omits `focusMode`, the editor shows no button, ignores the shortcut and leaves all text at full color.

## Toggle focus mode

Click **Focus mode** or press Ctrl/Cmd+Shift+F while the text or the button has focus. On a Russian keyboard layout, use the same physical F key (А). Each toggle updates the button’s `aria-pressed` state and sets the live status to “Focus mode on” or “Focus mode off”.

Other blocks at the same level dim, including paragraphs, headings, lines of verse and scene breaks. Turning the mode off restores their original colors. To keep the caret line centered as well, enable [typewriter mode](typewriter-mode.en.md).

The editor applies a stylesheet to existing nodes. The editor’s DOM attributes stay intact, so selection, IME input, the block panel and the slash menu keep working. Toggling the mode or moving the caret leaves the document and its export unchanged and adds no Undo step.

## Keep text readable

In both light and dark themes, dimming preserves the editor’s minimum text contrast of 4.5:1. If the original contrast is already too low to dim the text, the color stays unchanged.

The editor recalculates contrast when the system theme changes or when `class`, `style`, `data-theme` or `data-color-scheme` changes on the editor or any of its ancestors. If the host replaces the theme stylesheet, call `ui.refresh()` after the new stylesheet loads.
