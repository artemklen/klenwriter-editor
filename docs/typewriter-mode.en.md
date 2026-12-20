# Typewriter mode

[Русский](typewriter-mode.md)

Typewriter mode keeps the line containing the caret near the vertical center of the visible area as you write.

## Set up the control

The host can add the **Typewriter** button to the `entry` slot. With `typewriter: true`, the button appears and the mode starts off.

```ts
createEditorUi({
  editor, editorElement, slots, locale: 'en', profile,
  typewriter: true,
})
```

To start with typewriter mode on, pass an object instead.

```ts
createEditorUi({
  editor, editorElement, slots, locale: 'en', profile,
  typewriter: { enabled: true },
})
```

The vanilla mount accepts the same values at `ui.typewriter`. If the host omits `typewriter`, the editor shows no button, ignores the shortcut and keeps its usual scrolling behavior.

## Toggle typewriter mode

Click **Typewriter** or press Ctrl/Cmd+Shift+T while the text or the button has focus. On a Russian keyboard layout, use the same physical T key (Е). Each toggle updates the button’s `aria-pressed` state and sets the live status to “Typewriter on” or “Typewriter off”.

## How scrolling works

When the text extends beyond the visible area, the editor centers the caret line after you type, press Enter or move the caret with the keyboard. It uses the nearest scrollable area, which may be the editor itself or a parent container. If only the page scrolls, it uses the browser window.

The line stays within one line height of the center while there’s room to scroll. At the start and end of the document, the caret stays visible without adding blank space beyond the text.

Use the mouse wheel or scrollbar to read elsewhere. Centering resumes the next time you type or move the caret with the keyboard. Turning the mode off restores normal scrolling.

Mouse selection, IME input and the block panel keep working. Toggling the mode and centering the line leave the document and its export unchanged and add no Undo steps.

You can also turn on [focus mode](focus-mode.en.md) to dim the surrounding text.
