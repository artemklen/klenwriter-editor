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

## 1.4.0 candidate

The internal 1.3.1 build covers focus after the final replacement and checks
how older readers preserve documents with newer KWDJ versions. It has no
separate public distribution. The 1.4.0 candidate includes these changes,
[verse indentation](command-parity.md#poetry-admission-and-line-editing),
visible [table captions](command-parity.md#table-caption-editing),
shorter [Vanilla](quickstart-vanilla.md) and [Angular](quickstart-angular.md)
npm setup, and [replacement feedback](replace.en.md) for unchanged matches
and the 256-node limit. See the [changelog](../CHANGELOG.md#140) for the
adapter error handling changes.

## Compatibility and longer-term work

Desktop Firefox and Chrome on Linux remain experimental. Promotion requires
installed-browser qualification on the production adapter. See the
[compatibility matrix](support.md) and [maintenance policy](support-policy.md).

Mobile authoring, CJK composition qualification, collaborative editing and
testing with real screen readers have no scheduled release. You can
[contribute a document case](corpus-contributor.md) to the public corpus.
