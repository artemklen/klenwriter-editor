# Word goal

[Русский](word-goal.md)

A word goal shows how many words you have left to write or how far you’ve gone past your target for the chapter.

## Set up the goal

Add `textStats.wordGoal` to the [word counter](text-stats.en.md). Without this option, the counter displays only the word and character counts.

```ts
let savedGoal: number | null = 2000

createEditorUi({
  editor, editorElement, slots, locale: 'en', profile,
  textStats: {
    project: kwdj.projectTextStats,
    wordGoal: {
      words: savedGoal,
      editable: true,
      onChange(words) {
        savedGoal = words
      },
    },
  },
})
```

Set `words` to a positive safe integer. Omit it or pass `null` to start without a goal. By default, authors can see progress but can’t edit the goal. With `editable: true`, the **Word goal** field lets them set, change or clear it.

The host owns the goal. The optional `onChange` callback receives the new target or `null` when the author clears it. Save that value in the host if it should survive reopening the chapter. Setting, changing or clearing a goal leaves the canonical document bytes, exports and undo history unchanged.

## Enter a goal and track progress

Authors can use spaces to group thousands (`2 000`). The field rejects empty input, zero, negative numbers, fractions (`1.5` or `1,5`), nonnumeric input and values that are too large. It explains the error and keeps the previous goal. Use **Clear goal** to remove it.

Progress appears once both a goal and a `word_count` from the counter are available. Below the goal, the editor shows how many words remain. At or above the goal, it shows “Goal reached” and reports any extra words.

The editor sends “Goal reached” to a polite live region for screen readers once. It repeats the message only after the count drops below the goal and reaches it again.
