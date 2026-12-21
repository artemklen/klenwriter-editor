# KlenWriter Editor · Toolbar and writing tools

Attach optional controls to a mounted editor with `createEditorUi`.
Your host supplies the toolbar actions, three separate DOM slots and a
locale. The UI can also show document counts, a word goal, search,
focus and typewriter controls, and a chapter outline.

## Install

```sh
npm install --save-exact @klenwriter/editor-ui
```

Keep all `@klenwriter/editor` packages and the WASM binary on the same release.

Load `@klenwriter/editor-ui/style.css` with the DOM stylesheet.
The [Angular quickstart](https://github.com/artemklen/klenwriter-editor/blob/main/docs/quickstart-angular.md) shows how to attach
the toolbar and release it on teardown.

You can also use the exported formatting helpers on their own.

```js
import { formatWordGoalProgress } from '@klenwriter/editor-ui';

console.log(formatWordGoalProgress('en', 750, 1000));
// 750 of 1000, 250 words remaining
```

See the [word goal](https://github.com/artemklen/klenwriter-editor/blob/main/docs/word-goal.en.md), [find](https://github.com/artemklen/klenwriter-editor/blob/main/docs/find.en.md) and
[replace](https://github.com/artemklen/klenwriter-editor/blob/main/docs/replace.en.md) guides for host settings.

## License

The current source uses [MIT + NO CLAUDE (MITNC-1.0)](https://github.com/artemklen/klenwriter-editor/blob/main/LICENSE).
Section 2 excludes Anthropic and other defined parties. Keep the notices and
exclusion when redistributing the work. The npm manifest declares
`SEE LICENSE IN LICENSE`. Read the included `LICENSE` and `NOTICE` for details.

Published versions through 1.4.0 retain `MIT OR Apache-2.0` for the project's
original work.
