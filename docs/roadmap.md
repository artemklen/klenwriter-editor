# Roadmap

## Released

The editor ships as a coordinated set of Rust crates, npm packages and
prebuilt WebAssembly. Start with the [Vanilla](quickstart-vanilla.md),
[Angular](quickstart-angular.md) or [Rust](quickstart-rust.md) guide.
The [changelog](../CHANGELOG.md) lists the changes in each distribution.

| Release | What became available |
| --- | --- |
| 1.0.0 | A generic Rust editing session, a versioned extension interface, KWDJ and Generic Notes profiles, a browser editor and Angular bindings. The [extension tutorial](extension-tutorial.md) covers saving and reopening. Releases include a manifest, provenance and clean installation checks. |
| 1.1.0 | Optional table captions with KWDJ profile 1.1.0, and image rendering from host-provided URLs. The original 1.0.0 profile remains available. |
| 1.1.1 | Captions travel with whole tables during copy and paste. The toolbar and block controls adapt to narrow spaces. |
| 1.2.0 | Hosts can add, edit or remove a table caption in one undoable command. |
| 1.3.0 | Hosts can opt into [counts](text-stats.en.md), [word goals](word-goal.en.md), [find](find.en.md), [replace](replace.en.md), [focus mode](focus-mode.en.md), [typewriter mode](typewriter-mode.en.md) and a [chapter outline](chapter-outline.en.md). |
| [1.4.0](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.4.0) | Authors can [indent verse](command-parity.md#poetry-admission-and-line-editing) and see [table captions](command-parity.md#table-caption-editing). [Replace](replace.en.md) explains unchanged matches and the limit of 256 text nodes per command. The [Vanilla](quickstart-vanilla.md) and [Angular](quickstart-angular.md) examples install directly from npm. |
| [1.5.0](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.5.0) | Authors can preview [replacements](replace.en.md), [insert tables](command-parity.md#creating-a-table) and [convert paragraphs to verse](command-parity.md#converting-paragraphs-and-verse). Hosts can configure [chapter search](find.en.md) and [restore the writing position](selection.md). The [Vite example](../examples/vite-quickstart/README.md) covers production builds under a subpath. |
| [1.6.0](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.6.0) | Authors can [link selected text to an entity](command-parity.md#manual-references) and [adjust paragraph layout](command-parity.md#paragraph-layout). [Find](find.en.md) reuses highlights in long chapters. [Copy and paste](clipboard.md) preserves intentional empty paragraphs. [Vanilla](quickstart-vanilla.md#edit-save-and-reopen) opens mixed chapters and [Angular](quickstart-angular.md#let-the-angular-directive-own-the-toolbar) can manage the shared toolbar. |

Release 1.4.0 includes the changes from the internal 1.3.1 build. The find bar
keeps focus after the final replacement, and regression tests check how older
readers preserve documents with newer KWDJ versions. The internal build had no
separate public distribution. See the [changelog](../CHANGELOG.md#140) for
adapter error handling changes.

## Compatibility and longer-term work

Desktop Firefox and Chrome on Linux remain experimental. Promotion requires
installed-browser qualification on the production adapter. See the
[compatibility matrix](support.md) and [maintenance policy](support-policy.md).

Mobile authoring, CJK composition qualification, collaborative editing and
testing with real screen readers have no scheduled release. You can
[contribute a document case](corpus-contributor.md) to the public corpus.
