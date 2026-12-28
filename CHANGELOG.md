# Changelog

## 1.6.0

- [Find](docs/find.en.md) keeps the active match in view on resize
  and uses the latest selection in the current chapter on close. Long
  chapters reuse highlight ranges and paint nearby blocks on scroll. Search
  and replacement still cover the whole chapter. Editing and undoing an
  edit in WebKit avoid moving thousands of unchanged text fragments.
- The editor keeps the typing line visible in Chromium, restores the caret
  after deleting a selection and shows a focus ring for keyboard navigation.
- [Copy and paste](docs/clipboard.md) preserves intentional empty paragraphs
  and spaces in rich text. Selecting one reply across paragraph boundaries
  no longer adds empty lines on each paste. HTML import recognizes a limited
  set of inline bold and italic styles. WebKit can recover plain text
  even when a trusted paste event lists no formats. Hosts can register
  `onPasteRecoveryReady` at mount to learn when a pending capture becomes
  available.
- A host can [confirm plain text copy from one verse line](docs/clipboard.md#copy-text-from-a-verse-line).
  This opt-in leaves Cut unchanged. For a single prose paragraph in a poetry
  document, the clipboard context now offers only inline insertion.
  [Refresh the host lockfile](docs/workspace.md#check-the-clipboard-parser-after-an-upgrade)
  to get the updated HTML parser.
- Use [`createKwdjUiProfile`](docs/ui.md) for shared commands, contextual
  table controls and [14 Add and slash choices](docs/command-parity.md#sdk2-insertion-menu).
  The original nine-choice catalog remains available. Inserting an author
  note or warning now places the caret inside it and replaces an exhausted
  source paragraph. Hosts can supply sprite icons, put controls in normal
  flow, enable Add at document end and return focus to a menu trigger.
- SDK2 supports [manual references](docs/command-parity.md#manual-references)
  on selected text and [alignment and first-line indentation](docs/command-parity.md#paragraph-layout)
  on up to 256 changed blocks per command. Hosts choose the entity and
  verify new identities. Layout buttons are optional.
- [Vanilla](docs/quickstart-vanilla.md) adds `mountKwdj` for full chapters.
  [Angular](docs/quickstart-angular.md) can manage the UI lifecycle. Hosts
  can pass the renderer's readonly profile directly. The [Rust package
  matrix](docs/versioning.md#rust-package-matrix) lists each crate's role
  and minimum compiler version.
- [Upgrade](docs/versioning.md#testing-160) all 11 crates, seven web packages
  and the matching WASM together. Review callbacks passed directly to
  `map` or `then`. SDK ABIs, KWDJ profiles, schema and corpus are unchanged.

## 1.5.0

- [Find](docs/find.en.md) matches across line breaks and handles final Greek
  sigma in case-insensitive searches. It follows the active match in tall
  paragraphs, keeps fallback highlights aligned during scroll and resize,
  and hides stale results when the view no longer matches the document.
  Searches in heavily formatted paragraphs reuse ranges. Hosts can opt
  into `UiFindOptions` for chapter viewports and closing Find on input.
- [Replace](docs/replace.en.md) previews changes, protected matches,
  unchanged text and affected text nodes. The limit stays at 256 changed
  text nodes per command. A single replacement advances past a protected
  match without editing it. Press Shift+Enter to go back.
- A host can [restore the writing position](docs/selection.md) after
  reopening the same chapter revision. Both methods are optional on
  `MountedSelectionController` so existing host controllers remain valid.
- The clipboard preserves a copied
  nonbreaking space when HTML is present. A [recovery example](docs/clipboard.md#recovering-a-refused-paste-in-a-host)
  shows how to handle a refused paste when the author changes chapters.
- Use [KWDJ commands](docs/command-parity.md) to insert a table, convert a
  paragraph to verse and back in poetry documents, and supply a locale for
  spoiler and disclosure labels. Mounted editors refuse conversions that
  would discard line indentation or internal breaks. Wrappers around the
  renderer gate should forward the optional `inspect` argument. Malformed
  array payloads for `insert_block` are rejected.
- Backspace works after committed composition followed by End at the same
  caret in the basic KWDJ renderer.
- The [Vite example](examples/vite-quickstart/README.md) bundles the WASM
  helpers for production under root and nested paths. The [package map](docs/workspace.md)
  explains which adapter to install. The [Angular peer](docs/quickstart-angular.md#angular-compatibility)
  remains pinned to 22.3.0.
- Upgrade the 11 crates, seven web packages and matching WASM together.
  Both SDK ABIs, KWDJ profiles, document schema and corpus retain their
  versions. Existing documents need no migration.
- Original code and documentation in this version use the
  [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE). Review Section 2 and
  [NOTICE](NOTICE) before using or redistributing this revision. Published
  releases through 1.4.0 retain their original terms.

## 1.4.0

- Use the SDK2 [verse commands](docs/command-parity.md#poetry-admission-and-line-editing)
  `increase_verse_indent` and `decrease_verse_indent` on a line or selection.
  Indents stop at eight steps. One Undo restores the previous layout. Stanza
  spacing and indentation work without typed CSS `attr()`. Multiline paste at
  the start of a line preserves block order and authored leading spaces.
- The DOM editor displays [table captions](docs/command-parity.md#table-caption-editing)
  above the rows. Use the KWDJ 1.1.0 profile and `set_table_caption` to edit them.
- [Replace](docs/replace.en.md) counts actual changes, preserves the formatting
  of identical matches and explains the 256-text-node limit. The first click
  after typing, Undo or Redo uses the latest matches. Switching chapters while
  holding the mouse button cancels that replacement. After the last replacement,
  the find bar retains focus for immediate Undo, Redo or Escape.
- Mounted `replace()` reports `dom.invalid_utf8` for bad encoding and
  `dom.replace_failed` for unexpected preflight errors. Handle these new
  `DomCode` values in exhaustive switches. The adapter preserves native
  replies, disables editing on fatal remounts and reports uncertain publication
  for [recovery](docs/failure-states.md). Invalid Vanilla flags return a
  refused handle without starting a loader. DOM exports `refuseInvalidMount`
  for wrappers that reject options before mounting.
- The [Vanilla](docs/quickstart-vanilla.md) and [Angular](docs/quickstart-angular.md)
  guides include npm setup. The Angular example connects the UI toolbar and
  saves bold formatting. All seven web packages include a README. The
  [author tools](README.md) have English and Russian guides.
- Upgrade all 11 crates, seven web packages and the matching WASM together.
  Existing documents need no migration. Both SDK ABIs, KWDJ profiles, schema
  and corpus retain their versions. The [version policy](docs/adr/007-kwdj-version-policy.md)
  and regression checks cover preserving newer KWDJ input without autosaving
  on failed admission. This release includes the internal 1.3.1 changes.

## 1.3.1 (internal build only)

This build is for CMS integration testing. The public release remains
[1.3.0](https://github.com/artemklen/klenwriter-editor/releases/tag/v1.3.0).

- After the last replacement, the find bar keeps keyboard focus so Undo,
  Redo and Escape work immediately. Moving focus elsewhere is respected.
- Tests and [ADR-007](docs/adr/007-kwdj-version-policy.md) document how the
  editor refuses newer KWDJ schemas, keeps the original bytes and avoids
  triggering autosave on a failed open. The public API and stored schema
  are unchanged.

## 1.3.0

- Hosts can enable live [word and character counts](docs/text-stats.en.md)
  with an optional [word goal](docs/word-goal.en.md) for each chapter.
- [Find](docs/find.en.md) highlights matches across formatting boundaries.
  [Replace](docs/replace.en.md) skips protected references and commits all
  accepted matches in one undoable change. A batch can touch up to 256
  text nodes. An over-limit attempt leaves the document unchanged.
- [Focus mode](docs/focus-mode.en.md) keeps the selected paragraphs clear.
  [Typewriter mode](docs/typewriter-mode.en.md) centers the caret line.
  The [chapter outline](docs/chapter-outline.en.md) navigates to headings.
- `@klenwriter/editor-ui` adds optional `createEditorUi` settings
  `textStats` (including `wordGoal`), `find`, `focusMode`, `typewriter`
  and `outline`, with helper functions and types exported from the package
  root. KWDJ SDK2 handles the internal `replace-ranges` action for the UI.
  A registered extension with the same command ID keeps precedence.
- Upgrade the Rust crates and web packages together
  to `1.3.0`. Existing documents need no migration. The KWDJ profiles, schema,
  corpus, and both SDK ABIs keep their previous versions.
- Resizing the focused editor in Firefox on macOS keeps the scroll position
  steady when long paragraphs wrap. The Vanilla stylesheet also includes
  the shared image sizing and alignment rules.
- Package descriptions and SDK, UI and extension guides now reflect the
  published packages. The WebKit paste test handles invalid caret offsets.
  Mounted corpus reports preserve missing-node gaps across a JSON round trip.
- The [release guide](docs/release-candidate.md) covers npm confirmation
  and recovery. The publisher checks for dry-run before writing and reads
  the affected version again after an npm write fails.

## 1.2.0

- Hosts using SDK2 and KWDJ 1.1.0 can now set, change or remove a table
  caption with [`set_table_caption`](docs/command-parity.md#table-caption-editing).
  One Undo restores the previous caption and keeps earlier edits available.
  Replacing the document with `remount` still starts a new history.
- Update the Rust crates, npm packages and WASM together to `1.2.0`.
  Both SDK ABIs, KWDJ profiles `1.0.0` and `1.1.0`, the document schema
  and the corpus version are unchanged.
- The remaining changes affect contributor and release tooling only.
  Contract checks now accept Linux checkouts created with either `0002` or
  `0022` umask while still checking executable bits, sizes and hashes.
  The mounted slash test waits for the menu to reflect the final edit.
- The [release guide](docs/release-candidate.md) explains how to reproduce
  the sealed WASM with either installation of the pinned wasm-bindgen CLI.
  After npm accepts a publish, the publisher waits for the scanned archive
  to become readable and verifies its bytes before continuing.

## 1.1.1

- Copying a whole table with the KWDJ 1.1.0 profile now includes its caption.
  Rich paste at a block boundary preserves the caption and cells. See
  [clipboard formats and limits](docs/clipboard.md).
- The block move controls stay accessible when a host sidebar occupies the
  left margin. The floating formatting toolbar leaves room for the block
  controls when they move into the document flow, including on narrow screens.
  No changes to host options are required.
- The sealed WASM download is smaller. For stack traces, use the matching
  [function name map](docs/release-candidate.md#look-up-a-wasm-stack-frame)
  from the release bundle.
- Contributors can run the SDK, clipboard and selection suites independently
  after a clean build. The Linux checks use portable temporary directories,
  the pinned Node executable and full Chromium for selection geometry.
- Update the Rust crates, npm packages and WASM together to `1.1.1`.
  Both SDK ABIs, the KWDJ `1.0.0` and `1.1.0` profiles, the document schema
  and the corpus version are unchanged.

## 1.1.0 release candidate

- KWDJ v1 tables accept an optional string in `attrs.caption`. The native and
  WASM sessions preserve it on export and reopen. An empty string and an omitted
  caption both produce a table without a public caption. The versioned corpus
  adds seven table vectors in `klenwriter-kwdj-contract` 1.1.0.
- The KWDJ DOM catalog can display a `media_image` from the URL returned by the
  host's optional `resolveMediaImageUrl` callback. The image uses the document's
  alignment and alternative text. An unavailable or refused URL and a failed
  load show the existing placeholder. [Host integration](docs/dom.md)
- Pin the Rust crates, npm packages and prebuilt WASM to the same `1.1.0`
  release. Existing KWDJ documents reopen with schema version 1. To edit tables with captions, select KWDJ profile and base extension `1.1.0`.
  The original `1.0.0` binding stays available in both SDKs. Readers pinned
  to the 1.0 distribution need an upgrade before opening a captioned table.

## 1.0.0 release candidate

This is the first coordinated release candidate. The release manifest identifies
the source revision, SDK build and archive checksums. The historical comparison
starts at the [local vanilla 0.1.0-alpha.1 source revision](https://github.com/artemklen/klenwriter-editor/commit/a6a9eb17bcdb89ea67785a45384e8091d8f95567).

| Distribution or contract | Version |
| --- | --- |
| Rust crates `klenwriter-editor-*` and npm packages `@klenwriter/editor*` in the [package map](package-map.json) | `1.0.0` |
| Session SDK ABIs | `editor-sdk/1` and `editor-sdk/2` |
| KWDJ codec and hosted tools ABIs | `kwdj-codec/1` and `kwdj-tools/1` |
| KWDJ `org.klenwriter.kwdj` profile and its base extension | `1.0.0`, profile wire version `1` |
| Stored KWDJ document schema and canonical JSON | `klenwriter.document` schema `1`, `klenwriter-canonical-json-v1` |
| KWDJ corpus package | `1.0.1` |
| Generated JavaScript/WASM bindings | wasm-bindgen `0.2.129` |

### Added

- The standalone Angular directive mounts the editor, forwards native document
  revisions and releases the session when Angular destroys the directive. The
  binding targets `@angular/core` `22.3.0` and supports zoneless applications.
- The mounted KWDJ catalog adds literary blocks, warnings, labeled containers,
  verse and table cells. Table authoring supports row and column operations and
  cell alignment within the admitted geometry. The vanilla mount retains its
  bounded block set and adds `media_image` to that set.
- The KWDJ host helpers cover media picking, link dialogs and container labels.
  The standalone playground runs the Generic Notes and KWDJ profiles and
  demonstrates local canonical import and export.
- `@klenwriter/editor-kwdj/registry.json` exposes the base registry descriptor.
  `loadSdkV2WithKwdjTools` adds structural admission, normalization and text
  statistics to the verified WASM distribution.

### Changed

- KWDJ admission refuses explicit `null` in document JSON. Omit absent optional
  fields. Previously exported canonical documents remain the migration input.
- `verse_line` accepts optional positive indent. Earlier readers refuse
  that representation. Rust's `Node::VerseLine` adds an `attrs` field, and
  `KwdjIntent`, `KwdjErrorCode` and `NormalizationEvent` have new cases.
- The SDK build and compiled registry digests change. Update JS wrappers, WASM,
  glue, snippets and renderer catalogs together.
- Complete prose scene breaks round-trip as `<hr>` through HTML clipboard.
  Mounted ordinary text input handles the supported edge of a hard break.

See the [migration guide](docs/migrate-to-1.0.md) for consumer changes and the
[compatibility matrix](docs/support.md) for browser tiers and limitations.

## Bootstrap history

- OSR-30: one licensed versioned KWDJ corpus with verified CMS artifact pins,
  strict schema/integrity/additive guards and explicit native/WASM stage results;
  projections, resource refusals and extension reference evidence stay distinct
  from unimplemented editing, rendering and extension runtime stages.

- OSR-76: bounded borrowed-Uint8Array validate/normalize/canonical WASM exports,
  explicit identity facts and lossless u64 transport; native/Node-WASM parity on
  an immutable licensed synthetic snapshot, stage dispositions and boundary tests.

- OSR-77: закреплено custom canonical JSON v1 без смены valid bytes; независимые
  lossless JS/native vectors; неизвестные поля пустых node/mark variants теперь
  отказывают, вместо молчаливого удаления.

- OSR-75: raw JSON и borrowed snapshots проверяются по отдельным operational
  бюджетам до parser/copies; типизированный отказ сохраняет данные и v1 semantics.

- OSR-74: ограничена работа текстовых проекций KWDJ; превышение бюджета возвращает типизированный отказ без изменения документа.

- OSR-54: owner-confirmed KlenWriter Editor identity, `klenwriter-editor-*` Rust
  crates and `@klenwriter/editor*` web packages; development imports/metadata/locks
  migrated before public release. Package/API/storage versions stay separate;
  source provenance, both license texts and notices are included in distributions.
  Bootstrap remains unpublished `0.0.0`; registry observations do not reserve names.

- OSR-28: standalone Rust/native/WASM and TypeScript workspace, pinned build tools,
  static CSS, private artifact packaging, dependency inventory and clean CI checks.
  No production editor API or package publication yet.
