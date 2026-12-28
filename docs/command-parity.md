# OSR-35 — baseline command/state disposition

Authority: [OSR-60 source inventory](m0/cms-inventory.md), pinned CMS source
`a7f8a081b7827dd31097ad6c9104654366ae6e04`, architecture v2/master plan v3 and the
accepted OSR-35 execution contract. Historical rows are source observations, not
fresh mounted measurements. The table assigns every baseline command/state an
implementation, precise refusal or later owner; source preservation and newly
implemented authoring remain distinct.

| Baseline command/state | Headless OSR-35 disposition | Remaining acceptance owner |
| --- | --- | --- |
| Paragraph, H2/H3; preserve H1–H6/layout | Typed Paragraph/Heading transform; explicit valid heading level, compatible align/indent/inline payload retained | Toolbar/keyboard42/43, mounted45 |
| Strong/emphasis and pressed state | Uniform range toggle, collapsed future typing, On/Off/Mixed presentation | DOM shortcuts/input41, bubble42/43 |
| Strike/code/sub/super/text color/highlight preservation | Closed KWDJ mark validation and generic ToggleMark payload; incompatible code/mark combinations refuse whole action | Optional controls42/43; historical Angular exposed only strong/emphasis |
| Ordinary link set/unset, safe URL/title, reference protection | Typed SetLink/UnsetLink, authoritative validators and protected reference refusal | Opt-in host dialog for the original selected range via `runKwdjLinkDialog`. |
| Manual reference to a world entity | SDK2 marks the selected text with a verified entity UUID | [Reference picker](#manual-references) via `runKwdjReferencePicker` |
| Paragraph Enter selected/start/middle/end/empty | Atomic split with layout/marks and exact resulting caret | Native browser routing41/45 |
| Heading Enter start/middle/end/empty | Empty paragraph before, split heading, terminal paragraph, or empty-heading conversion | Native browser routing41/45 |
| Code Enter/Shift+Enter | Literal LF, language preserved | Native browser routing41/45 |
| Other Shift+Enter | Bare hard_break, selected range replacement and styled suffix preserved | Native browser routing41/45 |
| Flat bullet/ordered Enter split/empty exit | Preserve items/tails/start; checked trailing numbering; overflow stable refusal | Native browser routing41/45 |
| Nested/task round-trip | Schema/payload preservation inherited; actual split/lift/unchecked new task authoring implemented and labelled NEW relative to Angular60 | Indentation/UI42/43/44; no invented historical controls |
| Quote wrap/unwrap; bullet/ordered toggle | Lossless typed recipes; mixed incompatible selected contexts refused as a whole | Block menu42/43 |
| Scene break, code block insertion | Typed InsertBlock/TransformBlock where lossless and admitted | Slash/block chrome42/43 |
| Slash paragraph/H2/H3/quote/bullet/ordered/scene/code | Exact frozen9-candidate catalog (includes new task candidate); atomic literal-query cut/insertion, prefix/suffix/layout/caret | Search/anchors/Russian labels/keyboard/Escape/focus42/43 |
| Slash image/gallery/table/callout/verse | Original provider refuses these targets. [SDK2](#sdk2-insertion-menu) adds table, verse, author note and both warnings. | The host owns image and gallery selection. |
| Root move/duplicate/delete, keyboard reorder | Explicit structural target/destination, pre-op index; move IDs retained, duplicate fresh; remove legal fallback | DnD/keyboard/chrome44 and42/43; native drop ownership41 |
| Markdown prefixes and typography | No implicit text rewriting in command engine | Typography48, clipboard47, input41, legacy72 |
| Verse Enter/stanza/terminal exit/Shift+Enter | Existing payload preserved; specialized verse authoring is unavailable, never flattened | Poetry51, stage parity45 |
| Table cell spans/rectangularity and text | Existing admitted table payload/attrs preserved; basic prose commands inside valid cells use profile grammar | Structural table authoring52, stage parity45 |
| Literary/warning/spoiler/disclosure attrs/containers | Existing payload remains admitted; basic compatible prose editing retained, no guessed property conversion | Domain algorithms50/property UI68 |
| Media UUID/alt/decorative/caption/align | Existing admitted payload preserved; no delivery URL authority or insertion dialog guessed | Host adapters68 |
| Undo/redo/grouping | Journal now retains actual before/after selection and typing state; no user undo success claim | History36 |
| Selection-only capability refresh vs dirty | Exact query pure; state-only typing/selection epoch separate from document revision/dirty/history | Events/save37, host69 |
| Mount identity, reading/disabled/reference lock | Guards and read-only mutation refusal; no UI lock or retained instance claim | SDK63, bindings65/49, CMS69/70 |
| Export failures, dirty/unexported, undo-to-baseline, recovery | Ordinary commands do not serialize whole snapshots; atomic refusal retains committed state | Save/events37, CMS69 and legacy72 |
| Clipboard native/plain/rich/cross-block behavior | Command typing is not a clipboard adapter | Clipboard47 and mounted45 |
| Focus/cancel/stale dialogs, auth/upload uncertainty | Captured tokens and whole refusal are headless foundations | Host68, bindings49/69/70 |
| Keyboard/focus/labels/semantic roles/axe | No mounted claim from a headless observer | Input/chrome41–43, host QA45/70; real screen reader deferred per M0 |
| Angular9 routes + legacy5 forms + Tiptap deletion | No CMS runtime changed in35 |49/69/70 +72; deletion53 after full closure |

Exact refusal reasons are typed/profile-owned: missing selection, invalid target,
unsupported context, lossy transform, protected reference, ordered overflow, slash
literal mismatch, future provider, invalid mark/URL/identity, stale tokens,
read-only and resource/journal/counter limits. `query_command` executes the same
full preparation as execution; a row's UI owner is not replaced by a static hint.
New public providers/descriptors must preserve this architecture in OSR-64.

## Paragraph layout

The SDK2 `transform-block` command also accepts three layout intents. Build
them with `kwdjCommand` from `@klenwriter/editor-kwdj`. Query with the current
stamp before submitting with isolated history.

```ts
kwdjCommand({ kind: 'set_paragraph_align', align: 'justify' });
kwdjCommand({ kind: 'set_paragraph_align', align: null });
kwdjCommand({ kind: 'set_first_line_indent', enabled: true });
kwdjCommand({ kind: 'toggle_first_line_indent' });
```

Choose `left`, `center`, `right` or `justify`. An explicit `null` removes
alignment and restores inheritance. The cell's own alignment remains intact.
Setting `enabled: false` removes the indent attribute. A toggle indents all
selected paragraphs and headings unless they are all indented, in which case
it clears indentation. The native query reports `on`, `mixed` or `off` for
the requested value. A toggle reports the current indent state.

The selection can be a caret in an empty block or a range in either direction.
An endpoint inside a text block includes that block even at offset zero.
A gap in the parent before that block excludes it at the end of the range.
Non-text separators are preserved. A code block, verse line, or rectangular
cell selection makes the command unavailable. Text, marks and heading levels
are preserved. A single operation can change up to 256 blocks subject to
the usual work limits. A refusal leaves the entire selection unchanged.

Enable the controls explicitly in the [KWDJ toolbar](ui.md).
Existing profiles keep their default controls.

## SDK2 insertion menu

`createKwdjUiProfile(editor)` exposes all 14 choices in both Add and slash.
Custom hosts can iterate the generated `kwdjSlashCandidatesV2` from
`@klenwriter/editor-kwdj`. Its first nine entries are the original
`kwdjSlashCandidates`, which remains available to hosts with fixed translations.

| Short ID | Target for `insert_block` and `accept_slash` |
| --- | --- |
| `table` | `{ kind: 'table' }` |
| `verse` | `{ kind: 'verse' }` in poetry documents |
| `author-note` | `{ kind: 'literary_block', literary_kind: 'author_note' }` |
| `warning` | `{ kind: 'warning', warning_kind: 'general' }` |
| `content-warning` | `{ kind: 'warning', warning_kind: 'content' }` |

Use `accept_slash` with the exact current range and literal including the
leading slash. A single transaction removes that literal and inserts the
chosen block. Undo restores the text and selection. The five choices keep
nonempty text on either side, replace an exhausted source paragraph or
heading, and place the caret inside the new block. This also applies to
Add at a text selection, including notes and warnings which used to leave
the caret in a trailing paragraph. Verse starts with one empty line.
The `poetry` transform target retains its original meaning.

Run a fresh availability query before executing. A mismatch, unsupported
parent or denied host request leaves the query intact. Keep image and
gallery pickers in the host. A submitted command still needs a successful
completion before the host reports a change.

## Manual references

Select a name in one paragraph, heading or verse line. Run the picker while
the original selection still belongs to the editor. The host can open a dialog
inside a connected `focusScope` and return the chosen entity's canonical
lowercase UUID. Search, names, access checks and the active universe belong to
the host. Return only `{ entityId }` as the successful value. The text stays
as written, even when the author's spelling differs from the entity's name.

Supply known IDs in `profile_options_json.identities.references` as
`{ id, status: 'exists' }`. If a chapter can mention an entity for the first
time, install a verifier when mounting. This example assumes the host's
`chooseAndVerifyEntity` checks the returned ID and universe against a trusted
record, respects the signal and returns `null` on cancellation.

```ts
import { mountEditor } from '@klenwriter/editor-dom';
import { runKwdjReferencePicker } from '@klenwriter/editor-kwdj/dom';

const approvals = new WeakMap<AbortSignal, string>();
const editor = mountEditor({
  ...mountOptions,
  authorizeReferenceIdentity({ entityId }, { signal }) {
    const expected = approvals.get(signal);
    approvals.delete(signal);
    return !signal.aborted && expected === entityId;
  },
});

// Invoke from the host's selection action once the editor is ready.
function linkEntity(focusScope: HTMLElement) {
  return runKwdjReferencePicker(editor.hostRequests, {
    focusScope,
    services: {
      async pickReference(_request, { signal }) {
        const entityId = await chooseAndVerifyEntity(focusScope, signal);
        if (signal.aborted || entityId === null) return { status: 'cancelled' };
        approvals.set(signal, entityId);
        return { status: 'ok', value: { entityId } };
      },
    },
  });
}
```

For a `started` request, await `completion`. A `submitted` outcome carries a
submission with a response or queued completion. Check for `ok` and `changed`,
then await `focus` before removing the dialog. Keep the scope connected until
focus settles. A cancelled or unavailable choice leaves history unchanged.
A changed selection, replacement, mode change or destruction retires a pending
request. Late results cannot apply to a different range.

SDK2 uses the existing `org.klenwriter.kwdj/command/set-link` ID with payload
`{ kind: 'set_reference_link', reference_entity_id: id }`. Ordinary URL actions
still refuse to overwrite references. The picker creates one isolated Undo
entry. A collapsed selection, a hard break, an inline atom, a block boundary
or an existing link in the range prevents the change. One mark can span
several formatted text leaves. The reference stores only the UUID.

The mount callback verifies each picker result when configured. A new fact
survives a successful command for the lifetime of that session, including Undo
and Redo. Native refusal rolls it back. Direct commands can reuse verified
facts, so hosts with command policies should inspect the payload kind and
check permissions again when saving. Reopen with facts for the saved
references. Each list holds up to 256 identities.

A manual reference applies to that occurrence alone. For example, selecting
the first “Мира” in “Мира Мира Мира” leaves the other two occurrences free.
CMS auto-linking skips the marked range and may link the next matching name,
even to the same entity. The picker makes no chapter-wide association.

## Media block parity

| Surface | Available behavior |
| --- | --- |
| Native and WASM SDK | Move, remove, whole-block KWDJ clipboard, Undo/Redo, and export/reopen preserve the media identity, alignment, accessibility attributes, and caption. |
| Mounted KWDJ DOM | An offline placeholder has the authored accessible name for meaningful media. The caption remains editable. Keyboard deletion of a selected whole block and Undo preserve its attributes. |
| Insert or replace media | A host picker supplies the asset. The editor inserts an offline placeholder or updates the existing asset in one Undo step, preserving the caption and alignment on replacement. |

`runKwdjMediaPicker` in `@klenwriter/editor-kwdj/dom` uses the active mounted selection and passes one `AbortSignal` to `pickMedia` and `mediaMetadata`. Provide a connected `focusScope` around the picker controls so a current request can restore editor focus. Metadata identifies the same asset and supplies nonempty `alt` or explicit `decorative: true`. Insert metadata can also carry plain-text `caption` and `align` (`none`, `center` or `wide`). To place a whole image after a root block, pass its current node ID as `placement: { kind: 'after_root_block', node }`. A successful insertion restores the caret at the resulting root gap, which can anchor another image.

The KWDJ profile consumes `exists` media facts. A host can supply `authorizeMediaIdentity` at mount and confirm a newly verified ID for the same active request and signal. A refused command restores the preceding facts and keeps the document and history intact. The host owns the picker, lookup and asset availability.

## Literary block parity

Native and WASM preserve canonical bytes. The DOM renderer exposes a named
container and its authored children.

| Kind | Read and render | Authoring parity |
| --- | --- | --- |
| `author_note` | Supported | CMS slash callout and SDK2 creation. |
| `letter` | Supported | Preserve and read. |
| `epigraph` | Supported | Preserve and read. |
| `world_note` | Supported | Preserve and read. |
| `chronicle_quote` | Supported | Preserve and read. |
| `archive_fragment` | Supported | Preserve and read. |

SDK2 `insert_block` takes the literary target `literary_block` with
`literary_kind` set to `author_note`. The new container begins with an empty
paragraph. `set_literary_kind` takes the existing literary node ID and changes
its kind to `author_note`, preserving the container and its children.
SDK2 `wrap_literary_block` wraps selected contiguous siblings in an
`author_note`. `unwrap_literary_block` takes an `author_note` node ID and moves
its children into the parent in the same order.

## Warning block parity

Both `general` and `content` are readable and render with their authored label
or a name for the kind. Legacy CMS insertion supports both kinds. SDK2
`insert_block` takes the `warning` target and a `warning_kind`. The new block
has one empty paragraph and starts with the label omitted. `set_warning_kind`
changes the kind of an existing warning and preserves any label and children.

SDK2 `wrap_warning` takes a `warning_kind` and wraps selected contiguous
siblings in that kind of warning. `unwrap_warning` takes the warning node ID and
moves its children into its parent in their original order. Undo restores the
warning, its original attributes, and its children.

## Spoiler and disclosure parity

Use the same host UI locale for the renderer and each new mounted container.
The locale of the typing rules is independent.

```ts
import { kwdjCommand } from '@klenwriter/editor-kwdj';
import { createKwdjRenderers } from '@klenwriter/editor-kwdj/dom';

function chapter(uiLocale: 'ru' | 'en') {
  const renderers = createKwdjRenderers({ locale: uiLocale });
  const insert = (kind: 'spoiler' | 'disclosure') =>
    kwdjCommand({ kind: 'insert_block', target: { kind, locale: uiLocale } });
  return { renderers, insert };
}
```

The saved title is “Spoiler” or “Details” in English, “Спойлер” or “Подробнее”
in Russian. Original SDK2 commands without a locale retain the Russian defaults.
The mounted command requires an explicit locale. Both renderer factories
(`createKwdjRenderers` and `createKwdjTypingRenderers`) default to Russian.
They use the locale only for missing warning names (“Warning” / “Content”
or “Предупреждение” / “Контент”) and blank accessible names. Reopening
with another locale leaves stored text, labels and canonical bytes intact.

SDK2 `set_container_label` takes an existing `spoiler` or `disclosure` node ID
and the new `label`. The command preserves child IDs and content. An empty
label is refused by the document grammar. Undo restores the previous label
and exact canonical bytes.

SDK2 `insert_block` creates either kind with its default label and an empty
paragraph. `wrap_labeled_container` takes a `container_kind` and an explicit
label, and wraps contiguous siblings in that container. `unwrap_labeled_container`
takes a container ID and keeps the child order and identities. KWDJ clipboard
fragments preserve the label and body. The grammar refuses nesting either kind
inside another of the same kind.

SDK2 accepts `{ kind: 'delete_selection', scope: 'profile_body' }` for text
selected inside one text block in a literary, warning, spoiler, or disclosure
container. KWDJ mounted input uses this scope. Deletion preserves the enclosing
container and its attributes. Selections crossing container boundaries return
a typed refusal. The unscoped command retains its existing selection contract.

## Creating a table

SDK2 hosts can use the stock KWDJ renderers and the existing
`org.klenwriter.kwdj/command/insert-block` command to create a 2×2 table.

```ts
import { kwdjCommand, type KwdjTableInsertIntentV2 } from '@klenwriter/editor-kwdj';

const intent: KwdjTableInsertIntentV2 = {
  kind: 'insert_block',
  target: { kind: 'table', headers: ['Город', 'Цена'], caption: 'Цены по городам' },
};
const command = kwdjCommand(intent);
```

KWDJ 1.0.0 and 1.1.0 both accept `{ kind: 'table' }` for two empty header
cells and two empty data cells. Supply `headers` as two plain strings in
the host's language. Each cell contains one paragraph. The optional
`caption` is a separate string available in 1.1.0 only. Omit it for
1.0.0. The command accepts no fragment, markup structure or cell payload.
Slash always uses the empty table template. Headers and captions are
options for `insert_block` only. Clipboard admission is unchanged.

Query with `query_command` and the current stamp before submitting the
command with `history_hint: { kind: 'isolated' }`. Use a valid block gap
or a selection within one paragraph or heading. Inserting in text keeps
the surrounding text and formatting. Inserting in an empty paragraph
replaces it. The caret moves to the first data cell. One Undo restores
the original selection and content. Inside another table, the query
reports `kwdj.nested_table` and execution leaves the document unchanged.
SDK1 retains its `kwdj.command_table_unavailable` response to the bare
table target.

## Table caption editing

With SDK2 and the explicitly selected KWDJ 1.1.0 profile, a host can edit
a table caption in the current session. Use the table node ID from that
session. The same command works in native and WASM.

```ts
import { kwdjCommand, type KwdjTableCaptionIntentV2 } from '@klenwriter/editor-kwdj';

function tableCaption(node: string, caption: string | null) {
  const intent: KwdjTableCaptionIntentV2 = { kind: 'set_table_caption', node, caption };
  return kwdjCommand(intent);
}
```

The command ID is `org.klenwriter.kwdj/command/set-table-caption`.
Its `payload_json` encodes the three fields above. A string sets
`attrs.caption` exactly, including whitespace, Unicode and an explicit
empty string. Pass `null` to remove the attribute. Omitting `caption`
is an invalid request.

On the editing surface, a nonempty caption appears as plain text in a
noneditable `<caption>` above the rows. The table keeps its accessible
name. An empty string or a removed attribute hides the caption. Use
`set_table_caption` to edit it. Find and Replace operate on text nodes,
so the caption stays outside their matches.

Use `query_command` with the current stamp to check availability, then
submit a `command` with `history_hint: { kind: 'isolated' }`. Each change
preserves node IDs, cell contents and the selection. One Undo restores
the previous canonical bytes. A second Undo can reverse a preceding text
edit. Redo replays the edits in order. Repeating the current value returns
`unchanged` and adds no history entry. Replacing the document with
`remount` still starts a new history.

For a missing node or a node of another type, the query reports
`kwdj.command_invalid_target`. A read-only session reports
`session.read_only`. Execution refuses with the same code and leaves
the document and history intact. SDK1 and KWDJ 1.0.0 omit the command
from their catalogs. The native and WASM SDKs reject its payload there
with `sdk.invalid_dto`, as they do for malformed caption requests.

## Converting paragraphs and verse

In a poetry document, the standard KWDJ renderers accept the existing
`transform_block` command with a closed target of `{ kind: 'poetry' }` or
`{ kind: 'paragraph' }`. The earlier root block of the selection is converted.
Hard breaks in a paragraph become line boundaries. Going back produces a
paragraph per stanza with hard breaks between lines. Leading spaces, links,
reference IDs and formatting survive. The caret starts at the beginning of the
result. One Undo restores every stanza and the original selection.

The headless SDK follows the target grammar, which drops line indents and
treats internal hard breaks like line boundaries. To protect authored layout,
a mounted editor checks both query and execution. An indent or internal
line break returns `dom_refused` with `diagnostic.reason` set to
`lossy_transform`. The native command refuses wide stanza breaks and
incompatible paragraph layout with `kwdj.command_lossy_transform`.
If you wrap the shipped renderer gate, forward both `request` and its
optional `inspect` argument. The inspection is scoped to that call.

## Poetry admission and line editing

The poetry profile admits `verse`, `verse_line`, and `stanza_break`. A
verse line can carry an integer `attrs.indent` from 1 through 8. Import
normalization omits an integer zero indent. Leading spaces in authored text
and the `blank_lines` value on stanza breaks survive export and reopening.
The prose profile refuses these node types at admission and paste.

SDK2 supports two commands on both KWDJ profile versions. Submit the
command with the current stamp and an isolated history hint. For example,
to increase the indent of the current line or selected lines by one step

```ts
import { kwdjCommand } from '@klenwriter/editor-kwdj';

const stamp = editor.capture();
if (stamp) {
  editor.submit({
    kind: 'command', stamp,
    command: kwdjCommand({ kind: 'increase_verse_indent' }),
    history_hint: { kind: 'isolated' },
  });
}
```

Use `decrease_verse_indent` to move back one step. Selection direction is
preserved. Each line stops independently at 0 or 8, and stanza breaks
are left intact. A command that changes no lines adds no history entry.
A mixed range containing a non-verse text block is refused as a whole.
One Undo restores the entire edit. The host chooses toolbar buttons and
shortcuts. Plain text keeps its leading spaces as text.

Enter splits a nonempty verse line at the caret. A split at the start or
middle keeps the indent on both lines. At the end, the new empty line uses
the default indent. Shift+Enter inserts a hard break within the same line.

Enter on the first empty line inserts another empty line. An empty line after
a verse line becomes a stanza break and moves the caret to the following line,
creating one when needed. An empty line after a stanza break is a no-op when
another child follows. At the end of the verse, Enter removes that break and
empty line and opens a new paragraph after the verse in the same parent.
